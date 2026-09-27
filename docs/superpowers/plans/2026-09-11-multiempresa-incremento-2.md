# Multiempresa Incremento 2 (IT Manager) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que IT Manager quede aislado por empresa —equipos, licencias, tickets y bitácora— y que el filtro pase a verificarse **por consulta** en vez de por archivo.

**Architecture:** Se construye `clienteConAmbito`, que reemplaza a `getSupabase()` en los dos módulos y es la única puerta a las tablas de tenant. Tiene tres verbos porque hay tres modos de falla distintos: leer sin filtro, insertar sin empresa, y escribir acotado tocando cero filas (que PostgREST reporta como éxito). Con el `.from()` fuera de los módulos, el test guardián vuelve a la regla estricta que el Incremento 1 no pudo sostener.

**Tech Stack:** Next.js 15 (App Router, Server Components y Server Actions), TypeScript, Supabase (`@supabase/supabase-js` con service role key), zod 4, vitest, Tailwind.

**Spec:** `docs/superpowers/specs/2026-09-10-multiempresa-design.md` — §9.1 y §9.2 son el diseño de este incremento; §10 tiene el orden y las decisiones.

## Global Constraints

- **Idioma: todo en español.** Código, comentarios, mensajes de error, interfaz y mensajes de commit. Los de commit **sin tildes**.
- **Las migraciones se aplican A MANO** en el SQL Editor de Supabase, proyecto `mssdtyludtbjdijexunr`. El MCP no lo alcanza. Toda migración debe ser **idempotente** y probarse en Postgres con Docker: fixture con el estado anterior, **tres corridas seguidas**, y el camino de datos sucios.
- **Orden de despliegue, sin excepción:** correr el SQL y verificarlo → recién entonces mergear. Si el código sale antes, las consultas filtran por columnas que no existen.
- **`npx tsc --noEmit` y `npm run lint` limpios antes de cada commit.** No es opcional: vitest transpila con esbuild y **no type-chequea**, así que la suite puede estar verde con el código sin compilar. En el Incremento 1 se coló un tipo roto por eso. Lint esperado: 0 errores + 2 advertencias preexistentes en `components/rrhh/`.
- **Baseline de tests: 4 fallan, el resto pasa.** Los 4 preexistentes están en `lib/rrhh/edicion.test.ts` (3: `asignarJefe`, `asignarPuesto`, `asignarDepartamento`) y `lib/rrhh/edicion-actions.test.ts` (1: `editarSolicitud`). **Verificarlos por NOMBRE, no por conteo.**
- **Fallos extra e intermitentes suelen ser contención de CPU**: reconfirmar con `npx vitest run --no-file-parallelism` antes de darlos por reales.
- `npm test | tail` devuelve el exit code del `tail`, no de vitest: leer el resumen.
- **`git` y `gh` con `env -u GITHUB_TOKEN`**, y `git` además con `-c credential.helper=manager`.
- **NO usar heredocs de Git Bash** para escribir archivos: colapsa las barras invertidas dobles. Usar Write o Edit.
- **NO mandar comandos a segundo plano ni montar monitores** dentro de un subagente: en el Incremento 1 tres implementers se colgaron esperando notificaciones que nunca llegaron.
- **Nombres exactos** que cruzan tareas: `clienteConAmbito`, `ClienteConAmbito`, `TablaConEmpresa`, `TABLAS_CON_EMPRESA`, `ARCHIVOS_EXENTOS`.
- **`assets`, `licenses`, `tickets`, `activity_log`, `license_assignments` y `ticket_comments` NO tienen `empresa_id` hasta que corra la migración de la Task 3.** Filtrarlas antes rompe producción por columna inexistente.

---

## File Structure

**Nuevos:**

| Archivo | Responsabilidad |
|---|---|
| `lib/empresas/cliente.ts` | `clienteConAmbito`: los tres verbos. La única puerta a las tablas de tenant |
| `lib/empresas/cliente.test.ts` | Tests del anterior, con dobles de prueba del builder |
| `supabase/migrations/20260911000000_multiempresa_it_manager.sql` | `empresa_id` en las 6 tablas, la vista, y el drop de `licenses.company` |
| `supabase/migrations/verificar-20260911-it-manager.sql` | Verificador de solo lectura, molde del de la migración anterior |

**Modificados:**

| Archivo | Cambio |
|---|---|
| `lib/empresas/tablas.ts` | Las 6 tablas nuevas en `TABLAS_CON_EMPRESA`; se disuelve `TABLAS_DERIVADAS` |
| `lib/empresas/tablas.test.ts` | Regla estricta (cero `.from()`) y `app/` en `DIRS` |
| `lib/it-manager/queries.ts` · `actions.ts` · `ticket-queries.ts` · `ticket-actions.ts` | Al cliente con ámbito |
| `lib/rrhh/queries.ts` · `catalogos.ts` y los `*-server.ts`/`*-actions.ts` que consultan `employees` | Al cliente con ámbito |
| `app/api/it-manager/{activity,catalogos,license-assignments,ticket-comments}/route.ts` | Al cliente con ámbito |
| `app/portales/it-manager/costs/page.tsx` · `components/it-manager/costs-view.tsx` | Costos por empresa activa |
| `PENDIENTES.md` · la plantilla de verificación | Lo que queda para el Incremento 3 |

---

## Task 1: `clienteConAmbito`

**Files:**
- Create: `lib/empresas/cliente.ts`
- Test: `lib/empresas/cliente.test.ts`
- Modify: `lib/empresas/tablas.ts` (solo el tipo `TablaConEmpresa`)

