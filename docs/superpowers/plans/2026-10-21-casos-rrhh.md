# Casos de RRHH: quejas y denuncias confidenciales (C3) — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cualquier colaborador reporte desde el celular una queja o denuncia, con su nombre o de forma anónima (con código de seguimiento), y que solo los receptores y las personas designadas para ese caso lo vean y lo atiendan, sin que nada en la aplicación permita ligar un reporte anónimo con quien lo hizo.

**Architecture:** Nueve tablas nuevas con RLS y solo `service_role`, cuatro funciones SQL (`rrhh_casos_crear`, `rrhh_casos_mensaje`, `rrhh_casos_tomar_avisos`, `rrhh_caso_intento_fallido`) y dos triggers de forma; ninguna columna con hora en las tablas que tocan al reportante. La regla de quién ve qué vive en un módulo puro (`lib/rrhh/casos/visibilidad.ts`) que el guard propio de casos (`guard-casos.ts`) aplica en cada lectura y escritura, **separado** de `requireRrhhPerms`: un rol de RRHH no abre ningún caso. Tres archivos `'use server'` (quien reporta, quien atiende, el super admin con los receptores); avisos genéricos por la campana existente con un tipo nuevo.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Supabase (service role, PostgREST, Storage, `.rpc()`), zod 4, `node:crypto`, Tailwind con tokens propios, Vitest 4 + Testing Library + jsdom, Postgres 15 en Docker para la migración.

**Spec:** `docs/superpowers/specs/2026-10-21-casos-rrhh-design.md` (decisiones del usuario del 2026-10-21 en §2; llamadas del autor en §9). El ejecutor lee los dos.

## Global Constraints

- Idioma: interfaz, comentarios y commits en español, textos de pantalla en **tú**. Commits con el trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- **Anonimato real (spec §3.2, §5):** un reporte anónimo guarda `reportado_por_employee_id = NULL` y solo `codigo_hash`; ninguna fila de `rrhh_casos`, `rrhh_caso_involucrados`, `rrhh_caso_designados`, `rrhh_caso_mensajes` ni `rrhh_caso_documentos` lleva hora (solo `date`, en hora de Honduras); ids `gen_random_uuid()`, nada `serial`/`identity`; el objeto de Storage es `casos/<uuid>` sin nombre ni extensión.
- **Visibilidad por caso, no por rol (spec §4):** ver un caso exige ser designado vigente, receptor (solo por designar), respaldo ante un hueco (solo lista mínima) o quien lo reportó con nombre. `admin_rrhh`, `analista_rrhh`, jefatura, auditor y super admin sin relación: **nada**, ni que existen. La única fuente es `relacionCon` (Task 4).
- **Conflicto de interés:** un involucrado, la jefatura (toda la cadena hacia arriba) de un involucrado y quien se excusó nunca son receptores, designados ni respaldo de ese caso.
- **Nada de casos fuera de casos (spec §3 anti-objetivos, §7):** ni buscador, ni contador de Pendientes, ni analítica, ni exportaciones, ni `logActivity`/`activity_log`/`rrhh_movimientos`, ni `console.*` con datos. Avisos: campana con título fijo **"Tienes una novedad en un caso"** y correo con asunto fijo **"Tienes una novedad en el portal de RRHH"** (sin la palabra "caso" en el correo), sin nombres, tipo ni contenido; al anónimo no se le avisa.
- **Anónimo solo si la empresa de la ficha tiene al menos 5 personas activas** (`employees.status = 'active'`), como Pulse.
- **La lista de receptores solo la edita el super admin** (`requireSuperAdmin` de `lib/portal-admin/guard.ts`); cada cambio va a `rrhh_caso_receptores_cambios`; nadie se agrega a sí mismo.
- **Ámbito de empresa:** `rrhh_casos`, `rrhh_caso_receptores` y `rrhh_caso_receptores_cambios` entran a `TABLAS_CON_EMPRESA` y se leen solo con `clienteConAmbito`; las hijas sin `empresa_id` se piden por ids de casos ya leídos con ámbito (molde de Trámites). Toda fila se vuelve a comprobar con `alcanzaAEmpresa`.
- **Un caso ajeno, inexistente o de otra empresa da el mismo `CASO_NO_EXISTE`** (`'Ese caso no existe'`), en acciones y páginas (`notFound()`).
- **`'use server'` exporta solo `async function`** (y tipos); helpers en `guard-casos.ts`, `*-server.ts` o módulos puros. Los motivos de `ErrorRrhh` se traducen con `falloDelGuard` de `lib/rrhh/tramites/guard-tramites.ts`.
- **zod 4:** sin `.default()` ni `.partial()`; uuids de prueba válidos (`11111111-1111-4111-8111-111111111111`).
- **Fechas:** `fechaEnHonduras()` de `@/lib/fechas` en TS; `(now() at time zone 'America/Tegucigalpa')::date` en SQL; nunca `current_date`. Días mostrados con `fechaLarga` (`lib/rrhh/tramites/marcadores.ts`).
- **Migración a mano:** el MCP no alcanza el proyecto `mssdtyludtbjdijexunr`. SQL para el SQL Editor + `verificar-20261022-casos.sql` (todo `OK`), probado antes en Docker (Task 2). **ORDEN DE DESPLIEGUE: la migración corre ANTES de desplegar el PR 1** (el PR 1 ya escribe `TIPOS_NOTIFICACION` con `caso_novedad` y lee las tablas desde sus acciones).
- **Archivos CRLF:** modificar existentes solo con Edit y comprobar `git diff --stat`; archivos nuevos con Write (nunca heredoc ni `node -e` con barras invertidas). Tests que leen fuentes parten por `/\r?\n/` y quitan comentarios antes de buscar.
- **Tests:** Vitest incluye `lib/**/*.test.ts` y `components/**/*.test.tsx`; los de componente llevan `// @vitest-environment jsdom` en la primera línea; mocks con `vi.hoisted`. El doble de Supabase es `lib/rrhh/tramites/doble-supabase.ts` (tablas + rpc + Storage). `lib/empresas/tablas.test.ts` y `lib/rrhh/shell-movil.test.ts` quedan verdes.
- **UI móvil primero:** usable a 375 px, `p-4 sm:p-6`, tarjetas en vez de tablas, botones `min-h-11 md:min-h-0`, `Button`/`clasesBoton` de `@/components/ui/button`, `EstadoVacio` de `@/components/ui/estado-vacio`, todo botón solo-icono con `aria-label`. No tocar `components/portal-sidebar.tsx` ni los props de `RrhhSidebar` en `app/portales/rrhh/layout.tsx`.
- **Git:** antes de cada commit `git branch --show-current` y `git status --short`; red con `env -u GITHUB_TOKEN git -c credential.helper=manager push …` y `env -u GITHUB_TOKEN gh …`. PRs apilados, **abiertos y nunca mergeados** sin autorización.
- **Verificación** en worktree limpio fuera de OneDrive, después del último commit, un solo `npm ci`. Fallos conocidos que no cuentan: 4 de `lib/rrhh/edicion*.test.ts`; intermitentes bajo carga `lib/rrhh/embebidos.test.ts`, `lib/ui/boton-solo-icono.test.ts`, `lib/fechas.test.ts` (volver a correrlos solos).

## Rulings (ambigüedades del spec resueltas al planificar)

1. **Solo días en todas las tablas del caso, también con nombre** (el spec permite hora con nombre, no la exige): una sola regla evita que la presencia de hora delate cuál es anónimo. La cronología se ordena por `n` (1, 2, 3… **por caso**, lo asigna `rrhh_casos_mensaje` con el caso bloqueado). Solo `rrhh_caso_accesos` y `rrhh_caso_receptores_cambios` llevan `creado_el timestamptz`: registran acciones de RRHH y del super admin, nunca del reportante.
2. **Sin FK a `employees`** en las tablas del caso (columnas `uuid` sueltas): un 23503 al borrar a alguien en IT Manager delataría que esa persona reportó o está involucrada. La ficha que falta se muestra como "Persona que ya no está en el padrón". Entre tablas del caso sí hay FK a `rrhh_casos(id)` (sin cascada).
3. **Nada se borra:** `service_role` no tiene `DELETE` en ninguna tabla del caso (salvo `rrhh_caso_receptores` y `rrhh_caso_intentos`); quitar un designado es `quitado_dia`/`quitado_por_email`. El verificador lo exige.
4. **Avisos:** tipo nuevo `caso_novedad` en el CHECK de `rrhh_notificaciones` (misma migración) y en `TIPOS_NOTIFICACION`; `referencia_id` aleatorio por aviso (la fila no lleva el id del caso); `href = '/portales/rrhh/casos'`. Lo que origina **quien reporta** (caso nuevo, una respuesta) marca `aviso_pendiente` y se avisa en la **corrida diaria** del cron (así la hora del aviso no delata la del reporte); lo que origina RRHH (designar, mensaje a quien reportó con nombre) se avisa al momento con `after()`. No se usa `notificar()`, que registra el id de referencia en el log.
5. **Receptores:** tabla propia por empresa (`rrhh_caso_receptores`) con registro inmutable de cambios; solo el super admin la edita y **nadie se agrega a sí mismo** (tampoco el super admin). Un receptor es un `employee_id` con ficha activa en esa empresa y usuario del portal activo con acceso a RRHH; si deja de cumplirlo, no cuenta (y puede abrir el hueco).
6. **Respaldo = `admin_rrhh` con fila explícita en `user_portal_access`**: el `admin_rrhh` derivado de `is_super_admin` (`ROL_SUPER_ADMIN` en el guard) no cuenta. El respaldo ve la lista mínima y designa; **no abre** el contenido.
7. **Receptor después de designar:** deja de poder abrir el caso, pero conserva la fila mínima (tipo, semana, con nombre/anónimo, estado y a quién está designado) para quitar o reemplazar designados (spec §9: "removido o reemplazado lo hace un receptor"). Un caso sin designados vigentes vuelve a "por designar".
8. **Declaración "no estoy involucrado/a":** la exige la **primera apertura de cualquier persona** (receptor o designado). Decir que sí deja a esa persona excusada de ese caso para siempre (acción `excusarse` en el rastro) y, si era designada, se la quita.
9. **Designables:** personas con ficha activa en la empresa del caso que sean receptoras de esa empresa o tengan acceso explícito `admin_rrhh`/`analista_rrhh`, menos las en conflicto.
10. **Código:** 20 símbolos Crockford base32 (100 bits) en cuatro grupos de cinco (`7KQ2M-…`), `sha256` hex sin sal (la entropía lo vuelve innecesario). Se muestra una vez, nunca va en una URL ni en un log; un código perdido no se recupera.
11. **Límite de intentos:** 10 códigos fallidos por persona y día, contados en `rrhh_caso_intentos` con clave `HMAC-SHA256(AUTH_SECRET, correo|día)`; los aciertos no se cuentan (no dejan rastro de quién consulta su caso); filas de días anteriores se borran en la misma función; sin `AUTH_SECRET` falla cerrado.
12. **Empresa del caso = la de la ficha**, leída con todas las empresas elegibles de la persona (`ambitoVarias(ctx.empresas)`), no con la franja activa; el seguimiento por código igual.
13. **Adjuntos:** hasta 3, con `MAX_BYTES` y `TIPOS_PERMITIDOS` de `lib/rrhh/documentos.ts`; objeto `casos/<uuid>` para todos; nombre original guardado solo con nombre, "Adjunto N" si es anónimo. El navegador sube con `PUT` de los bytes (no multipart: el nombre del archivo no viaja). Advertencia visible de metadatos (spec §2).
14. **Pendientes no cuenta casos** (ni sin desglose); la campana ya trae el aviso genérico. La pantalla "Casos" tampoco sale en el buscador.
15. **La resolución es interna:** quien reporta ve "Resuelto" y, si RRHH lo escribe al cerrar, un mensaje. Quien reporta responde solo en `nuevo` y `en_atencion`.
16. **Menú:** una sola entrada "Casos" (`clave: 'casos'`) en todos los alcances, en su sección "Confidencial"; sin opción nueva en `menuDeAlcance` ni props nuevos en `RrhhSidebar`. La barra inferior la muestra en el panel Menú sin cambios.
17. **Sin capa SQL de visibilidad:** el mínimo del spec (guard + tests de que un rol sin designación no lee nada); las funciones y triggers SQL fijan la forma (días, `n`, inmutabilidad, transiciones).
18. **Fecha de los hechos opcional; descripción de 20 a 5000 caracteres;** hace falta ficha en el padrón para reportar (la pantalla lo dice si no hay).
19. **El receptor que abre** ve tipo, fecha de los hechos, descripción, involucrados y documentos; **no** quién reportó (eso solo el designado).
20. **Límites documentados** en el encabezado de la migración y en el PR: SQL directo lee todo; `storage.objects.created_at` guarda la hora exacta de la subida; los registros de Vercel y Supabase (IP, hora, ruta) quedan fuera.

## Review Focus

1. **Re-identificación del anónimo por un camino lateral** (una hora en cualquier fila o aviso, un id u orden secuencial, el nombre o la metadata del objeto, un log, la hora del aviso a los receptores): nada de eso existe — Task 1 chequeo 6 del verificador `ninguna columna con hora en las tablas del caso`, Task 7 `anonimato: ninguna escritura, rpc, subida ni log lleva al reportante`, Task 8 `el path es casos/<uuid> sin nombre`, Task 18 `el caso nuevo no avisa al momento: espera la corrida diaria`.
2. **Un rol de RRHH sin designación** (`admin_rrhh`, `analista_rrhh`, auditor, jefatura) **o el super admin** intenta listar, abrir, descargar o escribir: no ve ni la fila — Task 4 `relacionCon` y Task 9 `admin_rrhh sin designación no ve ni la lista`, `el super admin sin acceso explícito no es respaldo`.
3. **Conflicto de interés:** la jefatura de un involucrado, el propio involucrado o quien se excusó como receptor o designado — Task 4 `enConflicto`, Task 9 `designar a la jefatura de un involucrado se rechaza`, `quien se excusa deja de ver el caso y lo quitan`.
4. **El hueco** (sin receptores válidos, todos en conflicto, designados que ya no están): el respaldo ve la lista mínima y designa, sin leer, y recibe el aviso diario — Task 4 `hayHueco`, Task 9 `el respaldo designa pero no abre`, Task 18 `sin receptores válidos el aviso va al respaldo`.
5. **Casos fuera de buscador, contadores, analítica y exportaciones:** ninguna de esas piezas puede ni nombrar las tablas — Task 11 `rrhh_caso solo vive en las carpetas de casos`, Task 13 `la pantalla Casos no sale en el buscador`.

