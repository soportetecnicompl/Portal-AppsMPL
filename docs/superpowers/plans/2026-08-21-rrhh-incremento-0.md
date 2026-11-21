# RRHH Incremento 0 (Cimientos) — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar en pie el piso de permisos y catálogos del módulo de Recursos Humanos —los tres permisos nuevos de `portal_roles` visibles en el admin, los cinco roles de rrhh, los catálogos de departamentos y puestos, la capa organizacional de `employees` y el guard con alcance obligatorio— sin romper nada de IT Manager, que está en producción.

**Architecture:** El alcance (`todos` | `equipo` | `propio`) es un tipo **marcado** que solo `lib/rrhh/alcance.ts` puede producir, y es parámetro obligatorio de toda consulta de `lib/rrhh/queries.ts`: olvidar el filtro es un error de compilación, no una convención. La lógica pura del alcance vive separada del guard (`alcance.ts` sin `server-only`) para que la parte más delicada sea testeable con vitest. `employees` gana solo la capa organizacional; nada de compensación entra en este incremento. La columna `dept` se conserva y se rellena por trigger `BEFORE` desde `departamento_id`, porque dos consultas en producción la nombran explícitamente en un select anidado.

**Tech Stack:** Next.js 15 (App Router, Server Components y server actions), TypeScript, Supabase (PostgREST + service role key, migraciones aplicadas a mano en el SQL Editor), Tailwind con tokens Merlin, lucide-react, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md` (§2 decisiones, §5 modelo de datos, §6 permisos y alcance, §9 incrementos)

## Global Constraints

- **Rama:** `claude/hr-module-brainstorm-7kw9dg`. **Nunca commitear en `main`: auto-despliega a producción en Vercel.**
- **Autor de commits:** `MPL Soporte Tecnico <soportetecnico@mpl.hn>`. El `user.email` del repo es otro, así que cada commit va con `git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit …`. Trailer: `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- **Idioma:** interfaz, comentarios y mensajes de commit en español. Identificadores nuevos de `lib/rrhh/` en español (`alcance`, `colaborador`); los de tablas y columnas existentes se respetan como están (`employees`, `dept`).
- **Estilo visual:** tokens Merlin (`brand-*`, `ink-*`, `page`, `error-*`, `success-*`, `warning-*`, `info-*`) e iconos de `lucide-react`. **No** usar colores Tailwind por defecto (`bg-blue-500`, `text-gray-600`) ni emojis en la interfaz.
- **Verificación:** la tríada es `npm test`, `npx tsc --noEmit` y `npm run build`, **en ese orden**. `npm run lint` **no se usa**: no hay config de ESLint y `next lint` abre un prompt interactivo que cuelga. `npx tsc --noEmit` no es opcional: `vitest.config.ts` solo incluye `lib/**/*.test.ts`, así que un cambio de tipos puede pasar los tests y romper la compilación — ya pasó una vez en este repo.
- **Línea base a preservar (medida el 2026-08-21):** `npm test` → 10 archivos, **131 tests en verde**. `npx tsc --noEmit` → **exit 0**. Ninguna tarea puede bajar de ahí.
- **ORDEN DE DESPLIEGUE ESTRICTO — no es cosmético.** `components/portal-admin/users-view.tsx:336` hace `value={currentRole ?? roles[roles.length - 1].value}`, un indexado sin guarda. Hoy es inalcanzable porque rrhh cae en el bucket "Próximamente" (`p.url === '#'`, L251) y su toggle está deshabilitado. **En el instante en que `lib/portales.ts` cambie `url: '#'` por una ruta real, rrhh salta al bucket activo y, si sus roles no están sembrados, `/portales/admin/usuarios` deja de renderizar para cualquier usuario con una fila de acceso a rrhh** — justo la pantalla que se necesita para arreglarlo. Por eso el cambio de `url` es la Task 6 y no la Task 1.
- **Las migraciones se aplican a mano** en el SQL Editor de Supabase (no hay CI, no hay `supabase db push` en ningún script). Toda migración debe ser **idempotente** (`add column if not exists`, `create table if not exists`, `drop trigger if exists` antes de `create trigger`, e `insert … select … where not exists` en vez de `on conflict`). Según `PENDIENTES.md`, la migración de Fase 0 puede **no** haber corrido en la Supabase de la nube: nunca asumir que `can_approve` ya existe.
- **`supabase/schema.sql` no se toca.** Es byte-idéntico a `20240101000000_init.sql` y no contiene `tickets`, `portal_users`, `portal_roles` ni nada de reclamos: quedó abandonado hace 8 migraciones. La fuente de verdad son las migraciones numeradas. Editarlo da falsa sensación de completitud.
- **Nada de compensación en este incremento.** Ni salario, ni banda salarial, ni RTN, ni IHSS, ni cuenta bancaria — en ninguna tabla, ni siquiera "para después". `lib/it-manager/queries.ts` hace `select('*')` sobre `employees` en cinco lugares (§2 del spec).
- **Prohibido `app/api/rrhh/*`.** El matcher de `middleware.ts` es `["/((?!api|_next/static|…).*)"]`: **excluye `api`**, y ahí tampoco llega el `layout.tsx`. Un route handler quedaría con la service role key y sin ningún guard. Todo por server actions y server components.
- **No usar `select('*')` desde `lib/rrhh/`**: enumerar columnas con una constante `COLUMNAS_COLABORADOR`. Es la única defensa contra que una columna sensible del Incremento 1 se filtre por omisión.
- **`apps/IT-Manager/MPL_IT_Manager.html` no se toca.** Es un prototipo autónomo con su propia copia de los 44 empleados en localStorage; ningún archivo del proyecto Next lo referencia. Es una tercera copia de la lista de departamentos que va a divergir, y eso es aceptable en este incremento.

### Hechos del código verificados que este plan da por ciertos