**Interfaces:**
- Consumes: `aplicarAmbito`, `empresaParaEscribir`, `type Ambito` de `./ambito`; `errorDeEscrituraAcotada` de `./escritura`; `TABLAS_CON_EMPRESA` de `./tablas`; `getSupabase` de `@/lib/supabase/server`.
- Produces:
  - `type TablaConEmpresa = (typeof TABLAS_CON_EMPRESA)[number]` (exportado desde `./tablas`)
  - `interface ClienteConAmbito`
  - `clienteConAmbito(ambito: Ambito): ClienteConAmbito`
  - `db.tabla(nombre: TablaConEmpresa, columnas?: string)` → builder de lectura ya filtrado
  - `db.insertar(nombre: TablaConEmpresa, fila: Record<string, unknown>)` → `Promise<{ error: string | null; data: unknown[] }>`
  - `db.escribir(nombre: TablaConEmpresa, id: string, cambios: Record<string, unknown>, sujeto: string)` → `Promise<string | null>` (el mensaje de error, o `null` si escribió)
  - `db.borrar(nombre: TablaConEmpresa, id: string, sujeto: string)` → `Promise<string | null>`

> **Por qué tres verbos y no uno.** Los tres modos de falla son distintos y el tipo tiene que impedir cada uno: leer sin filtro devuelve filas ajenas; insertar sin empresa deja una fila que ningún filtro alcanza; y escribir acotado tocando cero filas devuelve `error: null` — el éxito silencioso que apareció diez veces en el Incremento 1. Un solo verbo genérico dejaría los tres a criterio del llamador, que es exactamente lo que no funcionó.

- [ ] **Step 1: Exportar el tipo de las tablas de tenant**

En `lib/empresas/tablas.ts`, debajo de `TABLAS_CON_EMPRESA`, agregar:

```ts
/**
 * El nombre de una tabla que lleva `empresa_id`, como TIPO.
 *
 * Es lo que hace que `db.tabla('assets')` compile y `db.tabla('rrhh_feriados')` no: el cliente con
 * ámbito solo acepta tablas de tenant, y para todo lo demás se sigue usando `getSupabase()`
 * directo. Sin este tipo, el envoltorio sería una convención; con él, es el compilador.
 */
export type TablaConEmpresa = (typeof TABLAS_CON_EMPRESA)[number]
```

- [ ] **Step 2: Escribir el test que falla**

Crear `lib/empresas/cliente.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ambitoUna, ambitoVarias } from './ambito'

// El cliente hace IO, así que el módulo de Supabase se reemplaza por un doble que registra lo que
// se le pidió. No se prueba que PostgREST funcione —eso es de Supabase—: se prueba que el cliente
// NUNCA deje pasar una consulta sin filtro, que inyecte la empresa al insertar, y que una
// escritura que no tocó filas no se reporte como éxito.

/** Doble del builder de PostgREST. Registra la cadena de llamadas y devuelve lo que se le diga. */
class BuilderFalso {
  llamadas: string[] = []
  constructor(private respuesta: { data: unknown[] | null; error: { message: string } | null }) {}
  select(columnas: string) { this.llamadas.push(`select(${columnas})`); return this }
  insert(fila: unknown) { this.llamadas.push(`insert(${JSON.stringify(fila)})`); return this }
  update(cambios: unknown) { this.llamadas.push(`update(${JSON.stringify(cambios)})`); return this }
  delete() { this.llamadas.push('delete()'); return this }
  eq(c: string, v: string) { this.llamadas.push(`eq(${c},${v})`); return this }
  in(c: string, v: string[]) { this.llamadas.push(`in(${c},[${v.join('|')}])`); return this }
  then(resolver: (r: unknown) => unknown) { return Promise.resolve(this.respuesta).then(resolver) }
}

let builder: BuilderFalso
let tablaPedida: string

vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: (t: string) => { tablaPedida = t; return builder },
  }),
}))

const { clienteConAmbito } = await import('./cliente')

beforeEach(() => {
  builder = new BuilderFalso({ data: [{ id: 'x' }], error: null })
  tablaPedida = ''
})

describe('db.tabla — lectura', () => {
  it('filtra por empresa_id con eq cuando el ambito es una empresa', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla('assets')
    expect(tablaPedida).toBe('assets')
    expect(builder.llamadas).toEqual(['select(*)', 'eq(empresa_id,e-1)'])
  })

  it('filtra con in cuando el ambito es consolidado', () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    db.tabla('assets')
    expect(builder.llamadas).toEqual(['select(*)', 'in(empresa_id,[e-1|e-2])'])
  })

  it('respeta las columnas pedidas, incluidos los joins embebidos', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla('assets', '*, employee:employees(first_name)')
    expect(builder.llamadas).toEqual([
      'select(*, employee:employees(first_name))',
      'eq(empresa_id,e-1)',
    ])
  })

  it('el filtro va SIEMPRE: no hay camino que devuelva el builder sin filtrar', () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    db.tabla('tickets')
    expect(builder.llamadas.some(l => l.startsWith('eq(empresa_id') || l.startsWith('in(empresa_id'))).toBe(true)
  })
})

describe('db.insertar', () => {
  it('inyecta empresa_id desde el ambito', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.insertar('assets', { brand: 'Dell' })
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-1"})')
  })

  it('IGNORA un empresa_id que venga en la fila: la empresa la decide el ambito', async () => {
    // Si el llamador pudiera elegirla, el formulario volveria a ser una via para escribir en otra
    // empresa — que es justo lo que el §8.1 del diseño saca del formulario de edicion.
    const db = clienteConAmbito(ambitoUna('e-1'))
    await db.insertar('assets', { brand: 'Dell', empresa_id: 'e-OTRA' })
    expect(builder.llamadas[0]).toBe('insert({"brand":"Dell","empresa_id":"e-1"})')
  })

  it('en consolidado LANZA en vez de adivinar la empresa', async () => {
    const db = clienteConAmbito(ambitoVarias(['e-1', 'e-2']))
    await expect(db.insertar('assets', { brand: 'Dell' })).rejects.toThrow(/consolidado/i)
  })
})

describe('db.escribir', () => {
  it('acota por id y por empresa, y pide las filas afectadas', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    const error = await db.escribir('assets', 'a-1', { brand: 'HP' }, 'Ese equipo')
    expect(error).toBeNull()
    expect(builder.llamadas).toEqual([
      'update({"brand":"HP"})',
      'eq(id,a-1)',
      'eq(empresa_id,e-1)',
      'select(id)',
    ])
  })

  it('cero filas afectadas NO es exito', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    const error = await db.escribir('assets', 'a-ajeno', { brand: 'HP' }, 'Ese equipo')
    expect(error).toBe('Ese equipo no existe o está fuera de tu ámbito')
  })

  it('propaga el error de la base cuando lo hay', async () => {
    builder = new BuilderFalso({ data: null, error: { message: 'boom' } })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.escribir('assets', 'a-1', { brand: 'HP' }, 'Ese equipo')).toBe('boom')
  })
})

describe('db.borrar', () => {
  it('acota por id y por empresa', async () => {
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrar('assets', 'a-1', 'Ese equipo')).toBeNull()
    expect(builder.llamadas).toEqual(['delete()', 'eq(id,a-1)', 'eq(empresa_id,e-1)', 'select(id)'])
  })

  it('cero filas borradas NO es exito', async () => {
    builder = new BuilderFalso({ data: [], error: null })
    const db = clienteConAmbito(ambitoUna('e-1'))
    expect(await db.borrar('assets', 'a-ajeno', 'Ese equipo')).toBe('Ese equipo no existe o está fuera de tu ámbito')
  })
})
```

