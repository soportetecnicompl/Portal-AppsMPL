# IT Manager — Mejoras 2026-08-21 (spec)

Auditoría del módulo IT Manager (`lib/it-manager`, `components/it-manager`,
`app/portales/it-manager`, `app/api/it-manager`) y del guardrail de super
administrador en `portal-admin`.

Punto de partida: la autorización server-side ya está cerrada
(`requireITManagerPerms` en todas las Server Actions) y el realtime por
Broadcast sin PII ya está en producción. Este spec cubre lo que quedó.

---

## Parte A — Super administrador (urgente)

**Problema.** `soportetecnico@mpl.hn` se quedó sin `is_super_admin`. Como
`app/portales/admin/layout.tsx:14` y `lib/portal-admin/guard.ts:19` exigen el
flag, con cero super admins **nadie** puede volver a otorgarlo desde la app: el
único camino es SQL directo. `updatePortalUser` y `deletePortalUser`
(`lib/portal-admin/actions.ts:24,40`) no tienen ninguna protección.

**Decisiones.**

1. Restaurar `is_super_admin = true` y `active = true` para
   `soportetecnico@mpl.hn`.
2. **Invariante del sistema: siempre ≥ 1 super admin activo.** Se hace cumplir
   en dos capas, porque cada una tapa un hueco distinto:
   - **Trigger de Postgres** (`portal_users_ultimo_super_admin`): la garantía
     real. Cubre UPDATE, DELETE y cualquier escritura futura, incluida la
     hecha a mano desde el SQL Editor o por otra app con `service_role`.
   - **Server Action** (`updatePortalUser`, `deletePortalUser`): devuelve un
     mensaje claro en español antes de llegar a la BD, para que la UI no
     muestre un error de Postgres.
   - **UI** (`components/portal-admin/users-view.tsx`): el toggle de Super
     Admin y el de Activo quedan deshabilitados con explicación cuando el
     usuario es el último super admin activo.
3. "Super admin activo" = `is_super_admin = true AND active = true`. Desactivar
   al último super admin es tan letal como quitarle el flag, así que el
   invariante cubre las dos columnas.

---

## Parte B — IT Manager

### B1. Bugs

| # | Bug | Evidencia |
|---|-----|-----------|
| 1 | Las renovaciones del mes en curso desaparecen del dashboard desde el día 2, y la página de Renovaciones las marca como vencidas | `lib/it-manager/queries.ts:113,117`, `app/portales/it-manager/renewals/page.tsx:11`, `components/it-manager/licenses-view.tsx:18` |
| 2 | `NaN` en "Prom. resolución" si un ticket `resuelto` tiene `resolved_at` null | `lib/it-manager/sla.ts:68` (`t.resolved_at!`) |
| 3 | `confirmOffboarding` ignora el `error` de dos escrituras y devuelve `success: true` | `lib/it-manager/actions.ts:248,256` |

**Decisión sobre la semántica de `renewal_date`.** El campo es texto `YYYY-MM`
(input `type="month"`, `components/it-manager/licenses-view.tsx:573`). La
renovación se interpreta como el **último día del mes**: una licencia que
"renueva en agosto 2026" no está vencida hasta el 1 de septiembre. Se calcula
con fechas **locales** (no UTC) para que no haya desfase en Honduras (UTC−6).
Una sola helper, `lib/it-manager/fechas.ts`, reemplaza las tres copias.

### B2. Integridad de datos

- **Sin validación de entrada.** `updateEmployee(id, data: Partial<Employee>)`
  y hermanas pasan el objeto del cliente directo a Supabase
  (`lib/it-manager/actions.ts:44,75,133`). Una Server Action es un endpoint
  público: se puede enviar cualquier columna. El proyecto ya usa zod en
  `lib/reclamos/schemas.ts`; se replica el patrón en
  `lib/it-manager/schemas.ts` con listas blancas de campos.
