# Equipos vinculados — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un monitor o periférico cuelgue del equipo principal, y que asignar o devolver ese equipo arrastre el conjunto previa confirmación.

**Architecture:** Una columna `assets.parent_id` autorreferenciada, con la regla de un solo nivel forzada por un trigger de Postgres. Las reglas de quién puede colgar de quién y qué arrastra una asignación viven en `lib/it-manager/vinculos.ts`, un módulo puro con tests: es la lógica que se puede equivocar. La cascada es una Server Action aparte (`asignarConVinculados`), así que `assignAsset` sigue moviendo un solo equipo y la cascada no se dispara sin querer.

**Tech Stack:** Next.js 16 App Router (Server Actions), Supabase/Postgres 17 con `service_role`, zod 4, vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-equipos-vinculados-design.md`

## Global Constraints

- Todo el texto de interfaz y los mensajes de error, **en español**.
- Supabase solo server-side con `service_role` (`lib/supabase/server.ts`). No reintroducir grants a `anon`/`authenticated`.
- zod 4 con la separación campos/defaults de `lib/it-manager/schemas.ts`: los campos se declaran una vez en un objeto `*Campos` **sin** `.default()`; el esquema de alta los extiende con defaults y el de edición es `.partial()` sin defaults (en zod 4 `.partial()` conserva los defaults, y un update de una columna sobrescribiría la fila entera).
- Migraciones idempotentes en `supabase/migrations/`, aplicadas **a mano** por el usuario en el SQL Editor: el proyecto de Supabase no está conectado al MCP de esta sesión.
- Las funciones de Postgres nuevas se revocan de `public`, `anon` y `authenticated`.
- Solo un nivel de jerarquía. Cualquier equipo puede ser padre.
- La cascada **pregunta**: nunca mueve hijos sin confirmación explícita.
- Tests puros en `lib/**/*.test.ts`, lo único que recoge vitest. Ejecutar con `npx vitest run <ruta>`.
- Tokens del design system (`brand-*`, `ink-*`, `success-*`, `warning-*`, `error-*`, `info-*`), iconos de `lucide-react` con `strokeWidth={2}` y `aria-hidden`.

---

### Task 1: `lib/it-manager/vinculos.ts` — las reglas, puras

**Files:**
- Create: `lib/it-manager/vinculos.ts`
- Test: `lib/it-manager/vinculos.test.ts`

**Interfaces:**
- Consumes: `Asset` de `./types` (solo para derivar el tipo mínimo).
- Produces:
  - `type EquipoVinculable = { id: string; parent_id: string | null; brand: string; model: string; serie: string; assigned_to_id: string | null; employee?: { first_name: string; last_name: string } | null }`
  - `etiquetaEquipo(e: Pick<EquipoVinculable, 'brand' | 'model' | 'serie'>): string`
  - `hijosDe<T extends { id: string; parent_id: string | null }>(equipos: T[], padreId: string): T[]`
  - `puedeSerHijo(equipos: EquipoVinculable[], candidatoId: string, padreId: string): boolean`
  - `candidatosAHijo<T extends EquipoVinculable>(equipos: T[], padreId: string): T[]`
  - `candidatosAPadre<T extends EquipoVinculable>(equipos: T[], hijoId: string): T[]`
  - `consecuenciasAlAsignar(equipos: EquipoVinculable[], padreId: string): string[]`
  - `consecuenciasAlLiberar(equipos: EquipoVinculable[], padreId: string): string[]`

- [ ] **Step 1: Write the failing test**

`lib/it-manager/vinculos.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  etiquetaEquipo, hijosDe, puedeSerHijo, candidatosAHijo, candidatosAPadre,
  consecuenciasAlAsignar, consecuenciasAlLiberar,
  type EquipoVinculable,
} from './vinculos'

function equipo(p: Partial<EquipoVinculable> & { id: string }): EquipoVinculable {
  return {
    parent_id: null, brand: 'Dell', model: 'X', serie: '', assigned_to_id: null, employee: null,
    ...p,
  }
}

// laptop <- monitor, teclado ;  laptop2 sola ;  dock con mouse
const laptop  = equipo({ id: 'laptop',  brand: 'Dell', model: 'Latitude', serie: 'L1' })
const monitor = equipo({ id: 'monitor', brand: 'Dell', model: 'P2419', serie: 'M1', parent_id: 'laptop' })
const teclado = equipo({ id: 'teclado', brand: 'Logitech', model: 'K120', serie: '', parent_id: 'laptop' })
const laptop2 = equipo({ id: 'laptop2', brand: 'HP', model: 'ProBook', serie: 'L2' })
const dock    = equipo({ id: 'dock',    brand: 'Dell', model: 'WD19', serie: 'D1' })
const mouse   = equipo({ id: 'mouse',   brand: 'Logitech', model: 'MX', serie: '', parent_id: 'dock' })

const TODOS = [laptop, monitor, teclado, laptop2, dock, mouse]

describe('etiquetaEquipo', () => {
  it('incluye la serie cuando existe', () => {
    expect(etiquetaEquipo(monitor)).toBe('Dell P2419 · M1')
  })

  it('sin serie no deja el separador colgando', () => {
    expect(etiquetaEquipo(teclado)).toBe('Logitech K120')
  })

  it('sin modelo no deja espacio doble', () => {
    expect(etiquetaEquipo(equipo({ id: 'x', brand: 'Genérico', model: '', serie: 'S9' })))
      .toBe('Genérico · S9')
  })
})

describe('hijosDe', () => {
  it('devuelve los hijos directos', () => {
    expect(hijosDe(TODOS, 'laptop').map(h => h.id)).toEqual(['monitor', 'teclado'])
  })

  it('un equipo sin hijos devuelve lista vacía', () => {
    expect(hijosDe(TODOS, 'laptop2')).toEqual([])
  })

  it('no devuelve nietos: la jerarquía es de un nivel', () => {
    expect(hijosDe(TODOS, 'monitor')).toEqual([])
  })
})