- [ ] **Step 3: Correr el test y verificar que falla**

Run: `npm test -- lib/empresas/cliente.test.ts`
Expected: FAIL con `Failed to resolve import "./cliente"`.

- [ ] **Step 4: Escribir la implementación**

Crear `lib/empresas/cliente.ts`:

```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { aplicarAmbito, empresaParaEscribir, type Ambito } from './ambito'
import { errorDeEscrituraAcotada } from './escritura'
import type { TablaConEmpresa } from './tablas'

// La ÚNICA puerta a las tablas que llevan `empresa_id`.
//
// ── Por qué existe ──
// En el Incremento 1 cada consulta hacía `getSupabase().from('employees')` y aplicaba
// `aplicarAmbito` a continuación. Funcionaba, pero dejaba la garantía en manos de quien escribía
// la consulta, y el test que la verificaba solo podía comprobar CO-OCURRENCIA por archivo: un
// archivo con diez consultas y un solo `aplicarAmbito` pasaba. Apareció un caso real
// aprovechando ese hueco.
//
// Con este cliente el `.from()` desaparece de los módulos, así que la regla vuelve a ser
// "cero `.from()` directo" — verificable POR CONSULTA. Ver §9.1 y §9.2 del diseño.
//
// ── Por qué tres verbos y no uno ──
// Porque hay tres modos de falla distintos y cada verbo cierra el suyo:
//   leer     → devolver filas de otra empresa
//   insertar → crear una fila sin empresa (que nadie ve) o en la empresa equivocada
//   escribir → tocar cero filas y reportarlo como éxito (PostgREST devuelve error: null)
// Un verbo genérico los dejaría a criterio del llamador, que es lo que ya falló.

/** Lo que este módulo necesita de un builder de PostgREST. Estructural, no importado. */
interface Builder {
  select(columnas: string): Builder
  insert(fila: unknown): Builder
  update(cambios: unknown): Builder
  delete(): Builder
  eq(columna: string, valor: string): Builder
  in(columna: string, valores: string[]): Builder
}

export interface ClienteConAmbito {
  /**
   * Lectura ya filtrada por empresa. Devuelve el builder para seguir encadenando
   * (`.eq()`, `.order()`, `.limit()`…).
   *
   * `columnas` acepta joins embebidos y no hace falta tratarlos distinto: con la tabla padre
   * filtrada, el embebido queda alcanzado por inducción (§9.1).
   */
  tabla(nombre: TablaConEmpresa, columnas?: string): Builder

  /** Alta. La empresa la pone el ámbito, no el llamador. Lanza en consolidado. */
  insertar(
    nombre: TablaConEmpresa,
    fila: Record<string, unknown>,
  ): Promise<{ error: string | null; data: unknown[] }>

  /** Update acotado por id y empresa. Devuelve el mensaje de error, o null si de verdad escribió. */
  escribir(
    nombre: TablaConEmpresa,
    id: string,
    cambios: Record<string, unknown>,
    sujeto: string,
  ): Promise<string | null>

  /** Delete acotado por id y empresa. Mismo contrato que `escribir`. */
  borrar(nombre: TablaConEmpresa, id: string, sujeto: string): Promise<string | null>
}

export function clienteConAmbito(ambito: Ambito): ClienteConAmbito {
  const sb = getSupabase() as unknown as { from(t: string): Builder }

  return {
    tabla(nombre, columnas = '*') {
      return aplicarAmbito(sb.from(nombre).select(columnas) as never, ambito) as unknown as Builder
    },

    async insertar(nombre, fila) {
      // `empresaParaEscribir` lanza en consolidado, y esa es la barrera real detrás de los botones
      // deshabilitados de la interfaz: si llegara una petición igual, no hay empresa que elegir.
      const empresa = empresaParaEscribir(ambito)
      // El spread va PRIMERO y `empresa_id` después: así un `empresa_id` que venga en la fila
      // queda pisado por el del ámbito en vez de pisarlo. El llamador no elige la empresa.
      const r = (await sb.from(nombre).insert({ ...fila, empresa_id: empresa }).select('id')) as unknown as {
        data: unknown[] | null
        error: { message: string } | null
      }
      return { error: r.error?.message ?? null, data: r.data ?? [] }
    },

    async escribir(nombre, id, cambios, sujeto) {
      // El `.select('id')` no es decorativo: es lo único que distingue "actualicé la fila" de
      // "el filtro no encontró nada". Sin él, PostgREST devuelve error: null en los dos casos.
      const r = (await aplicarAmbito(
        sb.from(nombre).update(cambios).eq('id', id) as never,
        ambito,
      ).select('id')) as unknown as { data: unknown[] | null; error: { message: string } | null }
      return errorDeEscrituraAcotada(r, sujeto)
    },

    async borrar(nombre, id, sujeto) {
      const r = (await aplicarAmbito(
        sb.from(nombre).delete().eq('id', id) as never,
        ambito,
      ).select('id')) as unknown as { data: unknown[] | null; error: { message: string } | null }
      return errorDeEscrituraAcotada(r, sujeto)
    },
  }
}
```

