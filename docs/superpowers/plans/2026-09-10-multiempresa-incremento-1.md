# Multiempresa Incremento 1 (Cimientos) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar el portal listo para operar varias empresas del grupo: crear empresas desde
`/portales/admin`, asignar quién ve cuáles, elegir la empresa activa con un selector, y filtrar por
ella el padrón y los catálogos organizacionales.

**Architecture:** Un `Ambito` marcado que solo el guard puede producir —copia deliberada del
`Alcance` de `lib/rrhh/alcance.ts`— con un módulo puro y testeado en `lib/empresas/ambito.ts`, y un
solo punto donde se traduce a filtros (`aplicarAmbito`). La empresa activa viaja en cookie y el
guard la valida contra las empresas que el usuario realmente tiene. En RRHH quedan dos filtros
encadenados: el Ámbito recorta de qué empresas, el Alcance de qué personas.

**Tech Stack:** Next.js 15 (App Router, Server Components y Server Actions), TypeScript, Supabase
(`@supabase/supabase-js` con service role key), zod 4, vitest, Tailwind, lucide-react.

**Spec:** `docs/superpowers/specs/2026-09-10-multiempresa-design.md`

## Global Constraints

- **Idioma: todo en español.** Código, comentarios, mensajes de error, interfaz y mensajes de
  commit. Sin tildes en los mensajes de commit (el resto del repo los evita).
- **Las migraciones se aplican A MANO** en el SQL Editor de Supabase. El MCP no alcanza el proyecto
  (`mssdtyludtbjdijexunr`). Toda migración debe ser **idempotente** (`if not exists`,
  `create or replace`, `drop ... if exists` antes de `create`).
- **Orden de despliegue, sin excepción:** correr el SQL y verificarlo → recién entonces mergear.
  Si el código sale antes, las consultas filtran por una columna que no existe y los dos módulos
  quedan caídos.
- **Ninguna tabla usa RLS como defensa:** todo consulta con la service role key. El filtro de
  empresa vive en TypeScript. Las tablas nuevas igual nacen con `enable row level security` y cero
  políticas, como el resto del repo (`20240102000000_grants.sql` dio `GRANT ALL ... TO anon`).
- **Tests:** `npm test` (vitest, entorno `node` por defecto). Los de componentes declaran
  `// @vitest-environment jsdom` en la primera línea del archivo.
- **Lint:** `npm run lint` sale en cero y se usa como verificación.
- **`git` y `gh` sin `GITHUB_TOKEN` en el entorno:** prefijar con `env -u GITHUB_TOKEN`, y `git`
  además con `-c credential.helper=manager`.
- **Verificar el build en un worktree limpio** con `npm ci`: un `npm run build` en el directorio de
  trabajo da falsos verdes.
- **4 tests de `rrhh/edicion` fallan en `main`** desde antes del 2026-09-07. Son preexistentes: no
  los rompió este trabajo y no hay que arreglarlos acá.
- **Nombres de las cosas nuevas** (usar exactamente estos, los consumen tareas posteriores):
  tabla `user_empresa_access`, columna `portal_users.puede_ver_consolidado`, columna
  `rrhh_empresas.codigo`, cookie `mpl_empresa`, valor de cookie para el consolidado `todas`.

---

## File Structure

**Nuevos, el corazón del incremento:**

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20260910000000_multiempresa_cimientos.sql` | Todo el esquema del incremento, idempotente |
| `lib/empresas/ambito.ts` | **Puro.** El tipo `Ambito`, sus constructoras, `aplicarAmbito`, y la elección de la empresa activa. Cero IO |
| `lib/empresas/ambito.test.ts` | Tests del anterior, con doble de prueba del builder |
| `lib/empresas/tablas.ts` | La lista de tablas con `empresa_id` y sus derivadas. Crece un incremento a la vez |
| `lib/empresas/tablas.test.ts` | El test que recorre el repo y prohíbe el `.from()` directo |
| `lib/empresas/types.ts` | `Empresa`, `EmpresaBasica`, `AccesoEmpresa` |
| `lib/empresas/queries.ts` | Lectura de empresas: todas, y las de un usuario |
| `lib/empresas/guard.ts` | **IO.** `resolverAmbito()`: cookie + accesos → `Ambito` |
| `lib/empresas/cookie.ts` | Nombre y lectura/escritura de la cookie de empresa activa |
| `lib/empresas/actions.ts` | `cambiarEmpresaActiva()` |
| `lib/portal-admin/empresas-schemas.ts` | Validación zod del formulario de empresa |
| `lib/portal-admin/empresas-schemas.test.ts` | Tests del anterior |
| `lib/portal-admin/empresas-actions.ts` | Crear, editar y activar/desactivar empresas (super admin) |
| `app/portales/admin/empresas/page.tsx` | La pantalla |
| `components/portal-admin/empresas-view.tsx` | La tabla y el formulario |
| `components/empresas/selector-empresa.tsx` | El selector, cliente |
| `components/empresas/franja-empresa.tsx` | La franja de contexto, servidor |

**Modificados:**

| Archivo | Cambio |
|---|---|
| `lib/portal-admin/types.ts` | `puede_ver_consolidado` y `empresas` en `PortalUser` |
| `lib/portal-admin/queries.ts` | `getPortalUsers` y `getPortalUserByEmail` traen las empresas |
| `lib/portal-admin/actions.ts` | `setUserEmpresas`, y `puede_ver_consolidado` en `updatePortalUser` |
| `components/portal-admin/users-view.tsx` | Casillas de empresas y del consolidado |
| `app/portales/admin/layout.tsx` | Enlace "Empresas" en el menú lateral |
| `app/portales/admin/usuarios/page.tsx` | Pasa las empresas a la vista |
| `lib/rrhh/guard.ts` | `ambito` en `ContextoRrhh` |
| `lib/rrhh/queries.ts` | `getColaboradores` recibe y aplica el ámbito |
| `lib/rrhh/catalogos.ts` | Los catálogos organizacionales reciben y aplican el ámbito |
| `lib/it-manager/guard.ts` | `ambito` en el contexto |
| `lib/it-manager/queries.ts` | `getEmployees` recibe y aplica el ámbito |
| `app/api/it-manager/catalogos/route.ts` | Aplica el ámbito al padrón que devuelve |
| `app/portales/rrhh/layout.tsx` | La franja pasa a mostrarse siempre y lleva el selector |
| `app/portales/it-manager/layout.tsx` | Gana la franja con el selector |

---

## Task 1: La migración

**Files:**
- Create: `supabase/migrations/20260910000000_multiempresa_cimientos.sql`
- Modify: `lib/rrhh/esquema.test.ts` (la lista `COLUMNAS_PERMITIDAS` ya incluye `empresa_id`; hay
  que agregar `fecha_ingreso_grupo`)

**Interfaces:**
- Consumes: nada.
- Produces: la tabla `user_empresa_access (id, user_id, empresa_id, created_at)`; las columnas
  `portal_users.puede_ver_consolidado boolean not null default false`,
  `rrhh_empresas.codigo text not null default ''`,
  `employees.fecha_ingreso_grupo date`; y `employees.empresa_id` como `not null`.

> **Por qué `fecha_ingreso_grupo` entra acá y no en el Incremento 4.** El spec (§8.3) la necesita
> para el traslado. Se agrega ahora porque es una columna nullable sin backfill ni constraint —
> costo cero hoy— y porque el Incremento 4 va a tener que rellenarla con `start_date` en un momento
> en que ya habrá gente trasladada y el dato original perdido. Agregarla ahora la deja capturando
> la verdad desde el primer día.

- [ ] **Step 1: Correr las verificaciones previas y anotar los resultados**

Estas tres consultas van al SQL Editor de Supabase ANTES de escribir la migración. El resultado de
la primera decide si el `set not null` puede correr tal cual.

```sql
select count(*) as sin_empresa from employees where empresa_id is null;
select company, count(*) from licenses group by company order by 2 desc;
select id, nombre, es_principal, activo from rrhh_empresas order by es_principal desc, nombre;
select count(*) as usuarios_activos from portal_users where active = true;
```

Pegar los cuatro resultados en el PR. Si `rrhh_empresas` viene vacía, la migración crea
MPL Asesores (paso 3); si trae más de una fila, hay que revisar cuál es la principal antes de
seguir, porque el backfill de los pasos 4 y 6 apunta a la principal.

- [ ] **Step 2: Escribir la migración**

```sql
-- ============================================================
-- Multiempresa — Incremento 1 (Cimientos)
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- Diseño: docs/superpowers/specs/2026-09-10-multiempresa-design.md
--
-- Esta migración es la ÚNICA oportunidad barata de poner empresa_id en NOT NULL: hoy solo opera
-- MPL Asesores, así que el backfill es una línea y queda completo por construcción. Con dos
-- empresas operando ya haría falta limpieza previa.
--
-- Orden (importa, hay dependencias):
--   1. codigo en rrhh_empresas
--   2. MPL Asesores garantizada, con su codigo
--   3. employees.empresa_id: backfill y NOT NULL
--   4. employees.fecha_ingreso_grupo
--   5. user_empresa_access
--   6. portal_users.puede_ver_consolidado
--   7. Backfill de accesos: NADIE se queda afuera
--   8. Verificaciones

-- ──────────────────────────────────────────────────────────────
-- 1. codigo en rrhh_empresas
-- ──────────────────────────────────────────────────────────────
-- El codigo corto (MPL, AISA, ACC) es lo que entra en una tabla apretada, en una etiqueta y en un
-- CSV; la razon social no. Default '' y no NOT NULL con valor: las filas viejas se completan en el
-- paso 2 y desde la UI.
alter table rrhh_empresas
  add column if not exists codigo text not null default '';

-- Unico solo entre los NO vacios: mientras alguien no le ponga codigo a una empresa, dos vacios no
-- pueden chocar entre si.
create unique index if not exists rrhh_empresas_codigo_uq
  on rrhh_empresas (upper(btrim(codigo)))
  where btrim(codigo) <> '';


-- ──────────────────────────────────────────────────────────────
-- 2. MPL Asesores garantizada
-- ──────────────────────────────────────────────────────────────
-- Todo lo que existe hoy es de MPL Asesores. Si la fila no esta, el resto de la migracion no tiene
-- a donde apuntar el backfill, asi que se crea. `rrhh_empresas_nombre_norm_uq` (migracion
-- 20260821000001) hace que la segunda corrida no duplique.
insert into rrhh_empresas (nombre, razon_social, codigo, es_principal, activo)
select 'MPL Asesores', 'MPL Asesores', 'MPL', true, true
where not exists (
  select 1 from rrhh_empresas where rrhh_normalizar_nombre(nombre) = rrhh_normalizar_nombre('MPL Asesores')
);

-- Si ya existia sin codigo, se lo pone. No se toca el codigo si ya tiene uno.
update rrhh_empresas
   set codigo = 'MPL'
 where rrhh_normalizar_nombre(nombre) = rrhh_normalizar_nombre('MPL Asesores')
   and btrim(codigo) = '';


-- ──────────────────────────────────────────────────────────────
-- 3. employees.empresa_id: backfill y NOT NULL
-- ──────────────────────────────────────────────────────────────
-- La columna la agrego 20260821000001 como nullable con `on delete set null`. Pasa a obligatoria:
-- una fila sin empresa es una fila que ningun filtro alcanza y que por lo tanto nadie ve nunca.
update employees e
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where e.empresa_id is null;

alter table employees
  alter column empresa_id set not null;

-- `set null` es incompatible con NOT NULL: al borrar una empresa, Postgres intentaria escribir null
-- y fallaria con un error que no explica nada. `restrict` falla antes, diciendo la verdad — que la
-- empresa tiene empleados. Igual la UI no ofrece borrar empresas, solo desactivarlas.
alter table employees
  drop constraint if exists employees_empresa_id_fkey;
alter table employees
  add constraint employees_empresa_id_fkey
  foreign key (empresa_id) references rrhh_empresas(id) on delete restrict;


-- ──────────────────────────────────────────────────────────────
-- 4. employees.fecha_ingreso_grupo
-- ──────────────────────────────────────────────────────────────
-- Antiguedad en el GRUPO, distinta de la antiguedad en la empresa actual (que es start_date).
-- Nullable y sin backfill: hoy nadie se traslado, asi que null significa "igual a start_date" y
-- rellenarla seria inventar un dato. La usa el Incremento 4.
alter table employees
  add column if not exists fecha_ingreso_grupo date;