## Mapa de archivos

| Archivo | Responsabilidad | Task |
|---|---|---|
| `supabase/migrations/20261022000000_rrhh_casos.sql` | Tablas, checks, triggers, funciones, permisos, CHECK de avisos | 1 |
| `supabase/migrations/verificar-20261022-casos.sql` | Verificador solo lectura | 1, 2 |
| `lib/rrhh/casos/migracion.test.ts` | La migración leída como texto | 1 |
| `lib/rrhh/casos/tipos.ts` | Tipos, estados, etiquetas, `semanaDe`, umbral | 3 |
| `lib/rrhh/casos/codigo.ts` | Generar, normalizar y hashear el código | 3 |
| `lib/rrhh/casos/visibilidad.ts` | Quién ve qué, conflicto, hueco, designables (puro) | 4 |
| `lib/rrhh/casos/esquemas.ts` | zod de reporte, mensaje, resolución, adjunto | 5 |
| `lib/rrhh/casos/registro.ts` | El único `console` del módulo, sin datos | 6 |
| `lib/rrhh/casos/guard-casos.ts` | Contexto propio de casos y traducción de fallos | 6 |
| `lib/rrhh/casos/casos-server.ts` | Lecturas: hechos, receptores, respaldo, vistas | 6, 9 |
| `lib/rrhh/casos/casos-actions.ts` | `'use server'` de quien reporta | 7, 8 |
| `lib/rrhh/casos/intentos.ts` | Clave HMAC y tope de intentos (puro) | 7 |
| `lib/rrhh/casos/atencion-actions.ts` | `'use server'` de receptores, respaldo y designados | 9 |
| `lib/rrhh/casos/receptores-actions.ts` + `receptores-server.ts` | Lista de receptores (super admin) | 10 |
| `lib/rrhh/casos/aislamiento.test.ts` | Guardián de fuentes | 11 |
| `lib/rrhh/menu.ts`, `lib/rrhh/buscador.ts` | Entrada "Casos", fuera del buscador | 13 |
| `app/portales/rrhh/casos/**`, `components/rrhh/casos/**` | Pantallas | 14–16, 19–20 |
| `lib/rrhh/casos/avisos-casos.ts` + `avisos-casos-server.ts` | Aviso genérico, inmediato y diario | 18 |
| `app/api/rrhh/avisos-diarios/route.ts` | Quinto paso del cron | 18 |
| `components/rrhh/casos/receptores-casos-view.tsx`, `app/portales/rrhh/catalogos/page.tsx` | Receptores en Catálogos | 21 |
| `supabase/seed-pruebas.sql`, `lib/auth/acceso-pruebas.ts`, `docs/pruebas-local.md` | Usuarios y datos de prueba | 22 |

---

# PR 1 — Datos y servidor (sin pantallas)

Rama `feat/casos-rrhh` (sale de `main`, ya tiene el spec).

### Task 1 (PR 1): La migración, su verificador y el test que la lee

**Files:**
- Create: `supabase/migrations/20261022000000_rrhh_casos.sql`, `supabase/migrations/verificar-20261022-casos.sql`, `lib/rrhh/casos/migracion.test.ts`
- Modify: `lib/rrhh/notificaciones.ts` (`TIPOS_NOTIFICACION`, `hrefDe`), `lib/rrhh/notificaciones.test.ts`, `lib/rrhh/migracion-notificaciones.test.ts`, `lib/empresas/tablas.ts`

**Interfaces:**
- Produces (SQL, lo usan las Tasks 6–10 y 18):
  - `rrhh_casos_crear(p_empresa uuid, p_tipo text, p_descripcion text, p_fecha_hechos date, p_reportado_por uuid, p_codigo_hash text, p_involucrados jsonb) returns uuid` — `p_involucrados` es un arreglo de `{"employee_id": uuid}` o `{"nombre_libre": text}`; inserta caso + involucrados en una transacción, con `aviso_pendiente = true`.
  - `rrhh_casos_mensaje(p_caso uuid, p_tipo text, p_texto text, p_autor uuid) returns uuid` — bloquea el caso (`for update`), rechaza `resuelto`/`archivado`, `n = max(n)+1`, pone `actualizado_dia`; si `p_tipo = 'de_quien_reporta'` marca `aviso_pendiente`.
  - `rrhh_casos_tomar_avisos() returns table (id uuid, empresa_id uuid)` — pone `aviso_pendiente = false` en los marcados y los devuelve (`update … returning`).
  - `rrhh_caso_intento_fallido(p_clave text) returns integer` — borra filas de días anteriores, suma 1 al de hoy (upsert) y devuelve el total.
- Produces (TS): `TIPOS_NOTIFICACION` incluye `'caso_novedad'`; `hrefDe('caso_novedad') === '/portales/rrhh/casos'`; `TABLAS_CON_EMPRESA` incluye `'rrhh_casos'`, `'rrhh_caso_receptores'`, `'rrhh_caso_receptores_cambios'`.

**Las tablas** (todas con `id uuid primary key default gen_random_uuid()` salvo `rrhh_caso_intentos`; `hoy` = `(now() at time zone 'America/Tegucigalpa')::date`; ninguna FK a `employees`, Ruling 2):

| Tabla | Columnas (además de `id`) | Permisos de `service_role` |
|---|---|---|
| `rrhh_casos` | `empresa_id uuid not null → rrhh_empresas`, `tipo`, `estado default 'nuevo'`, `descripcion`, `fecha_hechos date null`, `reportado_por_employee_id uuid null`, `codigo_hash text null`, `creado_dia date default hoy`, `actualizado_dia date default hoy`, `resolucion text null`, `resuelto_dia date null`, `aviso_pendiente boolean default false` | select, insert, update |
| `rrhh_caso_involucrados` | `caso_id → rrhh_casos`, `employee_id uuid null`, `nombre_libre text null` | select, insert |
| `rrhh_caso_designados` | `caso_id`, `employee_id uuid not null`, `designado_por_email`, `designado_dia date default hoy`, `quitado_dia date null`, `quitado_por_email text null` | select, insert, update |
| `rrhh_caso_mensajes` | `caso_id`, `n integer`, `tipo`, `texto`, `autor_employee_id uuid null`, `creado_dia date default hoy` | select, insert |
| `rrhh_caso_documentos` | `caso_id`, `storage_path`, `nombre`, `tipo_mime`, `tamano_bytes integer`, `subido_por`, `autor_employee_id uuid null`, `creado_dia date default hoy` | select, insert |
| `rrhh_caso_accesos` | `caso_id`, `actor_email`, `accion`, `objetivo_employee_id uuid null`, `creado_el timestamptz default now()` | select, insert |
| `rrhh_caso_receptores` | `empresa_id not null → rrhh_empresas`, `employee_id uuid not null`, unique `(empresa_id, employee_id)` | select, insert, delete |
| `rrhh_caso_receptores_cambios` | `empresa_id not null → rrhh_empresas`, `employee_id uuid not null`, `accion`, `por_email`, `creado_el timestamptz default now()` | select, insert |
| `rrhh_caso_intentos` | `clave text primary key`, `dia date not null`, `fallidos integer not null` | select, insert, update, delete |

**Checks** (con nombre, recreados siempre con `drop constraint if exists` + `add`):
- `rrhh_casos_tipo_check`: `tipo in ('queja','conflicto','acoso','otro')`; `rrhh_casos_estado_check`: `estado in ('nuevo','en_atencion','resuelto','archivado')`.
- `rrhh_casos_nombre_o_codigo`: `(reportado_por_employee_id is null) <> (codigo_hash is null)`; `rrhh_casos_codigo_hash_forma`: `codigo_hash ~ '^[0-9a-f]{64}$'`.
- `rrhh_casos_descripcion_acotada`: `char_length(descripcion) between 20 and 5000`; `rrhh_casos_resolucion_al_cerrar`: `estado not in ('resuelto','archivado') or (resolucion is not null and char_length(btrim(resolucion)) > 0 and resuelto_dia is not null)`.
- `rrhh_caso_involucrados_uno`: exactamente uno de `employee_id`/`nombre_libre`; nombre libre de 1 a 120.
- `rrhh_caso_mensajes_tipo_check`: `tipo in ('nota_interna','a_quien_reporta','de_quien_reporta')`; `rrhh_caso_mensajes_autor`: `(tipo = 'de_quien_reporta') = (autor_employee_id is null)`; texto de 1 a 5000.
- `rrhh_caso_documentos_path`: `storage_path ~ '^casos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`; `subido_por in ('quien_reporta','rrhh')`.
- `rrhh_caso_accesos_accion_check`: `accion in ('abrir','no_involucrado','excusarse','designar','quitar_designado','cambiar_estado')`; `actor_email = lower(btrim(actor_email))`.
- `rrhh_caso_receptores_cambios_accion_check`: `accion in ('agregar','quitar')`; `rrhh_caso_intentos_clave_forma`: `clave ~ '^[0-9a-f]{64}$'`.
- `rrhh_notificaciones_tipo_check` recreado con los seis tipos de 20261018 **más** `'caso_novedad'`.

**Índices** (recreados siempre con `drop index if exists`): `rrhh_casos_codigo_hash_unico` (unique `codigo_hash`), `rrhh_caso_mensajes_n_unico` (unique `(caso_id, n)`), `rrhh_caso_designados_vigente_unico` (unique `(caso_id, employee_id) where quitado_dia is null`), `rrhh_caso_documentos_path_unico` (unique `storage_path`).

**Triggers:** `rrhh_casos_reglas` (before update): `id`, `empresa_id`, `tipo`, `descripcion`, `fecha_hechos`, `reportado_por_employee_id`, `codigo_hash` y `creado_dia` no cambian; el estado solo avanza `nuevo→en_atencion→resuelto→archivado` (o se queda). `rrhh_caso_designados_reglas` (before update): solo cambian `quitado_dia`/`quitado_por_email`, una sola vez (de null a valor).

**Encabezado:** idempotente, se corre a mano, orden de despliegue (antes del PR 1), las decisiones de los Rulings 1–4 y los límites del Ruling 20.

- [ ] **Step 1: Escribir los tests que fallan** — `lib/rrhh/casos/migracion.test.ts` (lee el SQL sin comentarios `--`; helpers `tabla(nombre)` y `funcion(nombre)` como en `lib/rrhh/pulse/migracion.test.ts`):

```ts
it('las cinco tablas que tocan al reportante no tienen columnas con hora', () => {
  for (const t of ['rrhh_casos', 'rrhh_caso_involucrados', 'rrhh_caso_designados', 'rrhh_caso_mensajes', 'rrhh_caso_documentos'])
    expect(tabla(t), t).not.toMatch(/\btimestamp(tz)?\b|\bnow\(\)/i)
})
it('ningún id es secuencial: ni serial ni identity ni sequence', () => {
  expect(codigo).not.toMatch(/\b(big)?serial\b|generated\s+(always|by default)\s+as\s+identity|create\s+sequence/i)
})
it('ninguna tabla del caso referencia a employees', () => {
  expect(codigo).not.toMatch(/references\s+(public\.)?employees\b/i)
})
it('un caso es con nombre o con código, nunca los dos ni ninguno', () => {
  expect(codigo).toMatch(/rrhh_casos_nombre_o_codigo\s+check\s*\(\s*\(reportado_por_employee_id is null\)\s*<>\s*\(codigo_hash is null\)\s*\)/i)
})
it('service_role no tiene delete en las tablas del caso', () => {
  for (const [, privs, t] of codigo.matchAll(/grant ([^;]*) on (rrhh_caso\w*) to service_role/gi))
    if (!['rrhh_caso_receptores', 'rrhh_caso_intentos'].includes(t!)) expect(privs, t).not.toMatch(/delete/i)
})
it('ni anon ni authenticated reciben nada y las nueve tablas tienen RLS', () => { /* patrón de migracion-notificaciones.test.ts */ })
it('las cuatro funciones y los dos triggers son security invoker con search_path fijo', () => { /* seis cabeceras */ })
it('el mensaje se numera por caso con el caso bloqueado', () => {
  expect(funcion('rrhh_casos_mensaje')).toMatch(/for update/i)
  expect(funcion('rrhh_casos_mensaje')).toMatch(/max\(n\)/i)
})
it('el verificador cubre los catorce chequeos', () => { /* select 1..14 y no select 15 */ })
```

En `lib/rrhh/migracion-notificaciones.test.ts`, el test `los tipos del CHECK son los de TIPOS_NOTIFICACION` pasa a leer el CHECK de la **última** migración que lo define (`20261022000000_rrhh_casos.sql`), y se agrega `it('la migración de casos recrea el CHECK con caso_novedad')`. En `lib/rrhh/notificaciones.test.ts`: `expect(hrefDe('caso_novedad')).toBe('/portales/rrhh/casos')`.

- [ ] **Step 2: Correr y ver fallar** — `npx vitest run lib/rrhh/casos/migracion.test.ts lib/rrhh/migracion-notificaciones.test.ts lib/rrhh/notificaciones.test.ts` → FAIL (no existe el archivo / falta el tipo).

- [ ] **Step 3: Escribir la migración** con las tablas, checks, índices, triggers y funciones de arriba. Cada tabla: `enable row level security`, `revoke all … from anon, authenticated`, el `grant` de la columna "Permisos" y `revoke truncate, trigger, references … from service_role`. Funciones: `revoke all … from public, anon, authenticated` y `grant execute … to service_role`. En `rrhh_casos_crear`, la regla "nombre o código" la impone el CHECK (no se duplica); un `p_involucrados` que no es arreglo, o un elemento sin exactamente una de las dos claves, lanza.