| Hecho | Dónde | Consecuencia |
|---|---|---|
| `can_approve` existe en la BD pero **no** en `PortalRoleDB`, ni en los 3 arrays de `roles-view.tsx`, ni en las 2 firmas de `actions.ts` | `20260707_fase0_…sql:8-9` vs `types.ts:34-37`, `roles-view.tsx:31-36,71-76,187-192`, `actions.ts:69-79,93-101` | Columna huérfana: solo se puede fijar por SQL crudo. Task 1 la arregla en la misma pasada. |
| `createPortalRole` hace `insert({...data})` con `data` tipado a 4 columnas | `actions.ts:69-87` | Un rol creado desde la UI nace con `can_approve=false` sin forma de corregirlo desde la app. |
| `updatePortalRole` usa `Partial<>` y `update({...data})` | `actions.ts:93-106` | Editar un rol **no** pisa las columnas ausentes. El INSERT/UPDATE **no** enumera columnas: las columnas nuevas rompen la **compilación** en las 2 firmas, no el SQL. Es donde queremos el error. |
| `roles.at(-1)?.value ?? 'viewer'` es el rol por defecto al otorgar acceso | `users-view.tsx:132`, ordenado por `(portal_id, created_at)` en `queries.ts:46-49` | Los seeds existentes usan un `INSERT` multi-fila donde `now()` es constante en la transacción: con `created_at` empatado el orden es **indeterminado** en Postgres. El seed de rrhh debe fijar `created_at` explícitos y crecientes, con `colaborador` al final. |
| `UNIQUE(user_id, portal_id)` en `user_portal_access` | `20240110000000_portal_users.sql:19` | Un solo rol por usuario por portal. El alcance no puede derivarse de la unión de varios roles. |
| `PortalRole`, `DEFAULT_ROLES`, `PORTAL_ROLES`, `getPortalRoles()` son código muerto (cero imports) | `lib/portal-admin/types.ts:20-57` | Los roles de rrhh se crean **solo** por seed SQL. Tocar esos arrays es trabajo desperdiciado. |
| `employees.email` y `portal_users.email` son ambos `text unique` **sin ninguna FK entre ellos** | `init.sql:11`, `portal_users.sql:5` | El correo normalizado es la única llave para resolver el alcance. `rrhh@mpl.hn` está en `employees` (`supabase/seed.sql`) pero **no** en `portal_users`. |
| `/portales/admin/*` exige `is_super_admin` estricto | `app/portales/admin/layout.tsx:13-14` | Solo `soportetecnico@mpl.hn` puede sembrar roles y dar el grant. Ningún `admin_rrhh` puede autoasignarse permisos. |
| `getTickets()` y la página de costos nombran `dept` en un select anidado y devuelven `data ?? []` | `ticket-queries.ts:7`, `costs/page.tsx:10,13` | Si `dept` desapareciera, **no hay error**: la cola de tickets y el reporte de costos se muestran vacíos en silencio. Por eso `dept` se conserva y se rellena. |
| `costs-view.tsx:116` agrupa por `a.employee?.dept \|\| 'Sin departamento'` | idem | Única lectura de `dept` que alimenta un cálculo. Hoy 31 de 44 empleados caen en "Sin departamento". |
| Padrón real en `seed.sql`: **44 filas, 31 con `dept` vacío (70,5%)**, 13 con valor en 10 valores distintos, y `Producción` convive con `Producción TGA` | `supabase/seed.sql`-51` | Un trigger que resuelva `dept → departamento_id` por nombre dejaría el 70% en NULL y haría match cruzado en "Producción". El backfill es un paso de datos de una pasada, no un trigger. |
| `dept` se escribe como **texto libre en dos `<input>`**, y `''` es el default del formulario y de la columna | `employees-view.tsx:66,636`; `onboarding-wizard.tsx:221-223` | Son dos formularios, no uno. Todo backfill debe tratar `''` y `NULL` como el mismo caso (`nullif(btrim(dept),'')`). |
| `createEmployee(form as Omit<Employee,…>)` y `updateEmployee(selected.id, form)` | `employees-view.tsx:337,341` | El `as` y el paso de una **variable** apagan el chequeo de propiedades en exceso: el compilador **no** defiende ese formulario. El literal de `onboarding-wizard.tsx:83-91` sí. |
| Realtime está suscrito a `employees` con `event:'*'` y dispara `router.refresh()` | `realtime-provider.tsx:13`, montado en `it-manager/layout.tsx` | El trigger debe ser `BEFORE` y mutar solo `NEW`. Un `AFTER` que haga `update employees` genera un segundo evento: doble refresh en todos los navegadores abiertos y riesgo de recursión. |
| Ya existe `employees_updated_at BEFORE UPDATE ON employees` | `init.sql` (final) | Dos triggers `BEFORE UPDATE` en la misma tabla se ejecutan en **orden alfabético** por nombre. Elegir el nombre a conciencia. |
| `ALTER DEFAULT PRIVILEGES … GRANT ALL ON TABLES TO anon` | `20240102000000_grants.sql:4-13` | Las tablas nuevas heredan lectura para la clave anónima. Los catálogos se crean con `enable row level security` y **cero políticas** (solo la service key entra), como la migración más reciente de reclamos. |
| Cero tests tocan `portal-admin`; `lib/portales.test.ts:32` asserta ids y orden pero **no** la `url` de rrhh | `lib/portales.test.ts:30-34,74-83` | Cambiar la `url` no rompe ningún test — y tampoco hay red de seguridad. Por eso la regresión de `can_approve` pasó desapercibida. |

### Bug preexistente encontrado durante la planificación (fuera de alcance)

`lib/it-manager/ticket-actions.ts:68-80` — `createTicketPublic` recibe `sede: string` y hace `.insert({ ...data, status: 'abierto', notes: \`Sede: ${data.sede}\` })`. La tabla `tickets` **no tiene columna `sede`** (verificado: cero coincidencias en todas las migraciones), así que el spread la filtra al INSERT y el formulario público de `/portales/soporte` debe estar fallando con `PGRST204` en cada envío. La intención era guardarla en `notes`. Se arregla con una línea: `const { sede, ...rest } = data`. **No entra en este incremento** — se anota para reportarlo aparte y no ampliar el alcance.

---

### Task 1: Los tres permisos de `portal_roles`, visibles en el admin

Arregla la columna huérfana `can_approve` y agrega `can_payroll` y `can_see_compensation` en la misma pasada, para no dejar tres columnas invisibles en la tabla que controla el acceso a los salarios.

**Files:**
- Create: `supabase/migrations/20260821000000_rrhh_permisos.sql`
- Modify: `lib/portal-admin/types.ts`, `lib/portal-admin/actions.ts`, `components/portal-admin/roles-view.tsx`
- Test: `lib/portal-admin/permisos.test.ts` (primer test de `portal-admin` del repo)

**Interfaces:**
- Produces: `PortalRoleDB` con `can_approve?`, `can_payroll?`, `can_see_compensation?` (**opcionales**, no `boolean`) y `COLUMNAS_PERMISO: readonly string[]` como única fuente de verdad de la lista.
- Consumes: nada nuevo. Task 5 lee estas tres columnas desde el guard.

- [ ] **Step 1: Escribir el test que falla**

El test no puede tocar la BD (no hay mocks de Supabase en el repo). Testea el invariante que la regresión de `can_approve` violó: que la lista de columnas de permiso y las claves del tipo no se separen.

```ts
// lib/portal-admin/permisos.test.ts
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { COLUMNAS_PERMISO } from './types'

describe('COLUMNAS_PERMISO', () => {
  it('cubre las 7 columnas de permiso', () => {
    expect([...COLUMNAS_PERMISO].sort()).toEqual([
      'can_approve', 'can_create', 'can_delete', 'can_edit',
      'can_payroll', 'can_see_compensation', 'can_ticket',
    ])
  })

  // Es el test que habría atrapado la regresión de can_approve.
  it('cada columna tiene su toggle en la pantalla de roles', () => {
    const vista = readFileSync('components/portal-admin/roles-view.tsx', 'utf8')
    for (const col of COLUMNAS_PERMISO) {
      expect(vista, `${col} no aparece en roles-view.tsx`).toContain(col)
    }
  })

  // Sin esto, un rol creado desde la UI nace con la columna en false y sin forma de corregirla.
  it('cada columna viaja en las firmas de las server actions', () => {
    const acciones = readFileSync('lib/portal-admin/actions.ts', 'utf8')
    for (const col of COLUMNAS_PERMISO) {
      expect(acciones, `${col} no aparece en actions.ts`).toContain(col)
    }
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npx vitest run lib/portal-admin/permisos.test.ts`
Expected: FAIL — `COLUMNAS_PERMISO` no existe todavía.

- [ ] **Step 3: La migración**

`supabase/migrations/20260821000000_rrhh_permisos.sql`. `can_approve` se re-agrega **a propósito**: `PENDIENTES.md` dice que la Fase 0 puede no haber corrido en la nube, y `add column if not exists` es gratis y elimina la dependencia.

```sql
-- RRHH Incremento 0 (A) — permisos nuevos en portal_roles.
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- can_approve se re-agrega porque 20260707_fase0 puede no haber corrido en la nube.
alter table portal_roles
  add column if not exists can_approve boolean not null default false;

-- "Puede editar" y "puede ver sueldos" son cosas distintas: por eso son dos columnas.
-- can_see_compensation NO habilita ver el propio salario (eso sale del alcance 'propio');
-- habilita ver la compensación DE OTROS.
alter table portal_roles
  add column if not exists can_payroll          boolean not null default false,
  add column if not exists can_see_compensation boolean not null default false;
```

- [ ] **Step 4: Aplicar la migración y confirmar las 7 columnas**

Correr el archivo en el SQL Editor. Expected: "Success". Confirmar con:
```sql
select column_name from information_schema.columns
where table_name = 'portal_roles' and column_name like 'can_%' order by 1;
```
Expected: exactamente 7 filas.

- [ ] **Step 5: `lib/portal-admin/types.ts`**

Agregar las tres a `PortalRoleDB` **como opcionales** y exportar `COLUMNAS_PERMISO`. Opcionales porque las migraciones se aplican a mano: declararlas `boolean` requerido hace que TypeScript prometa un booleano donde en runtime puede llegar `undefined`, y obliga a cada consumidor a decidir un fallback explícito. De paso desaparece el cast `as unknown as` de `ordenes-trabajo/layout.tsx:31`.

**No tocar** `PortalRole`, `DEFAULT_ROLES`, `PORTAL_ROLES` ni `getPortalRoles`: son código muerto.

- [ ] **Step 6: `lib/portal-admin/actions.ts` — las dos firmas**

Agregar las tres claves a la firma de `createPortalRole` (L69-79) y a la de `updatePortalRole` (L93-101). **No** tocar el `insert`/`update`: hacen spread y ya las propagan.

- [ ] **Step 7: `components/portal-admin/roles-view.tsx` — los tres arrays**

Son tres ediciones en el mismo archivo, y olvidar cualquiera produce un fallo silencioso **distinto**: sin L71-76 el toggle no tiene estado; sin L187-192 no hay botón; sin L31-36 la tarjeta no lo muestra.

- L31-36 (`PermChips`): tres chips nuevos.
- L71-76 (estado del modal): `can_approve: editing?.can_approve ?? false` y las otras dos. Esto las propaga solas a `toggle()` (L88-90) y al submit (L100, L103), que hacen spread.
- L187-192 (grilla de toggles): tres entradas con icono de `lucide-react` y descripción. Sugerencia de iconos: `CheckCircle2` (aprobar), `Banknote` (planilla), `EyeOff` (ver compensación).

Las descripciones son la única señal que el super admin va a leer: `app/portales/admin/usuarios/page.tsx:8-15` descarta todas las banderas y deja solo el texto.

- [ ] **Step 8: Verificar**

Run: `npx vitest run lib/portal-admin/permisos.test.ts && npm test && npx tsc --noEmit`
Expected: el test nuevo en verde, **131 + 3 tests** en verde, `tsc` exit 0.

- [ ] **Step 9: Verificación manual**

Abrir `/portales/admin/roles` (ya abre en RRHH: `roles-view.tsx:291-292` selecciona `availablePortals[0]` y rrhh es el primero de `portales`). Editar cualquier rol de IT Manager. Expected: **7 toggles, no 4**. Guardar y reabrir: los valores persisten.

- [ ] **Step 10: Commit**

`fix(admin): exponer can_approve y agregar los permisos de planilla y compensacion`

---

### Task 2: Catálogos, capa organizacional de `employees` y backfill

**PRECONDICIÓN:** Task 1 aplicada en la nube.

**Files:**
- Create: `supabase/migrations/20260821000001_rrhh_catalogos.sql`
- Modify: `lib/it-manager/types.ts`
- Test: `lib/rrhh/normalizar.test.ts`

**Interfaces:**
- Produces: tablas `rrhh_empresas`, `rrhh_departamentos` y `rrhh_puestos`; columnas `empresa_id`, `departamento_id`, `puesto_id`, `jefe_id`, `tipo_contrato`, `estado_laboral` en `employees`; `normalizarNombre()` en `lib/rrhh/normalizar.ts`.
- Consumes: `employees.dept` (solo lectura, para el backfill).

**Notas de alcance — dos columnas se adelantan a este incremento:**

- **`jefe_id`** está en el Incremento 1 del spec (§5.1), pero es el **único** insumo del alcance `equipo`. Sin ella el rol `jefatura` existe y no ve a nadie, o sea que el escalón intermedio del piso de permisos queda inerte. **Decidido y aprobado** (ver Decisiones resueltas).
- **`empresa_id`** no estaba en el spec original: el demo de Legadmi reveló que **MPL son tres empresas** (MPL Asesores con 39 en nómina, más dos con ~3 cada una — spec §12.2). Es una columna de la capa organizacional, o sea de este incremento. Agregarla después obliga a migrar cada fila de `employees`, `rrhh_departamentos` y `rrhh_puestos`, y a revisar cada consulta ya escrita. Ahora es un catálogo de tres filas, una columna nulable y un backfill trivial. **El resto del multi-empresa —planillas separadas, numeración y logo por empresa— es del Incremento 5, no de este.**

- [ ] **Step 1: Escribir el test que falla**

El normalizador es la única lógica pura de esta tarea, y decide si el backfill fusiona o duplica. Los datos reales llevan tildes y eñes (`Producción`, `Daños`) y los escribió gente a mano.

```ts
// lib/rrhh/normalizar.test.ts
import { describe, it, expect } from 'vitest'
import { normalizarNombre } from './normalizar'

describe('normalizarNombre', () => {
  it('iguala mayúsculas, espacios de sobra y tildes', () => {
    expect(normalizarNombre('  Producción ')).toBe('produccion')
    expect(normalizarNombre('PRODUCCION')).toBe('produccion')
    expect(normalizarNombre('Daños')).toBe('danos')
  })

  it('trata la cadena vacía y el nulo como el mismo caso', () => {
    expect(normalizarNombre('')).toBe('')
    expect(normalizarNombre('   ')).toBe('')
    expect(normalizarNombre(null)).toBe('')
  })

  // 'Producción' y 'Producción TGA' coexisten en el padrón real: NO deben fusionarse.
  it('no fusiona nombres que solo comparten prefijo', () => {
    expect(normalizarNombre('Producción TGA')).not.toBe(normalizarNombre('Producción'))
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npx vitest run lib/rrhh/normalizar.test.ts` → FAIL, no existe el módulo.

- [ ] **Step 3: `lib/rrhh/normalizar.ts`**

`normalizarNombre(v: string | null): string` → `NFD`, quitar diacríticos, `toLowerCase()`, `trim()`, colapsar espacios internos. La migración replica la misma regla en SQL para que catálogo y backfill comparen igual.

- [ ] **Step 4: La migración**

`supabase/migrations/20260821000001_rrhh_catalogos.sql`. Orden obligatorio (hay FKs cruzadas): departamentos → puestos → columnas de `employees` → backfill. **El trigger no va aquí**: va en la Task 7, junto con la conversión de los formularios, para no abrir una ventana en la que el trigger pise lo que el usuario teclea.

Puntos que no son negociables:

- `rrhh_empresas`: `nombre`, `razon_social`, `rtn`, `activo`. Tres filas sembradas, con MPL Asesores como la principal. **Sin datos de compensación** — el logo para los documentos y la numeración de planilla son del Incremento 5.
- `rrhh_departamentos`: `empresa_id uuid references rrhh_empresas(id)`, `nombre` (unique sobre el nombre normalizado **por empresa**, no global: dos empresas pueden tener su propio "Contabilidad"), `sede text check (sede in ('TGU','SPS','OS','CHL',''))` — espejo exacto del union de `types.ts:1`, sin abrir un segundo catálogo de sedes —, `jefe_id uuid references employees(id) on delete set null`, `centro_costo`, `activo`.
- `rrhh_puestos`: `nombre`, `descripcion`, `departamento_id`, `activo`. **Sin banda salarial**: es dato de compensación y este incremento no la toca (Global Constraints). Se agrega en el Incremento 1, junto al permiso que la protege.
- Columnas en `employees`: `empresa_id`, `departamento_id`, `puesto_id`, `jefe_id` (todas `uuid null` con FK `on delete set null`), `tipo_contrato text`, `estado_laboral text`. **Todas nulables o con default**, porque `createEmployee` inserta el objeto del formulario tal cual y una columna `not null` sin default rompería el alta desde IT Manager.
- `check (jefe_id is null or jefe_id <> id)`: corta el auto-ciclo. **No** corta el ciclo de dos (A jefe de B, B jefe de A); de eso se encarga el `Set` de visitados de la Task 4.
- Índices: `employees(jefe_id)` —lo camina el alcance `equipo`—, `employees(departamento_id)`, `employees(empresa_id)`, y el unique de `(empresa_id, nombre_normalizado)` del catálogo de departamentos.
- **RLS: `enable row level security` con CERO políticas** en las dos tablas nuevas. `20240102000000_grants.sql` hizo `ALTER DEFAULT PRIVILEGES … GRANT ALL ON TABLES TO anon`, así que sin RLS el catálogo nace legible con la clave anónima que ya viaja al navegador. Con la service key el servidor sigue leyendo igual.
- Trigger `set_updated_at` en las dos tablas nuevas, con `drop trigger if exists` antes (el estilo `create trigger` del repo no es idempotente).
- Backfill como **paso de datos de una pasada**: sembrar las tres empresas, poner `empresa_id` de MPL Asesores en las 44 filas existentes (los ~6 de las otras dos empresas los reasigna RRHH desde la pantalla de la Task 5 — el sistema no tiene hoy el dato de quién pertenece a cuál), crear un departamento por cada valor distinto de `nullif(btrim(dept),'')` normalizado, y ligar cada empleado. Debe dejar auditable cuántas filas resolvió.

- [ ] **Step 5: Aplicar y auditar el backfill**

Correr en el SQL Editor. Luego:
```sql
select count(*) filter (where departamento_id is not null) as ligados,
       count(*) filter (where departamento_id is null)     as sin_ligar,
       count(*)                                            as total
from employees;
select nombre, sede from rrhh_departamentos order by nombre;
```
Expected contra el padrón de `seed.sql`: **13 ligados, 31 sin ligar, 44 total**, y **10 departamentos** creados, entre ellos `Producción` y `Producción TGA` como filas **separadas**. Y `select count(*) from employees where empresa_id is null` → **0**: las 44 quedan en MPL Asesores. Si en la nube los números difieren del seed, anotarlos: son el inventario real que RRHH va a limpiar en la Task 5.

- [ ] **Step 6: `lib/it-manager/types.ts`**

Agregar a la interfaz `Employee`: `empresa_id: string | null`, `departamento_id: string | null`, `puesto_id: string | null`, `jefe_id: string | null`, `tipo_contrato: string`, `estado_laboral: string`.

Declararlas **requeridas** (sin `?`) es deliberado: hace saltar el error en `onboarding-wizard.tsx:83-91`, que es un literal de objeto y el único sitio de escritura que el compilador defiende. El otro formulario (`employees-view.tsx:337,341`) usa `as` y una variable, así que ahí TypeScript no protege y hay que revisarlo a mano.

- [ ] **Step 7: Arreglar los sitios de escritura que el compilador señale**

`npx tsc --noEmit` va a marcar `onboarding-wizard.tsx`. Añadir los seis campos a `NewEmpData` y al literal de `createEmployee` con sus valores neutros (`null`, `''`). **Y a mano**, sin ayuda del compilador: añadir `departamento_id` al prefill de `openEdit()` en `employees-view.tsx:316`. Si se omite, **cada edición de un empleado borraría su `departamento_id`**, porque el objeto `form` viaja completo al `update`.

- [ ] **Step 8: Verificar**

Run: `npm test && npx tsc --noEmit && npm run build`
Expected: 134 + 3 tests en verde, `tsc` exit 0, build limpio.

- [ ] **Step 9: Commit**

`feat(rrhh): catalogos de empresas departamentos y puestos y capa organizacional`

---

### Task 3: Seed de los cinco roles de rrhh

**PRECONDICIÓN:** Task 1 desplegada **en código** (los toggles existen). Si se siembran los roles antes, nacen con `can_payroll=false` sin forma de corregirlo desde la app — el bug de `can_approve`, repetido.

**Files:**
- Create: `supabase/migrations/20260821000002_rrhh_roles.sql`

- [ ] **Step 1: La migración**

Patrón `insert … select … where not exists`, igual que la Fase 0.

**Los `created_at` van explícitos y crecientes, no `now()`.** Motivo concreto: `getAllPortalRoles()` ordena por `(portal_id, created_at)` y `users-view.tsx:132` asigna `roles.at(-1)` como rol por defecto al prender el toggle de acceso. Los seeds anteriores usan un `INSERT` multi-fila donde `now()` es constante dentro de la transacción: con `created_at` empatado el orden es **indeterminado** en Postgres. Si `admin_rrhh` quedara última, **un click otorgaría la planilla y los salarios de toda la empresa**. Con `colaborador` de última, un click otorga siempre el mínimo privilegio.

| key | label | color | create | edit | delete | ticket | approve | payroll | see_comp |
|---|---|---|---|---|---|---|---|---|---|
| `admin_rrhh` | Administrador RRHH | red | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `analista_rrhh` | Analista de RRHH | blue | ✓ | ✓ | — | ✓ | — | — | ✓ |
| `auditor` | Auditor | amber | — | — | — | — | — | — | ✓ |
| `jefatura` | Jefatura | purple | ✓ | — | — | — | ✓ | — | — |
| `colaborador` | Colaborador | gray | — | — | — | — | — | — | ✓ |

Colores según la convención ya establecida en los seeds: `red` = admin en los 4 portales, `blue` = rol operativo, `purple` = aprobador (igual que el `aprobador` de Órdenes de Trabajo — la jefatura aprueba), `gray` = mínimo privilegio, `amber` estaba libre. `amber`, `purple` y `gray` ya existen en `ROLE_COLORS` y en el array `COLORS` de `roles-view.tsx:53`, así que no hay que tocar ninguno de los dos.

Las `description` deben decir **explícitamente** si el rol ve compensación (p. ej. "Ve la compensación de toda la empresa"): es el único texto que el super admin va a leer al otorgar el acceso.

Dos filas de esta tabla vienen de decisiones tomadas, no del spec original:

- **`jefatura` lleva `can_create`**, para que pueda registrar la solicitud de alguien de su equipo que no tiene cuenta. Sigue **sin** `can_edit`, `can_delete` ni `can_ticket`, y sin ver compensación: aprueba y captura, nada más.
- **`colaborador` lleva `can_see_compensation`**, que combinado con su alcance `propio` significa exactamente "ve la suya y solo la suya". El permiso dice qué columnas se leen; el alcance, de quién.

- [ ] **Step 2: Aplicar y verificar el orden**

```sql
select key, label, can_payroll, can_see_compensation, created_at
from portal_roles where portal_id = 'rrhh' order by created_at;
```
Expected: 5 filas, `colaborador` **última**, `created_at` distintos y crecientes.

- [ ] **Step 3: Verificación manual**

Abrir `/portales/admin/roles`. Expected: abre en RRHH mostrando **5 roles** (antes decía "0 roles"), cada uno con sus 7 toggles reflejando la tabla.

- [ ] **Step 4: Commit** — `feat(rrhh): roles del portal con orden explicito de created_at`

---

### Task 4: `lib/rrhh/{types,permissions,alcance}.ts` — la lógica pura

**Files:**
- Create: `lib/rrhh/types.ts`, `lib/rrhh/permissions.ts`, `lib/rrhh/alcance.ts`
- Test: `lib/rrhh/permissions.test.ts`, `lib/rrhh/alcance.test.ts`

**Interfaces:**
- Produces: `RrhhRole`, `Perms`, `buildPerms`, `rolDeClave`, `ROL_MINIMO`, `ROL_SUPER_ADMIN`; `Alcance` (**tipo marcado**), `alcanceTodos`, `alcanceEquipo`, `alcancePropio`, `cadenaDeMando`, `LIMITE_PADRON`.
- Consumes: nada. Estos tres archivos **no** importan `server-only` ni Supabase — es lo que los hace testeables.

Por qué `alcance.ts` va separado de `guard.ts` aunque el spec §6 los junte: `guard.ts` lleva `import 'server-only'` y hace tres consultas más `auth()`. En este repo eso es intesteable (vitest corre en `node`, sin jsdom y sin un solo mock de Supabase). Si el alcance vive dentro del guard, **la parte más delicada del incremento no tiene ni un test**. `guard.ts` re-exporta el tipo para que la ruta de import del spec siga siendo válida.

- [ ] **Step 1: Escribir los tests que fallan**

```ts
// lib/rrhh/alcance.test.ts  (extracto de los casos que importan)
import { describe, it, expect } from 'vitest'
import { cadenaDeMando, alcanceEquipo, LIMITE_PADRON } from './alcance'

describe('cadenaDeMando', () => {
  it('incluye a la jefatura y baja por todos los niveles', () => {
    const aristas = [
      { id: 'jefa', jefe_id: null }, { id: 'a', jefe_id: 'jefa' },
      { id: 'b', jefe_id: 'jefa' },  { id: 'nieto', jefe_id: 'a' },
      { id: 'ajeno', jefe_id: null },
    ]
    expect([...cadenaDeMando(aristas, 'jefa')].sort()).toEqual(['a', 'b', 'jefa', 'nieto'])
  })

  // El check de la migración corta jefe_id = id, pero NO el ciclo de dos.
  it('no se cuelga con un ciclo A<->B', () => {
    const aristas = [{ id: 'a', jefe_id: 'b' }, { id: 'b', jefe_id: 'a' }]
    expect([...cadenaDeMando(aristas, 'a')].sort()).toEqual(['a', 'b'])
  })

  it('una jefatura sin equipo se ve solo a sí misma', () => {
    expect([...cadenaDeMando([{ id: 'sola', jefe_id: null }], 'sola')]).toEqual(['sola'])
  })
})

describe('alcanceEquipo', () => {
  // Una jefatura siempre se incluye: la lista vacía solo puede ser un bug del resolvedor,
  // y `in('id', [])` se lee como "sin filtro".
  it('lanza con lista vacía', () => {
    expect(() => alcanceEquipo([])).toThrow()
  })
})
```

```ts
// lib/rrhh/permissions.test.ts  (extracto)
import { describe, it, expect } from 'vitest'
import { buildPerms, rolDeClave, ROL_MINIMO } from './permissions'

describe('rolDeClave', () => {
  it('baja cualquier clave desconocida al mínimo privilegio', () => {
    expect(rolDeClave('viewer')).toBe(ROL_MINIMO)   // users-view.tsx:132 puede escribir 'viewer'
    expect(rolDeClave('admin')).toBe(ROL_MINIMO)    // alguien va a crear 'admin' a mano
    expect(rolDeClave(null)).toBe(ROL_MINIMO)
  })
})

describe('buildPerms', () => {
  it('solo admin_rrhh corre planilla', () => {
    expect(buildPerms('admin_rrhh').canPayroll).toBe(true)
    for (const r of ['analista_rrhh', 'jefatura', 'auditor', 'colaborador'] as const) {
      expect(buildPerms(r).canPayroll, r).toBe(false)
    }
  })

  it('la jefatura aprueba y captura, sin ver compensación', () => {
    const j = buildPerms('jefatura')
    expect(j.canApprove).toBe(true)
    expect(j.canCreate).toBe(true)    // registra la solicitud de su equipo
    expect(j.canEdit).toBe(false)
    expect(j.canSeeCompensation).toBe(false)
  })

  // 'Ve la propia' = permiso true x alcance 'propio'. No es un tercer valor del permiso.
  it('el colaborador ve compensación, y su alcance la limita a la suya', () => {
    expect(buildPerms('colaborador').canSeeCompensation).toBe(true)
    expect(buildPerms('colaborador').canCreate).toBe(false)
  })
})
```

- [ ] **Step 2: Correr y verificar que fallan** — `npx vitest run lib/rrhh/` → FAIL.

- [ ] **Step 3: `lib/rrhh/alcance.ts` — el tipo marcado**

Es el corazón del incremento:

```ts
declare const MARCA_ALCANCE: unique symbol
interface Marca { readonly [MARCA_ALCANCE]: 'lib/rrhh/alcance' }

export type Alcance =
  | ({ tipo: 'todos' } & Marca)
  | ({ tipo: 'equipo'; employeeIds: readonly string[] } & Marca)
  | ({ tipo: 'propio'; employeeId: string } & Marca)
```

La marca no existe en runtime y el único camino a un `Alcance` son las tres constructoras. **Probado con el compilador real** durante la planificación: `getColaboradores({ tipo: 'todos' })` da
`error TS2345: … Property '[MARCA_ALCANCE]' is missing in type '{ tipo: "todos"; }' but required in type 'Marca'.`
Sin la marca, la firma obligatoria no protege nada: el olvido pasa de error de compilación a literal de dos palabras.

`cadenaDeMando(aristas, raizId)` es **BFS iterativo con `Set` de visitados**, nunca recursivo: un ciclo A↔B cuelga la versión recursiva. Dejar la CTE recursiva equivalente escrita en el JSDoc como ruta de migración documentada.

`LIMITE_PADRON = 2000`: la caminata se hace en TypeScript sobre una sola consulta de dos columnas (~60 filas hoy, unos KB). Se eligió sobre una función RPC porque el repo no tiene ni un `.rpc()` y las migraciones se aplican a mano: una función ausente en la nube devuelve `data ?? []`, o sea **una jefatura viendo un equipo vacío sin ningún error**. El límite debe **lanzar**, no truncar: un alcance truncado esconde datos y nadie lo detecta.

- [ ] **Step 4: `lib/rrhh/permissions.ts`**

`buildPerms` es una tabla explícita `Record<RrhhRole, Perms>`, no una cadena de negaciones. Su regla: **nunca conceder más que el seed de la Task 3**. El fallback de código solo se usa cuando `portal_roles` no tiene la fila; si concediera más, una fila faltante escalaría privilegios en silencio en vez de degradarlos. `rolDeClave` normaliza y baja toda clave desconocida a `colaborador` — nunca `as RrhhRole`, que es lo que hacen los cuatro guards existentes.

"Ve compensación: solo la propia" del spec §6 **no** es un tercer valor del permiso: es `canSeeCompensation: true` × `alcance: 'propio'`. El permiso dice qué columnas se leen; el alcance, de quién.

- [ ] **Step 5: Verificar** — `npm test && npx tsc --noEmit`. Expected: ~40 tests nuevos en verde, total ~177, `tsc` exit 0.

- [ ] **Step 6: Commit** — `feat(rrhh): alcance con tipo marcado y matriz de permisos`

---

### Task 5: `lib/rrhh/{guard,queries,catalogos}.ts` y las pantallas de catálogos

**Files:**
- Create: `lib/rrhh/guard.ts`, `lib/rrhh/queries.ts`, `lib/rrhh/catalogos.ts`, `lib/rrhh/actions.ts`, `app/portales/rrhh/layout.tsx`, `app/portales/rrhh/page.tsx`, `app/portales/rrhh/departamentos/page.tsx`, `components/rrhh/departamentos-view.tsx`, `components/rrhh/puestos-view.tsx`
- Modify: nada

**Interfaces:**
- Produces: `requireRrhhPerms(): Promise<{ email, perms, alcance }>`.
- Consumes: `getPortalUserByEmail`, `getPortalRoleByKey` de `lib/portal-admin/queries`; todo lo de Task 4.

- [ ] **Step 1: `lib/rrhh/guard.ts`**

Molde de `lib/reclamos/guard.ts` (el patrón más reciente, el único con archivo dedicado e `import 'server-only'`), más:

- **`is_super_admin` se traduce a la clave `admin_rrhh`**, no a `'admin'`. Los otros cuatro módulos copian `roleKey = isSuperAdmin ? 'admin' : access.role`; aquí eso haría que `getPortalRoleByKey('rrhh','admin')` devuelva `null` y el super admin caiga **siempre** al fallback de código — un comportamiento decidido por accidente al elegir el nombre de la clave. Se expresa con una constante `ROL_SUPER_ADMIN`, para que el acoplamiento sea visible en vez de implícito.
- **`SUPER_ADMIN_VE_COMPENSACION = true`**, como constante exportada y no como efecto lateral de heredar el rol admin. Decidido y aprobado: el super admin ya administra `portal_roles` y `user_portal_access`, así que podría concedérselo en dos clics — negarlo sería teatro, no seguridad. La constante existe para que la decisión quede escrita y auditable en un solo lugar.
- El vínculo `portal_users → employees` es el **correo normalizado** (`trim().toLowerCase()`), con `.eq('email', normalizarEmail(email))`. **No** `.ilike()`: sin comodines parece un match exacto insensible a mayúsculas, pero trata `%` y `_` del correo como comodines.
- Los roles de alcance `todos` no necesitan fila en `employees`. Los de alcance `equipo` y `propio` **sí**, y si falta se lanza `ErrorRrhh('sin_vinculo')` con el correo en el mensaje. **No degradar a lista vacía**: en pantalla se lee como "no hay datos" y esconde una configuración incompleta.
- Las tres columnas nuevas se leen con `?? codigo.canX`, porque en `PortalRoleDB` son opcionales.

- [ ] **Step 2: `lib/rrhh/queries.ts` — la disciplina de firmas**

Toda función exportada recibe `Alcance` como **primer parámetro**, y una función privada `aplicarAlcance(q, alcance)` es el único lugar donde se traduce a un filtro de Supabase. Enumerar columnas con `COLUMNAS_COLABORADOR`, nunca `select('*')`.

Las funciones **lanzan** cuando Supabase devuelve error, en vez del `return (data ?? []) as T[]` que usa el resto del repo. Es una ruptura deliberada de la convención, y la justificación es concreta: ese patrón es exactamente el que hoy convertiría un error de esquema en una cola de tickets vacía sin mensaje (`ticket-queries.ts:7`). En un módulo de permisos, "no hay filas" y "la consulta falló" no pueden verse igual — una lista vacía se lee como "esta jefatura no tiene equipo". **Ver Pregunta Abierta 6.**

- [ ] **Step 3: `lib/rrhh/catalogos.ts` — sin alcance, a propósito**

Los catálogos son globales y **no** reciben `Alcance`. Forzar un alcance de relleno sobre un catálogo solo enseña al equipo a escribir `alcanceTodos()` decorativo, que es justo el hábito que la firma obligatoria quiere evitar. La resolución correo→employee tampoco va en `queries.ts`: corre **antes** de que exista un alcance —es lo que lo produce— y queda privada dentro de `guard.ts`.

- [ ] **Step 4: La ruta y el layout**

`app/portales/rrhh/layout.tsx` con el guard y la franja de rol, imitando `it-manager/layout.tsx` (incluido `ROLE_COLORS[dbRole.color] ?? ROLE_COLORS.gray`: el color del rol no es decorativo, es el color de esa franja). `page.tsx` entrega los catálogos, que es lo que este incremento realmente produce — no un placeholder.

- [ ] **Step 5: La pantalla que limpia el backfill**

El backfill de la Task 2 deja departamentos derivados de texto libre: `Producción` y `Producción TGA` como filas separadas, y 31 empleados sin ligar. Esta pantalla es donde RRHH **fusiona, renombra y asigna** — con `normalizarNombre` avisando de colisiones antes de crear un duplicado, y una vista de "empleados sin departamento" para resolverlos. Es parte real del incremento y es lo que suele olvidarse.

También es donde RRHH **reasigna la empresa** de los ~6 colaboradores que no son de MPL Asesores. El backfill los deja todos en la empresa principal porque el sistema no tiene hoy el dato de quién pertenece a cuál; es un dato que solo RRHH conoce.

- [ ] **Step 6: Verificar** — `npm test && npx tsc --noEmit && npm run build`.

- [ ] **Step 7: Commit** — `feat(rrhh): guard con alcance obligatorio y pantallas de catalogos`

---

### Task 6: Sacar RRHH de "Próximamente"

**PRECONDICIÓN CRÍTICA:** Tasks 1, 2, 3 **aplicadas en la nube** y Task 5 desplegada. Este es el paso que rompe `/portales/admin/usuarios` si los roles no están sembrados (ver Global Constraints).

**Files:**
- Modify: `lib/portales.ts`, `components/portal-admin/users-view.tsx`
- Test: `lib/portales.test.ts`

- [ ] **Step 1: El test que falla**

```ts
it('rrhh apunta a su ruta real', () => {
  const rrhh = portales.find(p => p.id === 'rrhh')
  expect(rrhh?.url).toBe('/portales/rrhh')
})
```
Run → FAIL (hoy es `'#'`). Ningún test existente asserta la `url` de rrhh, así que este es la primera red de seguridad.

- [ ] **Step 2: `lib/portales.ts`**

Cambiar `url: '#'` por `url: '/portales/rrhh'`. Es el único cambio necesario: `users-view.tsx:234/251` y `portal-card.tsx:12` particionan por `url !== '#'`, así que RRHH sale solo del bucket "Próximamente" y su toggle de acceso se puede encender.

Ajustar también la `descripción`, que hoy promete "nómina, vacaciones y beneficios" — nada de eso existe en el Incremento 0. Algo como "Expediente del personal, departamentos y puestos" describe lo que hay.

- [ ] **Step 3: Blindar el indexado sin guarda**

`components/portal-admin/users-view.tsx:336`: cambiar `roles[roles.length - 1].value` por `roles.at(-1)?.value ?? ''`. Cuesta una línea y elimina para siempre la dependencia entre el orden de despliegue y que la pantalla de usuarios renderice.

- [ ] **Step 4: Verificar** — `npm test && npx tsc --noEmit && npm run build`.

- [ ] **Step 5: Verificación manual, en este orden**

1. `/portales` → la tarjeta de RRHH ya no dice "Próximamente" y abre.
2. `/portales/admin/usuarios` → **carga sin error** (es el escenario del crash), y RRHH aparece en el bloque activo con su `<select>` de 5 roles.
3. Prender el toggle de RRHH para un usuario de prueba → el rol que se asigna es **`colaborador`**, no `admin_rrhh`.
4. `/portales/rrhh` con un usuario sin acceso → redirige a `/portales?sin_acceso=rrhh` y el aviso dice **"Recursos Humanos"**, no `rrhh` (lo resuelve `buscarPortalPorId`).

- [ ] **Step 6: Commit** — `feat(rrhh): apuntar el modulo a su ruta y blindar el selector de roles`

---

### Task 7: Sincronización `departamento_id → dept` y los dos formularios

**PRECONDICIÓN:** Task 2 aplicada.

El trigger y la conversión de los formularios van en la **misma tarea** a propósito: si el trigger llegara primero, un técnico editando un empleado ya ligado vería su texto reescrito en el mismo `statement`, sin explicación.

**Files:**
- Create: `supabase/migrations/20260821000003_rrhh_sync_dept.sql`
- Modify: `components/it-manager/employees-view.tsx`, `components/it-manager/onboarding-wizard.tsx`

- [ ] **Step 1: El trigger**

`BEFORE INSERT OR UPDATE ON employees`, mutando **solo `NEW.dept`**. Tres condiciones:

1. **`BEFORE`, nunca `AFTER`.** Realtime está suscrito a `employees` con `event:'*'` y dispara `router.refresh()` en todos los navegadores abiertos. Un `AFTER` que haga `update employees` genera un segundo evento por cada guardado: doble refresh y riesgo de recursión.
2. **Solo escribe cuando `departamento_id` no es nulo.** Jamás `set dept = null`: eso vaciaría el `dept` de los 31 empleados sin ligar y colapsaría el reporte "Por Departamento" en una sola barra.
3. **El nombre importa.** Ya existe `employees_updated_at BEFORE UPDATE` y dos triggers `BEFORE UPDATE` corren en **orden alfabético**. Elegir el nombre a conciencia y precederlo de `drop trigger if exists`.

- [ ] **Step 2: Los dos `<input>` a `<select>`**

Son **dos** formularios, no uno. Si solo se convierte `employees-view.tsx`, el wizard de onboarding sigue creando departamentos fantasma:

- `employees-view.tsx:636` — `<input>` de texto libre → `<select>` de departamentos activos, escribiendo `departamento_id`. Y confirmar que `openEdit()` (L316) lleva `departamento_id`, o cada edición lo borraría.
- `onboarding-wizard.tsx:221-223` — el segundo `<input>`. Su `NewEmpData` es un tipo local duplicado, hay que editarlo aparte. Y el paso de resumen (L349) necesita el **nombre** del departamento en el cliente, no solo el uuid.

- [ ] **Step 3: Verificar** — `npm test && npx tsc --noEmit && npm run build`.

- [ ] **Step 4: Verificación manual del efecto en IT Manager**

Este cambio **mejora** cinco lecturas que hoy están degradadas, y hay que confirmarlo:
1. `/portales/it-manager/employees` → editar un empleado, asignarle un departamento del select, guardar. La columna "Depto" muestra el nombre del catálogo.
2. La lista lateral (`employees-view.tsx:564`, `{e.dept || e.sede || '—'}`) **cambia de aspecto** para los empleados recién ligados: pasa de mostrar `TGU` a mostrar `Cobros`. Es esperado, no una regresión.
3. `/portales/it-manager/tickets` → el `<select>` "Empleado afectado" (L619) ya no muestra `Nombre · TGU · ` con el separador colgando.
4. `/portales/it-manager/costs` → pestaña "Por Departamento": las licencias se agrupan por los nombres del catálogo en vez de colapsar en "Sin departamento".
5. Onboarding completo de un empleado nuevo con departamento del select.

- [ ] **Step 5: Commit** — `feat(rrhh): sincronizar dept desde el catalogo y cerrar el texto libre`

---

### Task 8: No-regresión y puesta en marcha

- [ ] **Step 1: La tríada completa** — `npm test && npx tsc --noEmit && npm run build`. Expected: **≥ 131 + los nuevos** en verde, `tsc` exit 0, build limpio.

- [ ] **Step 2: Recorrido de no-regresión de IT Manager**

Ninguna de estas pantallas tiene tests, así que la única red es manual. Abrir cada una y confirmar que **muestra datos**, no listas vacías (el modo de fallo de este repo es silencioso, no un error):
`/portales/it-manager` (tablero), `employees`, `assets`, `licenses`, `renewals`, `costs` (las 4 pestañas), `tickets`, `actividad`, `onboarding` y `offboarding` completos.

- [ ] **Step 3: Verificar que ninguna consulta anidada se rompió**

Las dos que nombran `dept` explícitamente son el punto ciego: si fallan, devuelven lista vacía sin error.
- `/portales/it-manager/tickets` → la cola **tiene** tickets (`ticket-queries.ts:7`).
- `/portales/it-manager/costs` → el total **no** es `$0.00` (`costs/page.tsx:10`).

- [ ] **Step 4: Puesta en marcha (requiere super admin)**

Solo `soportetecnico@mpl.hn` puede hacerlo (`app/portales/admin/layout.tsx:13-14`):
1. Crear la fila de `portal_users` para `rrhh@mpl.hn` (la jefatura de RRHH). Ya está en `employees` (`supabase/seed.sql`) pero **no** en `portal_users`, así que hoy el módulo no tendría ni un usuario real. **Ver Pregunta Abierta 5.**
2. Otorgarle acceso a RRHH y **subirla de `colaborador` a `admin_rrhh`** — el toggle asigna el mínimo privilegio por diseño.
3. Entrar con ella y confirmar que la franja de rol dice "Administrador RRHH" en rojo.

- [ ] **Step 5: Anotar lo que queda pendiente**

En `PENDIENTES.md`: las 4 migraciones de este incremento y si corrieron en la nube; el bug de `createTicketPublic` (`sede` al INSERT de `tickets`); y que `jefe_id` está en NULL para todo el padrón, así que el rol `jefatura` existe pero no ve a nadie hasta que se cargue el organigrama.

---

## Decisiones resueltas (2026-08-21)

Las cuatro que cambiaban código de este incremento ya están tomadas y aplicadas arriba.

| Decisión | Resolución | Qué cambió |
|---|---|---|
| ¿Adelantar `jefe_id` del Incremento 1 a este? | **Sí.** Es el único insumo del alcance `equipo`; sin ella el rol `jefatura` existe y no ve a nadie. | Task 2: la columna entra en la migración de catálogos. |
| `colaborador` y su propia compensación | **`can_see_compensation = true`.** Combinado con el alcance `propio` significa "ve la suya y solo la suya", que es lo que dice el spec §6. | Task 3: la fila del seed. Task 4: la tabla de `buildPerms` y su test. |
| ¿La `jefatura` escribe? | **Aprueba y puede registrar solicitudes por su equipo.** Sin `can_edit`, `can_delete` ni `can_ticket`, y sin ver compensación. | Task 3: `can_create = true` en su fila. Task 4: la tabla de `buildPerms` y su test. |
| ¿`is_super_admin` ve compensación? | **Sí**, con `SUPER_ADMIN_VE_COMPENSACION = true` como constante explícita. Ya administra los permisos: podría concedérselo en dos clics. | Task 5: el guard. |

## Preguntas abiertas

Ninguna bloquea el arranque; las tres son de puesta en marcha o de convención.

1. **La fila de `portal_users` para la jefatura de RRHH (`rrhh@mpl.hn`).** ¿Entra en este incremento o se hace después? Ya está en `employees` (`supabase/seed.sql`) pero no en `portal_users`, así que hasta que exista el módulo no tiene ni un usuario real. Solo un super admin puede crearla (Task 8, Step 4).

2. **¿Se acepta que `lib/rrhh/queries.ts` lance en vez de devolver `[]` cuando Supabase da error?** Rompe a propósito la convención del resto del repo, y la justificación es que ese patrón es justo el que hoy convertiría un error de esquema en una cola de tickets vacía sin mensaje. Si se acepta, vale anotarlo como el patrón para los módulos que vengan.

3. **El organigrama no existe como dato.** Los ~60 empleados tienen `jefe_id` en NULL y no hay ninguna fuente en el sistema de quién reporta a quién. ¿Quién lo llena y con qué? Mientras esté en NULL una jefatura se ve solo a sí misma — correcto y seguro, pero deja el rol inerte hasta que se cargue. **No bloquea el Incremento 0**: la columna, el guard y los tests se entregan funcionando; lo que falta es el dato.

---

## Estado de la implementación (2026-08-21)

Las ocho tareas están implementadas en la rama `claude/hr-module-brainstorm-7kw9dg`.
**Las cuatro migraciones están escritas y probadas, pero NO aplicadas en la Supabase de la nube**
— eso lo hace una persona en el SQL Editor, en el orden que dice `PENDIENTES.md`.

**Verificación.** Línea base preservada y ampliada: **182 tests en verde** (eran 131),
`npx tsc --noEmit` exit 0, `npm run build` exit 0. Los 3 errores de `supabaseUrl is required` del
build son preexistentes: aparecen idénticos en el commit anterior, y son del prerender sin
`.env.local`.

Las migraciones se probaron contra un **Postgres 16 desechable** con las migraciones reales del
repo y los 44 empleados del seed, en los dos escenarios que importan: con la Fase 0 aplicada y sin
ella. Idempotencia confirmada con tres corridas seguidas. El backfill dio exactamente lo predicho
(13 ligados, 31 sin ligar, 0 sin empresa, 44 total, 10 departamentos con `Producción` y
`Producción TGA` separados), los CHECK disparan, y el orden de los triggers y su convivencia con
`employees_updated_at` se verificó ejecutándolos, no razonándolos.

### Desviaciones respecto de este plan y del spec

Cinco, y las tres primeras salieron de probar contra una base real.

| Desviación | Por qué |
|---|---|
| **`status` NO se deriva de `estado_laboral` por trigger**, contra lo que dice el spec §5.1. | `employees-view.tsx:648` tiene un `<select>` que escribe `status` directo. Un trigger que lo derivara pelearía con ese selector: el usuario pone "inactivo", el trigger lo devuelve a "activo" desde `estado_laboral`, y nadie entiende por qué. Las dos columnas conviven: `status` es de IT Manager, `estado_laboral` es el estado fino de RRHH. |
| **Trigger `a_rrhh_empresa_por_defecto`**, que no estaba planificado. | La prueba mostró que un alta desde IT Manager quedaba con `empresa_id` en NULL: el backfill arregla las 44 filas existentes, no las futuras. Con NULL el empleado sale de toda consulta por empresa, en silencio. |
| **`actualizarDepartamento` propaga el nombre a `employees.dept`**, que no estaba planificado. | La prueba del renombrado mostró que el trigger solo se dispara al tocar la fila del *empleado*: cambiar el nombre del departamento dejaba el `dept` viejo en IT Manager hasta que alguien editara a cada persona una por una. |
| **No se declara `ROLE_LABELS`** en `lib/rrhh/permissions.ts`. | Los otros cuatro módulos del portal la exportan y **ninguno la consume**: los layouts resuelven el color con `ROLE_COLORS[dbRole.color]`, que sale de la base. Era código muerto replicado cuatro veces. |
| **Se quitó el `as` de `createEmployee(form)`** en `employees-view.tsx`. | Ahora que `BLANK_EMP` declara las seis columnas nuevas, el cast ya no hace falta — y quitarlo convierte ese formulario en un sitio que el compilador defiende, que antes no lo era. |

### Lo que no se pudo verificar aquí

- El recorrido manual de las pantallas: requiere la aplicación corriendo contra la Supabase real.
  La lista exacta de qué abrir y qué esperar está en `PENDIENTES.md`.
- Que el crash de `/portales/admin/usuarios` esté efectivamente conjurado: el blindaje es un
  acceso null-safe de una línea, pero confirmarlo en pantalla es parte del recorrido manual.