- **Cupo de licencias.** El "N disponibles" solo existe en el cliente
  (`components/it-manager/licenses-view.tsx:135`); `assignLicense` no compara
  contra `total_units`. Se valida en la action **y** con un trigger de
  Postgres (la garantía).
- **Onboarding/offboarding no transaccional.** 3-4 escrituras sueltas
  (`lib/it-manager/actions.ts:199-267`). Pasan a dos funciones RPC de
  Postgres, atómicas.
- **Errores de Postgres crudos al usuario.** `return { error: error.message }`
  en todas las actions. Se centraliza en `lib/it-manager/errores.ts`.

### B3. Trazabilidad

`logActivity` no registra **quién**. `requireITManagerPerms` ya devuelve el
`email` (`lib/it-manager/guard.ts:16`) y no se usa; `activity_log` no tiene
columna de actor. Y la mayoría de las mutaciones no deja rastro: crear/editar/
eliminar empleado, equipo o licencia, y todo lo de tickets.

**Decisiones.**

1. `activity_log.actor_email text not null default ''`, poblada desde el guard.
2. Todas las mutaciones registran actividad. Se amplían los `ActivityType`:
   `employee_create|employee_update|employee_delete|asset_create|asset_update|
   asset_delete|license_create|license_update|license_delete|ticket_create|
   ticket_update|ticket_delete|ticket_comment`. `activity_log.type` no tiene
   CHECK, así que no hace falta migrar el constraint.
3. La identidad se deriva de la sesión, no se escribe a mano:
   - autor del comentario (`components/it-manager/tickets-view.tsx:206`)
   - `created_by` del ticket, incluido el del portal de Soporte
     (`app/portales/soporte/page.tsx:56`)
   - se añade `tickets.created_by_email`, para poder listar "mis tickets"

### B4. Rendimiento

- **N+1 en los wizards**: un SELECT por equipo y por licencia dentro del bucle
  (`lib/it-manager/actions.ts:214-231,249-260`). Desaparece con las RPC.
- **Índices que faltan**: `activity_log(created_at desc)` — todas las consultas
  ordenan por ahí —, `assets(assigned_to_id)` y
  `license_assignments(employee_id)`. Los de `activity_log(employee_id,
  asset_id, license_id)` ya existen (migración 20240103) y los de `tickets`
  también (20240105).
- **Tabla completa para contar**: `getLicenses` y `getDashboardStats` traen
  todo `license_assignments` para hacer un `count` en JS
  (`lib/it-manager/queries.ts:24,96`). Se reemplaza por la vista
  `license_assignment_counts`.
- **`getSupabase()` crea un cliente nuevo en cada llamada**
  (`lib/supabase/server.ts`). Pasa a singleton perezoso de módulo.
- **Sin paginación**: fuera de alcance por volumen actual (decenas de filas),
  pero la página de tickets deja de cargar empleados + equipos + licencias
  completos para poblar `<select>` de modales
  (`app/portales/it-manager/tickets/page.tsx:6`): los catálogos se cargan al
  abrir el modal, por API.

### B5. Mantenibilidad

- `useToast` y la constante `INP` duplicados en tres vistas
  (`tickets-view.tsx:176,186`, `assets-view.tsx:41,13`,
  `employees-view.tsx:37,34`) y `INP` una cuarta vez en
  `app/portales/soporte/page.tsx:17` → `components/it-manager/ui.tsx`.
- `app/portales/it-manager/layout.tsx:16-34` reimplementa la resolución de
  permisos de `lib/it-manager/guard.ts:16-39` → el layout llama al guard.
- `useToast` usa `Date.now()` como `key` de React → contador monótono.
- `components/it-manager/activity-feed.tsx:102`: `import` en medio del archivo,
  `AsyncActivityFeed` es un wrapper vacío, y el `fetch` no aborta al cambiar de
  `url` (una respuesta vieja puede pisar la nueva).
- `as any` en `app/portales/it-manager/costs/page.tsx:21` y
  `renewals/page.tsx:31`, tapando un desajuste real de tipos.