- [ ] **Step 4: Escribir el verificador**, molde de `verificar-20261018-notificaciones.sql` (una fila por chequeo, `OK`/`FALLA`; permisos con `has_*_privilege`; definiciones con `pg_get_constraintdef`/`pg_get_indexdef` normalizadas). Los catorce:
  1. las nueve tablas existen; 2. RLS activada y cero políticas en las nueve; 3. anon y authenticated sin ningún privilegio de tabla ni de columna en las nueve; 4. `service_role` tiene **exactamente** la matriz de la tabla de arriba (lo que no figura, en false, incluidos truncate/trigger/references); 5. cada check dice exactamente su definición; 6. **ninguna columna `timestamp`/`timestamptz` en las cinco tablas del reportante** (`information_schema.columns`) y ninguna columna con default `nextval` ni identity en las nueve; 7. los cuatro índices únicos, con su `WHERE` exacto o sin él, válidos; 8. ninguna FK de las nueve apunta a `employees`, y las hijas apuntan a `rrhh_casos` sin cascada (`confdeltype <> 'c'`); 9. los dos triggers (función por firma, `tgtype = 19`, activos, sin WHEN ni columnas); 10. exactamente seis funciones `rrhh_caso_%`/`rrhh_casos_%` en `public`, con `search_path=public` y ninguna `security definer`; 11. fragmentos de cada cuerpo (las columnas inmutables del trigger, `for update`, `max(n)`, `returning`, el borrado de días anteriores) y su md5 normalizado (se calcula en la Task 2); 12. `execute` de las cuatro funciones: service_role sí, anon/authenticated/PUBLIC no; 13. el CHECK de `rrhh_notificaciones` con los siete tipos; 14. `empresa_id` de `rrhh_casos` y de las dos de receptores `NOT NULL` con FK a `rrhh_empresas`.

- [ ] **Step 5: TS** — `TIPOS_NOTIFICACION` suma `'caso_novedad'` y `hrefDe` su `case`; **no** se agrega a `AvisoNotificacion` (así `notificar()` no puede usarse para casos). `TABLAS_CON_EMPRESA` suma las tres tablas con el comentario "Casos (C3): entran el día en que se crean; las hijas se piden por ids de casos ya leídos con ámbito".

- [ ] **Step 6: Correr y ver pasar** — los tres archivos del Step 2 y `npx vitest run lib/empresas/tablas.test.ts` → PASS.

- [ ] **Step 7: Commit** — `feat(rrhh): migración de casos confidenciales y su verificador`.

### Task 2 (PR 1): Probar la migración en Docker Postgres

No se commitea nada salvo los md5 del verificador; los scripts van a `C:\Users\IT\casos-docker\` y los resultados, al cuerpo del PR 1.

**Files:**
- Create (fuera del repo): `C:\Users\IT\casos-docker\fixture.sql`, `C:\Users\IT\casos-docker\escenarios.sql`
- Modify: `supabase/migrations/verificar-20261022-casos.sql` (los seis md5 del chequeo 11)

**Interfaces:**
- Consumes: la migración y el verificador de la Task 1; `supabase/migrations/20261018000000_rrhh_notificaciones.sql` tal cual.

- [ ] **Step 1: Levantar Postgres** — `docker info` (si falla: `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"` y esperar; mientras tanto no correr vitest); `docker run -d --name pg-casos -e POSTGRES_PASSWORD=probando -p 55436:5432 postgres:15`.
- [ ] **Step 2: Fixture** (con Write): roles `service_role`/`anon`/`authenticated`; `rrhh_empresas` (2 filas); `employees` mínima (6 activos en una empresa, 2 en la otra); la migración 20261018 entera.
- [ ] **Step 3: Escenarios** (cada uno imprime aceptado/rechazado y el mensaje): crear con nombre y anónimo por `rrhh_casos_crear` (`creado_dia` = día de Honduras, `aviso_pendiente = true`); con los dos o con ninguno → rechazo; hash mal formado → rechazo; `p_involucrados` malo → rechazo y **ningún** caso suelto; mensajes 1, 2, 3 con `n` correlativo y en otro caso vuelve a 1; mensaje en `resuelto` → rechazo; `de_quien_reporta` con autor → rechazo; cambiar `descripcion` o `codigo_hash` → rechazo; `resuelto` sin resolución → rechazo; `archivado → nuevo` → rechazo; `delete from rrhh_casos` como `service_role` → permiso denegado; quitar un designado dos veces → la segunda rechazada; dos designaciones vigentes iguales → rechazo, y otra después de quitar la primera → aceptada; path con nombre (`casos/<uuid>-foto.jpg`) → rechazo; `rrhh_casos_tomar_avisos()` devuelve los marcados una vez y la segunda llamada nada; `rrhh_caso_intento_fallido` cuenta 1, 2, 3 y borra la fila de ayer; notificación `caso_novedad` aceptada y `caso_otro` rechazada.
- [ ] **Step 4: Tres corridas** seguidas (idempotencia) y el verificador: 14 `OK` salvo el 11. Calcular los seis md5 con la misma expresión del chequeo 11, pegarlos y volver a correr: 14 `OK`. **Debilitar** a mano (vaciar `rrhh_casos_reglas`; `grant delete on rrhh_casos to service_role`; `alter table rrhh_caso_mensajes add column creado_el timestamptz`) → el chequeo correspondiente dice `FALLA` en cada caso.
- [ ] **Step 5:** `docker rm -f pg-casos`; guardar escenarios y resultados para el PR; commit: `test(rrhh): md5 de las funciones de casos, probados en Docker`.

### Task 3 (PR 1): `tipos.ts` y `codigo.ts`

**Files:**
- Create: `lib/rrhh/casos/tipos.ts`, `lib/rrhh/casos/codigo.ts`, `lib/rrhh/casos/tipos.test.ts`, `lib/rrhh/casos/codigo.test.ts`

**Interfaces:**
- Produces:
  - `TIPOS_CASO = ['queja','conflicto','acoso','otro'] as const`, `type TipoCaso`, `TIPO_CASO_META: Record<TipoCaso, { label: string }>` (`'Queja'`, `'Conflicto entre personas'`, `'Acoso'`, `'Otro'`).
  - `ESTADOS_CASO`, `type EstadoCaso`, `ESTADO_CASO_META: Record<EstadoCaso, { label: string }>` (`'Recibido'`, `'En atención'`, `'Resuelto'`, `'Archivado'`); `siguienteEstado(e: EstadoCaso): EstadoCaso | null`.
  - `TIPOS_MENSAJE`, `type TipoMensaje`; `ACCIONES_RASTRO`, `type AccionRastro` (los valores de los CHECK).
  - `UMBRAL_ANONIMO = 5`, `MAX_ADJUNTOS = 3`, `RUTA_CASOS = '/portales/rrhh/casos'`.
  - `semanaDe(dia: string): string` — el lunes (`YYYY-MM-DD`) de la semana ISO del día.
  - `ALFABETO_CODIGO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'`, `generarCodigo(): string`, `normalizarCodigo(crudo: string): string | null`, `hashCodigo(normalizado: string): string`.

- [ ] **Step 1: Tests que fallan**

```ts
// tipos.test.ts
it('los tipos y acciones son los de los CHECK de la migración', () => {
  const sql = readFileSync('supabase/migrations/20261022000000_rrhh_casos.sql', 'utf8')
  for (const v of [...TIPOS_CASO, ...ESTADOS_CASO, ...TIPOS_MENSAJE, ...ACCIONES_RASTRO]) expect(sql).toContain(`'${v}'`)
})
it('el estado solo avanza', () => {
  expect(siguienteEstado('nuevo')).toBe('en_atencion'); expect(siguienteEstado('archivado')).toBeNull()
})
it('semanaDe da el lunes, también cruzando de año', () => {
  expect(semanaDe('2026-10-21')).toBe('2026-10-19'); expect(semanaDe('2026-10-19')).toBe('2026-10-19')
  expect(semanaDe('2026-10-25')).toBe('2026-10-19'); expect(semanaDe('2027-01-01')).toBe('2026-12-28')
})
// codigo.test.ts
it('el código son cuatro grupos de cinco del alfabeto Crockford', () => {
  expect(generarCodigo()).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/)
})
it('mil códigos, mil distintos', () => {
  expect(new Set(Array.from({ length: 1000 }, generarCodigo)).size).toBe(1000)
})
it('normalizar perdona espacios, guiones, minúsculas y O/I/L', () => {
  const c = generarCodigo()
  expect(normalizarCodigo(` ${c.toLowerCase().replaceAll('-', ' ')} `)).toBe(c.replaceAll('-', ''))
  expect(normalizarCodigo('OIL00-00000-00000-00000')).toBe('01100000000000000000')
})
it('rechaza lo que no son 20 símbolos válidos', () => {
  for (const malo of ['', 'ABC', 'U'.repeat(20), 'A'.repeat(21)]) expect(normalizarCodigo(malo)).toBeNull()
})
it('el hash es sha256 hex, estable, y no contiene el código', () => {
  const n = normalizarCodigo(generarCodigo())!
  expect(hashCodigo(n)).toMatch(/^[0-9a-f]{64}$/); expect(hashCodigo(n)).toBe(hashCodigo(n))
  expect(hashCodigo(n)).not.toContain(n.toLowerCase())
})
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/tipos.test.ts lib/rrhh/casos/codigo.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** `generarCodigo`: `randomBytes(20)` de `node:crypto`, cada byte `& 31` como índice (256 es múltiplo de 32: sin sesgo). `normalizarCodigo`: mayúsculas, quitar `[\s-]`, `O→0`, `I→1`, `L→1`, exigir 20 símbolos del alfabeto. `hashCodigo`: `createHash('sha256')` del normalizado. `semanaDe` con `Date.UTC`, nunca la zona del proceso.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): tipos de caso y código de seguimiento`.

### Task 4 (PR 1): `visibilidad.ts` — quién ve qué, conflicto y hueco

La única fuente de la regla del spec §4. Pura: recibe los hechos ya leídos.

**Files:**
- Create: `lib/rrhh/casos/visibilidad.ts`, `lib/rrhh/casos/visibilidad.test.ts`

**Interfaces:**
- Consumes: `AristaMando` de `lib/rrhh/types.ts`; `EstadoCaso`, `UMBRAL_ANONIMO` (Task 3).
- Produces:

```ts
export interface HechosCaso {
  id: string; empresaId: string; estado: EstadoCaso
  reportadoPor: string | null          // employee_id si fue con nombre
  involucrados: readonly string[]      // employee_id de la lista (el nombre libre no se cruza)
  designados: readonly string[]        // vigentes: sin quitado_dia
  excusados: readonly string[]         // correos con acción 'excusarse'
}
export interface QuienMira { email: string; employeeId: string | null; adminRrhhExplicito: boolean; empresas: readonly string[] }
export type Relacion = 'reportante' | 'designado' | 'receptor' | 'gestor' | 'respaldo' | 'ninguna'
export type Capacidad = 'ver_fila' | 'abrir_recepcion' | 'leer_completo' | 'designar' | 'escribir' | 'cambiar_estado' | 'ver_como_reportante'
export interface Persona { employeeId: string; email: string }          // receptores y candidatos, ya filtrados a ficha activa
export interface CandidatoDesignable extends Persona { nombre: string }
export function jefaturasDe(aristas: readonly AristaMando[], employeeId: string): string[]
export function enConflicto(p: { employeeId: string | null; email: string }, h: HechosCaso, aristas: readonly AristaMando[]): boolean
export function designadosValidos(h: HechosCaso, aristas: readonly AristaMando[]): string[]
export function receptoresValidos(h: HechosCaso, receptores: readonly Persona[], aristas: readonly AristaMando[]): Persona[]
export function hayHueco(h: HechosCaso, receptores: readonly Persona[], aristas: readonly AristaMando[]): boolean
export function relacionCon(q: QuienMira, h: HechosCaso, receptores: readonly Persona[], aristas: readonly AristaMando[]): Relacion
export function puede(r: Relacion, c: Capacidad): boolean
export function designables(h: HechosCaso, candidatos: readonly CandidatoDesignable[], aristas: readonly AristaMando[]): CandidatoDesignable[]
export function puedeSerAnonimo(activosEnEmpresa: number): boolean
```

**Las reglas** (en este orden en `relacionCon`): (1) `q.employeeId === h.reportadoPor` → `reportante`; (2) empresa fuera de `q.empresas` → `ninguna`; (3) `enConflicto` → `ninguna`; (4) designado válido → `designado`; (5) `archivado` → `ninguna`; (6) receptor válido → `receptor` si no hay designados válidos, si no `gestor`; (7) `adminRrhhExplicito` y `hayHueco` → `respaldo`; (8) `ninguna`. `enConflicto` = es involucrado, es quien reportó con nombre, su correo está en `excusados`, o está en `jefaturasDe` de algún involucrado. `hayHueco` = cero designados válidos **y** cero receptores válidos. `puede`: designado → `ver_fila`, `leer_completo`, `escribir`, `cambiar_estado`; receptor → `ver_fila`, `abrir_recepcion`, `designar`; gestor y respaldo → `ver_fila`, `designar`; reportante → `ver_como_reportante`; ninguna → nada.

- [ ] **Step 1: Tests que fallan** (fixtures tipados: empresa `E1`, organigrama `jefa → jefe → ana`, `beto` suelto, receptoras `rita` y `rosa`):