describe('puedeSerHijo', () => {
  it('un equipo libre puede colgar de otro libre', () => {
    expect(puedeSerHijo(TODOS, 'laptop2', 'laptop')).toBe(true)
  })

  it('un equipo no puede colgar de sí mismo', () => {
    expect(puedeSerHijo(TODOS, 'laptop', 'laptop')).toBe(false)
  })

  it('un equipo que ya tiene padre no puede colgar de otro', () => {
    expect(puedeSerHijo(TODOS, 'monitor', 'laptop2')).toBe(false)
  })

  it('un equipo que ya tiene hijos no puede volverse hijo', () => {
    expect(puedeSerHijo(TODOS, 'dock', 'laptop')).toBe(false)
  })

  it('el padre propuesto no puede ser a su vez hijo de otro', () => {
    expect(puedeSerHijo(TODOS, 'laptop2', 'monitor')).toBe(false)
  })

  it('tolera ids que no existen', () => {
    expect(puedeSerHijo(TODOS, 'fantasma', 'laptop')).toBe(false)
    expect(puedeSerHijo(TODOS, 'laptop2', 'fantasma')).toBe(false)
  })
})

describe('candidatosAHijo', () => {
  it('excluye al propio padre, a los que ya tienen padre y a los que tienen hijos', () => {
    expect(candidatosAHijo(TODOS, 'laptop').map(e => e.id)).toEqual(['laptop2'])
  })

  it('un equipo que ya es padre sigue pudiendo recibir más hijos', () => {
    expect(candidatosAHijo(TODOS, 'dock').map(e => e.id)).toEqual(['laptop2'])
  })
})

describe('candidatosAPadre', () => {
  it('son los equipos sin padre, excluyendo al propio', () => {
    expect(candidatosAPadre(TODOS, 'laptop2').map(e => e.id).sort()).toEqual(['dock', 'laptop'])
  })

  it('un equipo con hijos no puede elegir padre, así que no hay candidatos', () => {
    expect(candidatosAPadre(TODOS, 'dock')).toEqual([])
  })
})

describe('consecuenciasAlAsignar', () => {
  it('enumera los hijos libres que se van a asignar', () => {
    expect(consecuenciasAlAsignar(TODOS, 'laptop')).toEqual([
      'Se asigna también Dell P2419 · M1',
      'Se asigna también Logitech K120',
    ])
  })

  it('avisa aparte de un hijo que hoy tiene otra persona', () => {
    const conDueno = [
      laptop,
      { ...monitor, assigned_to_id: 'ana', employee: { first_name: 'Ana', last_name: 'López' } },
    ]
    expect(consecuenciasAlAsignar(conDueno, 'laptop')).toEqual([
      'Dell P2419 · M1 se le quita a Ana López',
    ])
  })

  it('sin hijos no hay consecuencias', () => {
    expect(consecuenciasAlAsignar(TODOS, 'laptop2')).toEqual([])
  })
})