- Alias muertos en `components/it-manager/tickets-view.tsx:280`.
- `tickets-view.tsx` son 901 líneas con cuatro componentes → se parte en
  `components/it-manager/tickets/`.

### B6. Tests

`lib/it-manager` no tiene ni un test; `lib/reclamos` tiene ocho.
`vitest.config.ts` ya incluye `lib/**/*.test.ts`. Se cubren las funciones
puras: `fechas.ts`, `sla.ts`, `permissions.ts`, `schemas.ts`, `errores.ts`,
`formato.ts` y el helper del último super admin.

### B7. UX y producto

- **Modales sin accesibilidad**: sin `role="dialog"`, sin Escape, sin trampa de
  foco ni devolución del foco. Un solo componente `Modal` en `ui.tsx`.
- **`window.confirm` para borrar** (`tickets-view.tsx:713`,
  `assets-view.tsx:216`, `employees-view.tsx:350`) y sin avisar del efecto en
  cascada → `ConfirmDialog` que enumera lo que se pierde.
- **Sin `loading.tsx` ni `error.tsx`** en el segmento del portal.
- **Sin exportar a CSV** en ningún reporte → helper `lib/csv.ts` + botón en
  costos, renovaciones, inventario, usuarios y tickets.
- **Quien reporta desde Soporte no puede seguir su ticket** → vista
  `/portales/soporte/mis-tickets` filtrando por `created_by_email`.
- **Montos a mano** (`toFixed` + regex en `costs-view.tsx:21`) y `$` repartido
  en 15 lugares → `lib/formato.ts` con `Intl.NumberFormat`. La moneda sigue
  siendo USD (es lo que muestra hoy); guardar la moneda por licencia queda
  fuera de alcance.
- **Sin notificaciones**: se añade `lib/it-manager/notificaciones.ts`, que
  hace POST a `IT_MANAGER_WEBHOOK_URL` con Header Auth
  (`IT_MANAGER_WEBHOOK_TOKEN`) siguiendo el patrón ya usado en reclamos. Es
  best-effort y **no-op si la variable no está configurada**. El workflow de
  n8n que lo consuma queda fuera de alcance.

---

## Fuera de alcance (decisiones pendientes del negocio)

1. **SLA en horario laboral.** Hoy el SLA corre en horas de reloj: un ticket
   crítico creado viernes 5pm está vencido el lunes. Implementarlo requiere
   definir el horario de MPL (¿L-V 8:00-17:00? ¿feriados?). Se deja el
   comportamiento actual y se documenta.
2. **Moneda por licencia.** Hoy todo se muestra en `$` sin columna de moneda.
3. **Paginación server-side.** Innecesaria al volumen actual.

## Global Constraints

- Next.js 16 App Router, React 19, Server Actions. `proxy.ts` (no
  `middleware.ts`).
- Supabase accedido **solo** server-side con `service_role`
  (`lib/supabase/server.ts`). `anon`/`authenticated` no tienen privilegios
  (migración 20260820) — no reintroducir grants.
- CSP en enforcing (`proxy.ts`): sin scripts inline sin nonce, sin recursos
  externos nuevos.
- Todo el texto de interfaz, comentarios y mensajes de error, **en español**.
- zod 4 (`z.object`, `z.string().trim()`, `error:` en vez de
  `required_error:`), igual que `lib/reclamos/schemas.ts`.
- Tests con vitest, `environment: 'node'`, solo `lib/**/*.test.ts`.
- Iconos de `lucide-react`, tokens del design system
  (`merlin-design-system.md`): `brand-*`, `ink-*`, `success-*`, `warning-*`,
  `error-*`, `info-*`. Nunca colores crudos de Tailwind en it-manager.
- Migraciones en `supabase/migrations/` con nombre `YYYYMMDDHHMMSS_*.sql`,
  idempotentes (`if not exists`, `create or replace`) y aplicadas a mano en el
  SQL Editor de Supabase: el proyecto de Portal-AppsMPL **no** está conectado
  al MCP de Supabase de esta sesión.