```ts
it('jefaturasDe sube toda la cadena y termina con un ciclo', () => {
  expect(jefaturasDe(aristas, ANA).sort()).toEqual([JEFE, JEFA].sort())
  expect(jefaturasDe([{ id: 'a', jefe_id: 'b' }, { id: 'b', jefe_id: 'a' }], 'a')).toEqual(['b'])
})
it.each(['admin_rrhh sin designación', 'analista', 'auditor', 'jefatura', 'super admin'])('%s sin relación: ninguna', () => {
  expect(relacionCon({ email: 'x@mpl.hn', employeeId: BETO, adminRrhhExplicito: false, empresas: ['E1'] }, caso(), [RITA], aristas)).toBe('ninguna')
})
it('un admin_rrhh explícito sin hueco no es respaldo', () => {
  expect(relacionCon(adminExplicito, caso(), [RITA], aristas)).toBe('ninguna')
})
it('el receptor ve el caso por designar y, ya designado, solo la fila de gestión', () => {
  expect(relacionCon(rita, caso(), [RITA], aristas)).toBe('receptor')
  expect(relacionCon(rita, caso({ designados: [BETO] }), [RITA], aristas)).toBe('gestor')
  expect(puede('gestor', 'abrir_recepcion')).toBe(false); expect(puede('gestor', 'leer_completo')).toBe(false)
})
it('un involucrado o su jefatura nunca es receptor ni designado de ese caso', () => {
  const h = caso({ involucrados: [ANA], designados: [JEFA] })
  expect(relacionCon(jefa, h, [JEFA, RITA], aristas)).toBe('ninguna')
  expect(designadosValidos(h, aristas)).toEqual([])
  expect(receptoresValidos(h, [JEFA, RITA], aristas)).toEqual([RITA])
})
it('quien se excusó no vuelve a ver el caso', () => {
  expect(relacionCon(rita, caso({ excusados: [RITA.email] }), [RITA], aristas)).toBe('ninguna')
})
it('quien reportó con nombre solo lo ve como reportante, aunque sea receptor', () => {
  expect(relacionCon(rita, caso({ reportadoPor: RITA.employeeId }), [RITA], aristas)).toBe('reportante')
})
it('hay hueco sin receptores, con todos en conflicto o con los designados en conflicto', () => {
  expect(hayHueco(caso(), [], aristas)).toBe(true)
  expect(hayHueco(caso({ involucrados: [RITA.employeeId] }), [RITA], aristas)).toBe(true)
  expect(hayHueco(caso({ designados: [JEFE], involucrados: [ANA] }), [], aristas)).toBe(true)
  expect(hayHueco(caso({ designados: [BETO] }), [], aristas)).toBe(false)
})
it('en un hueco el admin_rrhh explícito es respaldo: ve la fila y designa, no lee', () => {
  expect(relacionCon(adminExplicito, caso(), [], aristas)).toBe('respaldo')
  expect(puede('respaldo', 'designar')).toBe(true); expect(puede('respaldo', 'leer_completo')).toBe(false)
  expect(puede('respaldo', 'abrir_recepcion')).toBe(false)
})
it('el respaldo involucrado o de otra empresa no es respaldo', () => { /* employeeId = ANA; empresas ['E2'] */ })
it('un caso archivado solo lo siguen viendo sus designados', () => {
  expect(relacionCon(rita, caso({ estado: 'archivado' }), [RITA], aristas)).toBe('ninguna')
  expect(relacionCon(beto, caso({ estado: 'archivado', designados: [BETO] }), [RITA], aristas)).toBe('designado')
})
it('designables deja fuera involucrados, su jefatura, al reportante y a los excusados', () => { /* … */ })
it('anónimo desde 5 activos', () => { expect(puedeSerAnonimo(4)).toBe(false); expect(puedeSerAnonimo(5)).toBe(true) })
it('propiedad: nadie en conflicto obtiene una relación de atención', () => {
  // para cada combinación de 6 personas × {involucrado, jefatura, excusado} × relaciones posibles
  // relacionCon(...) ∉ ['designado','receptor','gestor','respaldo']
})
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/visibilidad.test.ts` → FAIL.
- [ ] **Step 3: Implementar** las funciones con las reglas de arriba. `jefaturasDe` camina `jefe_id` hacia arriba con un `Set` de visitados (mismo cuidado de ciclos que `cadenaDeMando` en `lib/rrhh/alcance.ts`).
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): regla de visibilidad de casos por designación`.

### Task 5 (PR 1): `esquemas.ts`

**Files:**
- Create: `lib/rrhh/casos/esquemas.ts`, `lib/rrhh/casos/esquemas.test.ts`

**Interfaces:**
- Consumes: `TIPOS_CASO`, `MAX_ADJUNTOS` (Task 3); `MAX_BYTES`, `TIPOS_PERMITIDOS` de `lib/rrhh/documentos.ts`.
- Produces: `reporteSchemaPara(hoy: string)` (la fecha de los hechos no puede ser posterior a `hoy`; el módulo no lee el reloj) → `type EntradaReporte = { tipo: TipoCaso; descripcion: string; fechaHechos: string | null; involucrados: ({ employeeId: string } | { nombreLibre: string })[]; anonimo: boolean; adjuntos: Adjunto[] }`; `adjuntoSchema` → `type Adjunto = { path: string; nombre: string; tipoMime: string; bytes: number }`; `archivoSchema` (`{ nombre, tipoMime, bytes }` para pedir la URL); `mensajeSchema` (`texto`, 1–5000 tras `trim`); `resolucionSchema` (`{ resolucion: string; mensaje: string | null }`).

- [ ] **Step 1: Tests que fallan**

```ts
it('la descripción va de 20 a 5000 caracteres, recortada', () => { /* 19 → error 'Cuenta un poco más qué pasó (al menos 20 caracteres)' */ })
it('la fecha de los hechos es opcional, YYYY-MM-DD válida y no posterior a hoy', () => {
  const s = reporteSchemaPara('2026-10-21')
  expect(s.safeParse({ ...base, fechaHechos: null }).success).toBe(true)
  expect(s.safeParse({ ...base, fechaHechos: '2026-02-30' }).success).toBe(false)
  expect(s.safeParse({ ...base, fechaHechos: '2026-10-22' }).success).toBe(false)
})
it('hasta 10 involucrados; nombre libre de 1 a 120; employeeId uuid', () => { /* … */ })
it('hasta MAX_ADJUNTOS adjuntos, cada uno con path casos/<uuid> y tipo permitido', () => {
  expect(adjuntoSchema.safeParse({ ...adj, path: 'e0000000-0000-4000-8000-000000000001/x.pdf' }).success).toBe(false)
  expect(adjuntoSchema.safeParse({ ...adj, bytes: MAX_BYTES + 1 }).success).toBe(false)
})
it('anonimo es booleano obligatorio: no se asume ninguno de los dos', () => {
  expect(reporteSchemaPara('2026-10-21').safeParse({ ...base, anonimo: undefined }).success).toBe(false)
})
it('ningún esquema usa default ni partial', () => {
  const s = readFileSync('lib/rrhh/casos/esquemas.ts', 'utf8'); expect(s).not.toMatch(/\.default\(|\.partial\(/)
})
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/esquemas.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** La acción pasa `fechaEnHonduras()` como `hoy`. Mensajes en español en cada regla (los de zod en inglés los tapa `primerError`).
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): validación del reporte y los mensajes de casos`.

### Task 6 (PR 1): `registro.ts`, `guard-casos.ts` y las lecturas de `casos-server.ts`

**Files:**
- Create: `lib/rrhh/casos/registro.ts`, `lib/rrhh/casos/guard-casos.ts`, `lib/rrhh/casos/casos-server.ts`, `lib/rrhh/casos/casos-server.test.ts`, `lib/rrhh/casos/registro.test.ts`

**Interfaces:**
- Consumes: `requireRrhhPerms`, `miColaboradorId`, `getAristasMando`, `ErrorRrhh` (`lib/rrhh/guard.ts`); `getPortalUserByEmail` (`lib/portal-admin/queries.ts`); `clienteConAmbito`; `ambitoVarias`, `alcanzaAEmpresa` (`lib/empresas/ambito.ts`); `falloDelGuard`, `esUuid`, `type Fallo` (`lib/rrhh/tramites/guard-tramites.ts`); Task 4.
- Produces:

```ts
// registro.ts — el ÚNICO console del módulo. Nunca recibe el error ni datos.
export type EtapaCaso = 'reportar' | 'adjuntar' | 'seguimiento' | 'responder' | 'atender' | 'designar' | 'documento' | 'avisar' | 'receptores' | 'corrida'
export function registrarFallo(etapa: EtapaCaso): void          // console.error(`[casos] falló: ${etapa}`)
// guard-casos.ts (server-only)
export interface ContextoCasos { email: string; employeeId: string | null; ambito: Ambito; empresas: string[]; adminRrhhExplicito: boolean }
export async function requireCasos(): Promise<ContextoCasos>     // lanza ErrorRrhh como requireRrhhPerms
export const CASO_NO_EXISTE: Fallo                               // { ok: false, error: 'Ese caso no existe' }
export function falloCasos(e: unknown): Fallo                    // falloDelGuard(e, 'No tienes acceso a Recursos Humanos')
export function quienMira(ctx: ContextoCasos): QuienMira
// casos-server.ts (server-only)
export interface FilaCaso { id: string; empresaId: string; tipo: TipoCaso; estado: EstadoCaso; creadoDia: string; conNombre: boolean; hechos: HechosCaso }
export async function leerCasos(ambito: Ambito, ids?: readonly string[]): Promise<FilaCaso[]>
export async function getReceptoresPorEmpresa(ambito: Ambito): Promise<Map<string, Persona[]>>
export async function getEntorno(ctx: ContextoCasos, ids?: readonly string[]): Promise<{ casos: FilaCaso[]; receptores: Map<string, Persona[]>; aristas: AristaMando[] }>
export async function relacionConCaso(ctx: ContextoCasos, casoId: string): Promise<{ caso: FilaCaso; relacion: Relacion } | null>   // null = no existe para ti
export async function registrarAcceso(casoId: string, actorEmail: string, accion: AccionRastro, objetivo?: string): Promise<string | null>
```

`requireCasos`: llama a `requireRrhhPerms()` (sesión, acceso, `active`), `ambito = ambitoVarias(ctx.empresas.map(e => e.id))` (Ruling 12), `employeeId = miColaboradorId(email)` (null si no está en el padrón) y `adminRrhhExplicito` = la fila de `getPortalUserByEmail(email).access` con `portal_id === 'rrhh' && role === 'admin_rrhh'` (Ruling 6: el `is_super_admin` no cuenta). `leerCasos` lee `rrhh_casos` con `clienteConAmbito` **sin** `descripcion` ni `resolucion` ni `codigo_hash`, y las hijas (`rrhh_caso_involucrados`, `rrhh_caso_designados` vigentes, `rrhh_caso_accesos` con acción `excusarse`) por trozos de 80 ids; ordena por `creado_dia desc, id`. `getReceptoresPorEmpresa`: `rrhh_caso_receptores` con ámbito, cruzado con `employees` activos de esa empresa y con usuarios del portal activos con acceso a RRHH (Ruling 5). Una lectura que falla **lanza** (vacío ≠ falló).

- [ ] **Step 1: Tests que fallan** (doble `lib/rrhh/tramites/doble-supabase.ts`, `@/auth` y `lib/portal-admin/queries` mockeados con `vi.hoisted`):

```ts
it('registrarFallo imprime solo la etapa', () => {
  const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
  registrarFallo('reportar'); expect(spy).toHaveBeenCalledWith('[casos] falló: reportar'); expect(spy.mock.calls[0]).toHaveLength(1)
})
it('registrarFallo no acepta un segundo argumento (tipos)', () => {
  // @ts-expect-error — solo la etapa
  registrarFallo('reportar', new Error('x'))
})
it('requireCasos: el super admin sin fila de acceso no es admin explícito', async () => { /* is_super_admin, access: [] → adminRrhhExplicito false */ })
it('requireCasos: el ámbito son todas las empresas elegibles, no la franja', async () => { /* ctx.empresas [E1,E2], franja E1 → ambito varias [E1,E2] */ })
it('leerCasos no pide descripción, resolución ni código', async () => {
  await leerCasos(ambito); const cols = doble.de('rrhh_casos', 'select')[0]!.columnas
  for (const c of ['descripcion', 'resolucion', 'codigo_hash']) expect(cols).not.toContain(c)
})
it('leerCasos lee con ámbito y pide las hijas por ids de casos ya leídos', async () => { /* filtros in:empresa_id y in:caso_id */ })
it('un receptor sin ficha activa o sin usuario activo no cuenta', async () => { /* … */ })
it('relacionConCaso de un caso de otra empresa es null, igual que uno inexistente', async () => { /* … */ })
it('una lectura que falla lanza', async () => { /* doble.lecturas error → rejects */ })
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/registro.test.ts lib/rrhh/casos/casos-server.test.ts` → FAIL.
- [ ] **Step 3: Implementar** con las interfaces de arriba.
- [ ] **Step 4: Correr** → PASS; `npx vitest run lib/empresas/tablas.test.ts` → PASS (ningún `.from('rrhh_casos')` directo).
- [ ] **Step 5: Commit** — `feat(rrhh): guard propio de casos y lecturas por designación`.

### Task 7 (PR 1): Reportar y seguir el caso — `casos-actions.ts`, `intentos.ts` y la prueba de anonimato

**Files:**
- Create: `lib/rrhh/casos/casos-actions.ts`, `lib/rrhh/casos/intentos.ts`, `lib/rrhh/casos/casos-actions.test.ts`, `lib/rrhh/casos/intentos.test.ts`, `lib/rrhh/casos/anonimato.test.ts`
- Modify: `lib/rrhh/casos/casos-server.ts` (lecturas de quien reporta)

**Interfaces:**
- Consumes: Tasks 3–6; `rrhh_casos_crear`, `rrhh_casos_mensaje`, `rrhh_caso_intento_fallido` (Task 1); `primerError`, `esUuid` (`guard-tramites.ts`); `normalizarEmail` (`lib/rrhh/alcance.ts`).
- Produces:

```ts
// intentos.ts (puro)
export const MAX_FALLIDOS_POR_DIA = 10
export function claveDeIntentos(email: string, dia: string, secreto: string): string   // HMAC-SHA256(secreto, `${normalizarEmail(email)}|${dia}`) hex
// casos-server.ts
export interface MensajeParaReportante { n: number; de: 'rrhh' | 'tu'; texto: string; dia: string }
export interface CasoParaReportante { tipo: TipoCaso; estado: EstadoCaso; creadoDia: string; mensajes: MensajeParaReportante[]; puedeResponder: boolean }
export interface MiCasoEnLista { id: string; tipo: TipoCaso; estado: EstadoCaso; creadoDia: string; actualizadoDia: string }
export async function getMisCasos(ctx: ContextoCasos): Promise<MiCasoEnLista[]>
export async function getMiCaso(ctx: ContextoCasos, id: string): Promise<CasoParaReportante | null>
// casos-actions.ts ('use server')
export async function opcionesDeReporte(): Promise<{ ok: true; anonimoPermitido: boolean; personas: { id: string; nombre: string }[] } | Fallo>
export async function reportarCaso(entrada: unknown): Promise<
  | { ok: true; modo: 'con_nombre'; id: string; avisoAdjuntos?: string }
  | { ok: true; modo: 'anonimo'; codigo: string; avisoAdjuntos?: string } | Fallo>
export async function responderMiCaso(casoId: string, texto: string): Promise<{ ok: true } | Fallo>
export async function consultarPorCodigo(codigo: string): Promise<{ ok: true; caso: CasoParaReportante } | Fallo>
export async function responderPorCodigo(codigo: string, texto: string): Promise<{ ok: true } | Fallo>
```

**Reglas:** sin ficha (`ctx.employeeId === null`) → `'Para reportar necesitas una ficha en el padrón de Recursos Humanos'`. La empresa es la de la ficha, leída con `ctx.ambito`. Anónimo con menos de `UMBRAL_ANONIMO` activos en esa empresa (`employees` con `{ count: 'exact', head: true }` y `status = 'active'`) → `'En tu empresa todavía no se puede reportar de forma anónima: hace falta un mínimo de 5 personas'`. Cada involucrado por id tiene que ser una ficha de esa misma empresa; nadie se pone a sí mismo. El anónimo: `generarCodigo()`, `p_codigo_hash = hashCodigo(normalizarCodigo(codigo)!)`, `p_reportado_por = null`, y el código **solo** vuelve en la respuesta. Mensajes de RRHH al reportante salen como `de: 'rrhh'` (sin autor); las notas internas nunca. `puedeResponder` solo en `nuevo` y `en_atencion` (Ruling 15). Consulta por código: sin `AUTH_SECRET` → `'No se pudo comprobar el código, inténtalo más tarde'`; con `MAX_FALLIDOS_POR_DIA` ya alcanzados → `'Probaste demasiados códigos hoy. Vuelve a intentarlo mañana.'`; código mal formado o sin caso → `rrhh_caso_intento_fallido(clave)` y `'Ese código no corresponde a ningún caso'` (el mismo texto para los dos). Toda excepción inesperada → `registrarFallo(etapa)` y un mensaje genérico, nunca el `error.message`.

- [ ] **Step 1: Tests que fallan** — `intentos.test.ts`:

```ts
it('la clave es HMAC hex, cambia con el día y el secreto, y no contiene el correo', () => {
  const k = claveDeIntentos('Ana@MPL.hn ', '2026-10-21', 's')
  expect(k).toMatch(/^[0-9a-f]{64}$/); expect(k).toBe(claveDeIntentos('ana@mpl.hn', '2026-10-21', 's'))
  expect(k).not.toBe(claveDeIntentos('ana@mpl.hn', '2026-10-22', 's')); expect(k).not.toContain('ana')
})
```

`casos-actions.test.ts` (doble con Storage, `@/auth`, `next/server` `after` y `next/cache` mockeados):

```ts
it('con nombre: crea por rrhh_casos_crear con la persona y sin código', async () => {
  const r = await reportarCaso(entradaConNombre)
  expect(r).toEqual({ ok: true, modo: 'con_nombre', id: expect.any(String) })
  expect(doble.rpcs[0]).toMatchObject({ nombre: 'rrhh_casos_crear', params: { p_reportado_por: YO, p_codigo_hash: null, p_empresa: E1 } })
})
it('anónimo: el código vuelve una sola vez y solo su hash va a la base', async () => {
  const r = await reportarCaso(entradaAnonima); if (!r.ok || r.modo !== 'anonimo') throw new Error()
  const p = doble.rpcs[0]!.params
  expect(p.p_reportado_por).toBeNull(); expect(p.p_codigo_hash).toBe(hashCodigo(normalizarCodigo(r.codigo)!))
  expect(JSON.stringify(doble.rpcs)).not.toContain(r.codigo.replaceAll('-', ''))
})
it('anónimo con 4 activos se rechaza y no escribe nada', async () => { /* count 4 → error del umbral; doble.rpcs vacío */ })
it('sin ficha no reporta', async () => { /* … */ })
it('un involucrado de otra empresa o yo mismo se rechaza', async () => { /* … */ })
it('la empresa del caso es la de la ficha aunque la franja muestre otra', async () => { /* … */ })
it('getMiCaso de un caso ajeno o anónimo es null; el propio no trae notas internas ni autores', async () => { /* … */ })
it('responderMiCaso en un caso resuelto se rechaza; en uno ajeno da CASO_NO_EXISTE', async () => { /* … */ })
it('consultar con un código equivocado cuenta un fallido; el acierto no deja rastro', async () => {
  await consultarPorCodigo('XXXXX-XXXXX-XXXXX-XXXXX')
  expect(doble.rpcs.map(r => r.nombre)).toEqual(['rrhh_caso_intento_fallido'])
  doble.reiniciar(); /* caso con hash del código bueno */ await consultarPorCodigo(bueno)
  expect(doble.rpcs).toEqual([]); expect(doble.escriturasHechas()).toEqual([])
})
it('código mal formado y código sin caso dan el mismo mensaje', async () => { /* … */ })
it('con 10 fallidos hoy ya no se consulta la base de casos', async () => { /* doble.de('rrhh_casos') vacío */ })
it('sin AUTH_SECRET falla cerrado', async () => { /* … */ })
it('responderPorCodigo escribe de_quien_reporta sin autor', async () => {
  expect(doble.rpcs.at(-1)).toMatchObject({ nombre: 'rrhh_casos_mensaje', params: { p_tipo: 'de_quien_reporta', p_autor: null } })
})
it('casos-actions.ts solo exporta funciones async', () => { /* lee el fuente: cada export es `export async function` o `export type` */ })
```

`anonimato.test.ts` — **Review Focus 1**: reporta anónimo (con un adjunto, ver Task 8), consulta con un código malo, consulta con el bueno y responde; espía `console.*`; luego:

```ts
it('anonimato: ninguna escritura, rpc, subida ni log lleva al reportante', () => {
  const rastro = JSON.stringify({ e: doble.escriturasHechas(), r: doble.rpcs, s: almacen, l: logs })
  for (const dato of [YO, 'colab2@prueba.local', 'Colaborador Dos', 'Prueba']) expect(rastro).not.toContain(dato)
})
it('ninguna fila que escribe la app lleva una hora', () => {
  for (const a of doble.escriturasHechas()) for (const k of Object.keys(a.payload as object)) expect(k).not.toMatch(/_(el|at)$/)
})
it('reportar anónimo no escribe rrhh_notificaciones: el aviso espera la corrida diaria', () => {
  expect(doble.de('rrhh_notificaciones', 'insert')).toEqual([])
})
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/intentos.test.ts lib/rrhh/casos/casos-actions.test.ts lib/rrhh/casos/anonimato.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `intentos.ts`, las lecturas de `casos-server.ts` y las cinco acciones con las reglas de arriba. Los mensajes del reportante van por `rrhh_casos_mensaje` (la base marca `aviso_pendiente`). `revalidatePath(RUTA_CASOS)` solo en las de con nombre.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): reportar un caso con nombre o anónimo y seguirlo con el código`.

### Task 8 (PR 1): Adjuntos del reporte

**Files:**
- Modify: `lib/rrhh/casos/casos-actions.ts`, `lib/rrhh/casos/casos-actions.test.ts`, `lib/rrhh/tramites/doble-supabase.ts` (+ su test)
- Create: `lib/rrhh/casos/adjuntos-server.ts`

**Interfaces:**
- Consumes: `BUCKET`, `verificarObjetoSubido` (`lib/rrhh/documentos-server.ts`); `saneadoDeNombre`, `validarDocumento` (`lib/rrhh/documentos.ts`); `archivoSchema`, `adjuntoSchema` (Task 5).
- Produces:
  - `export async function crearUrlAdjuntoCaso(nombre: string, tipoMime: string, bytes: number): Promise<{ ok: true; path: string; url: string } | Fallo>` en `casos-actions.ts`.
  - `rutaAdjuntoCaso(uuid: string): string` (`casos/${uuid}`) y `registrarAdjuntos(casoId: string, adjuntos: readonly Adjunto[], subidoPor: 'quien_reporta' | 'rrhh', opciones: { conNombre: boolean; autor: string | null }): Promise<{ guardados: number; fallidos: number }>` en `adjuntos-server.ts` (server-only; también los usa la Task 9).

**Reglas:** el path lo decide el servidor (`randomUUID()`), sin nombre ni extensión, para todos (Ruling 13); `createSignedUploadUrl(path)` **sin opciones** (nada de metadata). `reportarCaso` registra los adjuntos después de crear el caso: cada uno pasa `verificarObjetoSubido` y no debe estar ya en `rrhh_caso_documentos` (`storage_path`); el `nombre` es `saneadoDeNombre(original)` con nombre y `Adjunto N` anónimo. Si alguno falla, el caso queda y la respuesta lleva `avisoAdjuntos: 'El caso quedó registrado, pero no se pudo guardar uno de los archivos'`.

- [ ] **Step 1: Tests que fallan**

```ts
it('el path es casos/<uuid> sin nombre, y la URL firmada se pide sin metadata', async () => {
  const r = await crearUrlAdjuntoCaso('foto de Ana.jpg', 'image/jpeg', 1000); if (!r.ok) throw new Error()
  expect(r.path).toMatch(/^casos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(almacen.urlsDeSubida.at(-1)).toEqual({ bucket: 'rrhh-documentos', path: r.path, opciones: undefined })
})
it('un tipo no permitido o de más de 10 MB no pide URL', async () => { /* … */ })
it('anónimo: el documento se guarda como "Adjunto 1", sin autor y sin el nombre original', async () => {
  expect(doble.de('rrhh_caso_documentos', 'insert')[0]!.payload).toMatchObject({ nombre: 'Adjunto 1', autor_employee_id: null, subido_por: 'quien_reporta' })
  expect(JSON.stringify(doble.escriturasHechas())).not.toContain('foto de Ana')
})
it('con nombre: conserva el nombre saneado', async () => { /* … */ })
it('un objeto que no está en el bucket o ya registrado no se guarda, y el caso queda con avisoAdjuntos', async () => { /* … */ })
it('más de 3 adjuntos se rechaza antes de crear el caso', async () => { /* doble.rpcs vacío */ })
```

El doble hoy anota `urlsDeSubida: { bucket, path }` y `firmadas: { path, segundos }` sin las opciones: en `lib/rrhh/tramites/doble-supabase.ts` se agrega el tercer argumento (`opciones`) a las dos anotaciones, y `lib/rrhh/tramites/doble-supabase.test.ts` suma `it('anota las opciones de las URL firmadas')`; los tests existentes que comparan esas anotaciones con `toEqual` se ajustan con `opciones: undefined`.

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/casos-actions.test.ts lib/rrhh/casos/anonimato.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → PASS (también `anonimato.test.ts`, que ahora sube un adjunto de verdad).
- [ ] **Step 5: Commit** — `feat(rrhh): adjuntos del reporte con nombre de objeto aleatorio`.

### Task 9 (PR 1): Atender — bandeja, recepción, designación, cronología y cierre

**Files:**
- Create: `lib/rrhh/casos/atencion-actions.ts`, `lib/rrhh/casos/atencion-actions.test.ts`, `lib/rrhh/casos/bandeja.test.ts`
- Modify: `lib/rrhh/casos/casos-server.ts`

**Interfaces:**
- Consumes: Tasks 4, 6, 8; `rrhh_casos_mensaje`. La descarga no usa `urlDeDescarga` (no pasa `download`): `getSupabase().storage.from(BUCKET).createSignedUrl(path, 60, { download: nombre })`.
- Produces:

```ts
// casos-server.ts
export interface FilaBandeja { id: string; tipo: TipoCaso; semana: string; conNombre: boolean; estado: EstadoCaso
  relacion: 'designado' | 'receptor' | 'gestor' | 'respaldo'; designados: { employeeId: string; nombre: string }[]; declarado: boolean }
export async function getBandeja(ctx: ContextoCasos): Promise<FilaBandeja[]>
export async function yaDeclaro(casoId: string, email: string): Promise<boolean>
export interface VistaRecepcion { id: string; tipo: TipoCaso; semana: string; conNombre: boolean; fechaHechos: string | null; descripcion: string; involucrados: string[]; documentos: { id: string; nombre: string }[] }
export interface VistaAtencion extends Omit<VistaRecepcion, 'semana'> { estado: EstadoCaso; creadoDia: string; reportadoPor: string | null
  mensajes: { n: number; tipo: TipoMensaje; texto: string; dia: string; autor: string | null }[]
  designados: { employeeId: string; nombre: string }[]; resolucion: string | null; resueltoDia: string | null }
export async function getVistaAtencion(ctx: ContextoCasos, id: string): Promise<VistaAtencion | null>   // solo designado y declarado; registra 'abrir'
export async function getCandidatosDesignables(ctx: ContextoCasos, caso: FilaCaso): Promise<CandidatoDesignable[]>
// atencion-actions.ts ('use server')
export async function declararEnCaso(casoId: string, involucrado: boolean): Promise<{ ok: true; excusado: boolean } | Fallo>
export async function abrirParaRecibir(casoId: string): Promise<{ ok: true; vista: VistaRecepcion } | Fallo>
export async function opcionesDeDesignacion(casoId: string): Promise<{ ok: true; candidatos: { employeeId: string; nombre: string }[] } | Fallo>
export async function designarEnCaso(casoId: string, employeeId: string): Promise<{ ok: true } | Fallo>
export async function quitarDesignadoDeCaso(casoId: string, employeeId: string): Promise<{ ok: true } | Fallo>
export async function escribirEnCaso(casoId: string, tipo: 'nota_interna' | 'a_quien_reporta', texto: string): Promise<{ ok: true } | Fallo>
export async function resolverCaso(casoId: string, resolucion: string, mensaje: string | null): Promise<{ ok: true } | Fallo>
export async function archivarCaso(casoId: string): Promise<{ ok: true } | Fallo>
export async function crearUrlDocumentoCaso(casoId: string, nombre: string, tipoMime: string, bytes: number): Promise<{ ok: true; path: string; url: string } | Fallo>
export async function registrarDocumentoCaso(casoId: string, adjunto: unknown): Promise<{ ok: true } | Fallo>
export async function descargarDocumentoCaso(casoId: string, documentoId: string): Promise<{ ok: true; url: string } | Fallo>
```

**Reglas:** cada acción resuelve `relacionConCaso` y exige su `Capacidad` con `puede` (Task 4); sin ella, `CASO_NO_EXISTE` y **nada escrito**. `getBandeja` solo devuelve relaciones con `ver_fila`, ordenadas por `semana desc` y luego `id` (nunca por día). La primera apertura de cualquiera exige `declararEnCaso` (Ruling 8): `involucrado = true` registra `excusarse` y, si era designado, pone `quitado_dia`/`quitado_por_email`; `false` registra `no_involucrado`. `abrirParaRecibir` (solo `receptor`, ya declarado) registra `abrir` y no trae quién reportó (Ruling 19). Designar: el `employeeId` tiene que estar en `getCandidatosDesignables` (Ruling 9); registra `designar` con objetivo; si el caso estaba `nuevo` pasa a `en_atencion` con `db.escribir(..., { estado: 'en_atencion', actualizado_dia: hoy }, 'El caso', { estado: 'nuevo' })`. Escribir, resolver y archivar: solo `designado`; `a_quien_reporta` en un anónimo se permite (lo verá con el código); resolver exige texto, pone `resuelto_dia`, y el `mensaje` opcional va antes como `a_quien_reporta`; archivar solo desde `resuelto`. Cambios de estado registran `cambiar_estado`. Descargar: solo `designado`, o `receptor` ya declarado; URL de 60 s con `download: nombre`.

- [ ] **Step 1: Tests que fallan** — `atencion-actions.test.ts` (**Review Focus 2, 3 y 4**):

```ts
it.each(['admin_rrhh', 'analista_rrhh', 'auditor', 'jefatura'])('%s sin designación no ve ni la lista', async () => {
  expect(await getBandeja(ctxDe(rol))).toEqual([])
})
it.each(acciones)('%s de alguien sin relación da CASO_NO_EXISTE y no escribe nada', async (accion) => {
  expect(await accion()).toEqual(CASO_NO_EXISTE); expect(doble.escriturasHechas()).toEqual([]); expect(doble.rpcs).toEqual([])
})
it('el super admin sin acceso explícito no es respaldo ni en un hueco', async () => { /* … getBandeja [] */ })
it('el admin_rrhh explícito ve en un hueco la fila mínima y designa, pero no abre ni descarga', async () => {
  expect((await getBandeja(admin))[0]).toMatchObject({ relacion: 'respaldo' })
  expect(await abrirParaRecibir(ID)).toEqual(CASO_NO_EXISTE); expect(await descargarDocumentoCaso(ID, DOC)).toEqual(CASO_NO_EXISTE)
  expect(await designarEnCaso(ID, ANALISTA)).toEqual({ ok: true })
})
it('abrir sin declarar se rechaza; declarar "no" y abrir registra no_involucrado y abrir', async () => { /* acciones en rrhh_caso_accesos */ })
it('quien se excusa deja de ver el caso y lo quitan si estaba designado', async () => { /* … */ })
it('designar a un involucrado o a la jefatura de un involucrado se rechaza', async () => {
  expect(await designarEnCaso(ID, JEFATURA_DE_COLAB1)).toEqual({ ok: false, error: 'Esa persona no puede atender este caso' })
})
it('designar pasa el caso a en_atencion con el estado en el WHERE', async () => { /* filtros eq:estado=nuevo */ })
it('el receptor de un caso ya designado lo gestiona pero no lo abre', async () => { /* gestor */ })
it('la vista de recepción no dice quién reportó', async () => { /* sin reportadoPor */ })
it('escribir y resolver: solo designados; resolver sin texto se rechaza; archivar solo desde resuelto', async () => { /* … */ })
it('el documento de RRHH va a casos/<uuid> y se descarga con su nombre por 60 s', async () => { /* … */ })
it('atencion-actions.ts solo exporta funciones async', () => { /* … */ })
```

`bandeja.test.ts`:

```ts
it('la bandeja no trae descripción, día exacto ni quién reportó', async () => {
  const f = (await getBandeja(rita))[0]!
  expect(Object.keys(f).sort()).toEqual(['conNombre', 'declarado', 'designados', 'estado', 'id', 'relacion', 'semana', 'tipo'])
})
it('ordena por semana y luego por id, no por día', async () => { /* dos casos de la misma semana, días distintos: orden por id */ })
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/atencion-actions.test.ts lib/rrhh/casos/bandeja.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): atención de casos por designación, con rastro de accesos`.

### Task 10 (PR 1): Receptores — solo el super admin

**Files:**
- Create: `lib/rrhh/casos/receptores-server.ts`, `lib/rrhh/casos/receptores-actions.ts`, `lib/rrhh/casos/receptores.test.ts`

**Interfaces:**
- Consumes: `requireSuperAdmin` (`lib/portal-admin/guard.ts`); `requireCasos`; `clienteConAmbito` (`insertarEnEmpresa`, `borrar`).
- Produces:

```ts
// receptores-server.ts (server-only)
export interface ReceptorVisible { id: string; empresaId: string; employeeId: string; nombre: string; vigente: boolean }
export async function getReceptores(ambito: Ambito): Promise<ReceptorVisible[]>
export async function getCandidatosReceptor(ambito: Ambito, excluirEmail: string): Promise<{ employeeId: string; nombre: string; empresaId: string }[]>
export async function esSuperAdminActivo(email: string): Promise<boolean>
// receptores-actions.ts ('use server')
export async function agregarReceptorCasos(employeeId: string): Promise<{ ok: true } | Fallo>
export async function quitarReceptorCasos(receptorId: string): Promise<{ ok: true } | Fallo>
```

**Reglas:** `requireSuperAdmin()` primero; si lanza → `'Solo el administrador del portal edita los receptores'`. La empresa del receptor es la de su ficha (`insertarEnEmpresa`). Agregarse a sí mismo (correo de la ficha = correo de la sesión) → `'No puedes agregarte a ti mismo como receptor'`. Repetido (23505) → `'Esa persona ya es receptora en su empresa'`. Cada alta y baja inserta en `rrhh_caso_receptores_cambios` (`accion`, `por_email`); si el registro falla, la acción devuelve error (el cambio sin registro no se acepta: se deshace el alta borrando la fila). `vigente` = ficha activa y usuario del portal activo con acceso a RRHH.

- [ ] **Step 1: Tests que fallan**

```ts
it('un admin_rrhh que no es super admin no agrega ni quita, y no escribe nada', async () => { /* … */ })
it('el super admin agrega en la empresa de la ficha y deja el cambio registrado', async () => {
  expect(doble.de('rrhh_caso_receptores_cambios', 'insert')[0]!.payload).toMatchObject({ accion: 'agregar', por_email: 'superadmin@prueba.local' })
})
it('nadie se agrega a sí mismo, tampoco el super admin', async () => { /* … */ })
it('quitar deja el cambio registrado', async () => { /* … */ })
it('getCandidatosReceptor deja fuera a quien edita y a quien no tiene usuario activo con RRHH', async () => { /* … */ })
it('las acciones no pasan por logActivity', () => { /* el fuente no importa logActivity ni menciona activity_log */ })
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/receptores.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): lista de receptores de casos, editable solo por el super admin`.

### Task 11 (PR 1): El guardián de aislamiento

**Files:**
- Create: `lib/rrhh/casos/aislamiento.test.ts`

**Interfaces:**
- Consumes: el árbol de `lib/`, `app/`, `components/` (recorrido como `lib/empresas/tablas.test.ts`, con un test que exige encontrar archivos en cada directorio).

- [ ] **Step 1: Escribir el test** (**Review Focus 5**; comentarios quitados antes de buscar):

```ts
const PERMITIDOS = ['lib/rrhh/casos/', 'app/portales/rrhh/casos/', 'components/rrhh/casos/']
const SUELTOS = ['lib/empresas/tablas.ts', 'lib/rrhh/migracion-notificaciones.test.ts']
it('rrhh_caso solo vive en las carpetas de casos', async () => {
  const fuera = (await todos()).filter(f => /rrhh_caso/.test(sinComentarios(leer(f))) && !PERMITIDOS.some(p => f.startsWith(p)) && !SUELTOS.includes(f))
  expect(fuera).toEqual([])
})
it('buscador, pendientes, notificaciones, analítica y exportaciones no importan nada de casos', async () => {
  for (const f of await de(['lib/rrhh/buscador', 'lib/rrhh/pendientes', 'lib/rrhh/notificaciones', 'lib/rrhh/analitica/', 'app/portales/rrhh/analitica/', 'app/portales/rrhh/pendientes/']))
    expect(leer(f), f).not.toMatch(/from ['"][^'"]*\/casos\//)
})
it('casos no usa logActivity, activity_log ni rrhh_movimientos', async () => {
  for (const f of await de(PERMITIDOS)) expect(sinComentarios(leer(f)), f).not.toMatch(/logActivity|activity_log|rrhh_movimientos/)
})
it('el único console de casos es registro.ts', async () => {
  for (const f of await de(PERMITIDOS)) if (!f.endsWith('registro.ts') && !f.includes('.test.')) expect(sinComentarios(leer(f)), f).not.toMatch(/\bconsole\./)
})
it('ningún archivo de casos llama a notificar() de notificaciones-server', async () => { /* … */ })
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/aislamiento.test.ts` → PASS (si algo falla, la falla es del código de las Tasks 6–10: se corrige allí, no se amplía la lista).
- [ ] **Step 3: Commit** — `test(rrhh): los casos no salen de su carpeta ni van a los registros`.

### Task 12 (PR 1): Verificar y abrir el PR 1

- [ ] **Step 1:** procedimiento de verificación (al final del plan) sobre la rama `feat/casos-rrhh`.
- [ ] **Step 2:** push y `env -u GITHUB_TOKEN gh pr create --base main --title "C3 casos de RRHH (1/3): datos y servidor"`. Cuerpo: qué entra; **la migración corre a mano ANTES de desplegar** y después el verificador (14 `OK`); escenarios y resultados de Docker (Task 2); los Rulings 1–20 con las llamadas del autor del spec §9 marcadas "a confirmar"; límites (Ruling 20); cierre con `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. **No se mergea.**

---

# PR 2 — Reportar, mis casos y seguimiento por código

Rama `feat/casos-rrhh-reportar`, sale de `feat/casos-rrhh`; el PR apunta a esa rama.

### Task 13 (PR 2): La entrada "Casos" en el menú, fuera del buscador

**Files:**
- Modify: `lib/rrhh/menu.ts`, `lib/rrhh/menu.test.ts`, `lib/rrhh/buscador.ts`, `lib/rrhh/buscador.test.ts`

**Interfaces:**
- Produces: la sección `{ title: 'Confidencial', items: [{ clave: 'casos', label: 'Casos', href: '/portales/rrhh/casos' }] }` al **final** de `AUTOSERVICIO` y de `gestion()` (después de Clima, construida en cada llamada); `CLAVES_FUERA_DEL_BUSCADOR: readonly string[] = ['casos']` en `buscador.ts`, que `pantallasQueCoinciden` salta. Sin opción nueva en `OpcionesMenu`, sin cambios en `opcionesDeRol` ni en los props de `RrhhSidebar` (Ruling 16): la regex de `menu.test.ts` y `lib/rrhh/shell-movil.test.ts` no cambian.

- [ ] **Step 1: Tests que fallan**

```ts
// menu.test.ts
it.each(TIPOS)('el menú de %s trae Casos en Confidencial, al final', tipo => {
  const m = menuDeAlcance(tipo, { analitica: true, pulse: true, tramites: true, misTramites: true })
  expect(m.at(-1)).toEqual({ title: 'Confidencial', items: [{ clave: 'casos', label: 'Casos', href: '/portales/rrhh/casos' }] })
})
it('la entrada Casos es la misma sin importar el rol: estar en el menú no dice nada', () => {
  for (const r of ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor'] as RrhhRole[]) expect(menuDeAlcance(tipoAlcanceDeRol(r), opcionesDeRol(r)).at(-1)).toEqual(menuDeAlcance('propio').at(-1))
})
// buscador.test.ts — Review Focus 5
it('la pantalla Casos no sale en el buscador aunque se busque "casos" o "confidencial"', () => {
  for (const q of ['casos', 'confidencial']) expect(pantallasQueCoinciden(menuDeAlcance('todos'), q).map(r => r.clave)).not.toContain('casos')
})
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/menu.test.ts lib/rrhh/buscador.test.ts lib/rrhh/shell-movil.test.ts components/rrhh/barra-inferior.test.tsx` → los dos nuevos FAIL, el resto PASS.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** lo mismo → PASS (los tests existentes de "no repite claves ni hrefs" y "ninguna sección vacía" siguen verdes).
- [ ] **Step 5: Commit** — `feat(rrhh): entrada Casos en el menú de todos, fuera del buscador`.

### Task 14 (PR 2): `/casos`, Mis casos y la conversación de quien reporta

**Files:**
- Create: `app/portales/rrhh/casos/page.tsx`, `app/portales/rrhh/casos/mis/[id]/page.tsx`, `components/rrhh/casos/casos-inicio.tsx`, `components/rrhh/casos/conversacion-caso.tsx`, `components/rrhh/casos/casos-inicio.test.tsx`, `components/rrhh/casos/conversacion-caso.test.tsx`, `lib/rrhh/casos/rutas.test.ts`

**Interfaces:**
- Consumes: `requireCasos`, `getMisCasos`, `getMiCaso` (Tasks 6–7); `responderMiCaso`, `responderPorCodigo` (Task 7); `TIPO_CASO_META`, `ESTADO_CASO_META` (Task 3); `fechaLarga`.
- Produces:
  - `CasosInicio({ misCasos }: { misCasos: MiCasoEnLista[] })` — botones "Reportar un caso" (`/casos/reportar`) y "Seguir con un código" (`/casos/seguimiento`), y la lista "Mis casos" (tarjetas a `/casos/mis/[id]`). La Task 19 le agrega `bandeja`.
  - `ConversacionCaso({ caso, modo }: { caso: CasoParaReportante; modo: { tipo: 'con_nombre'; casoId: string } | { tipo: 'codigo'; codigo: string } })` — estado, mensajes por `n` ("Recursos Humanos" / "Tú"), caja para responder si `puedeResponder`; llama a la acción según el modo.

- [ ] **Step 1: Tests que fallan**

```ts
// casos-inicio.test.tsx (jsdom)
it('Reportar y Seguir con un código son enlaces de 44 px en el celular', () => {
  for (const n of [/reportar un caso/i, /seguir con un código/i]) expect(screen.getByRole('link', { name: n }).className).toMatch(/min-h-11 md:min-h-0/)
})
it('lista mis casos con tipo, estado y día', () => { /* … */ })
it('sin casos propios muestra EstadoVacio', () => { /* … */ })
// conversacion-caso.test.tsx (jsdom)
it('los mensajes de RRHH dicen "Recursos Humanos", nunca un nombre', () => { /* … */ })
it('resuelto o archivado: sin caja para responder', () => { /* … */ })
it('responder con nombre llama a responderMiCaso y con código a responderPorCodigo; limpia la caja', async () => { /* … */ })
it('un error se anuncia con role="alert" y el texto escrito se conserva', async () => { /* … */ })
// rutas.test.ts (lee fuentes)
it('la página de Mis casos da notFound cuando getMiCaso es null', () => {
  expect(leer('app/portales/rrhh/casos/mis/[id]/page.tsx')).toMatch(/if\s*\(\s*!caso\s*\)\s*notFound\(\)/)
})
it('las páginas de casos llaman a requireCasos y no a requireRrhhPerms', () => { /* cada page.tsx bajo app/portales/rrhh/casos */ })
```

- [ ] **Step 2: Correr** `npx vitest run components/rrhh/casos lib/rrhh/casos/rutas.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** Páginas `p-4 sm:p-6`, `Migaja`, tarjetas apiladas (sin tablas). `/casos/mis/[id]` valida el id con `esUuid` antes de leer.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): pantalla de casos y Mis casos para quien reporta`.

### Task 15 (PR 2): El formulario de reporte y la pantalla del código

**Files:**
- Create: `app/portales/rrhh/casos/reportar/page.tsx`, `components/rrhh/casos/reportar-caso-form.tsx`, `components/rrhh/casos/codigo-generado.tsx`, `components/rrhh/casos/reportar-caso-form.test.tsx`, `components/rrhh/casos/codigo-generado.test.tsx`

**Interfaces:**
- Consumes: `opcionesDeReporte`, `reportarCaso`, `crearUrlAdjuntoCaso` (Tasks 7–8); `TIPOS_CASO`, `MAX_ADJUNTOS`.
- Produces: `ReportarCasoForm({ anonimoPermitido, personas }: { anonimoPermitido: boolean; personas: { id: string; nombre: string }[] })`; `CodigoGenerado({ codigo }: { codigo: string })`.

**Pantalla:** tipo (tarjetas de opción), "¿Qué pasó?", "¿Cuándo pasó?" (opcional), "¿A quién involucra?" (opcional: de la lista o escrito), adjuntos (hasta 3), y la elección **"Con mi nombre" / "Anónimo"** sin valor inicial (hay que elegir). Anónimo muestra: "Recursos Humanos no sabrá quién eres. Te daremos un código para seguir el caso: es la única forma de verlo." Con adjuntos en anónimo: "Un archivo puede llevar datos que te identifiquen (nombre del autor, ubicación de una foto). Revísalo antes de subirlo." Con `anonimoPermitido = false` solo "Con mi nombre", con el porqué. Al enviar: cada archivo `crearUrlAdjuntoCaso` → `fetch(url, { method: 'PUT', body: archivo, headers: { 'content-type': archivo.type } })` → `reportarCaso`. Con nombre → `router.push` a `/casos/mis/[id]`; anónimo → `CodigoGenerado` en la misma pantalla: el código grande, "Copiar", y "Guárdalo ahora: es la única vez que lo verás y no se puede recuperar."

- [ ] **Step 1: Tests que fallan**

```ts
it('no se puede enviar sin elegir con nombre o anónimo', async () => { /* el botón Enviar dice qué falta; reportarCaso no se llama */ })
it('sin anonimoPermitido solo ofrece con nombre y explica por qué', () => { /* … */ })
it('la advertencia de metadatos aparece al adjuntar en modo anónimo', async () => { /* … */ })
it('el adjunto se sube con PUT de los bytes y solo content-type', async () => {
  expect(fetchSpy).toHaveBeenCalledWith(URL_FIRMADA, { method: 'PUT', body: archivo, headers: { 'content-type': 'application/pdf' } })
})
it('anónimo: muestra el código, no navega y no lo guarda en el navegador', async () => {
  expect(screen.getByText(CODIGO)).toBeInTheDocument(); expect(push).not.toHaveBeenCalled()
  expect(JSON.stringify({ ...localStorage })).not.toContain(CODIGO); expect(JSON.stringify({ ...sessionStorage })).not.toContain(CODIGO)
})
it('con nombre navega a su caso', async () => { expect(push).toHaveBeenCalledWith(`/portales/rrhh/casos/mis/${ID}`) })
it('un error de la acción se anuncia y conserva lo escrito', async () => { /* … */ })
it('los botones miden 44 px en el celular', () => { /* min-h-11 md:min-h-0 */ })
// codigo-generado.test.tsx
it('Copiar pone el código en el portapapeles y lo confirma', async () => { /* navigator.clipboard.writeText */ })
```

- [ ] **Step 2: Correr** `npx vitest run components/rrhh/casos/reportar-caso-form.test.tsx components/rrhh/casos/codigo-generado.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.** La página lee `opcionesDeReporte()`; si falla (p. ej. sin ficha), muestra el mensaje con `EstadoVacio` en vez del formulario.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): formulario para reportar un caso desde el celular`.

### Task 16 (PR 2): Seguimiento por código

**Files:**
- Create: `app/portales/rrhh/casos/seguimiento/page.tsx`, `components/rrhh/casos/seguimiento-por-codigo.tsx`, `components/rrhh/casos/seguimiento-por-codigo.test.tsx`
- Modify: `lib/rrhh/casos/rutas.test.ts`

**Interfaces:**
- Consumes: `consultarPorCodigo` (Task 7); `ConversacionCaso` (Task 14).
- Produces: `SeguimientoPorCodigo()` — un campo y "Ver mi caso"; con éxito muestra `ConversacionCaso` en modo código y un botón "Salir" que borra el código del estado.

- [ ] **Step 1: Tests que fallan**

```ts
it('el campo no se autocompleta ni corrige', () => {
  const i = screen.getByLabelText(/código/i)
  expect(i).toHaveAttribute('autocomplete', 'off'); expect(i).toHaveAttribute('spellcheck', 'false'); expect(i).toHaveAttribute('autocapitalize', 'characters')
})
it('con un código válido muestra el caso y responde con ese código', async () => { /* … */ })
it('el error de la acción se anuncia tal cual (código equivocado, demasiados intentos)', async () => { /* … */ })
it('Salir vuelve al campo vacío', async () => { /* … */ })
// rutas.test.ts
it('el código nunca va en la URL: la página no lee searchParams y el formulario no es GET', () => {
  expect(leer('app/portales/rrhh/casos/seguimiento/page.tsx')).not.toMatch(/searchParams/)
  expect(leer('components/rrhh/casos/seguimiento-por-codigo.tsx')).not.toMatch(/method=["']get["']|router\.push|\?codigo/i)
})
```

- [ ] **Step 2: Correr** `npx vitest run components/rrhh/casos/seguimiento-por-codigo.test.tsx lib/rrhh/casos/rutas.test.ts` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): seguir un caso anónimo con su código`.

### Task 17 (PR 2): Verificar y abrir el PR 2

- [ ] **Step 1:** procedimiento de verificación sobre `feat/casos-rrhh-reportar`.
- [ ] **Step 2:** push y `env -u GITHUB_TOKEN gh pr create --base feat/casos-rrhh --title "C3 casos de RRHH (2/3): reportar y seguimiento"`. Cuerpo: depende del PR 1 y de su migración; qué ve un colaborador; capturas a 375 px; nota de que hasta el PR 3 nadie atiende los casos (no desplegar el PR 2 solo a producción). **No se mergea.**

---

# PR 3 — Bandeja, atención, receptores en Catálogos y avisos

Rama `feat/casos-rrhh-atencion`, sale de `feat/casos-rrhh-reportar`; el PR apunta a esa rama.

### Task 18 (PR 3): Avisos genéricos, al momento y en la corrida diaria

**Files:**
- Create: `lib/rrhh/casos/avisos-casos.ts`, `lib/rrhh/casos/avisos-casos-server.ts`, `lib/rrhh/casos/avisos-casos.test.ts`, `lib/rrhh/casos/avisos-casos-server.test.ts`
- Modify: `lib/rrhh/casos/atencion-actions.ts` (avisar al designar y al escribirle a quien reportó con nombre), `lib/rrhh/casos/casos-server.ts` (`getAdminsRrhhExplicitos`), `app/api/rrhh/avisos-diarios/route.ts`, `lib/rrhh/avisos-diarios-route.test.ts`

**Interfaces:**
- Consumes: `escapar`, `type CorreoAviso` (`lib/rrhh/avisos.ts`); `enviarCorreo`, `validarConfigCorreo` (`lib/correo`); `resolverUrlBase` (`lib/portal-admin/bienvenida.ts`); `rrhh_casos_tomar_avisos` (Task 1); Tasks 4 y 6.
- Produces:

```ts
// avisos-casos.ts (puro)
export const TITULO_NOVEDAD_CASO = 'Tienes una novedad en un caso'
export const ASUNTO_NOVEDAD_CASO = 'Tienes una novedad en el portal de RRHH'
export function correoDeNovedadCaso(urlPortal: string | null): CorreoAviso   // enlace a `${base}/portales/rrhh`, sin "caso"
// casos-server.ts
export async function getAdminsRrhhExplicitos(): Promise<{ email: string; employeeId: string | null; empresas: 'todas' | string[] }[]>
// avisos-casos-server.ts (server-only; nunca lanza)
export async function avisarNovedadCaso(destinatarios: readonly string[], empresaId: string): Promise<void>
export async function correrAvisosDeCasos(): Promise<{ casos: number; avisos: number }>
```

**Reglas (Ruling 4):** cada fila es `tipo: 'caso_novedad'`, `referencia_id: randomUUID()`, `titulo: TITULO_NOVEDAD_CASO`, `href: RUTA_CASOS`, vía `clienteConAmbito(ambitoUna(empresaId)).insertarEnEmpresa`; después el correo y su estado, como `notificar`. Fallos → `registrarFallo('avisar')`. Al momento: designar → el designado; `a_quien_reporta` y el mensaje de `resolverCaso` en un caso **con nombre** → quien reportó; nada para el anónimo. En la corrida: `rrhh_casos_tomar_avisos()` → por caso, sus designados válidos; si no hay, los receptores válidos; si tampoco, el respaldo (admins explícitos de la empresa sin conflicto) — **un aviso por persona y empresa por corrida**, sin importar cuántos casos. La ruta suma el quinto paso envuelto como la purga: su fallo no cambia el estado de la respuesta; el cuerpo lleva `casos` o `{ error: 'Los avisos de casos fallaron' }`.

- [ ] **Step 1: Tests que fallan**

```ts
// avisos-casos.test.ts
it('el correo no dice "caso" en ningún lado ni lleva nombres ni tipo', () => {
  const c = correoDeNovedadCaso('https://portal.mpl.hn')
  expect(c.asunto).toBe('Tienes una novedad en el portal de RRHH'); expect(JSON.stringify(c)).not.toMatch(/caso/i)
  expect(c.texto).toContain('https://portal.mpl.hn/portales/rrhh')
})
// avisos-casos-server.test.ts — Review Focus 1 y 4
it('el aviso no lleva el id del caso, nombres, tipo ni contenido', async () => {
  await avisarNovedadCaso(['analista@prueba.local'], E1)
  const p = doble.de('rrhh_notificaciones', 'insert')[0]!.payload as Record<string, unknown>
  expect(p).toMatchObject({ tipo: 'caso_novedad', titulo: 'Tienes una novedad en un caso', href: '/portales/rrhh/casos' })
  expect(p.referencia_id).not.toBe(CASO)
})
it('el caso nuevo no avisa al momento: espera la corrida diaria', async () => { /* reportarCaso → sin insert en rrhh_notificaciones */ })
it('la corrida avisa a receptores en los por designar y a designados en los atendidos', async () => { /* … */ })
it('sin receptores válidos el aviso va al respaldo, y no al super admin sin acceso explícito', async () => { /* … */ })
it('dos casos para la misma persona: un solo aviso', async () => { /* … */ })
it('designar avisa al designado al momento; escribirle a un anónimo no avisa a nadie', async () => { /* … */ })
it('un correo que falla se registra solo con la etapa', async () => { /* console.error('[casos] falló: avisar') */ })
// avisos-diarios-route.test.ts
it('corre los avisos de casos y, si lanzan, sigue 200 con un error genérico', async () => { /* … */ })
```

- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/casos/avisos-casos.test.ts lib/rrhh/casos/avisos-casos-server.test.ts lib/rrhh/avisos-diarios-route.test.ts lib/rrhh/casos/aislamiento.test.ts` → FAIL los nuevos.
- [ ] **Step 3: Implementar** (los avisos al momento con `after()` de `next/server`, como Trámites).
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): avisos genéricos de casos, al momento y en la corrida diaria`.

### Task 19 (PR 3): La bandeja en `/casos` y la recepción

**Files:**
- Create: `components/rrhh/casos/bandeja-casos.tsx`, `components/rrhh/casos/declaracion.tsx`, `components/rrhh/casos/designar-dialogo.tsx`, `components/rrhh/casos/vista-recepcion.tsx`, `components/rrhh/casos/bandeja-casos.test.tsx`
- Modify: `app/portales/rrhh/casos/page.tsx`, `components/rrhh/casos/casos-inicio.tsx`

**Interfaces:**
- Consumes: `getBandeja` (Task 9); `declararEnCaso`, `abrirParaRecibir`, `opcionesDeDesignacion`, `designarEnCaso`, `quitarDesignadoDeCaso` (Task 9); `semanaDe`.
- Produces: `CasosInicio` acepta `bandeja: FilaBandeja[]` y, si no está vacía, muestra "Casos que atiendes" arriba de "Mis casos"; `BandejaCasos({ filas })`; `Declaracion({ casoId, alDeclarar })` (dos botones: "No estoy involucrado/a" y "Sí, estoy involucrado/a"); `DesignarDialogo({ casoId, designados })`.

**Tarjeta:** tipo, "Semana del 19 de octubre", "Con nombre" / "Anónimo", estado, a quién está designado. Acciones por relación: `receptor` → "Abrir" (si no declaró, primero la declaración) y "Designar"; `gestor` y `respaldo` → "Designar" y "Quitar"; `designado` → "Atender" (enlace a `/casos/atender/[id]`). Excusarse saca la tarjeta.

- [ ] **Step 1: Tests que fallan**

```ts
it('la tarjeta no muestra descripción ni día exacto: solo la semana', () => { /* … */ })
it('Abrir pide la declaración antes; "Sí, estoy involucrado/a" llama declararEnCaso(id, true) y la tarjeta desaparece', async () => { /* … */ })
it('el respaldo y el gestor no tienen Abrir', () => { /* … */ })
it('Designar ofrece solo los candidatos que devuelve el servidor', async () => { /* … */ })
it('los botones miden 44 px en el celular', () => { /* min-h-11 md:min-h-0 */ })
```

- [ ] **Step 2: Correr** `npx vitest run components/rrhh/casos/bandeja-casos.test.tsx components/rrhh/casos/casos-inicio.test.tsx` → FAIL.
- [ ] **Step 3: Implementar;** la página lee `getBandeja(ctx)` junto con `getMisCasos(ctx)`.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): bandeja de receptores con declaración y designación`.