-- ──────────────────────────────────────────────────────────────
-- 5. user_empresa_access
-- ──────────────────────────────────────────────────────────────
-- El acceso a empresas es del USUARIO, no del portal: el mismo conjunto aplica en RRHH, en IT
-- Manager y en lo que venga. Por eso no hay portal_id acá.
create table if not exists user_empresa_access (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references portal_users(id)  on delete cascade,
  empresa_id uuid not null references rrhh_empresas(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (user_id, empresa_id)
);

create index if not exists user_empresa_access_user_idx
  on user_empresa_access (user_id);

-- RLS con CERO politicas: solo la service role key entra. Sin esto la tabla nace legible con la
-- clave anonima que viaja al navegador, por el GRANT ALL ... TO anon de 20240102000000_grants.sql.
alter table user_empresa_access enable row level security;

revoke all on user_empresa_access from anon, authenticated;
grant all on user_empresa_access to service_role;


-- ──────────────────────────────────────────────────────────────
-- 6. portal_users.puede_ver_consolidado
-- ──────────────────────────────────────────────────────────────
-- Habilita la opcion "Todas las empresas". Default false: el consolidado se concede, no se hereda.
alter table portal_users
  add column if not exists puede_ver_consolidado boolean not null default false;


-- ──────────────────────────────────────────────────────────────
-- 7. Backfill de accesos — NADIE se queda afuera
-- ──────────────────────────────────────────────────────────────
-- EL PASO MAS IMPORTANTE DE LA MIGRACION. El diseño dice que un usuario sin ninguna empresa
-- asignada NO ENTRA a RRHH ni a IT Manager. Sin este backfill, el despliegue deja afuera a todo el
-- mundo de golpe.
--
-- El super admin no necesita filas (ve todas las empresas activas), pero se le insertan igual: es
-- inofensivo, y asi la pantalla de administracion muestra lo mismo que ve el guard.
insert into user_empresa_access (user_id, empresa_id)
select u.id, (select id from rrhh_empresas where es_principal order by nombre limit 1)
  from portal_users u
 where not exists (select 1 from user_empresa_access a where a.user_id = u.id)
on conflict (user_id, empresa_id) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 8. Verificaciones — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
-- Las cuatro deben dar 0 filas / el numero esperado. Si alguna no, NO mergear el codigo.
--
--   select count(*) from employees where empresa_id is null;              -- 0 (lo garantiza NOT NULL)
--   select count(*) from portal_users u
--     where not exists (select 1 from user_empresa_access a where a.user_id = u.id);  -- 0
--   select count(*) from rrhh_empresas where btrim(codigo) = '';          -- 0
--   select column_name, is_nullable from information_schema.columns
--    where table_name = 'employees' and column_name in ('empresa_id','fecha_ingreso_grupo');
--     -- empresa_id NO, fecha_ingreso_grupo YES
```

- [ ] **Step 3: Probar la migración en Postgres con Docker**

No alcanza con leerla: pone un NOT NULL sobre datos existentes y reemplaza una FK. Docker Desktop
suele estar instalado con el daemon apagado; si `docker info` falla con `dockerDesktopLinuxEngine`,
levantarlo con `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"` y esperar ~1
minuto. **No correr `npm test` al mismo tiempo:** Docker se come la CPU y hace fallar workers de
vitest por timeout.

Crear el fixture en `C:/Users/IT/AppData/Local/Temp/claude/.../scratchpad/fixture-multiempresa.sql`
con solo lo que la migración toca, incluido el estado ANTERIOR:

```sql
create extension if not exists pgcrypto;

create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

create or replace function rrhh_normalizar_nombre(valor text) returns text
language sql immutable as $$ select coalesce(nullif(btrim(lower(valor)), ''), '') $$;

create table rrhh_empresas (
  id uuid primary key default gen_random_uuid(),
  nombre text not null, razon_social text not null default '', rtn text not null default '',
  es_principal boolean not null default false, activo boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index rrhh_empresas_nombre_norm_uq on rrhh_empresas (rrhh_normalizar_nombre(nombre));

create table portal_users (
  id uuid primary key default gen_random_uuid(), email text unique not null,
  full_name text not null default '', is_super_admin boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table employees (
  id uuid primary key default gen_random_uuid(),
  first_name text not null, last_name text not null, email text unique not null,
  start_date date,
  -- El estado ANTERIOR: nullable y con `on delete set null`.
  empresa_id uuid references rrhh_empresas(id) on delete set null
);

-- Datos: dos empleados SIN empresa (el camino sucio) y dos usuarios sin acceso.
insert into employees (first_name, last_name, email) values
  ('Ada', 'Lovelace', 'ada@mpl.hn'), ('Alan', 'Turing', 'alan@mpl.hn');
insert into portal_users (email, is_super_admin) values
  ('soportetecnico@mpl.hn', true), ('rrhh@mpl.hn', false);
```

Correr:

```bash
docker run -d --name pg-multiempresa -e POSTGRES_PASSWORD=probando -p 55433:5432 postgres:15
```

- [ ] **Step 4: Correr el fixture y la migración TRES veces, y verificar**

```bash
cat /c/Users/IT/AppData/Local/Temp/claude/*/scratchpad/fixture-multiempresa.sql | docker exec -i pg-multiempresa psql -U postgres -v ON_ERROR_STOP=1
for i in 1 2 3; do echo "--- corrida $i ---"; cat supabase/migrations/20260910000000_multiempresa_cimientos.sql | docker exec -i pg-multiempresa psql -U postgres -v ON_ERROR_STOP=1 -q; done
```

Esperado: las tres corridas terminan sin error (idempotencia). Después, las verificaciones:

```bash
docker exec -i pg-multiempresa psql -U postgres -c "select count(*) as sin_empresa from employees where empresa_id is null; select count(*) as sin_acceso from portal_users u where not exists (select 1 from user_empresa_access a where a.user_id = u.id); select nombre, codigo from rrhh_empresas; select column_name, is_nullable from information_schema.columns where table_name='employees' and column_name in ('empresa_id','fecha_ingreso_grupo') order by 1;"
```

Esperado: `sin_empresa = 0`, `sin_acceso = 0`, una empresa `MPL Asesores | MPL`,
`empresa_id | NO` y `fecha_ingreso_grupo | YES`.

- [ ] **Step 5: Probar el camino sucio — que el NOT NULL realmente rechace**

```bash
docker exec -i pg-multiempresa psql -U postgres -c "insert into employees (first_name,last_name,email) values ('Sin','Empresa','sin@mpl.hn');"
```

Esperado: FALLA con `null value in column "empresa_id" ... violates not-null constraint`. Es la
prueba de que el invariante lo sostiene la base y no la buena voluntad del código.

Y que la FK ahora sea `restrict` y no `set null`:

```bash
docker exec -i pg-multiempresa psql -U postgres -c "delete from rrhh_empresas where codigo='MPL';"
```

Esperado: FALLA con `violates foreign key constraint`, mencionando `employees`.

- [ ] **Step 6: Bajar el contenedor**

```bash
docker rm -f pg-multiempresa
```

- [ ] **Step 7: Agregar `fecha_ingreso_grupo` a la lista blanca de `esquema.test.ts`**

`lib/rrhh/esquema.test.ts` falla si una migración agrega a `employees` una columna que no esté en
`COLUMNAS_PERMITIDAS`. Es el cortafuegos de compensación y hace bien en fallar: la columna nueva
hay que declararla a propósito.

En `lib/rrhh/esquema.test.ts`, en la constante `COLUMNAS_PERMITIDAS`, agregar `'fecha_ingreso_grupo'`
después de `'estado_laboral'`, y extender el comentario de arriba con:

```
 * `fecha_ingreso_grupo` la agrego el multiempresa (Incremento 1). Es una FECHA de antiguedad en el
 * grupo, no compensacion: no dice cuanto gana nadie. Vive en employees y no en rrhh_contratos
 * porque es de la persona y no del contrato — sobrevive a que le cambien el contrato.
```

- [ ] **Step 8: Correr los tests y verificar que pasan**

Run: `npm test -- lib/rrhh/esquema.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add supabase/migrations/20260910000000_multiempresa_cimientos.sql lib/rrhh/esquema.test.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): esquema de los cimientos

user_empresa_access, puede_ver_consolidado, codigo de empresa, y empresa_id
en NOT NULL. Probada en Postgres con Docker: tres corridas para la
idempotencia, mas el camino sucio (dos empleados sin empresa) y el rechazo de
la fila nueva mala.

El paso 7 es el que evita el desastre: sin el backfill de accesos, el
despliegue deja a todo el mundo afuera de los dos modulos de golpe, porque un
usuario sin empresas no entra."
```

---

## Task 2: El Ámbito, módulo puro

**Files:**
- Create: `lib/empresas/ambito.ts`
- Test: `lib/empresas/ambito.test.ts`

**Interfaces:**
- Consumes: nada. Módulo puro, sin IO, sin `server-only`.
- Produces:
  - `type Ambito` (unión marcada de `{tipo:'una',empresaId}` y `{tipo:'varias',empresaIds}`)
  - `ambitoUna(empresaId: string): Ambito`
  - `ambitoVarias(empresaIds: readonly string[]): Ambito`
  - `esConsolidado(a: Ambito): boolean`
  - `empresaParaEscribir(a: Ambito): string` — lanza en consolidado
  - `alcanzaAEmpresa(a: Ambito, empresaId: string): boolean`
  - `aplicarAmbito<Q>(q: Q, a: Ambito, columna?: string): Q`
  - `interface FiltrablePorEmpresa<Q> { eq(c: string, v: string): Q; in(c: string, v: string[]): Q }`
  - `elegirAmbito(params: { permitidas: EmpresaElegible[]; cookie: string | undefined; puedeVerConsolidado: boolean }): Ambito`
  - `type EmpresaElegible = { id: string; nombre: string }`
  - `VALOR_CONSOLIDADO = 'todas'`
  - `describirAmbito(a: Ambito, nombres: ReadonlyMap<string, string>): string`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/empresas/ambito.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  ambitoUna,
  ambitoVarias,
  aplicarAmbito,
  alcanzaAEmpresa,
  describirAmbito,
  elegirAmbito,
  empresaParaEscribir,
  esConsolidado,
  VALOR_CONSOLIDADO,
  type FiltrablePorEmpresa,
} from './ambito'

/** Doble de prueba del builder de PostgREST: registra los filtros que se le pidieron. */
class ConsultaFalsa implements FiltrablePorEmpresa<ConsultaFalsa> {
  llamadas: string[] = []
  eq(columna: string, valor: string) {
    this.llamadas.push(`eq(${columna},${valor})`)
    return this
  }
  in(columna: string, valores: string[]) {
    this.llamadas.push(`in(${columna},[${valores.join('|')}])`)
    return this
  }
}

const MPL = { id: 'e-mpl', nombre: 'MPL Asesores' }
const AISA = { id: 'e-aisa', nombre: 'AISA Asistencias' }
const ACC = { id: 'e-acc', nombre: 'ACC' }

describe('constructoras', () => {
  it('una empresa exige un id', () => {
    expect(() => ambitoUna('')).toThrow(/sin empresa/i)
    expect(() => ambitoUna('   ')).toThrow(/sin empresa/i)
  })

  it('el consolidado no puede venir vacio: un usuario sin empresas no entra', () => {
    expect(() => ambitoVarias([])).toThrow(/vacío/)
    expect(() => ambitoVarias(['', '  '])).toThrow(/vacío/)
  })

  it('descarta repetidos y espacios', () => {
    const a = ambitoVarias(['e-1', ' e-2 ', 'e-1'])
    expect(a.tipo === 'varias' && a.empresaIds).toEqual(['e-1', 'e-2'])
  })

  it('el consolidado de UNA sola empresa colapsa a ambito de una', () => {
    // Importa: quien tiene el consolidado habilitado pero acceso a una sola empresa no esta
    // "en consolidado" — ve una empresa y por lo tanto SI puede crear.
    const a = ambitoVarias(['e-1'])
    expect(a.tipo).toBe('una')
    expect(esConsolidado(a)).toBe(false)
    expect(empresaParaEscribir(a)).toBe('e-1')
  })
})

describe('escritura', () => {
  it('en una empresa, escribir devuelve esa empresa', () => {
    expect(empresaParaEscribir(ambitoUna('e-1'))).toBe('e-1')
  })

  it('en consolidado, escribir LANZA', () => {
    // El diseño dice que en consolidado no se crea nada. Los botones desactivados son cortesia;
    // esto es la barrera.
    expect(() => empresaParaEscribir(ambitoVarias(['e-1', 'e-2']))).toThrow(/consolidado/i)
  })
})

describe('aplicarAmbito', () => {
  it('una empresa filtra con eq', () => {
    const q = aplicarAmbito(new ConsultaFalsa(), ambitoUna('e-1'))
    expect(q.llamadas).toEqual(['eq(empresa_id,e-1)'])
  })

  it('el consolidado filtra con in y NUNCA deja pasar sin filtro', () => {
    const q = aplicarAmbito(new ConsultaFalsa(), ambitoVarias(['e-1', 'e-2']))
    expect(q.llamadas).toEqual(['in(empresa_id,[e-1|e-2])'])
  })

  it('respeta la columna cuando la tabla la nombra distinto', () => {
    const q = aplicarAmbito(new ConsultaFalsa(), ambitoUna('e-1'), 'emp_id')
    expect(q.llamadas).toEqual(['eq(emp_id,e-1)'])
  })
})

describe('alcanzaAEmpresa', () => {
  it('una empresa alcanza solo a la suya', () => {
    const a = ambitoUna('e-1')
    expect(alcanzaAEmpresa(a, 'e-1')).toBe(true)
    expect(alcanzaAEmpresa(a, 'e-2')).toBe(false)
  })

  it('el consolidado alcanza a las suyas y a ninguna mas', () => {
    const a = ambitoVarias(['e-1', 'e-2'])
    expect(alcanzaAEmpresa(a, 'e-2')).toBe(true)
    expect(alcanzaAEmpresa(a, 'e-3')).toBe(false)
  })
})