describe('consecuenciasAlLiberar', () => {
  it('enumera solo los hijos que están asignados', () => {
    const conDueno = [
      laptop,
      { ...monitor, assigned_to_id: 'ana', employee: { first_name: 'Ana', last_name: 'López' } },
      teclado,
    ]
    expect(consecuenciasAlLiberar(conDueno, 'laptop')).toEqual([
      'Se libera también Dell P2419 · M1',
    ])
  })

  it('si ningún hijo está asignado, no hay nada que avisar', () => {
    expect(consecuenciasAlLiberar(TODOS, 'laptop')).toEqual([])
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/it-manager/vinculos.test.ts`
Expected: FAIL — `Failed to resolve import "./vinculos"`

- [ ] **Step 3: Write minimal implementation**

`lib/it-manager/vinculos.ts`:

```ts
/**
 * Reglas de los equipos vinculados: qué puede colgar de qué, y qué arrastra
 * asignar o liberar un equipo principal.
 *
 * Módulo PURO: recibe la lista de equipos, así que no sabe de la base y se
 * prueba sin ella. Es la lógica que más se puede equivocar de la función —
 * un candidato mal calculado deja armar una cadena que la cascada no sabe
 * recorrer, y una consecuencia mal redactada le quita el monitor a alguien sin
 * avisar.
 *
 * La jerarquía es de UN nivel: un hijo nunca tiene hijos. La base lo garantiza
 * con el trigger `assets_un_solo_nivel`; acá se asume.
 */

export interface EquipoVinculable {
  id: string
  parent_id: string | null
  brand: string
  model: string
  serie: string
  assigned_to_id: string | null
  employee?: { first_name: string; last_name: string } | null
}

/**
 * "Dell P2419 · M1", sin separadores colgando cuando falta el modelo o la serie.
 *
 * Pide solo los tres campos que usa, a propósito: así se puede llamar con la
 * fila recortada que devuelve un `select('brand,model,serie')` sin inventar los
 * demás campos.
 */
export function etiquetaEquipo(e: Pick<EquipoVinculable, 'brand' | 'model' | 'serie'>): string {
  const nombre = [e.brand, e.model].filter(Boolean).join(' ')
  return e.serie ? `${nombre} · ${e.serie}` : nombre
}

/** Los hijos directos de un equipo. Al ser un solo nivel, no hay nietos. */
export function hijosDe<T extends { id: string; parent_id: string | null }>(
  equipos: T[],
  padreId: string,
): T[] {
  return equipos.filter(e => e.parent_id === padreId)
}

function tieneHijos(equipos: { parent_id: string | null }[], id: string): boolean {
  return equipos.some(e => e.parent_id === id)
}

/**
 * ¿Puede `candidatoId` pasar a colgar de `padreId`?
 *
 * Cuatro razones para decir no, y las cuatro existen por la regla de un nivel:
 * es el mismo equipo, el candidato ya cuelga de alguien, el candidato ya tiene
 * hijos (entonces es padre y no puede ser hijo), o el padre propuesto ya cuelga
 * de otro.
 */
export function puedeSerHijo(
  equipos: EquipoVinculable[],
  candidatoId: string,
  padreId: string,
): boolean {
  if (candidatoId === padreId) return false

  const candidato = equipos.find(e => e.id === candidatoId)
  const padre = equipos.find(e => e.id === padreId)
  if (!candidato || !padre) return false

  if (candidato.parent_id !== null) return false
  if (tieneHijos(equipos, candidato.id)) return false
  if (padre.parent_id !== null) return false

  return true
}

/** Los equipos que pueden pasar a colgar de `padreId`. */
export function candidatosAHijo<T extends EquipoVinculable>(equipos: T[], padreId: string): T[] {
  return equipos.filter(e => puedeSerHijo(equipos, e.id, padreId))
}

/** Los equipos de los que `hijoId` podría colgar. */
export function candidatosAPadre<T extends EquipoVinculable>(equipos: T[], hijoId: string): T[] {
  return equipos.filter(e => puedeSerHijo(equipos, hijoId, e.id))
}

function nombreDe(e: EquipoVinculable): string {
  return e.employee ? `${e.employee.first_name} ${e.employee.last_name}` : 'otra persona'
}

/**
 * Frases para el diálogo de confirmación al asignar el equipo principal.
 *
 * Un hijo que ya está con alguien se redacta distinto a propósito: confirmar se
 * lo quita a esa persona, y eso no debe pasar en silencio.
 */
export function consecuenciasAlAsignar(equipos: EquipoVinculable[], padreId: string): string[] {
  return hijosDe(equipos, padreId).map(h =>
    h.assigned_to_id
      ? `${etiquetaEquipo(h)} se le quita a ${nombreDe(h)}`
      : `Se asigna también ${etiquetaEquipo(h)}`,
  )
}

/** Frases para el diálogo al liberar: solo los hijos que hoy están asignados. */
export function consecuenciasAlLiberar(equipos: EquipoVinculable[], padreId: string): string[] {
  return hijosDe(equipos, padreId)
    .filter(h => h.assigned_to_id)
    .map(h => `Se libera también ${etiquetaEquipo(h)}`)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/it-manager/vinculos.test.ts`
Expected: PASS (19 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/vinculos.ts lib/it-manager/vinculos.test.ts
git commit -m "feat(it-manager): reglas puras de equipos vinculados"
```

---

### Task 2: Migración — columna, índice y la regla de un solo nivel

**Files:**
- Create: `supabase/migrations/20260823000000_assets_vinculados.sql`

**Interfaces:**
- Consumes: tabla `assets` (`supabase/migrations/20240101000000_init.sql`).
- Produces: `assets.parent_id uuid references assets(id) on delete set null`, índice `idx_assets_parent`, función `assets_verificar_un_solo_nivel()` y trigger `assets_un_solo_nivel`. Los `raise` usan errcode `P0001`, que `lib/it-manager/errores.ts` propaga tal cual al usuario.

- [ ] **Step 1: Escribir la migración**

`supabase/migrations/20260823000000_assets_vinculados.sql`:

```sql
-- Equipos vinculados: un monitor o periférico cuelga del equipo principal, para
-- saber qué venía con qué y poder asignar o devolver el conjunto.
--
-- Idempotente: se puede correr más de una vez.

begin;

alter table assets add column if not exists parent_id uuid
  references assets(id) on delete set null;

comment on column assets.parent_id is
  'Equipo principal del que cuelga este (monitor, teclado, dock…). NULL = equipo independiente. Un solo nivel: lo garantiza el trigger assets_un_solo_nivel.';

create index if not exists idx_assets_parent on assets(parent_id) where parent_id is not null;

-- ── La regla de un solo nivel vive en la base ─────────────────
-- No solo en la app: un ciclo o una cadena de tres niveles rompen la cascada de
-- asignación y no hay forma de arreglarlos desde la interfaz.
create or replace function assets_verificar_un_solo_nivel()
returns trigger
language plpgsql
as $$
begin
  if new.parent_id is null then
    return new;
  end if;

  if new.parent_id = new.id then
    raise exception 'Un equipo no puede colgar de sí mismo.';
  end if;

  -- El padre propuesto no puede ser a su vez hijo de otro.
  if exists (select 1 from assets where id = new.parent_id and parent_id is not null) then
    raise exception 'Solo se permite un nivel de vínculo: ese equipo ya cuelga de otro.';
  end if;

  -- Y el que pasa a ser hijo no puede tener hijos propios.
  if exists (select 1 from assets where parent_id = new.id) then
    raise exception 'Ese equipo ya tiene equipos vinculados, así que no puede colgar de otro. Desvincúlalos primero.';
  end if;

  return new;
end;
$$;

drop trigger if exists assets_un_solo_nivel on assets;
create trigger assets_un_solo_nivel
  before insert or update of parent_id on assets
  for each row execute function assets_verificar_un_solo_nivel();

revoke all on function assets_verificar_un_solo_nivel() from public, anon, authenticated;

commit;
```

- [ ] **Step 2: Revisar la migración**

No hay Postgres local ni conexión MCP a este proyecto, así que la verificación
es por lectura:

Run: `grep -c 'raise exception' supabase/migrations/20260823000000_assets_vinculados.sql`
Expected: `3` (colgar de sí mismo, el padre ya es hijo, el hijo ya es padre)

Revisar a ojo: `$$ ... $$` balanceado, `begin;`/`commit;` presentes, y que la
rama de `parent_id is null` devuelva `new` antes de cualquier consulta.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260823000000_assets_vinculados.sql
git commit -m "feat(it-manager): migracion de equipos vinculados con la regla de un nivel"
```

- [ ] **Step 4: Aplicarla en Supabase (acción del usuario)**

El usuario la pega en Supabase → SQL Editor → New query. Verificación:

```sql
select column_name from information_schema.columns
 where table_name = 'assets' and column_name = 'parent_id';

select tgname from pg_trigger where tgname = 'assets_un_solo_nivel' and not tgisinternal;
```

Y la prueba de la regla, segura porque revierte:

```sql
begin;
-- Debe fallar: un equipo no puede colgar de sí mismo.
update assets set parent_id = id where id = (select id from assets limit 1);
rollback;
```

---

### Task 3: Tipos y esquemas

**Files:**
- Modify: `lib/it-manager/types.ts`
- Modify: `lib/it-manager/schemas.ts`
- Modify: `lib/it-manager/schemas.test.ts`

**Interfaces:**
- Consumes: nada nuevo.
- Produces:
  - `Asset.parent_id: string | null`
  - `Asset.parent?: Pick<Asset, 'id' | 'brand' | 'model' | 'serie'> | null`
  - `Asset.children?: Pick<Asset, 'id' | 'brand' | 'model' | 'serie' | 'type' | 'status' | 'assigned_to_id'>[]`
  - `ActivityType` gana `'asset_link' | 'asset_unlink'`
  - `vincularSchema` = `{ padre_id: string; hijos: string[] }`

- [ ] **Step 1: Añadir los campos al tipo `Asset`**

En `lib/it-manager/types.ts`, dentro de `interface Asset`, después de `assigned_date`:

```ts
  /** Equipo principal del que cuelga este. NULL = independiente. */
  parent_id: string | null
```

Y al final de la interfaz, junto a `employee?`:

```ts
  parent?: Pick<Asset, 'id' | 'brand' | 'model' | 'serie'> | null
  children?: Pick<Asset, 'id' | 'brand' | 'model' | 'serie' | 'type' | 'status' | 'assigned_to_id'>[]
```

Y en `ActivityType`, después de `'asset_delete'`:

```ts
  | 'asset_link'
  | 'asset_unlink'
```

- [ ] **Step 2: Añadir `parent_id` a los esquemas de equipo**

En `lib/it-manager/schemas.ts`, dentro de `equipoCampos`, después de `assigned_date`:

```ts
  parent_id: relacionOpcional,
```

Y en `equipoCrearSchema`, dentro del `.extend({...})`:

```ts
  parent_id: equipoCampos.parent_id.default(null),
```

(`equipoEditarSchema` no se toca: sale de `z.object(equipoCampos).partial()`, así
que hereda el campo sin default, que es lo correcto.)

Al final del archivo, el esquema de la acción de vincular:

```ts
/** Vincular varios equipos a un principal de una sola vez. */
export const vincularSchema = z.object({
  padre_id: idSchema,
  hijos: z.array(idSchema).min(1, 'Selecciona al menos un equipo').max(50, 'Demasiados equipos seleccionados'),
})
export type Vincular = z.infer<typeof vincularSchema>
```

- [ ] **Step 3: Write the failing test**

Añadir a `lib/it-manager/schemas.test.ts`, y ampliar el import con
`vincularSchema`:

```ts
describe('vincularSchema', () => {
  const UUID_2 = '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d'

  it('acepta un padre y varios hijos', () => {
    expect(vincularSchema.safeParse({ padre_id: UUID, hijos: [UUID_2] }).success).toBe(true)
  })

  it('exige al menos un hijo', () => {
    expect(vincularSchema.safeParse({ padre_id: UUID, hijos: [] }).success).toBe(false)
  })

  it('rechaza ids que no sean uuid', () => {
    expect(vincularSchema.safeParse({ padre_id: '123', hijos: [UUID_2] }).success).toBe(false)
    expect(vincularSchema.safeParse({ padre_id: UUID, hijos: ['123'] }).success).toBe(false)
  })
})

describe('parent_id en los esquemas de equipo', () => {
  const equipoOk = {
    type: 'monitor', brand: 'Dell', model: 'P2419', serie: 'M1',
    purchase_date: null, purchase_price: 0, status: 'available',
    assigned_to_id: null, assigned_date: null, anydesk: '', it_tag: '', notes: '',
  }

  it('acepta un parent_id uuid al crear', () => {
    const r = equipoCrearSchema.safeParse({ ...equipoOk, parent_id: UUID })
    expect(r.success && r.data.parent_id).toBe(UUID)
  })

  it('la cadena vacía se guarda como null', () => {
    const r = equipoCrearSchema.safeParse({ ...equipoOk, parent_id: '' })
    expect(r.success && r.data.parent_id).toBeNull()
  })

  it('sin parent_id queda null', () => {
    const r = equipoCrearSchema.safeParse(equipoOk)
    expect(r.success && r.data.parent_id).toBeNull()
  })

  it('editar solo el parent_id no inventa los demás campos', () => {
    const r = equipoEditarSchema.safeParse({ parent_id: UUID })
    expect(r.success && r.data).toEqual({ parent_id: UUID })
  })
})
```

- [ ] **Step 4: Run tests**

Run: `npx vitest run lib/it-manager/schemas.test.ts`
Expected: PASS (45 tests)

- [ ] **Step 5: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: puede fallar en `components/it-manager/activity-feed.tsx`, porque su
`META` es un `Record` completo de `ActivityType` y ahora faltan dos claves. Se
arregla en el Task 9; si molesta antes, añadir ahí las dos entradas.

- [ ] **Step 6: Commit**

```bash
git add lib/it-manager/types.ts lib/it-manager/schemas.ts lib/it-manager/schemas.test.ts
git commit -m "feat(it-manager): parent_id en los tipos y esquemas de equipo"
```

---

### Task 4: `getAssets` trae padre e hijos

**Files:**
- Modify: `lib/it-manager/queries.ts` (`getAssets`, líneas 14-20)

**Interfaces:**
- Consumes: `assets.parent_id` (Task 2).
- Produces: `getAssets()` devuelve cada equipo con `parent` y `children` poblados.

- [ ] **Step 1: Reemplazar `getAssets`**

```ts
export async function getAssets() {
  // `parent` y `children` salen de la misma FK autorreferenciada, así que hay
  // que desambiguar con el nombre de la relación: sin el `!assets_parent_id_fkey`,
  // PostgREST no sabe de qué lado del vínculo se le está pidiendo el embed.
  const { data } = await getSupabase()
    .from('assets')
    .select(`
      *,
      employee:employees(id,first_name,last_name,email),
      parent:assets!assets_parent_id_fkey(id,brand,model,serie),
      children:assets!assets_parent_id_fkey(id,brand,model,serie,type,status,assigned_to_id)
    `)
    .order('brand')
  return data ?? []
}
```

- [ ] **Step 2: Comprobar el nombre real de la FK**

El nombre por defecto que Postgres le da a la FK es
`<tabla>_<columna>_fkey`, o sea `assets_parent_id_fkey`, pero conviene
confirmarlo contra la base antes de confiar en el embed. El usuario corre en el
SQL Editor:

```sql
select conname from pg_constraint
 where conrelid = 'assets'::regclass and contype = 'f' and conname like '%parent%';
```

Si devuelve otro nombre, usar ese en las dos líneas del `select`.

- [ ] **Step 3: Verificar que el embed devuelve las dos direcciones**

Con la app corriendo contra la base ya migrada, y al menos un vínculo creado a
mano:

```sql
update assets set parent_id = (select id from assets where type = 'laptop' limit 1)
 where id = (select id from assets where type = 'monitor' limit 1);
```

Abrir `/portales/it-manager/assets` y comprobar en el detalle del monitor que
`parent` viene poblado, y en el de la laptop que `children` trae el monitor.

Si PostgREST devuelve `parent` como arreglo (pasa cuando no puede inferir la
cardinalidad), normalizarlo en `getAssets` igual que se hizo en
`app/portales/it-manager/costs/page.tsx`:

```ts
  return (data ?? []).map(a => ({
    ...a,
    parent: Array.isArray(a.parent) ? (a.parent[0] ?? null) : a.parent,
  }))
```

- [ ] **Step 4: Commit**

```bash
git add lib/it-manager/queries.ts
git commit -m "feat(it-manager): getAssets trae el equipo padre y los hijos"
```

---

### Task 5: Server Actions de vínculo y cascada

**Files:**
- Modify: `lib/it-manager/actions.ts`

**Interfaces:**
- Consumes: `vincularSchema`, `idSchema`, `primerError` de `./schemas`; `hijosDe`, `etiquetaEquipo` de `./vinculos`; `falla` de `./errores`; `requireITManagerPerms` de `./guard`.
- Produces:
  - `vincularEquipos(input: unknown): Promise<Resultado>`
  - `desvincularEquipo(hijoId: string): Promise<Resultado>`
  - `asignarConVinculados(assetId: string, employeeId: string | null): Promise<Resultado>`

- [ ] **Step 1: Añadir los imports**

En `lib/it-manager/actions.ts`, ampliar el import de `./schemas` con
`vincularSchema` y añadir:

```ts
import { hijosDe, etiquetaEquipo } from './vinculos'
```

- [ ] **Step 2: `vincularEquipos`**

Al final del archivo, antes de la sección de Onboarding:

```ts
// ─── Equipos vinculados ─────────────────────────────────────
export async function vincularEquipos(input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const parsed = vincularSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }
  const { padre_id, hijos } = parsed.data

  if (hijos.includes(padre_id)) return { error: 'Un equipo no puede colgar de sí mismo.' }

  const sb = getSupabase()
  const { data: padre } = await sb.from('assets').select('brand,model,serie').eq('id', padre_id).single()
  if (!padre) return { error: 'El equipo principal indicado no existe.' }

  const { data: aVincular } = await sb.from('assets').select('id,brand,model,serie').in('id', hijos)

  // La regla de un solo nivel la garantiza el trigger; su mensaje ya viene en
  // español y `falla` lo propaga tal cual.
  const { error } = await sb.from('assets').update({ parent_id: padre_id }).in('id', hijos)
  if (error) return falla(error, { porDefecto: 'No se pudieron vincular los equipos.' })

  const etiquetaPadre = etiquetaEquipo(padre)
  for (const h of aVincular ?? []) {
    await logActivity(email, 'asset_link', `${etiquetaEquipo(h)} vinculado a ${etiquetaPadre}`, { assetId: h.id })
  }

  await revalidate()
  return { success: true }
}

export async function desvincularEquipo(hijoId: string): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(hijoId)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: hijo } = await sb
    .from('assets')
    .select('brand,model,serie,parent_id')
    .eq('id', hijoId)
    .single()
  if (!hijo) return { error: 'El equipo indicado no existe.' }
  if (!hijo.parent_id) return { error: 'Ese equipo no está vinculado a ninguno.' }

  const { error } = await sb.from('assets').update({ parent_id: null }).eq('id', hijoId)
  if (error) return falla(error, { porDefecto: 'No se pudo desvincular el equipo.' })

  await logActivity(email, 'asset_unlink', `${etiquetaEquipo(hijo)} desvinculado`, { assetId: hijoId })

  await revalidate()
  return { success: true }
}
```

- [ ] **Step 3: `asignarConVinculados`**

Justo después:

```ts
/**
 * Asigna o libera un equipo Y los que cuelgan de él, en una sola escritura.
 *
 * `assignAsset` sigue existiendo y moviendo un solo equipo: la cascada es una
 * action aparte a propósito, para que no se dispare sin querer y para que se
 * pueda mover un hijo solo sin desvincularlo.
 *
 * La confirmación la pide la vista ANTES de llamar acá, con las frases de
 * `consecuenciasAlAsignar` / `consecuenciasAlLiberar`.
 */
export async function asignarConVinculados(
  assetId: string,
  employeeId: string | null,
): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const assetOk = idSchema.safeParse(assetId)
  if (!assetOk.success) return { error: primerError(assetOk) }
  if (employeeId !== null) {
    const empOk = idSchema.safeParse(employeeId)
    if (!empOk.success) return { error: primerError(empOk) }
  }

  const sb = getSupabase()
  const { data: padre } = await sb
    .from('assets')
    .select('id,brand,model,serie,parent_id,assigned_to_id')
    .eq('id', assetId)
    .single()
  if (!padre) return { error: 'El equipo indicado no existe.' }

  const { data: hijos } = await sb
    .from('assets')
    .select('id,brand,model,serie,parent_id,assigned_to_id')
    .eq('parent_id', assetId)

  const conjunto = [padre, ...(hijos ?? [])]

  const update = employeeId
    ? { status: 'assigned', assigned_to_id: employeeId, assigned_date: new Date().toISOString().slice(0, 10) }
    : { status: 'available', assigned_to_id: null, assigned_date: null }

  // Un solo UPDATE con `in`: es atómico, así que el conjunto nunca queda a medias.
  const { error } = await sb.from('assets').update(update).in('id', conjunto.map(a => a.id))
  if (error) return falla(error, { porDefecto: 'No se pudo asignar el conjunto de equipos.' })

  let quien = 'un usuario'
  if (employeeId) {
    const { data: emp } = await sb.from('employees').select('first_name,last_name').eq('id', employeeId).single()
    if (emp) quien = `${emp.first_name} ${emp.last_name}`
  }

  for (const a of conjunto) {
    const etiqueta = etiquetaEquipo(a)
    if (employeeId) {
      await logActivity(email, 'asset_assign', `${etiqueta} asignado a ${quien}`, { employeeId, assetId: a.id })
    } else {
      await logActivity(email, 'asset_return', `${etiqueta} liberado al inventario`, {
        employeeId: a.assigned_to_id, assetId: a.id,
      })
    }
  }

  await revalidate()
  return { success: true }
}
```

- [ ] **Step 4: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos en `lib/it-manager/actions.ts`

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/actions.ts
git commit -m "feat(it-manager): actions de vinculo y asignacion en cascada"
```

---

### Task 6: `assets-view` — insignia, vincular y cascada

**Files:**
- Modify: `components/it-manager/assets-view.tsx`

**Interfaces:**
- Consumes: `vincularEquipos`, `desvincularEquipo`, `asignarConVinculados` de `@/lib/it-manager/actions`; `candidatosAHijo`, `hijosDe`, `etiquetaEquipo`, `consecuenciasAlAsignar`, `consecuenciasAlLiberar` de `@/lib/it-manager/vinculos`; `Modal`, `useConfirm` de `./ui`.
- Produces: nada nuevo.

- [ ] **Step 1: Imports**

```ts
import { createAsset, updateAsset, deleteAsset, assignAsset, asignarConVinculados, vincularEquipos, desvincularEquipo } from '@/lib/it-manager/actions'
import { candidatosAHijo, hijosDe, etiquetaEquipo, consecuenciasAlAsignar, consecuenciasAlLiberar } from '@/lib/it-manager/vinculos'
```

Y añadir `Unlink` al import de `lucide-react` (para el botón de desvincular;
`Link2` ya está importado y se reutiliza para el vínculo).

- [ ] **Step 2: Insignia de vínculo en la tabla**

En la fila de la tabla (`filtered.map(a => ...)`), dentro del `<td>` de la
descripción del equipo (el de la línea ~285, el que muestra marca y modelo),
añadir después del nombre:

```tsx
{a.parent && (
  <span className="ml-1.5 inline-flex items-center gap-1 text-[10px] text-ink-60" title={`Cuelga de ${etiquetaEquipo(a.parent)}`}>
    <Link2 className="w-3 h-3 flex-shrink-0" strokeWidth={2} aria-hidden />
    vinculado
  </span>
)}
{(a.children?.length ?? 0) > 0 && (
  <span className="ml-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-brand">
    <Link2 className="w-3 h-3 flex-shrink-0" strokeWidth={2} aria-hidden />
    +{a.children!.length}
  </span>
)}
```

- [ ] **Step 3: Estado del modal de vincular**

Junto a los otros `useState` del componente principal:

```tsx
const [vincularPara, setVincularPara] = useState<Asset | null>(null)
const [hijosElegidos, setHijosElegidos] = useState<string[]>([])
const { pedir, dialogo } = useConfirm()   // ya existe; no duplicar
```

- [ ] **Step 4: La asignación pregunta por la cascada**

Reemplazar `handleAssign` por:

```tsx
function handleAssign() {
  if (!selected) return
  const destino = assignTarget || null
  const frases = destino
    ? consecuenciasAlAsignar(assets, selected.id)
    : consecuenciasAlLiberar(assets, selected.id)

  // Sin hijos que arrastrar, se asigna directo: no hay nada que confirmar.
  if (frases.length === 0) {
    startTransition(async () => {
      const res = await assignAsset(selected.id, destino)
      if (res.error) { show(res.error, false); return }
      show(destino ? 'Equipo asignado' : 'Equipo liberado')
      closeModal(); router.refresh()
    })
    return
  }

  pedir({
    titulo: destino ? 'Asignar el conjunto' : 'Liberar el conjunto',
    mensaje: `${etiquetaEquipo(selected)} tiene ${frases.length} equipo(s) vinculado(s).`,
    consecuencias: frases,
    confirmar: destino ? 'Asignar todo' : 'Liberar todo',
    onConfirm: () => startTransition(async () => {
      const res = await asignarConVinculados(selected.id, destino)
      if (res.error) { show(res.error, false); return }
      show(destino ? 'Conjunto asignado' : 'Conjunto liberado')
      closeModal(); router.refresh()
    }),
  })
}
```

Nota: `ConfirmDialog` no ofrece un tercer botón, así que "solo el padre" no está
en el diálogo. Para mover un hijo suelto se usa su propio botón de asignar, que
es el flujo natural: se entra al monitor, no a la laptop.

- [ ] **Step 5: Botón y modal de vincular**

En las acciones de cada fila, después del botón de asignar:

```tsx
{canEdit && !a.parent_id && (
  <button
    onClick={() => { setVincularPara(a); setHijosElegidos([]) }}
    title="Vincular equipos"
    className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-brand hover:bg-brand-10"
  >
    <Link2 className="w-4 h-4" strokeWidth={2} aria-hidden />
  </button>
)}
```

Y el modal, junto a los otros:

```tsx
{vincularPara && (
  <Modal
    ancho="w-[560px]"
    titulo={`Vincular equipos a ${etiquetaEquipo(vincularPara)}`}
    onClose={() => setVincularPara(null)}
    pie={
      <>
        <button onClick={() => setVincularPara(null)} className="border border-brand-10 text-ink-60 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
        <button
          onClick={() => startTransition(async () => {
            const res = await vincularEquipos({ padre_id: vincularPara.id, hijos: hijosElegidos })
            if (res.error) { show(res.error, false); return }
            show(`${hijosElegidos.length} equipo(s) vinculado(s)`)
            setVincularPara(null); router.refresh()
          })}
          disabled={hijosElegidos.length === 0 || isPending}
          className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm disabled:opacity-40"
        >
          Vincular {hijosElegidos.length > 0 ? `(${hijosElegidos.length})` : ''}
        </button>
      </>
    }
  >
    <div className="px-6 py-5 space-y-4">
      {hijosDe(assets, vincularPara.id).length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2">Ya vinculados</p>
          <div className="space-y-1.5">
            {hijosDe(assets, vincularPara.id).map(h => (
              <div key={h.id} className="flex items-center justify-between gap-2 bg-page border border-brand-10 rounded-sm px-3 py-2">
                <span className="text-sm text-brand-100 inline-flex items-center gap-2">
                  <TypeIcon type={h.type} className="w-4 h-4 text-ink-60" />
                  {etiquetaEquipo(h)}
                </span>
                <button
                  onClick={() => startTransition(async () => {
                    const res = await desvincularEquipo(h.id)
                    if (res.error) { show(res.error, false); return }
                    show('Equipo desvinculado')
                    router.refresh()
                  })}
                  className="text-xs text-ink-60 hover:text-error-150 inline-flex items-center gap-1"
                >
                  <Unlink className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden />
                  Desvincular
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2">Equipos disponibles para vincular</p>
        {candidatosAHijo(assets, vincularPara.id).length === 0 ? (
          <p className="text-sm text-ink-60">
            No hay equipos que se puedan vincular. Solo se permite un nivel, así que
            no aparecen los que ya cuelgan de otro ni los que ya tienen equipos vinculados.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {candidatosAHijo(assets, vincularPara.id).map(c => (
              <label key={c.id} className="flex items-center gap-2.5 bg-ink-0 border border-brand-10 rounded-sm px-3 py-2 cursor-pointer hover:border-brand-30">
                <input
                  type="checkbox"
                  checked={hijosElegidos.includes(c.id)}
                  onChange={() => setHijosElegidos(prev =>
                    prev.includes(c.id) ? prev.filter(x => x !== c.id) : [...prev, c.id])}
                />
                <TypeIcon type={c.type} className="w-4 h-4 text-ink-60" />
                <span className="text-sm text-brand-100">{etiquetaEquipo(c)}</span>
                {c.employee && <span className="ml-auto text-xs text-ink-60">{empName(c.employee)}</span>}
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  </Modal>
)}
```

- [ ] **Step 6: Campo "Pertenece a" en el formulario del equipo**

Es la segunda entrada para vincular que pide el spec, y el único consumidor de
`candidatosAPadre`. Va en el modal de crear/editar, entre "Fecha de Compra" y
"Notas" (`components/it-manager/assets-view.tsx:495-500`).

Primero, `parent_id` en el estado del formulario. En `BLANK_ASSET`, después de
`assigned_date`:

```ts
  parent_id: null as string | null,
```

Y en `openEdit`, dentro del objeto que arma `setForm`:

```ts
      parent_id: a.parent_id,
```

Después, el campo:

```tsx
<Field label="Pertenece a (equipo principal)">
  <select
    className={INP}
    value={form.parent_id ?? ''}
    onChange={e => setField('parent_id', e.target.value || null)}
  >
    <option value="">— Equipo independiente —</option>
    {candidatosAPadre(assets, selected?.id ?? '').map(c => (
      <option key={c.id} value={c.id}>{etiquetaEquipo(c)}</option>
    ))}
  </select>
</Field>
```

Nota sobre el alta: al crear un equipo todavía no hay `selected`, así que
`candidatosAPadre(assets, '')` devuelve todos los equipos sin padre — que es
justo lo correcto, porque un equipo nuevo no tiene hijos y puede colgar de
cualquiera.

Si el usuario elige un padre inválido (por ejemplo, otra pestaña lo vinculó
mientras este formulario estaba abierto), el trigger `assets_un_solo_nivel` lo
rechaza y `falla` muestra su mensaje en español. La lista es una ayuda, no la
garantía.

- [ ] **Step 7: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 8: Commit**

```bash
git add components/it-manager/assets-view.tsx
git commit -m "feat(it-manager): vincular equipos y asignar el conjunto con confirmacion"
```

---

### Task 7: `employees-view` — los hijos anidados bajo su padre

**Files:**
- Modify: `components/it-manager/employees-view.tsx`

**Interfaces:**
- Consumes: `hijosDe`, `etiquetaEquipo` de `@/lib/it-manager/vinculos`.
- Produces: nada nuevo.

- [ ] **Step 1: Import**

```ts
import { hijosDe, etiquetaEquipo } from '@/lib/it-manager/vinculos'
```

- [ ] **Step 2: Ordenar la lista de equipos del usuario**

En `EmployeeDetailPanel`, la pestaña de equipos recorre `empAssets`. Sustituir
ese recorrido por uno que ponga cada hijo debajo de su padre:

Reemplazar el bloque `{empAssets.map(a => (` … `))}` completo por:

```tsx
{(() => {
  // Los equipos vinculados van debajo de su principal, para que no parezca que
  // la persona tiene tres cosas sueltas cuando en realidad tiene un kit.
  //
  // `huerfanos` son los hijos cuyo padre está con OTRA persona (decisión 5 del
  // spec: un hijo se puede mover solo). Van al final, sin sangría, para que no
  // se pierdan colgando de un padre que no está en esta lista.
  const padres = empAssets.filter(a => !a.parent_id)
  const huerfanos = empAssets.filter(a => a.parent_id && !empAssets.some(x => x.id === a.parent_id))
  return [
    ...padres.flatMap(padre => [
      { a: padre, esHijo: false },
      ...hijosDe(empAssets, padre.id).map(h => ({ a: h, esHijo: true })),
    ]),
    ...huerfanos.map(a => ({ a, esHijo: false })),
  ]
})().map(({ a, esHijo }) => (
  <div
    key={a.id}
    className={`flex items-center gap-3 p-3 bg-page rounded-sm border border-brand-10 ${
      esHijo ? 'ml-6 border-l-2 border-l-brand-30' : ''
    }`}
  >
    <AssetTypeIcon type={a.type} className="w-5 h-5 flex-shrink-0 text-ink-60" />
    <div className="flex-1 min-w-0">
      <p className="text-sm font-medium text-brand-100">
        {a.brand} {a.model}
        {esHijo && (
          <span className="ml-1.5 text-[10px] font-normal text-ink-60">
            · viene con {etiquetaEquipo(empAssets.find(x => x.id === a.parent_id)!)}
          </span>
        )}
      </p>
      <p className="text-xs text-ink-60 flex flex-wrap gap-x-3 mt-0.5">
        {a.serie && <span className="font-mono bg-ink-0 border border-brand-10 rounded px-1">{a.serie}</span>}
        {a.anydesk && <span>AnyDesk: {a.anydesk}</span>}
        {a.it_tag && <span>Tag: {a.it_tag}</span>}
      </p>
    </div>
    {canEdit && (
      <button
        onClick={() => p.onUnassignAsset(a.id)}
        disabled={p.isPending}
        className="text-xs px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-error-100 hover:text-error-100 hover:bg-error-10 transition-colors disabled:opacity-50 flex-shrink-0"
      >
        Liberar
      </button>
    )}
  </div>
))}
```

El `find(...)!` es seguro dentro de `esHijo`: por construcción, un elemento solo
llega con `esHijo: true` si su padre está en `empAssets`.

Nota sobre `huerfanos`: un hijo cuyo padre está con **otra** persona (decisión 5
del spec: se puede mover un hijo solo). Se lista al final, sin sangría, para que
no se pierda.

- [ ] **Step 3: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 4: Commit**

```bash
git add components/it-manager/employees-view.tsx
git commit -m "feat(it-manager): el expediente muestra los equipos vinculados anidados"
```

---

### Task 8: Onboarding — marcar el padre marca los hijos

**Files:**
- Modify: `components/it-manager/onboarding-wizard.tsx`

**Interfaces:**
- Consumes: `hijosDe`, `etiquetaEquipo` de `@/lib/it-manager/vinculos`.
- Produces: nada nuevo. `confirmOnboarding` no cambia: recibe la lista completa y los hijos ya vienen incluidos.

- [ ] **Step 1: Import**

```ts
import { hijosDe, etiquetaEquipo } from '@/lib/it-manager/vinculos'
```

- [ ] **Step 2: `toggleAsset` arrastra a los hijos**

Reemplazar `toggleAsset` por:

```tsx
function toggleAsset(id: string) {
  // Marcar un equipo principal marca lo que cuelga de él: se entregan juntos.
  const hijos = hijosDe(availableAssets, id).map(h => h.id)
  const conjunto = [id, ...hijos]
  setSelectedAssets(prev =>
    prev.includes(id)
      ? prev.filter(x => !conjunto.includes(x))
      : [...prev.filter(x => !conjunto.includes(x)), ...conjunto],
  )
}
```

- [ ] **Step 3: Los hijos se muestran anidados y no se pueden desmarcar solos**

En la cuadrícula de equipos disponibles, filtrar los hijos del recorrido
principal y renderizarlos dentro de la tarjeta de su padre:

```tsx
{availableAssets.filter(a => !a.parent_id).map(a => {
  const Icon = ASSET_ICONS[a.type] ?? Package
  const hijos = hijosDe(availableAssets, a.id)
  return (
    <div
      key={a.id}
      onClick={() => toggleAsset(a.id)}
      className={`border rounded-sm p-3 cursor-pointer transition-colors ${
        selectedAssets.includes(a.id) ? 'border-brand bg-brand-10' : 'border-brand-10 bg-page hover:border-brand-30'
      }`}
    >
      <div className="flex items-center gap-2 mb-1">
        <Icon className="w-4 h-4 text-ink-60" strokeWidth={2} aria-hidden />
        <span className="font-medium text-sm text-brand-100">{a.brand} {a.model}</span>
      </div>
      <div className="font-mono text-xs text-brand bg-ink-0 border border-brand-10 rounded px-1.5 py-0.5 inline-block">
        {a.serie || '—'}
      </div>
      {a.purchase_price > 0 && <div className="text-xs text-ink-60 mt-1">{moneda(a.purchase_price)}</div>}

      {hijos.length > 0 && (
        <div className="mt-2 pt-2 border-t border-brand-10 space-y-1">
          <p className="text-[10px] uppercase tracking-wide text-ink-60 font-semibold">Se entrega con</p>
          {hijos.map(h => (
            <p key={h.id} className="text-xs text-ink-60">· {etiquetaEquipo(h)}</p>
          ))}
        </div>
      )}
    </div>
  )
})}
```

Nota: los equipos disponibles que son hijos de un equipo **no** disponible (ya
asignado) desaparecerían de la lista con este filtro. Para no perderlos, el
recorrido principal usa:

```tsx
availableAssets.filter(a => !a.parent_id || !availableAssets.some(p => p.id === a.parent_id))
```

o sea: los que no tienen padre, más los que lo tienen pero cuyo padre no está en
la lista de disponibles.

- [ ] **Step 4: Verificar el build**

Run: `rm -rf .next && npm run build`
Expected: compila sin errores

- [ ] **Step 5: Commit**

```bash
git add components/it-manager/onboarding-wizard.tsx
git commit -m "feat(it-manager): el onboarding entrega el equipo con lo que cuelga de el"
```

---

### Task 9: Offboarding e historial

**Files:**
- Modify: `components/it-manager/offboarding-wizard.tsx`
- Modify: `components/it-manager/activity-feed.tsx`

**Interfaces:**
- Consumes: `etiquetaEquipo` de `@/lib/it-manager/vinculos`.
- Produces: `META` de `activity-feed` cubre `asset_link` y `asset_unlink`.

- [ ] **Step 1: Señal de vínculo en el offboarding**

En la lista de equipos a recuperar, junto al nombre de cada equipo:

```tsx
{a.parent_id && (
  <span className="ml-1.5 text-[10px] text-ink-60 inline-flex items-center gap-1">
    <Link2 className="w-3 h-3 flex-shrink-0" strokeWidth={2} aria-hidden />
    vinculado
  </span>
)}
```

Añadir `Link2` al import de `lucide-react` del archivo.

No cambia nada más: los hijos asignados a la persona ya aparecen en la lista por
su propio `assigned_to_id`, y `confirmOffboarding` recibe los ids explícitos.

- [ ] **Step 2: Los dos tipos de actividad nuevos**

En `components/it-manager/activity-feed.tsx`, añadir a `META` (que es un
`Record` completo, así que TypeScript ya está exigiendo estas dos claves):

```tsx
  asset_link:      { icon: Link2,   bg: 'bg-info-10', color: 'text-info-150', label: 'Vinculado'    },
  asset_unlink:    { icon: Unlink,  bg: 'bg-ink-10',  color: 'text-ink-60',   label: 'Desvinculado' },
```

Y añadir `Link2` y `Unlink` al import de `lucide-react`.

- [ ] **Step 3: Los tipos nuevos caen en el grupo de equipos del filtro**

En `components/it-manager/activity-view.tsx`, añadir a `GRUPO` (que también es
un `Record` completo):

```tsx
  asset_link:      'equipos',
  asset_unlink:    'equipos',
```

- [ ] **Step 4: Verificar el build y los tests**

Run: `npx tsc --noEmit && TZ=UTC npx vitest run && rm -rf .next && npm run build`
Expected: `tsc` limpio, todos los tests pasan, el build compila

- [ ] **Step 5: Commit**

```bash
git add components/it-manager/offboarding-wizard.tsx components/it-manager/activity-feed.tsx components/it-manager/activity-view.tsx
git commit -m "feat(it-manager): senal de vinculo en offboarding y tipos nuevos en el historial"
```

---

## Verificación final

- [ ] `TZ=UTC npx vitest run` → todo verde, con los tests nuevos de `vinculos` y `schemas`
- [ ] `npx tsc --noEmit` → limpio
- [ ] `rm -rf .next && npm run build` → compila
- [ ] Verificación en worktree limpio: `git worktree add --detach`, `npm ci`, `tsc`, `vitest`, `build`
- [ ] El usuario aplica `20260823000000_assets_vinculados.sql` y confirma las dos consultas del Task 2 Step 4
- [ ] El usuario confirma que el `begin; update … set parent_id = id; rollback;` falla con el mensaje en español
- [ ] Prueba manual: vincular un monitor a una laptop, asignar la laptop a alguien, confirmar la cascada, y ver los dos equipos en el expediente de esa persona con el monitor anidado
- [ ] Prueba manual: intentar vincular un equipo que ya tiene hijos a otro equipo → el trigger lo rechaza con su mensaje
- [ ] Prueba manual: vincular desde el formulario del equipo con el campo "Pertenece a", que es la otra entrada del spec
- [ ] Prueba manual: onboarding de alguien seleccionando una laptop con monitor vinculado → el resumen enumera los dos