### Task 20 (PR 3): La atención del caso

**Files:**
- Create: `app/portales/rrhh/casos/atender/[id]/page.tsx`, `components/rrhh/casos/atencion-caso.tsx`, `components/rrhh/casos/atencion-caso.test.tsx`
- Modify: `lib/rrhh/casos/rutas.test.ts`

**Interfaces:**
- Consumes: `relacionConCaso`, `yaDeclaro`, `getVistaAtencion` (Tasks 6, 9); `escribirEnCaso`, `resolverCaso`, `archivarCaso`, `crearUrlDocumentoCaso`, `registrarDocumentoCaso`, `descargarDocumentoCaso` (Task 9); `Declaracion` (Task 19).
- Produces: `AtencionCaso({ vista }: { vista: VistaAtencion })`.

**Pantalla:** encabezado (tipo, estado, días), quién reportó (nombre o "Anónimo"), descripción, involucrados, documentos (descargar y subir), cronología por `n` con las notas internas marcadas "Nota interna · solo quienes atienden", y un compositor con "Nota interna" (por defecto) o "Mensaje a quien reportó". Acciones: "Resolver" (resolución obligatoria + mensaje opcional) en `en_atencion`; "Archivar" en `resuelto`; nada escribible en `archivado`.

- [ ] **Step 1: Tests que fallan**