describe('elegirAmbito', () => {
  it('sin empresas permitidas LANZA: es configuracion incompleta, no "ve todo"', () => {
    expect(() => elegirAmbito({ permitidas: [], cookie: undefined, puedeVerConsolidado: true }))
      .toThrow(/sin empresas/i)
  })

  it('la cookie manda si apunta a una empresa permitida', () => {
    const a = elegirAmbito({ permitidas: [MPL, AISA], cookie: 'e-aisa', puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-aisa' })
  })

  it('una cookie que apunta a una empresa NO permitida se ignora', () => {
    // El caso de seguridad: la cookie la escribe el navegador y puede traer cualquier cosa.
    const a = elegirAmbito({ permitidas: [MPL], cookie: 'e-aisa', puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-mpl' })
  })

  it('una cookie con basura se ignora', () => {
    const a = elegirAmbito({ permitidas: [MPL], cookie: '<script>', puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-mpl' })
  })

  it('la cookie del consolidado solo vale si lo tiene habilitado', () => {
    const con = elegirAmbito({
      permitidas: [MPL, AISA], cookie: VALOR_CONSOLIDADO, puedeVerConsolidado: true,
    })
    expect(con).toMatchObject({ tipo: 'varias', empresaIds: ['e-mpl', 'e-aisa'] })

    const sin = elegirAmbito({
      permitidas: [MPL, AISA], cookie: VALOR_CONSOLIDADO, puedeVerConsolidado: false,
    })
    expect(sin.tipo).toBe('una')
  })

  it('con una sola empresa, esa — aunque tenga el consolidado', () => {
    const a = elegirAmbito({ permitidas: [AISA], cookie: undefined, puedeVerConsolidado: true })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-aisa' })
  })

  it('sin cookie y con consolidado habilitado, arranca en consolidado', () => {
    const a = elegirAmbito({ permitidas: [MPL, AISA], cookie: undefined, puedeVerConsolidado: true })
    expect(a).toMatchObject({ tipo: 'varias' })
  })

  it('sin cookie y sin consolidado, la primera DE SUS empresas por nombre', () => {
    // No "la principal": la principal puede no estar en su conjunto, y caer ahi seria mostrarle
    // datos de una empresa a la que no tiene acceso.
    const a = elegirAmbito({ permitidas: [MPL, AISA, ACC], cookie: undefined, puedeVerConsolidado: false })
    expect(a).toMatchObject({ tipo: 'una', empresaId: 'e-acc' })
  })
})

describe('describirAmbito', () => {
  const nombres = new Map([['e-mpl', 'MPL Asesores'], ['e-aisa', 'AISA Asistencias']])

  it('nombra la empresa', () => {
    expect(describirAmbito(ambitoUna('e-mpl'), nombres)).toBe('MPL Asesores')
  })

  it('dice cuantas empresas en consolidado', () => {
    expect(describirAmbito(ambitoVarias(['e-mpl', 'e-aisa']), nombres))
      .toBe('Todas las empresas (2)')
  })

  it('no se cae si falta un nombre', () => {
    expect(describirAmbito(ambitoUna('e-desconocida'), nombres)).toBe('Empresa desconocida')
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test -- lib/empresas/ambito.test.ts`
Expected: FAIL con `Failed to resolve import "./ambito"`.

- [ ] **Step 3: Escribir la implementación**

Crear `lib/empresas/ambito.ts`:

```ts
// El Ámbito: de qué EMPRESAS son las filas que se devuelven.
//
// Módulo PURO a propósito, mismo molde que lib/rrhh/alcance.ts. lib/empresas/guard.ts hace el IO
// (cookie + Supabase) y no se puede testear en este repo; todo lo que DECIDE el ámbito vive acá y
// por eso sí tiene tests.
//
// La relación con el Alcance de RRHH, que conviene tener clara porque son dos filtros encadenados:
//   el ÁMBITO recorta de qué EMPRESAS son las filas,
//   el ALCANCE recorta de qué PERSONAS.
// Una jefatura de AISA ve `su equipo ∩ AISA`.

// ── La marca ────────────────────────────────────────────────────────────────────
// Campo fantasma que solo este módulo puede producir. Sin él el tipo sería estructural y
// cualquiera podría escribir `getColaboradores({ tipo: 'varias', empresaIds: [...] })` a mano: la
// firma obligatoria seguiría compilando y el ámbito dejaría de proteger nada. No existe en runtime.
declare const MARCA_AMBITO: unique symbol
interface Marca {
  readonly [MARCA_AMBITO]: 'lib/empresas/ambito'
}

/**
 * Los dos ámbitos posibles.
 *
 * `varias` es una LISTA EXPLÍCITA, nunca "sin filtro". Es la decisión más importante del módulo:
 * si el consolidado fuera la ausencia de filtro, cualquier bug que perdiera el ámbito por el
 * camino mostraría todo a todos. Así, el consolidado de quien tiene dos empresas filtra a esas
 * dos aunque existan cinco.
 */
export type Ambito =
  | ({ tipo: 'una'; empresaId: string } & Marca)
  | ({ tipo: 'varias'; empresaIds: string[] } & Marca)

export type TipoAmbito = Ambito['tipo']

const marcar = <T extends { tipo: TipoAmbito }>(a: T): T & Marca => a as T & Marca

/** El valor de cookie que pide el consolidado. No es un uuid, así que no colisiona con ninguno. */
export const VALOR_CONSOLIDADO = 'todas'

/** Una empresa candidata a ser la activa. Lo mínimo que `elegirAmbito` necesita. */
export type EmpresaElegible = { id: string; nombre: string }

// ── Constructoras ───────────────────────────────────────────────────────────────

export function ambitoUna(empresaId: string): Ambito {
  const id = empresaId.trim()
  if (!id) throw new Error('Ámbito sin empresa_id')
  return marcar({ tipo: 'una' as const, empresaId: id })
}

/**
 * El consolidado de un conjunto de empresas.
 *
 * Lanza si la lista viene vacía, por la misma razón que `alcanceEquipo`: un `in('empresa_id', [])`
 * devuelve cero filas en el mejor caso y se malinterpreta como "sin filtro" en el peor. Y una
 * lista vacía solo puede significar un usuario sin empresas asignadas, que según el diseño no
 * entra al módulo — eso es un error de configuración, no un ámbito.
 *
 * Con UNA sola empresa colapsa a `ambitoUna`. No es un atajo: quien tiene el consolidado habilitado
 * pero acceso a una sola empresa no está viendo un consolidado de nada, así que tampoco debería
 * caer en la prohibición de escribir.
 */
export function ambitoVarias(empresaIds: readonly string[]): Ambito {
  const ids = [...new Set(empresaIds.map(i => i.trim()).filter(Boolean))]
  if (ids.length === 0) {
    throw new Error('Ámbito consolidado vacío: un usuario sin empresas no entra al módulo')
  }
  if (ids.length === 1) return ambitoUna(ids[0])
  return marcar({ tipo: 'varias' as const, empresaIds: ids })
}

// ── Preguntas sobre el ámbito ───────────────────────────────────────────────────

export function esConsolidado(ambito: Ambito): boolean {
  return ambito.tipo === 'varias'
}

/**
 * En qué empresa se escribe. LANZA en consolidado.
 *
 * El diseño dice que en consolidado no se crea nada: el sistema tendría que adivinar la empresa y
 * va a adivinar mal. Los botones desactivados en la interfaz son cortesía; esta función es la
 * barrera, y por eso la llama el cliente con ámbito antes de todo `insert`.
 */
export function empresaParaEscribir(ambito: Ambito): string {
  if (ambito.tipo === 'varias') {
    throw new Error(
      'No se puede escribir en el consolidado: elegí una empresa antes de crear o modificar',
    )
  }
  return ambito.empresaId
}

/** ¿El ámbito alcanza a esta empresa? Para validar en memoria lo que ya se leyó. */
export function alcanzaAEmpresa(ambito: Ambito, empresaId: string): boolean {
  return ambito.tipo === 'una'
    ? ambito.empresaId === empresaId
    : ambito.empresaIds.includes(empresaId)
}

// ── Aplicar el ámbito a una consulta ────────────────────────────────────────────

/**
 * Lo mínimo que necesitamos de un builder de PostgREST. Estructural y no importado de
 * supabase-js para que este módulo siga siendo puro y testeable con un doble de prueba.
 */
export interface FiltrablePorEmpresa<Q> {
  eq(columna: string, valor: string): Q
  in(columna: string, valores: string[]): Q
}

/**
 * Traduce el ámbito a filtros. Es el ÚNICO lugar del módulo donde se decide de qué empresas son
 * las filas, así que es el único lugar que hay que auditar.
 */
export function aplicarAmbito<Q extends FiltrablePorEmpresa<Q>>(
  consulta: Q,
  ambito: Ambito,
  columna = 'empresa_id',
): Q {
  return ambito.tipo === 'una'
    ? consulta.eq(columna, ambito.empresaId)
    : consulta.in(columna, ambito.empresaIds)
}

// ── La elección de la empresa activa ────────────────────────────────────────────

/**
 * Qué ámbito le corresponde a este usuario, dado lo que puede ver y lo que pidió la cookie.
 *
 * Es la parte PURA de §3.5 del diseño: el guard hace el IO (leer los accesos y la cookie) y llama
 * a esto. La cookie NO es de fiar —la escribe el navegador y puede traer cualquier cosa—, así que
 * solo se acepta si apunta a una empresa que el usuario realmente tiene.
 *
 * El orden del fallback importa y está testeado:
 *   1. Una sola empresa → esa.
 *   2. Consolidado habilitado → el consolidado de SUS empresas.
 *   3. Si no → la primera DE SUS empresas por nombre.
 *
 * El paso 3 dice "de sus empresas" y no "la principal" a propósito: la principal puede no estar en
 * su conjunto, y caer ahí sería mostrarle datos de una empresa a la que no tiene acceso.
 */
export function elegirAmbito(params: {
  permitidas: readonly EmpresaElegible[]
  cookie: string | undefined
  puedeVerConsolidado: boolean
}): Ambito {
  const { permitidas, cookie, puedeVerConsolidado } = params
  if (permitidas.length === 0) {
    throw new Error('El usuario no tiene empresas asignadas: sin empresas no entra al módulo')
  }

  const ids = permitidas.map(e => e.id)

  // La cookie, solo si es creíble.
  if (cookie === VALOR_CONSOLIDADO && puedeVerConsolidado) return ambitoVarias(ids)
  if (cookie && ids.includes(cookie)) return ambitoUna(cookie)

  // El fallback.
  if (permitidas.length === 1) return ambitoUna(ids[0])
  if (puedeVerConsolidado) return ambitoVarias(ids)

  const primera = [...permitidas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))[0]
  return ambitoUna(primera.id)
}

// ── Descripción para la franja ──────────────────────────────────────────────────

/**
 * El ámbito en palabras, para la franja de contexto y la bitácora.
 *
 * Recibe los nombres en un Map en vez de ir a buscarlos: así sigue siendo puro. Si falta un
 * nombre devuelve "Empresa desconocida" en vez de un uuid crudo o de lanzar — la franja es
 * decorativa y no debe tumbar una página por un dato de catálogo faltante.
 */
export function describirAmbito(ambito: Ambito, nombres: ReadonlyMap<string, string>): string {
  if (ambito.tipo === 'varias') return `Todas las empresas (${ambito.empresaIds.length})`
  return nombres.get(ambito.empresaId) ?? 'Empresa desconocida'
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test -- lib/empresas/ambito.test.ts`
Expected: PASS, 20 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/empresas/ambito.ts lib/empresas/ambito.test.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): el Ambito, modulo puro con tests

Mismo molde que el Alcance de RRHH: union marcada que solo este modulo puede
producir, y un solo punto donde se traduce a filtros.

Dos decisiones que los tests fijan. El consolidado es una LISTA EXPLICITA y
nunca la ausencia de filtro, asi que perder el ambito por el camino no puede
degradar en 've todo'. Y el consolidado de una sola empresa colapsa a ambito
de una: quien ve una empresa no esta consolidando nada y por lo tanto si
puede escribir."
```

---

## Task 3: La lista de tablas y el test que recorre el repo

**Files:**
- Create: `lib/empresas/tablas.ts`
- Test: `lib/empresas/tablas.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `TABLAS_CON_EMPRESA: readonly string[]` — las del grupo 1 **ya migradas**. En este incremento
    solo `employees`. Cada incremento la extiende.
  - `TABLAS_DERIVADAS: Readonly<Record<string, string>>` — hija → padre.
  - `ARCHIVOS_EXENTOS: readonly string[]` — los que pueden usar `.from()` directo, con motivo.

> **Por qué la lista arranca con una sola tabla.** El test prohíbe el `.from()` directo solo sobre
> lo que ya está migrado. Si arrancara con las 20 del grupo 1, fallaría desde el primer commit y
> habría que desactivarlo — y un test desactivado no protege nada. Creciendo un incremento a la
> vez, el test siempre está en verde y siempre dice la verdad.

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/empresas/tablas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ARCHIVOS_EXENTOS, TABLAS_CON_EMPRESA, TABLAS_DERIVADAS } from './tablas'

/**
 * El guardián del aislamiento.
 *
 * El filtro de empresa vive en TypeScript (no hay RLS: todo consulta con la service role key), así
 * que lo único que impide que una consulta se escape es que nadie escriba `.from('employees')`
 * suelto. Este test es eso: la regla, verificada.
 *
 * Comprueba COMPORTAMIENTO —¿aparece la cadena prohibida en un archivo que no está exento?— y no
 * recorta bloques del fuente. Los tests que parten el fuente por líneas en blanco ya fallaron en
 * este repo solo en Windows, por los saltos de línea CRLF.
 */

const DIRS = ['lib/rrhh', 'lib/it-manager']

async function archivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true })
  const salida: string[] = []
  for (const e of entradas) {
    const ruta = join(dir, e.name)
    if (e.isDirectory()) salida.push(...(await archivosTs(ruta)))
    else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')) salida.push(ruta)
  }
  return salida
}

describe('la lista de tablas', () => {
  it('no repite una tabla en los dos grupos', () => {
    for (const t of TABLAS_CON_EMPRESA) {
      expect(Object.keys(TABLAS_DERIVADAS)).not.toContain(t)
    }
  })

  it('toda derivada apunta a un padre que si lleva empresa_id', () => {
    // Sin esto, una derivada podría "heredar" de otra derivada y la cadena nunca llegaría a una
    // columna real.
    for (const [hija, padre] of Object.entries(TABLAS_DERIVADAS)) {
      expect(TABLAS_CON_EMPRESA, `${hija} hereda de ${padre}`).toContain(padre)
    }
  })
})

describe('nadie consulta una tabla de tenant sin ambito', () => {
  it('no hay .from() directo sobre las tablas ya migradas', async () => {
    const rutas = (await Promise.all(DIRS.map(archivosTs))).flat()
    const contenidos = await Promise.all(
      rutas.map(async r => [r, await readFile(r, 'utf8')] as const),
    )

    const infracciones: string[] = []
    for (const [ruta, texto] of contenidos) {
      const normalizada = ruta.replace(/\\/g, '/')
      if (ARCHIVOS_EXENTOS.includes(normalizada)) continue
      for (const tabla of TABLAS_CON_EMPRESA) {
        if (texto.includes(`.from('${tabla}')`)) {
          infracciones.push(`${normalizada} consulta '${tabla}' sin pasar por el ambito`)
        }
      }
    }

    expect(infracciones).toEqual([])
  })

  it('los archivos exentos existen de verdad', async () => {
    // Un exento con la ruta mal escrita es una excepcion que no exime nada y que nadie nota.
    const rutas = (await Promise.all(DIRS.map(archivosTs))).flat()
    const existentes = rutas.map(r => r.replace(/\\/g, '/'))
    for (const exento of ARCHIVOS_EXENTOS) {
      expect(existentes, `${exento} esta en ARCHIVOS_EXENTOS pero no existe`).toContain(exento)
    }
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test -- lib/empresas/tablas.test.ts`
Expected: FAIL con `Failed to resolve import "./tablas"`.

- [ ] **Step 3: Escribir la implementación**

Crear `lib/empresas/tablas.ts`:

```ts
// Qué tablas son de una empresa, y quién puede saltarse el filtro.
//
// Esta lista es el contrato que verifica lib/empresas/tablas.test.ts. CRECE UN INCREMENTO A LA
// VEZ, y eso es deliberado: si arrancara con las 20 tablas del grupo 1 del diseño, el test
// fallaría desde el primer commit y habría que desactivarlo — y un test desactivado no protege
// nada. Cada incremento migra unas tablas y las agrega acá en el mismo commit.
//
// Taxonomía completa (los cinco grupos) en §4 del diseño:
// docs/superpowers/specs/2026-09-10-multiempresa-design.md

/**
 * Tablas del grupo 1 YA MIGRADAS: llevan `empresa_id` y solo se consultan con ámbito.
 *
 * Incremento 1: employees.
 * Incremento 2 agregará: assets, licenses, tickets, activity_log.
 * Incremento 3 agregará: las 15 de RRHH.
 */
export const TABLAS_CON_EMPRESA = ['employees'] as const

/**
 * Derivadas: no llevan `empresa_id`, heredan la del padre. Hija → padre.
 *
 * Se filtran por el `id` del padre, que ya viene filtrado. Darles columna propia sería duplicar un
 * dato que puede desincronizarse.
 *
 * `rrhh_comentarios` NO va acá: es polimórfica (FK anulables a rrhh_solicitudes y a
 * rrhh_incapacidades) y su padre real es el que venga con valor. Se resuelve en el Incremento 3.
 */
export const TABLAS_DERIVADAS: Readonly<Record<string, string>> = {
  // Incremento 2 y 3 la van a llenar. Vacía hoy: employees no tiene derivadas propias — las
  // satélite de RRHH cuelgan de employee_id pero son tablas de HECHO con su propia empresa.
}

/**
 * Los archivos que pueden usar `.from()` directo sobre una tabla de tenant, y por qué.
 *
 * Cada entrada es una excepción consciente. Si esta lista crece sin un motivo escrito al lado, el
 * aislamiento se está deshaciendo de a poco.
 */
export const ARCHIVOS_EXENTOS = [
  // Resuelve el vínculo correo→employee_id y la cadena de mando ANTES de que exista un ámbito:
  // es lo que lo produce. Filtrar acá sería circular. Lee dos columnas (id, jefe_id) y un id por
  // correo — no devuelve datos de nadie.
  'lib/rrhh/guard.ts',
] as const
```

- [ ] **Step 4: Correr el test y ver la lista de infracciones**

Run: `npm test -- lib/empresas/tablas.test.ts`
Expected: FAIL en `no hay .from() directo sobre las tablas ya migradas`, con una lista larga de
infracciones sobre `employees`. **Es correcto y esperado:** las consultas todavía no están
migradas — eso lo hacen las Tasks 9 y 10. Leer la lista: es el inventario exacto de lo que esas
dos tasks tienen que tocar.

- [ ] **Step 5: Marcar el test como pendiente con `it.fails`, no con `it.skip`**

Para que este commit quede en verde sin perder el test, cambiar esa única `it(` por `it.fails(`,
con el comentario que explica por qué:

```ts
  // Queda en rojo a propósito hasta la Task 10, que es la que migra las consultas de employees.
  // `it.fails` lo mantiene VISIBLE y ejecutándose: si alguien arregla las consultas antes de
  // tiempo, este test falla POR PASAR y avisa que hay que quitarle el `.fails`. Un `it.skip` no
  // daría ese aviso — se quedaría apagado y nadie se enteraría.
  it.fails('no hay .from() directo sobre las tablas ya migradas', async () => {
```

No tocar `TABLAS_CON_EMPRESA`: vaciarla dejaría el test sin contenido, que es lo mismo que
apagarlo pero más difícil de notar.

Run: `npm test -- lib/empresas/tablas.test.ts`
Expected: PASS, 4 tests (uno reportado como "failed as expected").

- [ ] **Step 6: Commit**

```bash
git add lib/empresas/tablas.ts lib/empresas/tablas.test.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "test(multiempresa): el guardian del aislamiento

El filtro de empresa vive en TypeScript, asi que lo unico que impide que una
consulta se escape es que nadie escriba .from('employees') suelto. Este test
es esa regla, verificada sobre lib/rrhh y lib/it-manager.

La lista crece un incremento a la vez a proposito: arrancando con las 20
tablas del grupo 1 el test fallaria desde el primer commit y habria que
desactivarlo, y un test desactivado no protege nada.

Va con it.fails hasta la Task 10, que migra las consultas de employees. Se
mantiene visible y corriendo: si alguien las arregla antes, el test falla por
pasar y avisa. Un it.skip no daria ese aviso."
```

---

## Task 4: Lectura de empresas

**Files:**
- Create: `lib/empresas/types.ts`, `lib/empresas/queries.ts`

**Interfaces:**
- Consumes: `EmpresaElegible` de `lib/empresas/ambito.ts`.
- Produces:
  - `interface Empresa { id, nombre, razon_social, rtn, codigo, es_principal, activo, created_at, updated_at }`
  - `getEmpresas(opciones?: { incluirInactivas?: boolean }): Promise<Empresa[]>`
  - `getEmpresasDeUsuario(userId: string, esSuperAdmin: boolean): Promise<Empresa[]>`
  - `nombresDeEmpresa(empresas: readonly Empresa[]): Map<string, string>`

- [ ] **Step 1: Escribir los tipos**

Crear `lib/empresas/types.ts`:

```ts
/**
 * Una empresa del grupo.
 *
 * Es la misma fila que `Empresa` de lib/rrhh/types.ts, más `codigo`. Vive acá porque desde el
 * multiempresa la empresa dejó de ser un catálogo de RRHH y pasó a ser el eje de todo el portal.
 * `lib/rrhh/types.ts` la re-exporta desde acá para no romper a sus consumidores.
 */
export interface Empresa {
  id: string
  nombre: string
  razon_social: string
  rtn: string
  /** Código corto (MPL, AISA, ACC): lo que entra en una tabla apretada o en un CSV. */
  codigo: string
  es_principal: boolean
  activo: boolean
  created_at: string
  updated_at: string
}

export const COLUMNAS_EMPRESA =
  'id,nombre,razon_social,rtn,codigo,es_principal,activo,created_at,updated_at'
```

- [ ] **Step 2: Escribir las consultas**

Crear `lib/empresas/queries.ts`:

```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { COLUMNAS_EMPRESA, type Empresa } from './types'

/**
 * Las empresas del grupo.
 *
 * LANZA en vez de devolver `[]`, igual que lib/rrhh/catalogos.ts: una lista vacía por error de
 * esquema se leería en pantalla como "no hay empresas" y alguien las volvería a crear a mano.
 * Y acá es peor que en un catálogo cualquiera — sin empresas, nadie entra a ningún módulo.
 */
export async function getEmpresas(
  opciones: { incluirInactivas?: boolean } = {},
): Promise<Empresa[]> {
  let q = getSupabase().from('rrhh_empresas').select(COLUMNAS_EMPRESA)
  if (!opciones.incluirInactivas) q = q.eq('activo', true)
  const { data, error } = await q
    .order('es_principal', { ascending: false })
    .order('nombre')
  if (error) throw new Error(`No se pudieron leer las empresas: ${error.message}`)
  return (data ?? []) as unknown as Empresa[]
}

/**
 * Las empresas que este usuario puede ver.
 *
 * El super admin no necesita filas en `user_empresa_access`: ve todas las ACTIVAS, incluidas las
 * que se creen mañana. Sin esta regla, crear una empresa nueva la dejaría invisible para quien la
 * acaba de crear.
 *
 * Para el resto, la intersección de sus accesos con las empresas activas: desactivar una empresa
 * la saca de circulación sin tener que ir a borrar los accesos uno por uno.
 *
 * Devuelve `[]` y no lanza cuando el usuario no tiene ninguna: es una configuración incompleta
 * legítima que el guard traduce a una pantalla que la explica, no un error de esquema.
 */
export async function getEmpresasDeUsuario(
  userId: string,
  esSuperAdmin: boolean,
): Promise<Empresa[]> {
  const activas = await getEmpresas()
  if (esSuperAdmin) return activas

  const { data, error } = await getSupabase()
    .from('user_empresa_access')
    .select('empresa_id')
    .eq('user_id', userId)
  if (error) throw new Error(`No se pudieron leer los accesos a empresas: ${error.message}`)

  const permitidas = new Set((data ?? []).map(f => (f as { empresa_id: string }).empresa_id))
  return activas.filter(e => permitidas.has(e.id))
}

/** Los nombres por id, para `describirAmbito`, que es puro y no va a buscarlos. */
export function nombresDeEmpresa(empresas: readonly Empresa[]): Map<string, string> {
  return new Map(empresas.map(e => [e.id, e.nombre]))
}
```

- [ ] **Step 3: Re-exportar `Empresa` desde `lib/rrhh/types.ts`**

En `lib/rrhh/types.ts`, reemplazar la `interface Empresa` (líneas 9-18) por:

```ts
/**
 * La empresa se mudó a lib/empresas/types.ts: desde el multiempresa dejó de ser un catálogo de
 * RRHH y pasó a ser el eje de todo el portal. Se re-exporta para no romper a los consumidores.
 */
export type { Empresa } from '@/lib/empresas/types'
```

- [ ] **Step 4: Verificar que compila y que los tests siguen pasando**

Run: `npx tsc --noEmit`
Expected: sin errores. Si aparecen TS2307 sobre rutas de `app/`, borrar `.next` y reintentar:
`rm -rf .next && npx tsc --noEmit`.

Run: `npm test`
Expected: los mismos 4 fallos preexistentes de `rrhh/edicion` y nada más nuevo.

- [ ] **Step 5: Commit**

```bash
git add lib/empresas/types.ts lib/empresas/queries.ts lib/rrhh/types.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): lectura de empresas y de los accesos

La empresa se muda de lib/rrhh/types.ts a lib/empresas/types.ts: dejo de ser
un catalogo de RRHH y paso a ser el eje del portal. RRHH la re-exporta.

getEmpresasDeUsuario le da al super admin TODAS las activas sin necesidad de
filas en user_empresa_access; sin eso, crear una empresa la dejaria invisible
para quien la acaba de crear. Para el resto es la interseccion de sus accesos
con las activas, asi desactivar una empresa la saca de circulacion sin ir a
borrar accesos uno por uno."
```

---

## Task 5: La cookie y la resolución del ámbito

**Files:**
- Create: `lib/empresas/cookie.ts`, `lib/empresas/guard.ts`, `lib/empresas/actions.ts`

**Interfaces:**
- Consumes: `elegirAmbito`, `VALOR_CONSOLIDADO`, `type Ambito` de `./ambito`;
  `getEmpresasDeUsuario` de `./queries`; `getPortalUserByEmail` de `@/lib/portal-admin/queries`.
- Produces:
  - `COOKIE_EMPRESA = 'mpl_empresa'`
  - `empresaDeCookie(): Promise<string | undefined>`
  - `interface ContextoEmpresa { ambito: Ambito; empresas: Empresa[]; puedeVerConsolidado: boolean }`
  - `resolverContextoEmpresa(email: string): Promise<ContextoEmpresa>`
  - `class ErrorEmpresa extends Error` con `motivo: 'sin_empresas'`
  - `cambiarEmpresaActiva(valor: string): Promise<void>` (server action)

- [ ] **Step 1: Escribir la cookie**

Crear `lib/empresas/cookie.ts`:

```ts
import 'server-only'
import { cookies } from 'next/headers'

/**
 * La cookie de la empresa activa.
 *
 * Se lee en el SERVIDOR. Es lo único que el navegador aporta a la decisión del ámbito, y por eso
 * `elegirAmbito` la valida contra las empresas que el usuario realmente tiene: puede llegar con
 * cualquier contenido, apuntando a una empresa a la que no tiene acceso, o con basura.
 */
export const COOKIE_EMPRESA = 'mpl_empresa'

/** Un año: es una preferencia, no una sesión. */
export const MAX_EDAD_COOKIE_EMPRESA = 60 * 60 * 24 * 365

export async function empresaDeCookie(): Promise<string | undefined> {
  const almacen = await cookies()
  return almacen.get(COOKIE_EMPRESA)?.value
}
```

- [ ] **Step 2: Escribir el guard**

Crear `lib/empresas/guard.ts`:

```ts
import 'server-only'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { elegirAmbito, type Ambito } from './ambito'
import { empresaDeCookie } from './cookie'
import { getEmpresasDeUsuario } from './queries'
import type { Empresa } from './types'

/**
 * Error del ámbito con el motivo distinguible, mismo molde que `ErrorRrhh`.
 *
 * 'sin_empresas' NO es un fallo de autenticación ni de permisos: es una configuración incompleta.
 * Redirigir por eso mandaría a la persona a una pantalla que no explica nada, así que los layouts
 * lo muestran con el correo para que se pueda arreglar en dos clics.
 */
export type MotivoEmpresa = 'no_encontrado' | 'sin_empresas'

export class ErrorEmpresa extends Error {
  constructor(public readonly motivo: MotivoEmpresa, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorEmpresa'
  }
}

export interface ContextoEmpresa {
  /** De qué empresas son las filas. Lo único que se le pasa a las consultas. */
  ambito: Ambito
  /** Las empresas que este usuario puede ver, para el selector y para los nombres de la franja. */
  empresas: Empresa[]
  /** Si tiene habilitada la opción "Todas las empresas". */
  puedeVerConsolidado: boolean
}

/**
 * El ámbito de quien consulta.
 *
 * Lo llaman los guards de cada módulo (`requireRrhhPerms`, `requireITManagerPerms`), no las
 * consultas: el ámbito se produce UNA vez por petición, en la puerta, y viaja en el contexto.
 *
 * Devuelve también la lista de empresas porque el selector y la franja la necesitan y ya está
 * leída — pedirla otra vez desde el layout serían dos consultas para el mismo dato.
 */
export async function resolverContextoEmpresa(email: string): Promise<ContextoEmpresa> {
  const portalUser = await getPortalUserByEmail(email)
  if (!portalUser) {
    throw new ErrorEmpresa('no_encontrado', `El usuario ${email} no está en portal_users`)
  }

  const empresas = await getEmpresasDeUsuario(portalUser.id, portalUser.is_super_admin)
  if (empresas.length === 0) {
    throw new ErrorEmpresa(
      'sin_empresas',
      `El usuario ${email} no tiene ninguna empresa asignada: pedile a un super administrador ` +
        `que se la asigne en Administración → Usuarios`,
    )
  }

  const puedeVerConsolidado = portalUser.puede_ver_consolidado || portalUser.is_super_admin
  const ambito = elegirAmbito({
    permitidas: empresas.map(e => ({ id: e.id, nombre: e.nombre })),
    cookie: await empresaDeCookie(),
    puedeVerConsolidado,
  })

  return { ambito, empresas, puedeVerConsolidado }
}
```

- [ ] **Step 3: Escribir la acción de cambio**

Crear `lib/empresas/actions.ts`:

```ts
'use server'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { auth } from '@/auth'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { VALOR_CONSOLIDADO } from './ambito'
import { COOKIE_EMPRESA, MAX_EDAD_COOKIE_EMPRESA } from './cookie'
import { getEmpresasDeUsuario } from './queries'

/**
 * Cambia la empresa activa.
 *
 * VALIDA del lado del servidor antes de escribir la cookie, aunque `elegirAmbito` ya ignore una
 * cookie que apunte a una empresa ajena. Son dos barreras a propósito: si esta acción escribiera
 * cualquier valor, la persona vería el selector cambiado y los datos no, y eso se lee como un bug
 * del portal en vez de como un permiso que no tiene.
 *
 * No devuelve nada: la página se recarga con `revalidatePath`. NADA de estado de empresa en el
 * cliente — si el filtro viviera en React, una pantalla que se olvidara de leerlo mostraría datos
 * de otra empresa con el nombre correcto arriba.
 */
export async function cambiarEmpresaActiva(valor: string): Promise<void> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new Error('No autenticado')

  const portalUser = await getPortalUserByEmail(email)
  if (!portalUser) throw new Error('No autenticado')

  if (valor === VALOR_CONSOLIDADO) {
    if (!portalUser.puede_ver_consolidado && !portalUser.is_super_admin) {
      throw new Error('No tenés habilitado el consolidado del grupo')
    }
  } else {
    const empresas = await getEmpresasDeUsuario(portalUser.id, portalUser.is_super_admin)
    if (!empresas.some(e => e.id === valor)) {
      throw new Error('No tenés acceso a esa empresa')
    }
  }

  const almacen = await cookies()
  almacen.set(COOKIE_EMPRESA, valor, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_EDAD_COOKIE_EMPRESA,
  })

  revalidatePath('/portales', 'layout')
}
```

- [ ] **Step 4: Agregar `puede_ver_consolidado` al tipo del usuario**

Sin esto el paso 2 no compila. En `lib/portal-admin/types.ts`, dentro de `interface PortalUser`,
después de `is_super_admin`:

```ts
  /**
   * Si ve la opción "Todas las empresas". Se CONCEDE, no se hereda de ningún rol.
   *
   * `is_super_admin` la implica en el guard (`resolverContextoEmpresa`) y no acá: el super admin
   * ya ve todas las empresas, así que negarle el consolidado sería teatro.
   */
  puede_ver_consolidado: boolean
```

- [ ] **Step 5: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sin errores.

Run: `npm run lint`
Expected: sin errores.

- [ ] **Step 6: Commit**

```bash
git add lib/empresas/cookie.ts lib/empresas/guard.ts lib/empresas/actions.ts lib/portal-admin/types.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): la cookie, el guard del ambito y el cambio de empresa

El ambito se produce UNA vez por peticion, en la puerta, y viaja en el
contexto: las consultas no lo resuelven.

La accion de cambio valida del lado del servidor aunque elegirAmbito ya
ignore una cookie ajena. Son dos barreras a proposito: si escribiera
cualquier valor, la persona veria el selector cambiado y los datos no, y eso
se lee como un bug del portal en vez de como un permiso que no tiene.

'sin_empresas' es un motivo distinguible porque no es falta de permisos sino
configuracion incompleta: los layouts lo muestran con el correo en vez de
redirigir a una pantalla que no explica nada."
```

---

## Task 6: El CRUD de empresas en /portales/admin

**Files:**
- Create: `lib/portal-admin/empresas-schemas.ts`, `lib/portal-admin/empresas-actions.ts`,
  `app/portales/admin/empresas/page.tsx`, `components/portal-admin/empresas-view.tsx`
- Test: `lib/portal-admin/empresas-schemas.test.ts`
- Modify: `app/portales/admin/layout.tsx`

**Interfaces:**
- Consumes: `getEmpresas` de `@/lib/empresas/queries`; `type Empresa` de `@/lib/empresas/types`;
  `requireSuperAdmin` de `./guard`.
- Produces:
  - `empresaCrearSchema`, `empresaEditarSchema` (zod)
  - `crearEmpresa(datos: unknown): Promise<{ success: true } | { error: string }>`
  - `editarEmpresa(id: string, datos: unknown): Promise<{ success: true } | { error: string }>`
  - `alternarEmpresaActiva(id: string, activo: boolean): Promise<{ success: true } | { error: string }>`

- [ ] **Step 1: Escribir el test del esquema**

Crear `lib/portal-admin/empresas-schemas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { empresaCrearSchema, empresaEditarSchema, normalizarCodigo } from './empresas-schemas'

describe('normalizarCodigo', () => {
  it('mayusculas y sin espacios', () => {
    expect(normalizarCodigo(' aisa ')).toBe('AISA')
  })

  it('vacio se queda vacio', () => {
    expect(normalizarCodigo('   ')).toBe('')
  })
})

describe('empresaCrearSchema', () => {
  it('el nombre es obligatorio', () => {
    const r = empresaCrearSchema.safeParse({ nombre: '  ' })
    expect(r.success).toBe(false)
  })

  it('con solo el nombre alcanza, el resto tiene default', () => {
    const r = empresaCrearSchema.parse({ nombre: 'AISA Asistencias' })
    expect(r).toEqual({
      nombre: 'AISA Asistencias',
      razon_social: '',
      rtn: '',
      codigo: '',
      activo: true,
    })
  })

  it('normaliza el codigo', () => {
    expect(empresaCrearSchema.parse({ nombre: 'x', codigo: ' aisa ' }).codigo).toBe('AISA')
  })

  it('el codigo no admite mas de 8 caracteres', () => {
    const r = empresaCrearSchema.safeParse({ nombre: 'x', codigo: 'DEMASIADOLARGO' })
    expect(r.success).toBe(false)
  })

  it('es_principal NO se puede fijar al crear', () => {
    // Es un invariante del grupo, no un campo de formulario: solo puede haber una principal y hoy
    // es MPL Asesores. zod descarta lo que no declara.
    const r = empresaCrearSchema.parse({ nombre: 'x', es_principal: true } as never)
    expect('es_principal' in r).toBe(false)
  })
})

describe('empresaEditarSchema', () => {
  it('acepta cambios parciales', () => {
    expect(empresaEditarSchema.parse({ rtn: '0801-1990-123456' }))
      .toEqual({ rtn: '0801-1990-123456' })
  })

  it('NO reintroduce los defaults del esquema de creacion', () => {
    // zod 4: `.partial()` conserva los `.default()`, asi que un esquema de edicion derivado con
    // .partial() sobrescribiria la fila entera con los defaults. Por eso este esquema se declara
    // aparte y no como `empresaCrearSchema.partial()`.
    const r = empresaEditarSchema.parse({ nombre: 'Nuevo' })
    expect(r).toEqual({ nombre: 'Nuevo' })
    expect('activo' in r).toBe(false)
    expect('codigo' in r).toBe(false)
  })

  it('un nombre en blanco sigue siendo invalido', () => {
    expect(empresaEditarSchema.safeParse({ nombre: '   ' }).success).toBe(false)
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test -- lib/portal-admin/empresas-schemas.test.ts`
Expected: FAIL con `Failed to resolve import "./empresas-schemas"`.

- [ ] **Step 3: Escribir los esquemas**

Crear `lib/portal-admin/empresas-schemas.ts`:

```ts
import { z } from 'zod'

/** El código va en mayúsculas y sin espacios: es lo que compara el índice único de la base. */
export function normalizarCodigo(valor: string): string {
  return valor.trim().toUpperCase()
}

const nombre = z.string().trim().min(1, 'El nombre es obligatorio').max(120)
const codigo = z
  .string()
  .transform(normalizarCodigo)
  .refine(c => c.length <= 8, 'El código no puede pasar de 8 caracteres')

/**
 * Alta de empresa.
 *
 * `es_principal` NO está: es un invariante del grupo (una sola principal, hoy MPL Asesores) y no
 * un campo de formulario. `z.object()` descarta lo que no declara, así que mandarlo desde el
 * cliente no hace nada — que es exactamente lo que queremos.
 */
export const empresaCrearSchema = z.object({
  nombre,
  razon_social: z.string().trim().max(200).default(''),
  rtn: z.string().trim().max(40).default(''),
  codigo: codigo.default(''),
  activo: z.boolean().default(true),
})

/**
 * Edición de empresa.
 *
 * Se declara APARTE y no como `empresaCrearSchema.partial()`. En zod 4 `.partial()` conserva los
 * `.default()`, así que el esquema derivado inyectaría `razon_social: ''`, `codigo: ''` y
 * `activo: true` en cada edición parcial — sobrescribiendo la fila entera con valores que nadie
 * escribió. Los defaults viven solo en el esquema de creación.
 */
export const empresaEditarSchema = z.object({
  nombre: nombre.optional(),
  razon_social: z.string().trim().max(200).optional(),
  rtn: z.string().trim().max(40).optional(),
  codigo: codigo.optional(),
})
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test -- lib/portal-admin/empresas-schemas.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 5: Escribir las acciones**

Crear `lib/portal-admin/empresas-actions.ts`:

```ts
'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireSuperAdmin } from './guard'
import { empresaCrearSchema, empresaEditarSchema } from './empresas-schemas'

const revalidate = () => revalidatePath('/portales', 'layout')

/** Traduce los errores de Postgres que el formulario puede provocar. El resto se muestra crudo. */
function mensajeDe(error: { code?: string; message: string }): string {
  if (error.code === '23505') {
    return 'Ya existe una empresa con ese nombre o ese código'
  }
  if (error.code === '23503') {
    return 'La empresa tiene registros asociados y no se puede quitar'
  }
  return error.message
}

export async function crearEmpresa(datos: unknown) {
  await requireSuperAdmin()
  const parsed = empresaCrearSchema.safeParse(datos)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }

  const { error } = await getSupabase().from('rrhh_empresas').insert(parsed.data)
  if (error) return { error: mensajeDe(error) }
  revalidate()
  return { success: true as const }
}

export async function editarEmpresa(id: string, datos: unknown) {
  await requireSuperAdmin()
  const parsed = empresaEditarSchema.safeParse(datos)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }
  if (Object.keys(parsed.data).length === 0) return { success: true as const }

  const { error } = await getSupabase()
    .from('rrhh_empresas')
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: mensajeDe(error) }
  revalidate()
  return { success: true as const }
}

/**
 * Activa o desactiva una empresa. NO hay borrado, y es deliberado.
 *
 * Las FK apuntan con `on delete restrict`, así que borrar una empresa con un solo empleado ya
 * falla — pero fallaría con un error de Postgres en pantalla. Mejor que la opción no exista:
 * desactivar la saca de los selectores y de las altas nuevas, y deja intacto el histórico. Una
 * empresa del grupo puede cerrar; sus tickets y sus expedientes no dejan de haber existido.
 *
 * La principal no se puede desactivar: es el destino del backfill y la referencia del grupo.
 */
export async function alternarEmpresaActiva(id: string, activo: boolean) {
  await requireSuperAdmin()
  const sb = getSupabase()

  if (!activo) {
    const { data } = await sb
      .from('rrhh_empresas')
      .select('es_principal,nombre')
      .eq('id', id)
      .maybeSingle()
    const fila = data as { es_principal: boolean; nombre: string } | null
    if (fila?.es_principal) {
      return { error: `${fila.nombre} es la empresa principal del grupo y no se puede desactivar` }
    }

    // Avisar en vez de dejar gente encerrada: un usuario cuya única empresa se desactiva deja de
    // entrar a RRHH y a IT Manager, y el mensaje que vería no diría por qué.
    const { count } = await sb
      .from('user_empresa_access')
      .select('*', { count: 'exact', head: true })
      .eq('empresa_id', id)
    if ((count ?? 0) > 0) {
      return {
        error:
          `Hay ${count} usuario(s) con acceso a esta empresa. Quitales el acceso primero, ` +
          `o quedarían sin poder entrar a RRHH ni a IT Manager.`,
      }
    }
  }

  const { error } = await sb
    .from('rrhh_empresas')
    .update({ activo, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: mensajeDe(error) }
  revalidate()
  return { success: true as const }
}
```

- [ ] **Step 6: Escribir la pantalla**

Crear `app/portales/admin/empresas/page.tsx`:

```tsx
import { getEmpresas } from '@/lib/empresas/queries'
import { EmpresasView } from '@/components/portal-admin/empresas-view'

export default async function AdminEmpresasPage() {
  const empresas = await getEmpresas({ incluirInactivas: true })
  const activas = empresas.filter(e => e.activo).length

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Empresas del grupo</h1>
        <p className="text-sm text-ink-40 mt-0.5">
          {empresas.length} empresa{empresas.length !== 1 ? 's' : ''} · {activas} activa
          {activas !== 1 ? 's' : ''}
          {' — '}quién ve cuál se define en Usuarios y Roles
        </p>
      </div>
      <EmpresasView empresas={empresas} />
    </div>
  )
}
```

- [ ] **Step 7: Escribir la vista**

Crear `components/portal-admin/empresas-view.tsx`. Seguir el molde visual de
`components/portal-admin/roles-view.tsx` (mismas clases de Tailwind del sistema: `bg-ink-0`,
`border-brand-10`, `text-ink-60`, `shadow-2`, `rounded-sm`). Contenido:

```tsx
'use client'
import { useState, useTransition } from 'react'
import { Building2, Check, Plus, X } from 'lucide-react'
import type { Empresa } from '@/lib/empresas/types'
import {
  alternarEmpresaActiva,
  crearEmpresa,
  editarEmpresa,
} from '@/lib/portal-admin/empresas-actions'

export function EmpresasView({ empresas }: { empresas: Empresa[] }) {
  const [creando, setCreando] = useState(false)
  const [editando, setEditando] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, iniciar] = useTransition()

  const enviar = (accion: () => Promise<{ success: true } | { error: string }>) => {
    setError(null)
    iniciar(async () => {
      const r = await accion()
      if ('error' in r) setError(r.error)
      else {
        setCreando(false)
        setEditando(null)
      }
    })
  }

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-sm px-3 py-2">
          {error}
        </p>
      )}

      <div className="bg-ink-0 border border-brand-10 rounded-sm shadow-2 divide-y divide-brand-10">
        {empresas.map(e => (
          <div key={e.id} className="px-4 py-3 flex items-center gap-3">
            <Building2 className="w-4 h-4 text-ink-40 shrink-0" strokeWidth={2} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-ink-100 truncate">
                {e.nombre}
                {e.codigo && <span className="ml-2 text-xs text-ink-40">{e.codigo}</span>}
                {e.es_principal && (
                  <span className="ml-2 text-[10px] uppercase tracking-wide text-brand-100">principal</span>
                )}
              </p>
              <p className="text-xs text-ink-40 truncate">
                {e.razon_social || 'Sin razón social'}
                {e.rtn && ` · RTN ${e.rtn}`}
              </p>
            </div>
            {!e.activo && <span className="text-xs text-ink-40">inactiva</span>}
            <button
              type="button"
              disabled={pendiente}
              onClick={() => setEditando(editando === e.id ? null : e.id)}
              className="text-xs text-ink-40 hover:text-brand-100 px-2 py-1 rounded-sm hover:bg-brand-10"
            >
              Editar
            </button>
            <button
              type="button"
              disabled={pendiente}
              onClick={() => enviar(() => alternarEmpresaActiva(e.id, !e.activo))}
              className="text-xs text-ink-40 hover:text-brand-100 px-2 py-1 rounded-sm hover:bg-brand-10"
            >
              {e.activo ? 'Desactivar' : 'Activar'}
            </button>
          </div>
        ))}
      </div>

      {/* Formulario de alta y de edición: mismos campos, distinta acción. */}
      {(creando || editando) && (
        <FormularioEmpresa
          empresa={editando ? empresas.find(e => e.id === editando) : undefined}
          pendiente={pendiente}
          onCancelar={() => { setCreando(false); setEditando(null); setError(null) }}
          onGuardar={datos =>
            enviar(() => (editando ? editarEmpresa(editando, datos) : crearEmpresa(datos)))
          }
        />
      )}

      {!creando && !editando && (
        <button
          type="button"
          onClick={() => setCreando(true)}
          className="flex items-center gap-2 text-sm text-brand-100 hover:underline"
        >
          <Plus className="w-4 h-4" strokeWidth={2} aria-hidden /> Agregar empresa
        </button>
      )}
    </div>
  )
}

function FormularioEmpresa({
  empresa, pendiente, onCancelar, onGuardar,
}: {
  empresa?: Empresa
  pendiente: boolean
  onCancelar: () => void
  onGuardar: (datos: Record<string, string>) => void
}) {
  return (
    <form
      className="bg-ink-0 border border-brand-10 rounded-sm shadow-2 p-4 space-y-3"
      onSubmit ={ev => {
        ev.preventDefault()
        const f = new FormData(ev.currentTarget)
        onGuardar({
          nombre: String(f.get('nombre') ?? ''),
          razon_social: String(f.get('razon_social') ?? ''),
          rtn: String(f.get('rtn') ?? ''),
          codigo: String(f.get('codigo') ?? ''),
        })
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo nombre="nombre" etiqueta="Nombre" valor={empresa?.nombre} requerido />
        <Campo nombre="codigo" etiqueta="Código corto" valor={empresa?.codigo} ayuda="MPL, AISA, ACC" />
        <Campo nombre="razon_social" etiqueta="Razón social" valor={empresa?.razon_social} />
        <Campo nombre="rtn" etiqueta="RTN" valor={empresa?.rtn} />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={pendiente}
          className="flex items-center gap-1.5 text-sm bg-brand-100 text-ink-0 px-3 py-1.5 rounded-sm disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          {empresa ? 'Guardar' : 'Crear'}
        </button>
        <button
          type="button"
          onClick={onCancelar}
          className="flex items-center gap-1.5 text-sm text-ink-40 px-3 py-1.5 rounded-sm hover:bg-brand-10"
        >
          <X className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Cancelar
        </button>
      </div>
    </form>
  )
}

function Campo({
  nombre, etiqueta, valor, ayuda, requerido,
}: {
  nombre: string; etiqueta: string; valor?: string; ayuda?: string; requerido?: boolean
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-ink-60 mb-1">{etiqueta}</span>
      <input
        name={nombre}
        defaultValue={valor ?? ''}
        required={requerido}
        className="w-full text-sm border border-brand-10 rounded-sm px-2.5 py-1.5 focus:outline-none focus:border-brand-100"
      />
      {ayuda && <span className="block text-[11px] text-ink-40 mt-0.5">{ayuda}</span>}
    </label>
  )
}
```

- [ ] **Step 8: Agregar el enlace al menú de administración**

En `app/portales/admin/layout.tsx`:

1. En el import de `lucide-react`, agregar `Building2`:
   `import { ArrowLeft, Building2, Users, Shield, type LucideIcon } from 'lucide-react'`
2. Después del `NavLink` de "Roles por Portal", agregar:
   `<NavLink href="/portales/admin/empresas" label="Empresas" icon={Building2} />`

- [ ] **Step 9: Verificar**

Run: `npm test -- lib/portal-admin/empresas-schemas.test.ts`
Expected: PASS.

Run: `npx tsc --noEmit && npm run lint`
Expected: sin errores.

- [ ] **Step 10: Commit**

```bash
git add lib/portal-admin/empresas-schemas.ts lib/portal-admin/empresas-schemas.test.ts lib/portal-admin/empresas-actions.ts app/portales/admin/empresas/page.tsx components/portal-admin/empresas-view.tsx app/portales/admin/layout.tsx
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): modulo de empresas en administracion

Solo super admin, sin un guard nuevo: el layout de /portales/admin ya lo
exige, y las acciones llaman requireSuperAdmin porque se despachan por ID sin
re-ejecutar el layout.

No hay borrado, solo desactivar: las FK son restrict, asi que borrar una
empresa con un empleado ya falla, pero fallaria con un error de Postgres en
pantalla. Y desactivar tampoco procede si hay usuarios con acceso — quedarian
sin poder entrar a ningun modulo y el mensaje no diria por que.

El esquema de edicion se declara aparte y no con .partial(): en zod 4
.partial() conserva los .default(), asi que el derivado sobrescribiria la
fila entera con valores que nadie escribio."
```

---

## Task 7: Asignar empresas y el consolidado a cada usuario

**Files:**
- Modify: `lib/portal-admin/queries.ts`, `lib/portal-admin/types.ts`, `lib/portal-admin/actions.ts`,
  `components/portal-admin/users-view.tsx`, `app/portales/admin/usuarios/page.tsx`

**Interfaces:**
- Consumes: `getEmpresas` de `@/lib/empresas/queries`; `type Empresa` de `@/lib/empresas/types`.
- Produces:
  - `PortalUser.empresas?: string[]` — ids de `user_empresa_access`
  - `setUserEmpresas(userId: string, empresaIds: string[]): Promise<{ success: true } | { error: string }>`
  - `updatePortalUser` acepta además `puede_ver_consolidado: boolean`

- [ ] **Step 1: Agregar `empresas` al tipo**

En `lib/portal-admin/types.ts`, dentro de `interface PortalUser`, junto a `access?`:

```ts
  /**
   * Ids de las empresas que este usuario puede ver (`user_empresa_access`).
   *
   * Opcional como `access`: no todas las consultas la traen. Para el super admin viene igual con
   * lo que diga la tabla, aunque el guard le dé todas las activas — así la pantalla de
   * administración muestra lo que hay guardado y no una ficción.
   */
  empresas?: string[]
```

- [ ] **Step 2: Traerlas en las consultas**

En `lib/portal-admin/queries.ts`:

En `getPortalUsers`, después del bloque que arma `accessByUser`, agregar:

```ts
  const { data: empresas } = await sb.from('user_empresa_access').select('user_id,empresa_id')
  const empresasByUser = (empresas ?? []).reduce<Record<string, string[]>>((map, e) => {
    const fila = e as { user_id: string; empresa_id: string }
    ;(map[fila.user_id] ??= []).push(fila.empresa_id)
    return map
  }, {})
```

y cambiar el `return` por:

```ts
  return users.map(u => ({
    ...u,
    access: accessByUser[u.id] ?? [],
    empresas: empresasByUser[u.id] ?? [],
  }))
```

En `getPortalUserByEmail` y en `getPortalUserById`, después de leer `access`, agregar:

```ts
  const { data: empresas } = await sb
    .from('user_empresa_access')
    .select('empresa_id')
    .eq('user_id', user.id)
```

y cambiar el `return` por:

```ts
  return {
    ...user,
    access: access ?? [],
    empresas: (empresas ?? []).map(e => (e as { empresa_id: string }).empresa_id),
  }
```

- [ ] **Step 3: Escribir la acción**

En `lib/portal-admin/actions.ts`, en la sección de usuarios:

```ts
/**
 * Fija EXACTAMENTE las empresas de un usuario: borra las que sobran e inserta las que faltan.
 *
 * Se hace por diferencia y no con "borrar todo e insertar todo" para no perder los `created_at`
 * de los accesos que no cambiaron — es el único rastro de cuándo se le dio acceso a cada empresa.
 *
 * Dejar a alguien con CERO empresas está permitido: es cómo se le quita el acceso a RRHH y a IT
 * Manager sin tocar sus roles. El guard lo traduce a una pantalla que lo explica.
 */
export async function setUserEmpresas(userId: string, empresaIds: string[]) {
  await requireSuperAdmin()
  const sb = getSupabase()

  const { data: actuales, error: errorLectura } = await sb
    .from('user_empresa_access')
    .select('empresa_id')
    .eq('user_id', userId)
  if (errorLectura) return { error: errorLectura.message }

  const antes = new Set((actuales ?? []).map(f => (f as { empresa_id: string }).empresa_id))
  const despues = new Set(empresaIds.filter(Boolean))

  const aBorrar = [...antes].filter(id => !despues.has(id))
  const aInsertar = [...despues].filter(id => !antes.has(id))

  if (aBorrar.length > 0) {
    const { error } = await sb
      .from('user_empresa_access')
      .delete()
      .eq('user_id', userId)
      .in('empresa_id', aBorrar)
    if (error) return { error: error.message }
  }

  if (aInsertar.length > 0) {
    const { error } = await sb
      .from('user_empresa_access')
      .insert(aInsertar.map(empresa_id => ({ user_id: userId, empresa_id })))
    if (error) return { error: error.message }
  }

  revalidate()
  return { success: true as const }
}
```

Y en la firma de `updatePortalUser`, agregar `puede_ver_consolidado` al `Partial<{...}>`:

```ts
export async function updatePortalUser(id: string, data: Partial<{
  full_name: string
  is_super_admin: boolean
  active: boolean
  puede_ver_consolidado: boolean
}>) {
```

No hace falta tocar el cuerpo: ya hace `update({ ...data, updated_at })`. El guardrail del último
super admin solo mira `is_super_admin` y `active`, y sigue estando bien: el consolidado no es un
privilegio de administración.

- [ ] **Step 4: Pasar las empresas a la vista**

En `app/portales/admin/usuarios/page.tsx`:

```tsx
import { getPortalUsers, getAllPortalRoles } from '@/lib/portal-admin/queries'
import { getEmpresas } from '@/lib/empresas/queries'
import { portales } from '@/lib/portales'
import { UsersPortalView } from '@/components/portal-admin/users-view'

export default async function AdminUsuariosPage() {
  const [users, allRoles, empresas] = await Promise.all([
    getPortalUsers(),
    getAllPortalRoles(),
    getEmpresas({ incluirInactivas: true }),
  ])
```

y en el JSX, pasar `empresas={empresas}` a `<UsersPortalView>`.

- [ ] **Step 5: Agregar las casillas a la vista de usuarios**

En `components/portal-admin/users-view.tsx`:

1. Agregar `empresas: Empresa[]` a las props del componente, con
   `import type { Empresa } from '@/lib/empresas/types'`.
2. Importar la acción: `import { setUserEmpresas } from '@/lib/portal-admin/actions'`.
3. En el panel de cada usuario (donde ya se editan los portales y roles), agregar una sección
   "Empresas" con una casilla por empresa activa y una casilla "Puede ver el consolidado del
   grupo", siguiendo el mismo patrón de `useTransition` + acción que ya usa el archivo para los
   portales. La casilla de empresa llama a `setUserEmpresas(user.id, nuevaLista)`; la del
   consolidado, a `updatePortalUser(user.id, { puede_ver_consolidado: valor })`.
4. Encima de las casillas, una línea de aviso cuando la lista queda vacía:

```tsx
{(user.empresas?.length ?? 0) === 0 && (
  <p className="text-xs text-amber-700">
    Sin empresas asignadas: no puede entrar a Recursos Humanos ni a IT Manager.
  </p>
)}
```

5. Para el super admin, en vez de las casillas, la leyenda:

```tsx
{user.is_super_admin && (
  <p className="text-xs text-ink-40">
    Super administrador: ve todas las empresas activas, incluidas las que se creen después.
  </p>
)}
```

- [ ] **Step 6: Verificar**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: sin errores nuevos; siguen los 4 fallos preexistentes de `rrhh/edicion`.

- [ ] **Step 7: Commit**

```bash
git add lib/portal-admin/ components/portal-admin/users-view.tsx app/portales/admin/usuarios/page.tsx
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): asignar empresas y el consolidado por usuario

setUserEmpresas trabaja por diferencia y no borrando e insertando todo: asi
no se pierden los created_at de los accesos que no cambiaron, que son el
unico rastro de cuando se le dio acceso a cada empresa.

Dejar a alguien con CERO empresas esta permitido a proposito: es como se le
quita RRHH e IT Manager sin tocarle los roles. La pantalla lo avisa en vez de
dejarlo pasar en silencio."
```

---

## Task 8: El selector y la franja de contexto

**Files:**
- Create: `components/empresas/selector-empresa.tsx`, `components/empresas/franja-empresa.tsx`
- Test: `components/empresas/selector-empresa.test.tsx`

**Interfaces:**
- Consumes: `cambiarEmpresaActiva` de `@/lib/empresas/actions`; `VALOR_CONSOLIDADO`,
  `describirAmbito`, `esConsolidado`, `type Ambito` de `@/lib/empresas/ambito`;
  `type Empresa` de `@/lib/empresas/types`.
- Produces:
  - `<SelectorEmpresa ambito empresas puedeVerConsolidado />` (cliente)
  - `<FranjaEmpresa ambito empresas puedeVerConsolidado etiquetaRol? colorRol? />` (servidor)

- [ ] **Step 1: Escribir el test del selector**

Crear `components/empresas/selector-empresa.test.tsx`:

```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SelectorEmpresa } from './selector-empresa'
import { ambitoUna, ambitoVarias } from '@/lib/empresas/ambito'

const cambiar = vi.fn()
vi.mock('@/lib/empresas/actions', () => ({
  cambiarEmpresaActiva: (valor: string) => cambiar(valor),
}))

const MPL = { id: 'e-mpl', nombre: 'MPL Asesores', codigo: 'MPL' }
const AISA = { id: 'e-aisa', nombre: 'AISA Asistencias', codigo: 'AISA' }
const empresas = [MPL, AISA].map(e => ({
  ...e, razon_social: '', rtn: '', es_principal: false, activo: true,
  created_at: '', updated_at: '',
}))

beforeEach(() => cambiar.mockReset())

describe('SelectorEmpresa', () => {
  it('con una sola empresa NO hay desplegable, solo el nombre', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={[empresas[0]]}
        puedeVerConsolidado={false}
      />,
    )
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('MPL Asesores')).toBeTruthy()
  })

  it('con dos empresas hay desplegable con las dos', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )
    const select = screen.getByRole('combobox')
    expect(select).toBeTruthy()
    expect(screen.getByRole('option', { name: /MPL Asesores/ })).toBeTruthy()
    expect(screen.getByRole('option', { name: /AISA Asistencias/ })).toBeTruthy()
  })

  it('sin el consolidado habilitado, la opcion "Todas" NO aparece', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )
    expect(screen.queryByRole('option', { name: /Todas las empresas/ })).toBeNull()
  })

  it('con el consolidado habilitado, aparece', () => {
    render(
      <SelectorEmpresa
        ambito={ambitoVarias(['e-mpl', 'e-aisa'])}
        empresas={empresas}
        puedeVerConsolidado
      />,
    )
    expect(screen.getByRole('option', { name: /Todas las empresas/ })).toBeTruthy()
  })

  it('elegir una empresa llama a la accion con su id', async () => {
    render(
      <SelectorEmpresa
        ambito={ambitoUna('e-mpl')}
        empresas={empresas}
        puedeVerConsolidado={false}
      />,
    )
    await userEvent.selectOptions(screen.getByRole('combobox'), 'e-aisa')
    expect(cambiar).toHaveBeenCalledWith('e-aisa')
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test -- components/empresas/selector-empresa.test.tsx`
Expected: FAIL con `Failed to resolve import "./selector-empresa"`.

- [ ] **Step 3: Escribir el selector**

Crear `components/empresas/selector-empresa.tsx`:

```tsx
'use client'
import { useTransition } from 'react'
import { Building2 } from 'lucide-react'
import { cambiarEmpresaActiva } from '@/lib/empresas/actions'
import { VALOR_CONSOLIDADO, esConsolidado, type Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'

/**
 * El selector de empresa activa.
 *
 * Con UNA sola empresa no hay desplegable, solo el nombre: es el caso de la mayoría de los
 * usuarios y un `<select>` de un elemento no aporta nada.
 *
 * Es un `<select>` nativo y no un menú a medida a propósito: vive en una franja de una línea, se
 * usa con teclado, y el nativo ya es accesible sin que haya que reimplementar el foco.
 *
 * Al cambiar, la acción reescribe la cookie y revalida: la página vuelve del servidor con los
 * datos de la otra empresa. NADA de estado de empresa en el cliente — si el filtro viviera acá,
 * una pantalla que se olvidara de leerlo mostraría datos de otra empresa con el nombre correcto
 * arriba.
 */
export function SelectorEmpresa({
  ambito,
  empresas,
  puedeVerConsolidado,
}: {
  ambito: Ambito
  empresas: Empresa[]
  puedeVerConsolidado: boolean
}) {
  const [pendiente, iniciar] = useTransition()

  const valor = esConsolidado(ambito) ? VALOR_CONSOLIDADO : ambito.empresaId
  const ofreceConsolidado = puedeVerConsolidado && empresas.length > 1

  if (empresas.length === 1 && !ofreceConsolidado) {
    return (
      <span className="flex items-center gap-1.5 text-xs font-medium">
        <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
        {empresas[0].nombre}
      </span>
    )
  }

  return (
    <label className="flex items-center gap-1.5 text-xs font-medium">
      <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
      <span className="sr-only">Empresa activa</span>
      <select
        value={valor}
        disabled={pendiente}
        onChange={ev => {
          const elegido = ev.target.value
          iniciar(async () => {
            await cambiarEmpresaActiva(elegido)
          })
        }}
        className="bg-transparent border-0 text-xs font-medium focus:outline-none focus:underline cursor-pointer disabled:opacity-60"
      >
        {ofreceConsolidado && (
          <option value={VALOR_CONSOLIDADO}>Todas las empresas ({empresas.length})</option>
        )}
        {empresas.map(e => (
          <option key={e.id} value={e.id}>
            {e.nombre}
          </option>
        ))}
      </select>
    </label>
  )
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test -- components/empresas/selector-empresa.test.tsx`
Expected: PASS, 5 tests.

- [ ] **Step 5: Escribir la franja**

Crear `components/empresas/franja-empresa.tsx`:

```tsx
import { Building2, Lock } from 'lucide-react'
import { esConsolidado, type Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { SelectorEmpresa } from './selector-empresa'

/**
 * La franja de contexto: en qué empresa estás parado y, si tenés más de una, el selector.
 *
 * Se muestra SIEMPRE, también para el admin total. RRHH la escondía cuando el usuario tenía todos
 * los permisos, porque era una advertencia de permisos limitados. Con multiempresa dejó de serlo:
 * saber en qué empresa estás es contexto que necesita todo el mundo, y quien ve las tres es
 * justamente quien más lo necesita.
 *
 * En CONSOLIDADO cambia de color, porque es un modo distinto: se lee y se compara, no se opera.
 * Los formularios de alta se desactivan en ese modo (`empresaParaEscribir` lanza), y el color es
 * lo que hace que eso no se lea como un error.
 *
 * `etiquetaRol` y `claseRol` son opcionales: RRHH ya tenía su propia franja de rol y la sigue
 * pasando; IT Manager no tiene una y no pasa nada.
 */
export function FranjaEmpresa({
  ambito,
  empresas,
  puedeVerConsolidado,
  modulo,
  etiquetaRol,
  claseRol,
}: {
  ambito: Ambito
  empresas: Empresa[]
  puedeVerConsolidado: boolean
  modulo: string
  etiquetaRol?: string
  claseRol?: string
}) {
  const consolidado = esConsolidado(ambito)
  const clases = consolidado
    ? 'bg-amber-50 text-amber-900 border-amber-200'
    : (claseRol ?? 'bg-brand-10 text-ink-60 border-brand-10')

  return (
    <div
      className={`flex-shrink-0 flex items-center gap-2 px-5 py-2 text-xs font-medium border-b ${clases}`}
    >
      {etiquetaRol ? (
        <>
          <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          <span>
            Estás viendo {modulo} como <strong>{etiquetaRol}</strong>
          </span>
        </>
      ) : (
        <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
      )}

      <span className="text-ink-40" aria-hidden>·</span>
      <SelectorEmpresa
        ambito={ambito}
        empresas={empresas}
        puedeVerConsolidado={puedeVerConsolidado}
      />

      {consolidado && (
        <span className="ml-auto">
          Consolidado del grupo: solo lectura. Elegí una empresa para crear o modificar.
        </span>
      )}
    </div>
  )
}
```

- [ ] **Step 6: Verificar**

Run: `npx tsc --noEmit && npm run lint`
Expected: sin errores.

- [ ] **Step 7: Commit**

```bash
git add components/empresas/
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): el selector y la franja de contexto

La franja se muestra SIEMPRE, tambien para el admin total. RRHH la escondia
cuando el usuario tenia todos los permisos porque era una advertencia de
permisos limitados; con multiempresa dejo de serlo — saber en que empresa
estas es contexto que necesita todo el mundo.

Con una sola empresa no hay desplegable, solo el nombre. En consolidado la
franja cambia de color y lo dice: se lee y se compara, no se opera. El color
es lo que hace que los botones de alta desactivados no se lean como un error."
```

---

## Task 9: Enchufar el ámbito en RRHH

**Files:**
- Modify: `lib/rrhh/guard.ts`, `lib/rrhh/queries.ts`, `lib/rrhh/catalogos.ts`,
  `app/portales/rrhh/layout.tsx`

**Interfaces:**
- Consumes: `resolverContextoEmpresa`, `ErrorEmpresa` de `@/lib/empresas/guard`; `aplicarAmbito`,
  `type Ambito` de `@/lib/empresas/ambito`.
- Produces: `ContextoRrhh` gana `ambito: Ambito`, `empresas: Empresa[]` y
  `puedeVerConsolidado: boolean`. `getColaboradores(ambito, alcance, filtros?)`.
  `getDepartamentos(ambito, opciones?)`, `getCentrosCosto(ambito, opciones?)`,
  `getPuestos(ambito, puedeVerCompensacion, opciones?)`.

> **El ámbito va PRIMERO en la firma, antes del alcance.** No es estética: refleja el orden en que
> se razona el filtro —de qué empresas, y de esas, de qué personas— y hace que un llamador que se
> olvide del ámbito falle en el primer argumento, donde el error de TypeScript es más claro.

- [ ] **Step 1: Agregar el ámbito al contexto del guard**

En `lib/rrhh/guard.ts`:

1. Agregar los imports:

```ts
import { resolverContextoEmpresa } from '@/lib/empresas/guard'
import type { Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
```

2. Extender `ContextoRrhh`:

```ts
export interface ContextoRrhh {
  email: string
  perms: Perms
  alcance: Alcance
  /**
   * De qué empresas son las filas. Encadenado con el alcance: el ámbito recorta de qué EMPRESAS,
   * el alcance de qué PERSONAS. Una jefatura de AISA ve `su equipo ∩ AISA`.
   */
  ambito: Ambito
  /** Para el selector de la franja. Ya está leído acá, así que el layout no lo pide de nuevo. */
  empresas: Empresa[]
  puedeVerConsolidado: boolean
}
```

3. Agregar `'sin_empresas'` al tipo `MotivoRrhh`:

```ts
export type MotivoRrhh = 'no_autenticado' | 'sin_acceso' | 'sin_vinculo' | 'padron_excedido' | 'sin_empresas'
```

4. En `requireRrhhPerms`, antes del `return`, resolver el ámbito y traducir el error:

```ts
  const alcance = await resolverAlcance(email, role)

  // El ámbito se resuelve acá y no en cada consulta: una vez por petición, en la puerta.
  // `ErrorEmpresa` se traduce a `ErrorRrhh` para que el layout siga distinguiendo un solo tipo de
  // error y no tenga que conocer el módulo de empresas.
  let contextoEmpresa
  try {
    contextoEmpresa = await resolverContextoEmpresa(email)
  } catch (e) {
    if (e instanceof ErrorEmpresa && e.motivo === 'sin_empresas') {
      throw new ErrorRrhh('sin_empresas', e.message)
    }
    throw e
  }

  return {
    email,
    perms,
    alcance,
    ambito: contextoEmpresa.ambito,
    empresas: contextoEmpresa.empresas,
    puedeVerConsolidado: contextoEmpresa.puedeVerConsolidado,
  }
```

con `import { ErrorEmpresa, resolverContextoEmpresa } from '@/lib/empresas/guard'`.

- [ ] **Step 2: Aplicar el ámbito en `getColaboradores`**

En `lib/rrhh/queries.ts`:

1. Agregar `import { aplicarAmbito, type Ambito } from '@/lib/empresas/ambito'`.
2. Extender el bloque "LA REGLA DE ESTE ARCHIVO" del encabezado con:

```
// DESDE EL MULTIEMPRESA hay DOS filtros, y los dos son obligatorios en la firma:
//   `ambito: Ambito`   — de qué EMPRESAS son las filas
//   `alcance: Alcance` — de qué PERSONAS
// Los dos llevan marca fantasma, así que ninguno se puede escribir a mano ni omitir. El ámbito va
// primero porque es el orden en que se razona el filtro, y porque así el error de TypeScript de
// quien se olvide de él apunta al primer argumento.
//
// Y los CATÁLOGOS cambiaron de bando: antes no recibían nada porque un catálogo era global. Ya no
// lo es — un departamento, un puesto y un centro de costo son DE UNA EMPRESA. Reciben ámbito
// (pero no alcance: siguen sin ser filas de nadie). Ver el encabezado de catalogos.ts.
```

3. Cambiar la firma y agregar el filtro:

```ts
export async function getColaboradores(
  ambito: Ambito,
  alcance: Alcance,
  filtros: FiltrosColaborador = {},
): Promise<Colaborador[]> {
  let q = getSupabase().from('employees').select(COLUMNAS_COLABORADOR)

  // Los dos filtros van primero y siempre. Estas dos líneas son las únicas que deciden de quién
  // son las filas: el ámbito la empresa, el alcance la persona.
  q = aplicarAmbito(q, ambito)
  q = aplicarAlcance(q, alcance, 'id')
```

4. Hacer lo mismo en el resto de las funciones exportadas del archivo que consulten `employees`:
   agregar `ambito: Ambito` como primer parámetro y `q = aplicarAmbito(q, ambito)` junto al
   `aplicarAlcance` existente.

- [ ] **Step 3: Aplicar el ámbito en los catálogos**

En `lib/rrhh/catalogos.ts`:

1. Agregar `import { aplicarAmbito, type Ambito } from '@/lib/empresas/ambito'`.
2. Reemplazar el párrafo del encabezado que dice que los catálogos no reciben alcance por:

```
 * Estas funciones NO reciben `Alcance` —un catálogo no tiene filas de nadie— pero SÍ reciben
 * `Ambito`. La distinción es la que ordena todo el módulo:
 *
 *   el ALCANCE decide de quién son las filas — y un catálogo no es de nadie,
 *   el ÁMBITO decide de qué empresa son las filas — y un catálogo SÍ es de una empresa,
 *   el PERMISO decide qué columnas trae cada fila — y eso aplica igual a un catálogo.
 *
 * Antes del multiempresa acá decía que un catálogo es global y por eso no recibía nada. Eso dejó
 * de ser cierto: `rrhh_departamentos`, `rrhh_puestos` y `rrhh_centros_costo` tienen `empresa_id`
 * desde el Incremento 0, y dos empresas del grupo pueden tener cada una su "Contabilidad".
 * Devolver los departamentos de AISA a alguien de MPL Asesores no es solo una fuga: es un
 * desplegable donde se puede elegir mal.
 *
 * `getEmpresas()` se fue a lib/empresas/queries.ts: la empresa dejó de ser un catálogo de RRHH.
```

3. Quitar `getEmpresas` y `COLUMNAS_EMPRESA` de este archivo (viven en `lib/empresas/`), y
   re-exportar para no romper consumidores:

```ts
export { getEmpresas } from '@/lib/empresas/queries'
```

4. Agregar `ambito: Ambito` como primer parámetro y el filtro a las tres funciones de catálogo:

```ts
export async function getDepartamentos(
  ambito: Ambito,
  opciones: { incluirInactivos?: boolean } = {},
): Promise<Departamento[]> {
  let q = getSupabase().from('rrhh_departamentos').select(COLUMNAS_DEPARTAMENTO)
  q = aplicarAmbito(q, ambito)
  if (!opciones.incluirInactivos) q = q.eq('activo', true)
  ...
```

Idéntico en `getCentrosCosto` y en `getPuestos` (en `getPuestos`, el ámbito va antes de
`puedeVerCompensacion`).

5. En `contarPorDepartamento` y `getResumenPuestos`, que leen `employees`, agregar `ambito: Ambito`
   y `aplicarAmbito` sobre la consulta a `employees`. Un conteo del padrón de otra empresa es una
   fuga aunque no muestre nombres: dice cuánta gente tiene.

- [ ] **Step 4: Actualizar todos los llamadores**

Run: `npx tsc --noEmit`

Esto va a listar cada llamador roto — es el punto de la firma obligatoria. Recorrer la lista y en
cada `page.tsx` o action de `app/portales/rrhh/**` y `lib/rrhh/*-server.ts`, pasar
`contexto.ambito` (que ya viene de `requireRrhhPerms()`) como primer argumento.

Repetir hasta que `tsc` salga limpio. Si aparecen TS2307 sobre rutas de `app/`,
`rm -rf .next && npx tsc --noEmit`.

- [ ] **Step 5: Poner la franja en el layout de RRHH**

En `app/portales/rrhh/layout.tsx`:

1. Importar `FranjaEmpresa` de `@/components/empresas/franja-empresa`.
2. Manejar el motivo nuevo: en el `catch`, junto a los otros, `sin_empresas` va por
   `AvisoDeConfiguracion` (que ya existe y muestra el mensaje con el correo), NO por redirect:

```tsx
      if (e.motivo === 'sin_acceso') redirect('/portales?sin_acceso=rrhh')
      // 'sin_vinculo' y 'sin_empresas' son problemas de DATOS, no de permisos: redirigir por eso
      // manda a la persona a una pantalla que no explica nada.
      return <AvisoDeConfiguracion mensaje={e.message} />
```

3. Reemplazar el bloque `{!esAdminTotal && (<div className=...>...</div>)}` por la franja, que
   ahora se muestra siempre:

```tsx
          <FranjaEmpresa
            ambito={contexto.ambito}
            empresas={contexto.empresas}
            puedeVerConsolidado={contexto.puedeVerConsolidado}
            modulo="Recursos Humanos"
            etiquetaRol={esAdminTotal ? undefined : etiqueta}
            claseRol={esAdminTotal ? undefined : `${color.bg} ${color.text} ${color.border}`}
          />
```

El detalle del alcance y de compensación que decía la franja vieja se conserva: pasarlo dentro de
`etiquetaRol` no alcanza, así que agregar a `FranjaEmpresa` una prop opcional
`detalle?: React.ReactNode` y renderizarla después de la etiqueta del rol, con el texto que ya
armaba el layout (`describirAlcance(alcance).toLowerCase()` y el aviso de compensación).

- [ ] **Step 6: Verificar**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: sin errores nuevos; siguen los 4 fallos preexistentes de `rrhh/edicion`.

- [ ] **Step 7: Commit**

```bash
git add lib/rrhh/ app/portales/rrhh/layout.tsx
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): el ambito enchufado en RRHH

Dos filtros encadenados y los dos obligatorios en la firma: el ambito recorta
de que EMPRESAS, el alcance de que PERSONAS. Los dos llevan marca fantasma,
asi que ninguno se puede omitir ni escribir a mano.

Los catalogos cambiaron de bando. El encabezado de catalogos.ts decia que un
catalogo es global y por eso no recibia nada; dejo de ser cierto — un
departamento y un puesto son DE UNA EMPRESA desde el Incremento 0, y dos
empresas del grupo pueden tener cada una su Contabilidad. Devolver los
departamentos de AISA a alguien de MPL no es solo una fuga: es un desplegable
donde se puede elegir mal.

Los conteos agregados tambien se filtran: decir cuanta gente tiene otra
empresa es una fuga aunque no muestre nombres."
```

---

## Task 10: Enchufar el ámbito en IT Manager

**Files:**
- Modify: `lib/it-manager/guard.ts`, `lib/it-manager/queries.ts`,
  `app/api/it-manager/catalogos/route.ts`, `app/portales/it-manager/layout.tsx`,
  `lib/empresas/tablas.test.ts`

**Interfaces:**
- Consumes: lo mismo que la Task 9.
- Produces: el contexto de `requireITManagerPerms()` gana `ambito`, `empresas` y
  `puedeVerConsolidado`. `getEmployees(ambito)`.

> **Alcance de esta task:** solo `employees`. `assets`, `licenses`, `tickets` y `activity_log` NO
> tienen `empresa_id` todavía — los migra el Incremento 2. Filtrarlos acá haría fallar cada
> consulta por una columna que no existe.

- [ ] **Step 1: Agregar el ámbito al guard de IT Manager**

En `lib/it-manager/guard.ts`, en `requireITManagerPerms`, después de calcular `esAdmin`:

```ts
  // Mismo molde que lib/rrhh/guard.ts. Acá no hay un `ErrorITManager` con motivos, así que el
  // error de 'sin_empresas' viaja tal cual y el layout lo muestra: su mensaje ya dice qué hacer.
  const { ambito, empresas, puedeVerConsolidado } = await resolverContextoEmpresa(email)

  return { email, perms, esAdmin, rolDB: dbRole, ambito, empresas, puedeVerConsolidado }
```

con `import { resolverContextoEmpresa } from '@/lib/empresas/guard'` y el tipo de retorno
extendido con `ambito: Ambito`, `empresas: Empresa[]` y `puedeVerConsolidado: boolean`.

En `ensureITManagerAccess`, que es el chequeo booleano de las rutas API, **no** cambia nada: sigue
diciendo solo si tiene acceso al portal. El ámbito lo resuelve cada ruta que devuelva datos.

- [ ] **Step 2: Aplicar el ámbito en `getEmployees`**

En `lib/it-manager/queries.ts`:

```ts
import { aplicarAmbito, type Ambito } from '@/lib/empresas/ambito'

/**
 * El padrón que este usuario puede ver.
 *
 * Sigue haciendo `select('*')`, y eso está bien acá por una razón que no es obvia: lo que impide
 * que un técnico de IT vea un salario NO es esta lista de columnas, es que el salario no está en
 * `employees` (vive en `rrhh_contratos`). Esa premisa la verifica `lib/rrhh/esquema.test.ts`.
 * Lo que sí cambia es de qué EMPRESA son las filas.
 */
export async function getEmployees(ambito: Ambito) {
  let q = getSupabase().from('employees').select('*')
  q = aplicarAmbito(q, ambito)
  const { data } = await q.order('first_name')
  return data ?? []
}
```

- [ ] **Step 3: Aplicar el ámbito en la ruta de catálogos**

En `app/api/it-manager/catalogos/route.ts`, la consulta a `employees` (línea 18) pasa a filtrarse.
La ruta hoy usa `ensureITManagerAccess()`, que no da ámbito, así que hay que resolverlo:

```ts
import { auth } from '@/auth'
import { resolverContextoEmpresa } from '@/lib/empresas/guard'
import { aplicarAmbito } from '@/lib/empresas/ambito'

// ... dentro del handler, después del chequeo de acceso:
  const session = await auth()
  const email = session?.user?.email
  if (!email) return new Response('No autenticado', { status: 401 })
  const { ambito } = await resolverContextoEmpresa(email)

  const consultaEmpleados = aplicarAmbito(
    sb.from('employees')
      .select('id,first_name,last_name,email,sede,dept,status')
      .eq('status', 'active'),
    ambito,
  ).order('first_name')
```

Las consultas a `assets` y `licenses` de esa misma ruta quedan **sin filtrar**: no tienen
`empresa_id` hasta el Incremento 2. Dejar el comentario:

```ts
  // assets y licenses todavía no tienen empresa_id: los migra el Incremento 2 del multiempresa.
  // Filtrarlos acá haría fallar la consulta por una columna que no existe.
```

- [ ] **Step 4: Poner la franja en el layout de IT Manager**

En `app/portales/it-manager/layout.tsx`, agregar la franja arriba del contenido, con el mismo
molde que RRHH pero sin etiqueta de rol (IT Manager no tenía franja):

```tsx
          <FranjaEmpresa
            ambito={contexto.ambito}
            empresas={contexto.empresas}
            puedeVerConsolidado={contexto.puedeVerConsolidado}
            modulo="IT Manager"
          />
```

- [ ] **Step 5: Actualizar los llamadores de `getEmployees`**

Run: `npx tsc --noEmit`

Recorrer la lista de errores y pasar `contexto.ambito` en cada llamador. Repetir hasta limpio.

- [ ] **Step 6: Quitar el `it.fails` del test guardián**

Ahora que `employees` ya se consulta con ámbito en los dos módulos, el test de la Task 3 debe
pasar de verdad. En `lib/empresas/tablas.test.ts`, cambiar `it.fails(` por `it(` en el test
`no hay .from() directo sobre las tablas ya migradas`, y borrar el comentario de tres líneas que
explicaba el `it.fails`.

- [ ] **Step 7: Correr el test guardián y verificar que pasa**

Run: `npm test -- lib/empresas/tablas.test.ts`
Expected: PASS, 4 tests.

Si falla listando infracciones, son consultas a `employees` que quedaron sin migrar: arreglarlas
—no agregar el archivo a `ARCHIVOS_EXENTOS`— salvo que haya un motivo real, y en ese caso
escribirlo al lado de la entrada como pide el comentario de `tablas.ts`.

- [ ] **Step 8: Verificar todo**

Run: `npx tsc --noEmit && npm run lint && npm test`
Expected: sin errores nuevos; siguen los 4 fallos preexistentes de `rrhh/edicion`.

- [ ] **Step 9: Commit**

```bash
git add lib/it-manager/ app/api/it-manager/catalogos/route.ts app/portales/it-manager/layout.tsx lib/empresas/tablas.test.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): el ambito enchufado en IT Manager

Solo employees: assets, licenses, tickets y activity_log no tienen empresa_id
hasta el Incremento 2, y filtrarlos ahora haria fallar cada consulta por una
columna que no existe.

La ruta /api/it-manager/catalogos resuelve su propio ambito: pasaba por
ensureITManagerAccess, que dice si tiene acceso al portal pero no de que
empresa son las filas, y devolvia el padron completo.

Con esto el test guardian de la Task 3 pasa de verdad y se le quita el
it.fails."
```

---

## Task 11: Cierre — verificación real y la prueba de aislamiento

**Files:**
- Create: `docs/superpowers/plans/2026-09-10-multiempresa-incremento-1-verificacion.md`
- Modify: `PENDIENTES.md`

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: la evidencia que va en el PR.

- [ ] **Step 1: Verificar el build en un worktree limpio**

Un `npm run build` en el directorio de trabajo da falsos verdes. En un worktree hace falta
`npm ci` porque Turbopack no camina hacia arriba buscando `node_modules`.

```bash
env -u GITHUB_TOKEN git worktree add --detach /c/Users/IT/AppData/Local/Temp/verif-multiempresa HEAD
cd /c/Users/IT/AppData/Local/Temp/verif-multiempresa && npm ci && rm -rf .next && npm run build
```

Expected: build exitoso. Pegar la salida final en el PR.

```bash
cd /c/Users/IT/OneDrive/Aplicaciones/Portal-AppsMPL
env -u GITHUB_TOKEN git worktree remove /c/Users/IT/AppData/Local/Temp/verif-multiempresa --force
```

- [ ] **Step 2: Correr la migración en Supabase y verificarla**

**Este paso va ANTES de mergear, no después.** Pegar
`supabase/migrations/20260910000000_multiempresa_cimientos.sql` en el SQL Editor, correrla, y
después las cuatro verificaciones del bloque 8 de la migración. Pegar los resultados en el PR.

Si alguna no da lo esperado, **no mergear**: el código filtra por columnas que no estarían.

- [ ] **Step 3: La prueba de aislamiento, a mano**

Es la que cuenta: el fallo típico no es una excepción, es una fila de más en una pantalla que nadie
volvió a mirar. Escribir los resultados en
`docs/superpowers/plans/2026-09-10-multiempresa-incremento-1-verificacion.md` con este molde:

```markdown
# Incremento 1 — verificación de aislamiento

Fecha:
Quien probó:
Commit:

## Preparación
- [ ] Crear "AISA Asistencias" (código AISA) en /portales/admin/empresas
- [ ] Crear un colaborador de prueba en AISA
- [ ] Crear un usuario de portal de prueba, con acceso SOLO a AISA y a los dos módulos

## Un usuario solo de AISA
- [ ] RRHH → Colaboradores: ve solo al de AISA, ninguno de MPL Asesores
- [ ] RRHH → Organigrama: no aparece nadie de MPL
- [ ] RRHH → Catálogos: los departamentos y puestos son solo de AISA
- [ ] IT Manager → Empleados: solo el de AISA
- [ ] La franja dice "AISA Asistencias" y NO hay desplegable (tiene una sola empresa)

## Un usuario solo de MPL Asesores
- [ ] No ve al colaborador de AISA en ninguna de las pantallas de arriba

## Consolidado (super admin)
- [ ] El desplegable ofrece "Todas las empresas (2)"
- [ ] En consolidado se ven las dos, y la franja cambia de color
- [ ] Cambiar de empresa recarga y los datos cambian

## Cookie manipulada
- [ ] Con el usuario de AISA, cambiar a mano la cookie `mpl_empresa` al id de MPL Asesores
- [ ] Recargar: sigue viendo AISA, NO MPL. (Es el test de que el guard no le cree a la cookie.)

## Un usuario sin empresas
- [ ] Quitarle todas las empresas al usuario de prueba
- [ ] Entrar a RRHH: sale la pantalla de configuración incompleta con su correo, no un error crudo
- [ ] Entrar a IT Manager: idem
```

- [ ] **Step 4: Anotar lo que queda en `PENDIENTES.md`**

Agregar:

```markdown
## Multiempresa — después del Incremento 1

- `licenses.company` sigue siendo texto libre y ya no se lee: se elimina en el Incremento 3.
- `assets`, `licenses`, `tickets` y `activity_log` NO están filtrados por empresa todavía
  (Incremento 2). Hasta entonces, un usuario de AISA ve los equipos y tickets de todo el grupo.
- La vista `license_assignment_counts` agrega sobre todas las empresas y hay que recrearla con
  `empresa_id` en el Incremento 2. Ningún filtro de tabla la alcanza.
- **`empresa_id` en `empleadoCampos`: al alta sí, en edición no.** Los PR #67 y #68 (otra sesión,
  ambos abiertos al 2026-09-10) agregan las seis columnas de la capa organizacional a
  `empleadoCampos` de `lib/it-manager/schemas.ts`, `empresa_id` incluida — porque hasta entonces
  zod las descartaba en silencio y el `<select>` de departamento no guardaba nada.

  Eso choca de frente con el §8.1 del diseño, que dice que la empresa no se edita desde el
  formulario. **La resolución es quedarse con las dos mitades:** `empresa_id` se queda en
  `empleadoCrearSchema` —dar de alta a alguien exige elegirle empresa, y sin eso el alta no puede
  cumplir el NOT NULL— y sale de `empleadoEditarSchema`, porque cambiar de empresa es un traslado
  y el traslado tiene su propia acción validada (Incremento 4).

  Quitarla del esquema de edición NO borra la columna: `empleadoEditarSchema` es `.partial()` sin
  defaults, así que lo que no viaja no se toca. **Hay que hacerlo en el Incremento 4**, cuando
  exista la acción de traslado que la reemplaza; hacerlo antes dejaría la empresa sin ningún
  camino para cambiarse.
- `employees.fecha_ingreso_grupo` existe y está vacía: la usa el Incremento 4.
```

- [ ] **Step 5: Abrir el PR**

```bash
env -u GITHUB_TOKEN gh pr create --title "Multiempresa Incremento 1: cimientos" --body "$(cat <<'CUERPO'
Primer incremento del multiempresa (diseño en `docs/superpowers/specs/2026-09-10-multiempresa-design.md`).

Al terminar esto ya se pueden crear AISA, ACC y las que vengan desde `/portales/admin/empresas`, asignar quién ve cuáles, y el padrón y los catálogos organizacionales quedan filtrados por la empresa activa.

## Lo que trae
- `user_empresa_access`, `puede_ver_consolidado`, `codigo` de empresa, `employees.empresa_id` en NOT NULL y `fecha_ingreso_grupo`
- `lib/empresas/ambito.ts`: el Ámbito marcado, puro y testeado
- `lib/empresas/tablas.test.ts`: el test que prohíbe el `.from()` directo sobre tablas de tenant
- CRUD de empresas en administración, solo super admin
- Selector de empresa y franja de contexto en los dos módulos
- `employees` y los catálogos organizacionales filtrados por ámbito

## ORDEN DE DESPLIEGUE
La migración va PRIMERO y se verifica. Si el código sale antes, las consultas filtran por columnas que no existen y los dos módulos quedan caídos.

## Verificación
- [ ] Migración probada en Postgres con Docker: 3 corridas + camino sucio + rechazo de fila mala
- [ ] Migración corrida en Supabase y las 4 verificaciones del bloque 8 en verde
- [ ] `npm test`, `npm run lint`, y `npm run build` en worktree limpio con `npm ci`
- [ ] Prueba de aislamiento a mano: ver `docs/superpowers/plans/2026-09-10-multiempresa-incremento-1-verificacion.md`

Los 4 fallos de `rrhh/edicion` son preexistentes desde antes del 2026-09-07.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
CUERPO
)"
```

- [ ] **Step 6: Commit de la documentación**

```bash
git add docs/superpowers/plans/2026-09-10-multiempresa-incremento-1-verificacion.md PENDIENTES.md
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "docs: verificacion de aislamiento y pendientes del incremento 1

La prueba que cuenta es la manual: el fallo tipico del multiempresa no es una
excepcion, es una fila de mas en una pantalla que nadie volvio a mirar.

Incluye el caso de la cookie manipulada, que es el unico que prueba de verdad
que el guard no le cree al navegador."
```

---

## Self-Review

**Cobertura del spec (Incremento 1):**

| Requisito del spec | Task |
|---|---|
| §3.1 `user_empresa_access` + `puede_ver_consolidado` | 1 |
| §3.2 el tipo `Ambito` marcado | 2 |
| §3.3 `aplicarAmbito` como único punto | 2 |
| §3.5 la cookie y su fallback de tres pasos | 2 (puro) + 5 (IO) |
| §3.6 encadenado Ámbito ∩ Alcance | 9 |
| §3.6 usuario sin empresas no entra | 5 (guard) + 9 y 10 (layouts) |
| §4 grupo 4: catálogos filtrados | 9 |
| §5.1 `empresa_id` NOT NULL | 1 |
| §5.2 verificaciones previas | 1 |
| §5.4 `codigo` en `rrhh_empresas` | 1 |
| §6 el módulo de empresas, solo super admin | 6 |
| §6 no se borra, se desactiva | 6 |
| §6 asignación de accesos en usuarios | 7 |
| §7 selector, franja siempre visible, sin desplegable con una empresa | 8 |
| §7 consolidado distinto y sin escritura | 2 (`empresaParaEscribir`) + 8 (franja) |
| §8.3 `fecha_ingreso_grupo` | 1 |
| §9.1 el cliente con ámbito | **parcial — ver abajo** |
| §9.2 el test que recorre el repo | 3, 10 |
| §9.3 la prueba de aislamiento | 11 |
| §11 orden de despliegue | 11 |

**Una desviación consciente del spec, y por qué.** El §9.1 describe un `clienteConAmbito(ambito)`
con `db.tabla('assets')` que devuelve el builder ya filtrado e inyecta `empresa_id` en escritura.
Este plan **no lo construye**: aplica `aplicarAmbito` explícitamente en cada consulta y deja el
test guardián de la Task 3 como la red.

El motivo es que en el Incremento 1 la única tabla migrada es `employees`, y un envoltorio sobre
una sola tabla es una abstracción escrita antes de tener dos casos que la justifiquen. La garantía
que importa —que ninguna consulta se escape— la da el test, no el envoltorio. El
`clienteConAmbito` se construye en el Incremento 2, cuando entren cuatro tablas más y con ellas el
segundo y el tercer caso de uso, incluida la inyección en escritura que hoy no tiene a quién
servir. Esta desviación hay que reflejarla en el plan del Incremento 2, que debe abrir con esa
task.

**Consistencia de tipos:** `Ambito`, `ambitoUna`, `ambitoVarias`, `aplicarAmbito`,
`empresaParaEscribir`, `esConsolidado`, `alcanzaAEmpresa`, `elegirAmbito`, `describirAmbito`,
`VALOR_CONSOLIDADO`, `EmpresaElegible`, `FiltrablePorEmpresa` se definen en la Task 2 y se usan con
esos mismos nombres en 3, 5, 8, 9 y 10. `resolverContextoEmpresa` y `ErrorEmpresa` se definen en la
Task 5 y se consumen en 9 y 10. `Empresa` y `COLUMNAS_EMPRESA` en la Task 4, consumidos en 6, 7 y 8.
`TABLAS_CON_EMPRESA`, `TABLAS_DERIVADAS` y `ARCHIVOS_EXENTOS` en la Task 3, consumidos por su test
y extendidos en la 10.