> **Nota sobre los `as never` / `as unknown as`.** `aplicarAmbito` está tipada estructuralmente contra `{ eq, in }` para poder ser pura y testeable, y los builders de supabase-js son genéricos encadenados. Los casts viven **solo acá**, en un archivo, en vez de repartidos por los cincuenta llamadores. Si al implementar encontrás una forma de tiparlo sin casts que no obligue a importar los tipos internos de supabase-js, mejor: hacela y decilo en el reporte.

- [ ] **Step 5: Correr el test y verificar que pasa**

Run: `npm test -- lib/empresas/cliente.test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 6: Verificar tipos y lint**

Run: `npx tsc --noEmit && npm run lint`
Expected: sin errores; lint con las 2 advertencias preexistentes.

- [ ] **Step 7: Commit**

```bash
git add lib/empresas/cliente.ts lib/empresas/cliente.test.ts lib/empresas/tablas.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): el cliente con ambito, la unica puerta a las tablas de tenant

Tres verbos porque hay tres modos de falla distintos: leer sin filtro
devuelve filas ajenas, insertar sin empresa deja una fila que ningun filtro
alcanza, y escribir acotado tocando cero filas devuelve error null — el exito
silencioso que aparecio diez veces en el Incremento 1.

El tipo TablaConEmpresa es lo que hace que db.tabla('assets') compile y
db.tabla('rrhh_feriados') no: sin el, el envoltorio seria una convencion."
```

---

## Task 2: Migrar `employees` al cliente

**Files:**
- Modify: `lib/rrhh/queries.ts`, `lib/rrhh/catalogos.ts`, y todos los `lib/rrhh/*-server.ts` y `lib/rrhh/*-actions.ts` que consulten `employees`; `lib/it-manager/queries.ts`, `lib/it-manager/actions.ts`; `app/api/it-manager/catalogos/route.ts`; `app/portales/it-manager/costs/page.tsx`

**Interfaces:**
- Consumes: `clienteConAmbito` de `@/lib/empresas/cliente`.
- Produces: ningún símbolo nuevo. Al terminar, **ningún archivo de `lib/rrhh`, `lib/it-manager` o `app/` consulta `employees` con `.from()` directo**, salvo los exentos.

> **Por qué `employees` primero y no las tablas nuevas.** `employees` ya tiene `empresa_id` desde el Incremento 1, así que migrarla al cliente no depende de ninguna migración. Sirve de prueba real del envoltorio sobre ~58 consultas antes de agregarle seis tablas encima. Si el envoltorio tiene un problema de diseño, se descubre acá y no con el doble de superficie.

- [ ] **Step 1: Inventariar lo que hay que tocar**

```bash
grep -rn "\.from('employees')" lib/rrhh lib/it-manager app --include=*.ts --include=*.tsx | grep -v "\.test\.ts"
```

Pegá la lista en el reporte: es tu lista de trabajo y me sirve para comparar.

Los dos archivos exentos (`lib/rrhh/guard.ts` y `lib/rrhh/padron-actions.ts`) **no se tocan todavía** — se revisan en la Task 7.

- [ ] **Step 2: Migrar las lecturas**

El patrón, sobre una consulta que hoy se ve así:

```ts
let q = getSupabase().from('employees').select(COLUMNAS_COLABORADOR)
q = aplicarAmbito(q, ambito)
q = aplicarAlcance(q, alcance, 'id')
```

queda así:

```ts
const db = clienteConAmbito(ambito)
let q = db.tabla('employees', COLUMNAS_COLABORADOR)
q = aplicarAlcance(q, alcance, 'id')
```

**El Alcance sigue aplicándose aparte y eso es correcto**: el cliente resuelve el eje EMPRESA, `aplicarAlcance` el eje PERSONA. Son dos filtros encadenados (§3.6 del diseño), no uno.

- [ ] **Step 3: Migrar las escrituras**

Donde hoy hay un `update` acotado con `aplicarAmbito` más una comprobación manual de filas afectadas, usar `db.escribir(...)`. Donde hay un `insert` que arma `empresa_id` a mano con `empresaParaEscribir`, usar `db.insertar(...)`.

**Cuidado: no cambies el mensaje de error.** `errorDeEscrituraAcotada` produce `"<sujeto> no existe o está fuera de tu ámbito"`, que es el texto que ya usan las acciones migradas en el Incremento 1. Pasá el mismo `sujeto` que estaba.

- [ ] **Step 4: Dejar `tsc` limpio**

Run: `npx tsc --noEmit`

Repetir hasta que salga en cero. Si aparecen TS2307 sobre rutas de `app/`: `rm -rf .next && npx tsc --noEmit`.

- [ ] **Step 5: Correr la suite**

Run: `npx vitest run --no-file-parallelism`
Expected: los 4 preexistentes por nombre y nada más. El test guardián de `lib/empresas/tablas.test.ts` sigue en co-ocurrencia y debe seguir pasando.

- [ ] **Step 6: Commit**

```bash
git add -A lib app
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "refactor(multiempresa): employees pasa por el cliente con ambito

Se migra primero la tabla que ya tenia empresa_id, antes de agregarle seis
encima: si el envoltorio tiene un problema de diseno, se descubre con la
superficie chica.

El Alcance se sigue aplicando aparte, y es correcto: el cliente resuelve el
eje EMPRESA y aplicarAlcance el eje PERSONA."
```

---

## Task 3: El esquema de IT Manager

**Files:**
- Create: `supabase/migrations/20260911000000_multiempresa_it_manager.sql`, `supabase/migrations/verificar-20260911-it-manager.sql`
- Modify: `lib/empresas/tablas.ts`

**Interfaces:**
- Produces: `empresa_id` NOT NULL en `assets`, `licenses`, `tickets`, `activity_log`, `license_assignments`, `ticket_comments`; la vista `license_assignment_counts` con `empresa_id`; `licenses.company` eliminada. `TABLAS_CON_EMPRESA` pasa a tener las 7 tablas.

- [ ] **Step 1: Escribir la migración**

Crear `supabase/migrations/20260911000000_multiempresa_it_manager.sql`. Molde: `20260910000000_multiempresa_cimientos.sql`, que ya está en `main` — **leelo antes**, sobre todo sus bloques 3 y 3b (backfill + NOT NULL + FK restrict) y su bloque 8 de verificaciones.

Contenido, en este orden:

1. **`empresa_id` en las cuatro tablas de hecho** (`assets`, `licenses`, `tickets`, `activity_log`): `add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict`.
2. **`empresa_id` en las dos derivadas** (`license_assignments`, `ticket_comments`), igual. El diseño (§4 y §9.1) decidió darles columna propia en vez de filtrarlas por el padre: una sola regla para las seis.
3. **Backfill: TODO a la empresa principal.** Es la decisión tomada con el usuario — las otras dos empresas del grupo no tienen ni un empleado, así que deducir la empresa del empleado relacionado no cambiaría ningún resultado y agregaría un camino que puede fallar.
4. **`set not null`** en las seis, con el mismo argumento del incremento anterior: una fila sin empresa es una fila que ningún filtro alcanza.
5. **Índice por `empresa_id`** en las seis: todas las consultas van a filtrar por esa columna.
6. **Recrear la vista `license_assignment_counts` con `empresa_id`** en el `select` y en el `group by`. Hoy agrega sobre todas las empresas y **ningún filtro de tabla la alcanza** (§4, grupo 6). Mantener `revoke`/`grant` como los tiene hoy (`20260821010000_it_manager_nucleo.sql`).
7. **Eliminar `licenses.company`**: quedó sin leer desde el Incremento 1, reemplazada por `empresa_id`.
8. **Bloque de verificaciones comentado**, como el del incremento anterior.

**Antes de escribirla, mirá si hace falta un preflight de choques** como el que tuvo la migración anterior: revisá si alguna de las seis tablas tiene un índice único que incluya columnas que el backfill vaya a igualar. Si lo hay, el preflight va; si no, dejá escrito en el comentario que lo verificaste y que no hace falta.

- [ ] **Step 2: Probar la migración en Docker**

Fixture con el estado anterior (las seis tablas sin `empresa_id`, la vista vieja, `licenses.company` con datos, y `rrhh_empresas` con las tres filas de producción). **Los roles `anon`, `authenticated` y `service_role` tienen que existir** o la migración corta en el `revoke`.

```bash
docker run -d --name pg-inc2 -e POSTGRES_PASSWORD=probando -p 55440:5432 postgres:15
```

Si `docker info` falla con `dockerDesktopLinuxEngine`, levantá Docker Desktop con `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"` y esperá ~1 minuto. **No corras `npm test` mientras Docker levanta.**

Correr el fixture, después la migración **tres veces seguidas**, y verificar. Pegá la salida en el reporte.

- [ ] **Step 3: Probar el camino sucio**

Tres escenarios, con su salida en el reporte:
1. Un `insert` en `assets` sin `empresa_id` → debe fallar por NOT NULL.
2. `delete from rrhh_empresas` de la principal → debe fallar por la FK `restrict`.
3. La vista `license_assignment_counts` → debe devolver `empresa_id` y agrupar por él.

- [ ] **Step 4: Escribir el verificador**

Crear `supabase/migrations/verificar-20260911-it-manager.sql`, con el molde de `verificar-20260910-multiempresa.sql` (ya en `main`): una tabla con `orden | veredicto | chequeo | obtenido | esperado | por_que`, fallas primero, e informativos con `esperado` en null.

Chequeos duros: las seis tablas con cero filas sin empresa; las seis columnas en NOT NULL; las seis FK en `restrict`; la vista con `empresa_id`; `licenses.company` ya no existe.

- [ ] **Step 5: Correr el verificador contra el Docker y pegar la tabla en el reporte**

- [ ] **Step 6: Agregar las seis tablas a `TABLAS_CON_EMPRESA`**

En `lib/empresas/tablas.ts`:

```ts
export const TABLAS_CON_EMPRESA = [
  'employees',
  'assets',
  'licenses',
  'tickets',
  'activity_log',
  'license_assignments',
  'ticket_comments',
] as const
```

Y **borrar `TABLAS_DERIVADAS`** con un comentario que explique que el grupo se disolvió (§4 del diseño): las derivadas llevan columna propia porque cada camino especial del Incremento 1 fue por donde se escapó un dato. Quitar también su test.

- [ ] **Step 7: Bajar el contenedor y verificar**

```bash
docker rm -f pg-inc2
npx tsc --noEmit && npx vitest run --no-file-parallelism
```

Expected: el guardián va a empezar a marcar infracciones sobre las seis tablas nuevas. **Es correcto y esperado**: las migran las Tasks 4 y 5. Anotá cuántas son.

- [ ] **Step 8: Commit**

```bash
git add supabase/migrations/ lib/empresas/tablas.ts lib/empresas/tablas.test.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): empresa_id en las seis tablas de IT Manager

Las dos derivadas (license_assignments, ticket_comments) llevan columna
propia en vez de filtrarse por el padre. El §4 del diseno decia lo contrario
y no sobrevivio al Incremento 1: cada camino especial fue por donde se escapo
un dato, y la unica fuga que llego a main salio de una derivada sin empresa.

La vista license_assignment_counts se recrea con empresa_id: agregaba sobre
todas las empresas y ningun filtro de tabla la alcanzaba."
```

---

## Task 4: `assets`, `licenses` y `activity_log` al cliente

**Files:**
- Modify: `lib/it-manager/queries.ts`, `lib/it-manager/actions.ts`, `app/api/it-manager/activity/route.ts`, `app/api/it-manager/license-assignments/route.ts`

**Interfaces:**
- Consumes: `clienteConAmbito`.
- Produces: ninguna consulta a `assets`, `licenses`, `license_assignments` ni `activity_log` con `.from()` directo en esos archivos.

- [ ] **Step 1: Inventariar**

```bash
grep -rn "\.from('\(assets\|licenses\|license_assignments\|activity_log\)')" lib/it-manager app --include=*.ts | grep -v "\.test\.ts"
```

Son ~51 consultas. Pegá la lista en el reporte.

- [ ] **Step 2: Migrar lecturas y escrituras con el patrón de la Task 2**

`db.tabla(...)` para leer, `db.insertar(...)` para alta, `db.escribir(...)` / `db.borrar(...)` para modificar.

**Dos cosas que el Incremento 1 dejó aprendidas y que acá aplican directo:**

- Las acciones que ya validan el `employeeId` contra el ámbito (`assignAsset`, `assignLicense`, `revokeLicense`, `asignarConVinculados`) **conservan esa validación**: ahora hay que acotar además el activo o la licencia. Un equipo de otra empresa asignado a alguien de la mía es el mismo cruce mirado del otro lado.
- Toda escritura que devolvía `{ ok: true }` sin comprobar filas afectadas pasa por `db.escribir`, que lo hace.

- [ ] **Step 3: Las dos rutas API**

`activity` y `license-assignments` resuelven su propio ámbito con `resolverContextoEmpresa(email)` —como ya hace `catalogos/route.ts` desde el Incremento 1— y envuelven el error en 401/403 en vez de dejarlo salir como 500.

- [ ] **Step 4: Verificar**

Run: `npx tsc --noEmit && npm run lint && npx vitest run --no-file-parallelism`
Expected: `tsc` y lint limpios; los 4 fallos preexistentes por nombre.

- [ ] **Step 5: Commit**

```bash
git add -A lib/it-manager app/api/it-manager
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): equipos, licencias y bitacora por el cliente con ambito"
```

---

## Task 5: `tickets` y `ticket_comments` al cliente

**Files:**
- Modify: `lib/it-manager/ticket-queries.ts`, `lib/it-manager/ticket-actions.ts`, `app/api/it-manager/ticket-comments/route.ts`

**Interfaces:**
- Consumes: `clienteConAmbito`.
- Produces: ninguna consulta a `tickets` ni `ticket_comments` con `.from()` directo.

> **De quién es un ticket.** De la empresa del **solicitante**, no de la del técnico (§2 del diseño): el ticket es un servicio prestado a esa empresa. Al crear uno, `empresa_id` sale del ámbito activo, que es el del solicitante.

- [ ] **Step 1: Inventariar**

```bash
grep -rn "\.from('\(tickets\|ticket_comments\)')" lib/it-manager app --include=*.ts | grep -v "\.test\.ts"
```

- [ ] **Step 2: Migrar con el patrón de la Task 2**

**La numeración de tickets NO cambia.** `ticket_number_seq` sigue siendo global al grupo (§5.5 del diseño): numerar por empresa obligaría a renumerar los tickets existentes, y un número que ya circuló en correos no se puede cambiar.

- [ ] **Step 3: La ruta API de comentarios**

Mismo tratamiento que las dos de la Task 4: ámbito propio y error envuelto.

- [ ] **Step 4: Verificar**

Run: `npx tsc --noEmit && npm run lint && npx vitest run --no-file-parallelism`

- [ ] **Step 5: Commit**

```bash
git add -A lib/it-manager app/api/it-manager
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): tickets y comentarios por el cliente con ambito

El ticket es de la empresa del SOLICITANTE, no del tecnico: es un servicio
prestado a esa empresa. La numeracion sigue siendo global al grupo."
```

---

## Task 6: La vista, el no-cruce y el Reporte de Costos

**Files:**
- Modify: `lib/it-manager/queries.ts` (las dos lecturas de `license_assignment_counts`), `app/portales/it-manager/costs/page.tsx`, `components/it-manager/costs-view.tsx`

**Interfaces:**
- Consumes: `clienteConAmbito`; la vista recreada en la Task 3.
- Produces: el Reporte de Costos acotado a la empresa activa.

- [ ] **Step 1: Filtrar la vista**

`license_assignment_counts` ahora tiene `empresa_id`, así que se lee por el cliente como cualquier tabla. Agregala a `TABLAS_CON_EMPRESA` si no quedó en la Task 3 — **una vista con `empresa_id` se filtra igual que una tabla**, y dejarla afuera reabre exactamente el agujero que el §4 grupo 6 describe.

- [ ] **Step 2: Acotar el Reporte de Costos**

Hoy `costs-view.tsx` calcula `totalAnnual`, `unassigned`, el estimado mensual y el "Desglose por Licencia" sobre **todas** las licencias del grupo, y muestra `l.company` de cada una. Con `licenses` filtrada por el cliente, los totales pasan a ser de la empresa activa por construcción.

**Revisá que no quede ningún agregado calculado sobre una lista sin filtrar**, y que la columna que mostraba `l.company` use ahora el nombre de la empresa (la columna `company` ya no existe: la eliminó la Task 3).

- [ ] **Step 3: Validar el no-cruce al asignar**

Al asignar un equipo o una licencia, además de validar que el empleado esté en el ámbito (ya lo hace desde el Incremento 1), validar que **el activo o la licencia también lo estén**. Con `db.tabla(...)` la lectura previa ya viene acotada, así que alcanza con cortar cuando no aparezca — usando el mismo mensaje de `errorDeEscrituraAcotada`.

- [ ] **Step 4: Verificar**

Run: `npx tsc --noEmit && npm run lint && npx vitest run --no-file-parallelism`

- [ ] **Step 5: Commit**

```bash
git add -A lib/it-manager app/portales/it-manager components/it-manager
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "feat(multiempresa): el reporte de costos, por empresa activa

Mostraba el gasto y el catalogo de licencias de todo el grupo. La vista
license_assignment_counts ahora lleva empresa_id y se filtra como cualquier
tabla: una vista sin filtrar es un agregado que ningun filtro alcanza."
```

---

## Task 7: El guardián estricto

**Files:**
- Modify: `lib/empresas/tablas.test.ts`, `lib/empresas/tablas.ts`

**Interfaces:**
- Consumes: `TABLAS_CON_EMPRESA`, `ARCHIVOS_EXENTOS`.
- Produces: el test que prohíbe **todo** `.from()` directo sobre tablas de tenant, en `lib/rrhh`, `lib/it-manager` **y `app/`**.

- [ ] **Step 1: Volver a la regla estricta**

El test hoy comprueba co-ocurrencia (el archivo debe mencionar `aplicarAmbito`). Con el cliente, el `.from()` desaparece de los módulos, así que vuelve a ser:

> un archivo no exento **no puede contener** `.from('<tabla de tenant>')`

Reescribí también el comentario que explica la limitación de la co-ocurrencia: ya no aplica, y dejarlo confunde. Contá en su lugar la historia corta —por qué la regla estricta no se podía sostener en el Incremento 1 y por qué ahora sí— para que nadie la vuelva a aflojar sin entender.

- [ ] **Step 2: Agregar `app/` a `DIRS`**

```ts
const DIRS = ['lib/rrhh', 'lib/it-manager', 'app']
```

Era el hueco por donde pasó la única fuga que llegó a `main` en el Incremento 1. El recorrido tiene que aceptar `.tsx` además de `.ts`.

**La aserción de "cada directorio aporta archivos" tiene que seguir cubriendo los tres.**

- [ ] **Step 3: Revisar las dos exenciones**

`lib/rrhh/guard.ts` y `lib/rrhh/padron-actions.ts`. Para cada una, la pregunta es la misma: *¿esta lectura puede devolver una persona de otra empresa a alguien que no debería verla?*

- `guard.ts` resuelve el vínculo correo→empleado **antes** de que exista un ámbito: filtrar ahí sería circular. Probablemente se queda.
- `padron-actions.ts` comprueba el correo duplicado, que debe mirar todo el grupo. Pero la exención es **del archivo entero**: verificá si el archivo tiene otras consultas que sí deberían filtrarse, y si las tiene, migralas y acotá la exención.

Escribí en el reporte qué decidiste para cada una.

- [ ] **Step 4: Correr el test y ver que pasa sin exenciones nuevas**

Run: `npm test -- lib/empresas/tablas.test.ts`
Expected: PASS.

Si falla, **no agregues archivos a `ARCHIVOS_EXENTOS` para taparlo**: la falla te está diciendo qué quedó sin migrar.

- [ ] **Step 5: Commit**

```bash
git add lib/empresas/tablas.ts lib/empresas/tablas.test.ts
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "test(multiempresa): el guardian vuelve a la regla estricta, y ahora mira app/

Cero .from() directo sobre tablas de tenant. En el Incremento 1 esta regla no
podia pasar nunca —la arquitectura dejaba el .from() en el archivo— y hubo
que bajarla a co-ocurrencia por archivo, que un archivo con diez consultas y
un solo aplicarAmbito satisface. Con el cliente, el .from() desaparece y la
verificacion vuelve a ser por consulta.

app/ entra a DIRS: era el hueco por donde paso la unica fuga que llego a main."
```

---

## Task 8: Cierre

**Files:**
- Create: `docs/superpowers/plans/2026-09-11-multiempresa-incremento-2-verificacion.md`
- Modify: `PENDIENTES.md`

- [ ] **Step 1: Build en worktree limpio**

```bash
env -u GITHUB_TOKEN git worktree add --detach /c/Users/IT/AppData/Local/Temp/verif-inc2 HEAD
cd /c/Users/IT/AppData/Local/Temp/verif-inc2 && npm ci && rm -rf .next && npm run build
```

Un `npm run build` en el directorio de trabajo da falsos verdes; en un worktree hace falta `npm ci` porque Turbopack no camina hacia arriba buscando `node_modules`. Pegá la salida en el reporte.

Al limpiar, si `git worktree remove` da errores de permiso es el bloqueo de OneDrive: reportalo y seguí, no insistas con `--force`.

- [ ] **Step 2: Escribir la plantilla de verificación de aislamiento**

Molde: `docs/superpowers/plans/2026-09-10-multiempresa-incremento-1-verificacion.md`, que ya está en `main`. Casos propios de este incremento:

- Un usuario de AISA no ve equipos, licencias, tickets ni bitácora de MPL.
- El Reporte de Costos muestra solo el gasto de la empresa activa, totales incluidos.
- No se puede asignar un equipo de una empresa a alguien de otra, ni al revés.
- Un ticket creado desde AISA queda en AISA, y su número sigue la secuencia global del grupo.
- En consolidado se ven las dos empresas y **no se puede crear nada**.
- Una sección **"Lo que TODAVÍA se ve del grupo entero"** con lo que queda para el Incremento 3, como resultado ESPERADO: las cinco pantallas de hecho de RRHH (incapacidades, solicitudes, desempeño, procesos, documentos).

- [ ] **Step 3: Actualizar `PENDIENTES.md`**

Sacar lo que este incremento cerró (las cuatro tablas sin filtrar, la vista, `licenses.company`, el `clienteConAmbito`, el guardián sin `app/`) y dejar lo que queda para el Incremento 3: las 15 tablas de hecho de RRHH, `rrhh_comentarios` polimórfica, y `asignarDepartamento`/`asignarPuesto` sin validar que el catálogo sea de la empresa de la persona.

- [ ] **Step 4: Commit**

```bash
git add docs/superpowers/plans/ PENDIENTES.md
env -u GITHUB_TOKEN git -c credential.helper=manager commit -m "docs: verificacion de aislamiento y pendientes del incremento 2"
```

- [ ] **Step 5: El despliegue, que NO es un paso de código**

En este orden, y lo hace el usuario:

1. Correr `supabase/migrations/20260911000000_multiempresa_it_manager.sql` en el SQL Editor.
2. Correr `supabase/migrations/verificar-20260911-it-manager.sql` y confirmar cero FALLA.
3. La prueba de aislamiento manual.
4. Recién entonces mergear.

---

## Self-Review

**Cobertura del spec (Incremento 2, §10):**

| Requisito | Task |
|---|---|
| `clienteConAmbito` con los tres verbos (§9.1) | 1 |
| Migrar `employees` al cliente | 2 |
| `empresa_id` en las 4 tablas de hecho | 3 |
| `empresa_id` en las 2 derivadas (§9.1, §4) | 3 |
| Backfill todo a MPL Asesores | 3 |
| Eliminar `licenses.company` | 3 |
| Las 64 consultas al cliente | 2, 4, 5 |
| Las 4 rutas API | 2, 4, 5 |
| Recrear `license_assignment_counts` con `empresa_id` | 3, 6 |
| No-cruce al asignar equipo o licencia | 4, 6 |
| Reporte de Costos por empresa activa | 6 |
| Guardián estricto + `app/` en `DIRS` (§9.2) | 7 |
| Revisar las dos exenciones (§9.2) | 7 |
| Los 36 joins seguros por inducción (§9.1) | consecuencia de 2-5, verificado por 7 |
| Prueba de aislamiento | 8 |
| Orden de despliegue (§11) | 8 |

**Consistencia de tipos:** `clienteConAmbito`, `ClienteConAmbito`, `TablaConEmpresa`, `db.tabla`, `db.insertar`, `db.escribir`, `db.borrar` se definen en la Task 1 y se usan con esos nombres en 2, 4, 5 y 6. `TABLAS_CON_EMPRESA` y `ARCHIVOS_EXENTOS` se extienden en la 3 y se consumen en la 7.

**Un riesgo que el plan no puede eliminar, solo nombrar.** Las Tasks 2, 4 y 5 son migraciones mecánicas de ~115 consultas. En el Incremento 1, **cuatro veces** la lista de archivos del plan estuvo incompleta, y tres de esas veces costaron una ronda de arreglo. Por eso cada una de esas tasks **arranca con un `grep` que produce su propia lista** en vez de confiar en la del plan, y la Task 7 es la red que atrapa lo que se haya escapado. Quien ejecute esto: si el guardián de la Task 7 falla, la respuesta correcta es migrar lo que falta, nunca agregar una exención.