```ts
it('el compositor arranca en Nota interna', () => { /* … */ })
it('una nota interna se distingue de un mensaje a quien reportó', () => { /* … */ })
it('Resolver exige la resolución y pasa el mensaje opcional', async () => { /* … */ })
it('Archivar solo aparece en resuelto; archivado no tiene acciones', () => { /* … */ })
it('subir un documento hace PUT y luego lo registra', async () => { /* … */ })
// rutas.test.ts
it('atender da notFound a quien no es designado antes de leer el caso', () => {
  const s = leer('app/portales/rrhh/casos/atender/[id]/page.tsx')
  const guard = s.search(/relacion\s*!==\s*'designado'[^\n]*notFound\(\)/)
  expect(guard).toBeGreaterThan(-1); expect(s.search(/getVistaAtencion\(/)).toBeGreaterThan(guard)
})
```

- [ ] **Step 2: Correr** `npx vitest run components/rrhh/casos/atencion-caso.test.tsx lib/rrhh/casos/rutas.test.ts` → FAIL.
- [ ] **Step 3: Implementar;** si `!yaDeclaro`, la página muestra `Declaracion` y, al declarar "no", `router.refresh()`.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): pantalla de atención del caso para los designados`.

### Task 21 (PR 3): Receptores en Catálogos

**Files:**
- Create: `components/rrhh/casos/receptores-casos-view.tsx`, `components/rrhh/casos/receptores-casos-view.test.tsx`
- Modify: `app/portales/rrhh/catalogos/page.tsx`, `lib/rrhh/casos/rutas.test.ts`

**Interfaces:**
- Consumes: `esSuperAdminActivo`, `getReceptores`, `getCandidatosReceptor`, `agregarReceptorCasos`, `quitarReceptorCasos` (Task 10).
- Produces: `ReceptoresCasosView({ receptores, candidatos, empresas })` — por empresa, la lista (con "ya no cumple" si `!vigente`), "Agregar" con buscador de candidatos y "Quitar" con confirmación.

- [ ] **Step 1: Tests que fallan**

```ts
it('agrupa por empresa y marca a quien ya no cumple', () => { /* … */ })
it('Quitar pide confirmación antes de llamar a la acción', async () => { /* … */ })
it('un error de la acción se anuncia con role="alert"', async () => { /* … */ })
// rutas.test.ts
it('Catálogos lee los receptores solo después de esSuperAdminActivo', () => {
  const s = leer('app/portales/rrhh/catalogos/page.tsx'); const g = s.search(/esSuperAdminActivo\(/)
  expect(g).toBeGreaterThan(-1)
  for (const l of [/getReceptores\(/, /getCandidatosReceptor\(/]) expect(s.search(l)).toBeGreaterThan(g)
})
```

- [ ] **Step 2: Correr** `npx vitest run components/rrhh/casos/receptores-casos-view.test.tsx lib/rrhh/casos/rutas.test.ts lib/rrhh/casos/aislamiento.test.ts` → FAIL los nuevos.
- [ ] **Step 3: Implementar:** en `catalogos/page.tsx`, la sección "Receptores de casos" solo si `await esSuperAdminActivo(email)`; para el resto ni se lee ni se muestra. La página importa de `@/lib/rrhh/casos/receptores-server` y no nombra tablas (el guardián de la Task 11 sigue verde).
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(rrhh): receptores de casos en Catálogos, solo para el super admin`.

### Task 22 (PR 3): Datos de prueba y recorrido en el navegador

**Files:**
- Modify: `supabase/seed-pruebas.sql`, `lib/auth/acceso-pruebas.ts`, `lib/auth/acceso-pruebas.test.ts`, `scripts/pruebas/verificar.mjs`, `docs/pruebas-local.md`

**Interfaces:**
- Produces: dos usuarios más en `USUARIOS_PRUEBA` — `superadmin@prueba.local` (`90000000-…-000000000007`, `is_super_admin`, sin ficha ni acceso a RRHH) y `receptor@prueba.local` (`…-000000000008`, colaborador, ficha `e0000000-…-000000000008` en MPL con jefe = admin); `rrhh_caso_receptores` con `receptor@` en MPL. MPL queda con 6 activos (anónimo permitido); AISA y ACC con 1 (anónimo no).

- [ ] **Step 1: Test que falla** — en `lib/auth/acceso-pruebas.test.ts`, la lista exacta de correos suma los dos; `scripts/pruebas/scripts-pruebas.test.ts` ya exige que cada uno esté en el seed con su UUID. `npx vitest run lib/auth scripts/pruebas` → FAIL.
- [ ] **Step 2: Implementar** el seed (idempotente, `on conflict`), `USUARIOS_PRUEBA`, la lista `USUARIOS` de `verificar.mjs` (y "seis" → "ocho") y en `docs/pruebas-local.md` la tabla de usuarios y una sección "Probar casos" con el recorrido de abajo. `npx vitest run lib/auth scripts/pruebas` → PASS.
- [ ] **Step 3: Recorrido** con `npm run pruebas:db` y `npm run pruebas:dev`, en el panel del navegador a 375 px (`resize_window` preset mobile), y anotar el resultado de cada punto para el PR:
  1. `colab2` reporta **anónimo** involucrando a `colab1`, con un PDF → ve el código una vez.
  2. `colab1` reporta **con nombre** → aparece en Mis casos.
  3. `receptor` ve dos tarjetas con semana y sin día; abre el anónimo (declara "no") y en Designar **no aparece `jefatura`** (jefa de `colab1`); designa a `analista`.
  4. `analista` tiene en la campana "Tienes una novedad en un caso"; en Atender escribe una nota interna y un mensaje a quien reportó.
  5. `colab2` en Seguimiento con el código ve "Recursos Humanos" y el mensaje (no la nota), y responde; con un código inventado ve el error.
  6. `admin` (admin_rrhh) en `/casos` no ve "Casos que atiendes"; `/casos/atender/<id>` → 404.
  7. `superadmin` en Catálogos ve y quita a `receptor`; en `/casos` no ve ninguna bandeja. Con `receptor` quitado, el caso de `colab1` (sin designar) queda en hueco: `admin` lo ve como respaldo, sin Abrir, y designa.
  8. `auditor`: `/casos` sin bandeja; Ctrl+K "casos" no trae la pantalla; Pendientes no cambió.
  9. En la base de Docker: `select table_name, column_name, data_type from information_schema.columns where table_name like 'rrhh_caso%' and data_type like 'timestamp%'` solo da `rrhh_caso_accesos` y `rrhh_caso_receptores_cambios`; y ninguna fila de `rrhh_caso*` contiene el id ni el correo de `colab2` (`select … where to_jsonb(t)::text like '%e0000000-0000-4000-8000-000000000005%'` sobre cada tabla → 0), ni el objeto de Storage tiene su nombre.
- [ ] **Step 4:** `npm run pruebas:db:parar`; commit — `test(rrhh): usuarios de prueba para casos y recorrido documentado`.

### Task 23 (PR 3): Verificar, abrir el PR 3 y revisar la funcionalidad completa

- [ ] **Step 1:** procedimiento de verificación sobre `feat/casos-rrhh-atencion`.
- [ ] **Step 2:** push y `env -u GITHUB_TOKEN gh pr create --base feat/casos-rrhh-reportar --title "C3 casos de RRHH (3/3): atención, receptores y avisos"`. Cuerpo: el recorrido de la Task 22 punto por punto; la corrida diaria suma el paso de casos; lo que tiene que hacer el usuario (cargar los receptores reales en Catálogos con el super admin, y confirmar las llamadas del autor y los Rulings 4, 6, 7, 8 y 14). **No se mergea.**
- [ ] **Step 3:** revisión de toda la rama (`superpowers:requesting-code-review`) contra el spec y la sección Review Focus.

## Procedimiento de verificación (Tasks 12, 17 y 23)

1. `git branch --show-current` y `git status --short` limpios; `git fetch` y comparar con `origin`.
2. `git worktree add --detach C:\Users\IT\wt-casos-verif <rama>`; ahí un solo `npm ci`.
3. `npx vitest run` → todo verde salvo los 4 conocidos de `lib/rrhh/edicion*` (los intermitentes se repiten solos).
4. `npm run lint` → 0 problemas. `rm -rf .next && npm run build` → OK; después `npx tsc --noEmit` → 0.
5. `git worktree remove C:\Users\IT\wt-casos-verif`.

## Self-review

- **Cobertura del spec:** §2 decisiones → Tasks 4 (designación, respaldo, conflicto), 7 (anónimo, 5 personas, código), 8 (adjuntos con advertencia: Task 15), 10 y 21 (receptores solo super admin, registro); §3 objetivos 1–5 → Tasks 15, 7/8/11, 4/9, 9/20, 9 (`rrhh_caso_accesos`); §4 tabla → Task 4 y sus tests; §5 datos → Task 1; código de alta entropía, una vez, hash, intentos → Tasks 3 y 7; §6 flujos 1–5 → Tasks 15, 19, 20, 14/16, 18; §7 restricciones → Global Constraints, Tasks 6 (guard separado), 11 y 13 (fuera de buscador/contadores/analítica), 7/11 (sin logs), Rulings 20 (límites), 15/16/19/20 (375 px, 44 px); §9 llamadas del autor → Rulings 6–8, 12, 19, Tasks 9 y 18, y el cuerpo del PR 1 las pide confirmar.
- **Tipos:** `HechosCaso`, `Relacion`, `Capacidad`, `Persona` (Task 4) son los que usan las Tasks 6, 9 y 18; `ContextoCasos` (Task 6) en 7–10 y 18; `CasoParaReportante` y `MiCasoEnLista` (Task 7) en 14 y 16; `FilaBandeja`, `VistaRecepcion`, `VistaAtencion` (Task 9) en 19 y 20; `Adjunto` (Task 5) en 8 y 9; `RUTA_CASOS` (Task 3) en 13 y 18.
- **Proporción:** el plan fija tablas, firmas, reglas y aserciones; los cuerpos (SQL, acciones, componentes) los escribe el ejecutor.
