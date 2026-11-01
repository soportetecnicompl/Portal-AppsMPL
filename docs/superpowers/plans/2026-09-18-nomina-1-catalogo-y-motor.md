# Nómina 1 — Catálogo y motor de cálculo

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir el catálogo de conceptos de nómina y el motor que lo evalúa, de modo que dada una entrada (contrato, novedades, parámetros) el motor devuelva las líneas de una planilla con sus montos, sin tocar la base de datos.

**Architecture:** El motor es **puro**: vive en `lib/rrhh/planilla/motor/`, no importa `getSupabase` ni lee la fecha de hoy, y se prueba con casos calculados a mano. El catálogo vive en base (`rrhh_conceptos`, `rrhh_concepto_bases`, `rrhh_concepto_tramos`) y define qué conceptos existen, con qué fórmula se calculan y sobre qué base. Agregar un concepto es una fila; agregar un **tipo** de fórmula es código. Es el mismo molde que `lib/rrhh/alcance.ts` y `lib/empresas/ambito.ts`: lo que decide es puro y tiene tests, el IO va aparte.

**Tech Stack:** TypeScript, Next.js 16 (App Router), Supabase (Postgres), vitest, zod.

**Spec:** [docs/superpowers/specs/2026-09-18-nomina-design.md](../specs/2026-09-18-nomina-design.md)

## Global Constraints

- **Español en todo:** nombres de funciones, tipos, mensajes de error, comentarios y textos de interfaz. Es la convención del repo.
- **El motor no hace IO.** Ningún archivo bajo `motor/` puede importar `@/lib/supabase/server` ni llamar a `new Date()` sin recibir la fecha como parámetro. Si necesita un dato, entra por la firma.
- **Todas las tablas nuevas llevan `empresa_id`** y se registran en `TABLAS_CON_EMPRESA` de `lib/empresas/tablas.ts`. El guardián `lib/empresas/tablas.test.ts` va a exigir que toda consulta sobre ellas use ámbito.
- **Dinero:** `numeric(14,2)` en base, `number` en TypeScript, y el redondeo se aplica **por concepto**, a 2 decimales, con `Math.round(x * 100) / 100`.
- **Tests con vitest**, entorno `node` por defecto. Los de componentes llevan `// @vitest-environment jsdom` en la primera línea; en este plan no hay ninguno.
- **Verificación antes de afirmar:** `npm run lint` sale en 0 errores y `npx vitest run` solo puede fallar los 4 tests preexistentes de `lib/rrhh/edicion*.test.ts`.
- **Migraciones:** se prueban con Postgres en Docker — fixture, tres corridas seguidas (idempotencia) y camino de datos sucios. No alcanza con leerlas.
- **Requisito previo:** la Task 9 importa `esCopiaDeConflicto` de `lib/copias-de-conflicto.ts`, que llega con el PR #70. Si ese PR todavía no está en `main`, hay que mergearlo antes de empezar o quitar ese filtro del guardián.

---

### Task 1: Las tres tablas del catálogo

**Files:**
- Create: `supabase/migrations/20260918000000_nomina_catalogo_conceptos.sql`
- Modify: `lib/empresas/tablas.ts`
- Test: `lib/empresas/tablas.test.ts` (ya existe; solo debe seguir en verde)

**Interfaces:**
- Consumes: `rrhh_empresas(id)`, que ya existe.
- Produces: las tablas `rrhh_conceptos`, `rrhh_concepto_bases` y `rrhh_concepto_tramos`, y las claves `'rrhh_conceptos'`, `'rrhh_concepto_bases'`, `'rrhh_concepto_tramos'` dentro de `TABLAS_CON_EMPRESA`.

- [ ] **Step 1: Escribir la migración**

Crear `supabase/migrations/20260918000000_nomina_catalogo_conceptos.sql`:

```sql
-- El catálogo de conceptos de nómina.
--
-- Un CONCEPTO es cada línea que puede aparecer en un comprobante de pago: el sueldo, el IHSS, el
-- ISR, un bono, la cuota de un préstamo. Cada uno dice CÓMO se calcula eligiendo uno de los seis
-- tipos de fórmula que entiende el motor, y SOBRE QUÉ se calcula declarando su base.
--
-- Agregar un concepto es una fila acá. Agregar un TIPO de fórmula es código, a propósito: un
-- evaluador de expresiones libres daría más flexibilidad, pero una fórmula mal escrita pagaría mal
-- sin que nadie lo note. Ver §6.1 del diseño.

begin;

create table if not exists rrhh_conceptos (
  id         uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id) on delete restrict,

  -- Estable y legible: es lo que usan el motor y los reportes para referirse al concepto.
  clave      text not null,
  nombre     text not null,

  -- Qué es el concepto para el neto. 'aporte_patronal' NO se le descuenta a nadie: es costo de la
  -- empresa (INFOP, la cuota patronal del IHSS) y va al asiento contable, no al comprobante.
  naturaleza text not null
    check (naturaleza in ('devengado', 'deduccion', 'aporte_patronal')),

  -- Cuál de los seis tipos que entiende el motor. Si acá aparece un valor que el motor no conoce,
  -- la corrida se rechaza en vez de saltarse el concepto: un concepto que no se calcula es plata
  -- que no se paga o que no se deduce.
  tipo_formula text not null
    check (tipo_formula in (
      'monto_fijo',
      'porcentaje_sobre_base',
      'porcentaje_sobre_excedente',
      'tramos_progresivos',
      'proporcional_por_dias',
      'tabla_por_antiguedad'
    )),

  -- Los parámetros del tipo elegido: {"tasa": 0.025, "techo": 11000} y demás. Se valida en
  -- TypeScript con zod al leerlo, porque cada tipo pide parámetros distintos y un check de Postgres
  -- no alcanza para expresar eso con claridad.
  parametros jsonb not null default '{}'::jsonb,

  -- En qué orden se evalúa. El ISR necesita que el IHSS ya esté calculado para poder restarlo de su
  -- base, así que el orden no es cosmético.
  orden integer not null default 100,

  -- Vigencia, igual que rrhh_parametros_legales: una tasa que cambia NO se edita, se versiona.
  -- Nulo en vigente_hasta = rige hoy.
  vigente_desde date not null,
  vigente_hasta date,

  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rrhh_conceptos_vigencia_coherente
    check (vigente_hasta is null or vigente_hasta >= vigente_desde)
);

-- Una clave no puede tener dos filas vigentes a la vez en la misma empresa: si las tuviera, el
-- motor elegiría una al azar y el mismo período daría montos distintos según el plan de ejecución.
create unique index if not exists rrhh_conceptos_clave_vigente
  on rrhh_conceptos (empresa_id, clave) where vigente_hasta is null;

-- La BASE de un concepto: qué otros conceptos se suman para formar el monto sobre el que se aplica
-- su fórmula. Es lo que hace configurable al catálogo — que las horas extra entren o no a la base
-- del IHSS es una fila acá, no un cambio de código.
create table if not exists rrhh_concepto_bases (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id) on delete restrict,
  concepto_id uuid not null references rrhh_conceptos(id) on delete cascade,
  -- El concepto que INTEGRA la base del de arriba.
  integra_id  uuid not null references rrhh_conceptos(id) on delete cascade,
  -- Restar en vez de sumar: la base del ISR es el bruto MENOS el IHSS.
  signo       smallint not null default 1 check (signo in (1, -1)),
  created_at  timestamptz not null default now(),

  constraint rrhh_concepto_bases_sin_auto_referencia check (concepto_id <> integra_id),
  unique (concepto_id, integra_id)
);

-- Los tramos de un concepto progresivo. El ISR es una tabla, no un número, y por eso no cabe en
-- rrhh_parametros_legales, que guarda un valor por clave.
create table if not exists rrhh_concepto_tramos (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id) on delete restrict,
  concepto_id uuid not null references rrhh_conceptos(id) on delete cascade,

  desde       numeric(14,2) not null,
  -- Nulo = sin tope, el último tramo.
  hasta       numeric(14,2),
  tasa        numeric(8,6) not null,
  -- Lo que se paga fijo al entrar al tramo, antes de aplicar la tasa al excedente.
  cuota_fija  numeric(14,2) not null default 0,

  vigente_desde date not null,
  vigente_hasta date,
  created_at    timestamptz not null default now(),

  constraint rrhh_concepto_tramos_rango_coherente check (hasta is null or hasta > desde)
);

create index if not exists rrhh_conceptos_empresa on rrhh_conceptos (empresa_id);
create index if not exists rrhh_concepto_bases_concepto on rrhh_concepto_bases (concepto_id);
create index if not exists rrhh_concepto_tramos_concepto on rrhh_concepto_tramos (concepto_id);

commit;
```

- [ ] **Step 2: Probar la migración en Docker**

```bash
docker run --rm -d --name pg-nomina -e POSTGRES_PASSWORD=postgres -p 55433:5432 postgres:17
```

Esperar a que levante, y correr las migraciones del repo en orden, tres veces seguidas:

```bash
for i in 1 2 3; do for f in supabase/migrations/*.sql; do psql "postgresql://postgres:postgres@localhost:55433/postgres" -v ON_ERROR_STOP=1 -f "$f" > /dev/null || echo "FALLA en $f (corrida $i)"; done; done
```

Expected: ninguna línea "FALLA". Si alguna aparece, el archivo no es idempotente y hay que arreglarlo antes de seguir.

- [ ] **Step 3: Registrar las tablas en el guardián de aislamiento**

En `lib/empresas/tablas.ts`, agregar las tres claves al array `TABLAS_CON_EMPRESA`, manteniendo el orden alfabético que ya tiene:

```typescript
  'rrhh_concepto_bases',
  'rrhh_concepto_tramos',
  'rrhh_conceptos',
```

- [ ] **Step 4: Verificar que el guardián sigue en verde**

Run: `npx vitest run lib/empresas/tablas.test.ts`
Expected: PASS. Todavía no hay ninguna consulta sobre estas tablas, así que no puede haber infracción; el test confirma que declararlas no rompió el conteo de exenciones.

- [ ] **Step 5: Commit**

```bash
git add supabase/migrations/20260918000000_nomina_catalogo_conceptos.sql lib/empresas/tablas.ts
git commit -m "feat(nomina): el catalogo de conceptos, con su base y sus tramos"
docker rm -f pg-nomina
```

---

### Task 2: Los tipos del catálogo y su validación

**Files:**
- Create: `lib/rrhh/planilla/tipos.ts`
- Test: `lib/rrhh/planilla/tipos.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `type Naturaleza = 'devengado' | 'deduccion' | 'aporte_patronal'`
  - `type TipoFormula` con los seis valores
  - `interface Concepto { id: string; clave: string; nombre: string; naturaleza: Naturaleza; tipoFormula: TipoFormula; parametros: unknown; orden: number }`
  - `interface Tramo { desde: number; hasta: number | null; tasa: number; cuotaFija: number }`
  - `interface BaseDeclarada { conceptoId: string; integraId: string; signo: 1 | -1 }`
  - `parametrosDe(concepto: Concepto): ParametrosValidados` — valida con zod según el tipo y **lanza** `ErrorDeCatalogo` si no cuadran
  - `class ErrorDeCatalogo extends Error`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/rrhh/planilla/tipos.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { parametrosDe, ErrorDeCatalogo, type Concepto } from './tipos'

const concepto = (tipoFormula: Concepto['tipoFormula'], parametros: unknown): Concepto => ({
  id: 'c1',
  clave: 'prueba',
  nombre: 'Prueba',
  naturaleza: 'deduccion',
  tipoFormula,
  parametros,
  orden: 100,
})

describe('parametrosDe', () => {
  it('acepta un monto fijo', () => {
    const p = parametrosDe(concepto('monto_fijo', { monto: 500 }))
    expect(p).toEqual({ tipo: 'monto_fijo', monto: 500 })
  })

  it('acepta un porcentaje sobre base con techo', () => {
    const p = parametrosDe(concepto('porcentaje_sobre_base', { tasa: 0.025, techo: 11000 }))
    expect(p).toEqual({ tipo: 'porcentaje_sobre_base', tasa: 0.025, techo: 11000, piso: 0 })
  })

  it('rechaza una tasa que no es un numero', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: 'mucho' })))
      .toThrow(ErrorDeCatalogo)
  })

  it('nombra la clave del concepto en el error, para poder ir a arreglarlo', () => {
    expect(() => parametrosDe(concepto('monto_fijo', {})))
      .toThrow(/prueba/)
  })

  it('rechaza una tasa negativa', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: -0.1 })))
      .toThrow(ErrorDeCatalogo)
  })
})
```

- [ ] **Step 2: Correr el test para verlo fallar**

Run: `npx vitest run lib/rrhh/planilla/tipos.test.ts`
Expected: FAIL con "Cannot find module './tipos'".

- [ ] **Step 3: Escribir la implementación mínima**

Crear `lib/rrhh/planilla/tipos.ts`:

```typescript
import { z } from 'zod'

/**
 * Los tipos del catálogo de conceptos, y la validación de sus parámetros.
 *
 * El `parametros` de un concepto es jsonb en la base: cada tipo de fórmula pide parámetros
 * distintos y no hay forma clara de expresar eso con un check de Postgres. Se valida acá, al leerlo,
 * y se LANZA si no cuadra — un concepto mal configurado no puede saltearse en silencio, porque un
 * concepto que no se calcula es plata que no se paga o que no se deduce.
 */

export type Naturaleza = 'devengado' | 'deduccion' | 'aporte_patronal'

export const TIPOS_FORMULA = [
  'monto_fijo',
  'porcentaje_sobre_base',
  'porcentaje_sobre_excedente',
  'tramos_progresivos',
  'proporcional_por_dias',
  'tabla_por_antiguedad',
] as const

export type TipoFormula = (typeof TIPOS_FORMULA)[number]

export interface Concepto {
  id: string
  clave: string
  nombre: string
  naturaleza: Naturaleza
  tipoFormula: TipoFormula
  parametros: unknown
  orden: number
}

export interface Tramo {
  desde: number
  hasta: number | null
  tasa: number
  cuotaFija: number
}

export interface BaseDeclarada {
  conceptoId: string
  integraId: string
  signo: 1 | -1
}

export class ErrorDeCatalogo extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorDeCatalogo'
  }
}

const positivo = z.number().finite().nonnegative()

const ESQUEMAS = {
  monto_fijo: z.object({ monto: positivo }),
  porcentaje_sobre_base: z.object({
    tasa: positivo,
    techo: positivo.nullable().default(null),
    piso: positivo.default(0),
  }),
  porcentaje_sobre_excedente: z.object({ tasa: positivo, umbral: positivo }),
  tramos_progresivos: z.object({}),
  proporcional_por_dias: z.object({ diasDelPeriodo: positivo }),
  tabla_por_antiguedad: z.object({}),
} as const

export type ParametrosValidados =
  | ({ tipo: 'monto_fijo' } & z.infer<typeof ESQUEMAS.monto_fijo>)
  | ({ tipo: 'porcentaje_sobre_base' } & z.infer<typeof ESQUEMAS.porcentaje_sobre_base>)
  | ({ tipo: 'porcentaje_sobre_excedente' } & z.infer<typeof ESQUEMAS.porcentaje_sobre_excedente>)
  | { tipo: 'tramos_progresivos' }
  | ({ tipo: 'proporcional_por_dias' } & z.infer<typeof ESQUEMAS.proporcional_por_dias>)
  | { tipo: 'tabla_por_antiguedad' }

/**
 * Los parámetros del concepto, ya validados según su tipo.
 *
 * El mensaje nombra la CLAVE del concepto, no su id: quien lo lea tiene que poder ir a la pantalla
 * del catálogo y arreglarlo sin buscar un uuid en la base.
 */
export function parametrosDe(concepto: Concepto): ParametrosValidados {
  const esquema = ESQUEMAS[concepto.tipoFormula]
  const r = esquema.safeParse(concepto.parametros ?? {})
  if (!r.success) {
    throw new ErrorDeCatalogo(
      `El concepto '${concepto.clave}' tiene parámetros inválidos para ${concepto.tipoFormula}: ${r.error.issues[0]?.message ?? 'desconocido'}`,
    )
  }
  return { tipo: concepto.tipoFormula, ...r.data } as ParametrosValidados
}
```

- [ ] **Step 4: Correr el test para verlo pasar**

Run: `npx vitest run lib/rrhh/planilla/tipos.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/planilla/tipos.ts lib/rrhh/planilla/tipos.test.ts
git commit -m "feat(nomina): los tipos del catalogo, con sus parametros validados"
```

---

### Task 3: Los tres tipos de fórmula de monto y porcentaje

**Files:**
- Create: `lib/rrhh/planilla/motor/formulas.ts`
- Test: `lib/rrhh/planilla/motor/formulas.test.ts`

**Interfaces:**
- Consumes: `ParametrosValidados`, `Tramo` de `../tipos`.
- Produces:
  - `redondear(monto: number): number`
  - `montoFijo(p: { monto: number }): number`
  - `porcentajeSobreBase(base: number, p: { tasa: number; techo: number | null; piso: number }): number`
  - `porcentajeSobreExcedente(base: number, p: { tasa: number; umbral: number }): number`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/rrhh/planilla/motor/formulas.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { redondear, montoFijo, porcentajeSobreBase, porcentajeSobreExcedente } from './formulas'

describe('redondear', () => {
  it('deja dos decimales', () => {
    expect(redondear(1234.5678)).toBe(1234.57)
  })

  it('redondea el medio centavo hacia arriba', () => {
    expect(redondear(0.125)).toBe(0.13)
  })
})

describe('montoFijo', () => {
  it('devuelve el monto tal cual', () => {
    expect(montoFijo({ monto: 500 })).toBe(500)
  })
})

describe('porcentajeSobreBase', () => {
  it('aplica la tasa a la base', () => {
    expect(porcentajeSobreBase(10000, { tasa: 0.025, techo: null, piso: 0 })).toBe(250)
  })

  it('no pasa del techo: es lo que hace el IHSS', () => {
    // Base 20000 con techo 11000: se cotiza sobre 11000, no sobre 20000.
    expect(porcentajeSobreBase(20000, { tasa: 0.025, techo: 11000, piso: 0 })).toBe(275)
  })

  it('no baja del piso', () => {
    expect(porcentajeSobreBase(1000, { tasa: 0.025, techo: null, piso: 5000 })).toBe(125)
  })

  it('redondea por concepto, no al final', () => {
    expect(porcentajeSobreBase(3333.33, { tasa: 0.025, techo: null, piso: 0 })).toBe(83.33)
  })

  it('una base negativa no genera un cobro al reves', () => {
    expect(porcentajeSobreBase(-500, { tasa: 0.025, techo: null, piso: 0 })).toBe(0)
  })
})

describe('porcentajeSobreExcedente', () => {
  it('aplica la tasa solo a lo que pasa del umbral: es lo que hace el RAP', () => {
    expect(porcentajeSobreExcedente(15000, { tasa: 0.015, umbral: 11000 })).toBe(60)
  })

  it('no cobra nada cuando la base no llega al umbral', () => {
    expect(porcentajeSobreExcedente(9000, { tasa: 0.015, umbral: 11000 })).toBe(0)
  })
})
```

- [ ] **Step 2: Correr el test para verlo fallar**

Run: `npx vitest run lib/rrhh/planilla/motor/formulas.test.ts`
Expected: FAIL con "Cannot find module './formulas'".

- [ ] **Step 3: Escribir la implementación mínima**

Crear `lib/rrhh/planilla/motor/formulas.ts`:

```typescript
/**
 * Los tipos de fórmula, uno por función pura.
 *
 * Son el vocabulario cerrado del catálogo: un concepto elige uno y le pasa sus parámetros. Agregar
 * un concepto es una fila en la base; agregar un tipo es agregar una función acá, con sus tests.
 *
 * Ninguna de estas funciones sabe qué concepto la llamó ni de qué período es: reciben números y
 * devuelven un número. Es lo que las hace probables contra la ley, a mano, sin base de datos.
 */

/**
 * Dos decimales, con el medio centavo hacia arriba.
 *
 * Se aplica POR CONCEPTO y no al total, a propósito: redondeando solo el total, la suma de las
 * líneas del comprobante no cuadra con el neto, y esa diferencia de un centavo no hay forma de
 * explicarla tres meses después.
 *
 * El `+ Number.EPSILON` corrige el caso clásico del punto flotante binario: 0.125 se guarda como
 * algo apenas menor y `Math.round` lo tira para abajo sin él.
 */
export function redondear(monto: number): number {
  return Math.round((monto + Number.EPSILON) * 100) / 100
}

export function montoFijo(p: { monto: number }): number {
  return redondear(p.monto)
}

/**
 * Un porcentaje sobre la base, con techo y piso.
 *
 * El techo es lo que distingue al IHSS: se cotiza sobre el techo aunque el sueldo sea el doble. Una
 * base negativa devuelve cero en vez de un monto negativo, que en una deducción sería un pago.
 */
export function porcentajeSobreBase(
  base: number,
  p: { tasa: number; techo: number | null; piso: number },
): number {
  if (base <= 0) return 0
  const conPiso = Math.max(base, p.piso)
  const aplicable = p.techo === null ? conPiso : Math.min(conPiso, p.techo)
  return redondear(aplicable * p.tasa)
}

/**
 * Un porcentaje sobre lo que pasa de un umbral. Es la forma del RAP, que aplica sobre el excedente
 * del techo del IHSS y no sobre el sueldo entero.
 */
export function porcentajeSobreExcedente(
  base: number,
  p: { tasa: number; umbral: number },
): number {
  const excedente = base - p.umbral
  if (excedente <= 0) return 0
  return redondear(excedente * p.tasa)
}
```

- [ ] **Step 4: Correr el test para verlo pasar**

Run: `npx vitest run lib/rrhh/planilla/motor/formulas.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/planilla/motor/formulas.ts lib/rrhh/planilla/motor/formulas.test.ts
git commit -m "feat(nomina): monto fijo, porcentaje sobre base y sobre excedente"
```

---

### Task 4: Los tramos progresivos del ISR

**Files:**
- Modify: `lib/rrhh/planilla/motor/formulas.ts`
- Modify: `lib/rrhh/planilla/motor/formulas.test.ts`

**Interfaces:**
- Consumes: `Tramo` de `../tipos`, y `redondear` de este mismo archivo.
- Produces: `tramosProgresivos(base: number, tramos: Tramo[]): number`

- [ ] **Step 1: Escribir el test que falla**

Agregar al final de `lib/rrhh/planilla/motor/formulas.test.ts`:

```typescript
import { tramosProgresivos } from './formulas'
import type { Tramo } from '../tipos'

// Una tabla de tres tramos con la forma de la del ISR: exento, una tasa, y otra mayor con su cuota
// fija acumulada. Los números son de prueba, NO los del año — los reales los carga el contador.
const TABLA: Tramo[] = [
  { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
  { desde: 10000,  hasta: 20000, tasa: 0.15, cuotaFija: 0 },
  { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
]

describe('tramosProgresivos', () => {
  it('no cobra nada en el tramo exento', () => {
    expect(tramosProgresivos(8000, TABLA)).toBe(0)
  })

  it('cobra solo sobre el excedente del tramo', () => {
    // 15000 cae en el segundo tramo: (15000 - 10000) * 0.15 = 750
    expect(tramosProgresivos(15000, TABLA)).toBe(750)
  })

  it('suma la cuota fija del tramo al excedente', () => {
    // 25000 cae en el tercero: 1500 + (25000 - 20000) * 0.20 = 2500
    expect(tramosProgresivos(25000, TABLA)).toBe(2500)
  })

  it('el borde exacto entra al tramo que empieza ahi', () => {
    // 20000 es el piso del tercer tramo: 1500 + 0 = 1500
    expect(tramosProgresivos(20000, TABLA)).toBe(1500)
  })

  it('una base negativa no cobra', () => {
    expect(tramosProgresivos(-100, TABLA)).toBe(0)
  })

  it('rechaza una tabla vacia en vez de devolver cero', () => {
    expect(() => tramosProgresivos(15000, [])).toThrow(/sin tramos/)
  })
})
```

- [ ] **Step 2: Correr el test para verlo fallar**

Run: `npx vitest run lib/rrhh/planilla/motor/formulas.test.ts`
Expected: FAIL — `tramosProgresivos is not a function`.

- [ ] **Step 3: Escribir la implementación mínima**

Agregar a `lib/rrhh/planilla/motor/formulas.ts`:

```typescript
import type { Tramo } from '../tipos'

/**
 * La tabla progresiva del ISR.
 *
 * Cada tramo cobra su cuota fija más la tasa sobre lo que la base pasa del piso del tramo. El borde
 * exacto entra al tramo que empieza ahí, no al que termina: es la convención de la tabla del SAR y
 * la diferencia se nota en el sueldo que cae justo en el límite.
 *
 * LANZA con la tabla vacía en vez de devolver cero. Cero sería "no le toca pagar ISR", y una tabla
 * que no se cargó no es lo mismo que un sueldo exento.
 */
export function tramosProgresivos(base: number, tramos: Tramo[]): number {
  if (tramos.length === 0) {
    throw new Error('Concepto progresivo sin tramos cargados: falta configurar la tabla')
  }
  if (base <= 0) return 0

  const tramo = tramos
    .filter(t => base >= t.desde)
    .sort((a, b) => b.desde - a.desde)[0]

  if (!tramo) return 0
  return redondear(tramo.cuotaFija + (base - tramo.desde) * tramo.tasa)
}
```

- [ ] **Step 4: Correr el test para verlo pasar**

Run: `npx vitest run lib/rrhh/planilla/motor/formulas.test.ts`
Expected: PASS, 16 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/planilla/motor/formulas.ts lib/rrhh/planilla/motor/formulas.test.ts
git commit -m "feat(nomina): la tabla progresiva del ISR"
```

---

### Task 5: Proporcional por días y tabla por antigüedad

**Files:**
- Modify: `lib/rrhh/planilla/motor/formulas.ts`
- Modify: `lib/rrhh/planilla/motor/formulas.test.ts`

**Interfaces:**
- Consumes: `redondear` de este mismo archivo.
- Produces:
  - `proporcionalPorDias(base: number, p: { diasCausados: number; diasDelPeriodo: number }): number`
  - `tablaPorAntiguedad(anios: number, escala: { desdeAnios: number; valor: number }[]): number`

- [ ] **Step 1: Escribir el test que falla**

Agregar al final de `lib/rrhh/planilla/motor/formulas.test.ts`:

```typescript
import { proporcionalPorDias, tablaPorAntiguedad } from './formulas'

describe('proporcionalPorDias', () => {
  it('paga el periodo completo cuando se trabajo entero', () => {
    expect(proporcionalPorDias(12000, { diasCausados: 360, diasDelPeriodo: 360 })).toBe(12000)
  })

  it('paga la parte causada: es el decimo de quien entro a mitad de ano', () => {
    expect(proporcionalPorDias(12000, { diasCausados: 180, diasDelPeriodo: 360 })).toBe(6000)
  })

  it('no paga nada sin dias causados', () => {
    expect(proporcionalPorDias(12000, { diasCausados: 0, diasDelPeriodo: 360 })).toBe(0)
  })

  it('no paga mas del entero aunque los dias causados se pasen', () => {
    expect(proporcionalPorDias(12000, { diasCausados: 400, diasDelPeriodo: 360 })).toBe(12000)
  })

  it('rechaza un periodo de cero dias en vez de dividir por cero', () => {
    expect(() => proporcionalPorDias(12000, { diasCausados: 10, diasDelPeriodo: 0 }))
      .toThrow(/cero dias/)
  })
})

describe('tablaPorAntiguedad', () => {
  // La escala de vacaciones del Código del Trabajo, art. 346.
  const VACACIONES = [
    { desdeAnios: 1, valor: 10 },
    { desdeAnios: 2, valor: 12 },
    { desdeAnios: 3, valor: 15 },
    { desdeAnios: 4, valor: 20 },
  ]

  it('toma el escalon que corresponde a la antiguedad', () => {
    expect(tablaPorAntiguedad(2, VACACIONES)).toBe(12)
  })

  it('se queda en el ultimo escalon de ahi en adelante', () => {
    expect(tablaPorAntiguedad(11, VACACIONES)).toBe(20)
  })

  it('devuelve cero antes del primer escalon', () => {
    expect(tablaPorAntiguedad(0, VACACIONES)).toBe(0)
  })

  it('rechaza una escala vacia', () => {
    expect(() => tablaPorAntiguedad(3, [])).toThrow(/sin escala/)
  })
})
```

- [ ] **Step 2: Correr el test para verlo fallar**

Run: `npx vitest run lib/rrhh/planilla/motor/formulas.test.ts`
Expected: FAIL — `proporcionalPorDias is not a function`.

- [ ] **Step 3: Escribir la implementación mínima**

Agregar a `lib/rrhh/planilla/motor/formulas.ts`:

```typescript
/**
 * La parte de una base que corresponde a los días causados.
 *
 * Es la forma de los décimos y de quien entra o sale a mitad de período. Se topa en el entero: más
 * días causados que días del período es un error de datos, y pagar de más por un error de datos es
 * peor que pagar el entero.
 */
export function proporcionalPorDias(
  base: number,
  p: { diasCausados: number; diasDelPeriodo: number },
): number {
  if (p.diasDelPeriodo <= 0) {
    throw new Error('Concepto proporcional con un periodo de cero dias')
  }
  if (p.diasCausados <= 0) return 0
  const proporcion = Math.min(p.diasCausados / p.diasDelPeriodo, 1)
  return redondear(base * proporcion)
}

/**
 * El escalón que corresponde a una antigüedad: vacaciones, preaviso, cesantía.
 *
 * Devuelve cero antes del primer escalón —quien no cumplió el primer año todavía no causó el
 * derecho— y se queda en el último de ahí en adelante.
 */
export function tablaPorAntiguedad(
  anios: number,
  escala: { desdeAnios: number; valor: number }[],
): number {
  if (escala.length === 0) {
    throw new Error('Concepto por antiguedad sin escala cargada')
  }
  const escalon = escala
    .filter(e => anios >= e.desdeAnios)
    .sort((a, b) => b.desdeAnios - a.desdeAnios)[0]
  return escalon ? escalon.valor : 0
}
```

- [ ] **Step 4: Correr el test para verlo pasar**

Run: `npx vitest run lib/rrhh/planilla/motor/formulas.test.ts`
Expected: PASS, 25 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/planilla/motor/formulas.ts lib/rrhh/planilla/motor/formulas.test.ts
git commit -m "feat(nomina): proporcional por dias y tabla por antiguedad"
```

---

### Task 6: El orden de evaluación y la detección de ciclos

**Files:**
- Create: `lib/rrhh/planilla/motor/orden.ts`
- Test: `lib/rrhh/planilla/motor/orden.test.ts`

**Interfaces:**
- Consumes: `Concepto`, `BaseDeclarada` de `../tipos`.
- Produces: `ordenarConceptos(conceptos: Concepto[], bases: BaseDeclarada[]): Concepto[]` — devuelve los conceptos en orden evaluable y **lanza** `ErrorDeCatalogo` si hay un ciclo.

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/rrhh/planilla/motor/orden.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { ordenarConceptos } from './orden'
import { ErrorDeCatalogo, type Concepto, type BaseDeclarada } from '../tipos'

const c = (id: string, orden = 100): Concepto => ({
  id,
  clave: id,
  nombre: id,
  naturaleza: 'deduccion',
  tipoFormula: 'monto_fijo',
  parametros: { monto: 0 },
  orden,
})

const base = (conceptoId: string, integraId: string): BaseDeclarada =>
  ({ conceptoId, integraId, signo: 1 })

describe('ordenarConceptos', () => {
  it('respeta el orden declarado cuando no hay dependencias', () => {
    const r = ordenarConceptos([c('b', 200), c('a', 100)], [])
    expect(r.map(x => x.id)).toEqual(['a', 'b'])
  })

  it('pone antes al concepto que integra la base de otro', () => {
    // El ISR necesita el IHSS calculado para restarlo de su base, aunque su orden diga lo contrario.
    const r = ordenarConceptos([c('isr', 100), c('ihss', 900)], [base('isr', 'ihss')])
    expect(r.map(x => x.id)).toEqual(['ihss', 'isr'])
  })

  it('resuelve una cadena de tres', () => {
    const r = ordenarConceptos(
      [c('c'), c('b'), c('a')],
      [base('c', 'b'), base('b', 'a')],
    )
    expect(r.map(x => x.id)).toEqual(['a', 'b', 'c'])
  })

  it('rechaza un ciclo en vez de colgarse', () => {
    expect(() => ordenarConceptos([c('a'), c('b')], [base('a', 'b'), base('b', 'a')]))
      .toThrow(ErrorDeCatalogo)
  })

  it('el error del ciclo nombra los conceptos involucrados', () => {
    expect(() => ordenarConceptos([c('a'), c('b')], [base('a', 'b'), base('b', 'a')]))
      .toThrow(/a|b/)
  })

  it('ignora una base que apunta a un concepto que no esta en la corrida', () => {
    const r = ordenarConceptos([c('a')], [base('a', 'fantasma')])
    expect(r.map(x => x.id)).toEqual(['a'])
  })
})
```

- [ ] **Step 2: Correr el test para verlo fallar**

Run: `npx vitest run lib/rrhh/planilla/motor/orden.test.ts`
Expected: FAIL con "Cannot find module './orden'".

- [ ] **Step 3: Escribir la implementación mínima**

Crear `lib/rrhh/planilla/motor/orden.ts`:

```typescript
import { ErrorDeCatalogo, type Concepto, type BaseDeclarada } from '../tipos'

/**
 * El orden en que se evalúan los conceptos.
 *
 * La columna `orden` del catálogo es la intención de quien lo configuró, pero no alcanza: si el ISR
 * declara al IHSS como parte de su base, el IHSS tiene que calcularse antes aunque su `orden` diga
 * lo contrario. Esto es un orden topológico que respeta `orden` como desempate.
 *
 * Un ciclo LANZA en vez de colgarse o de calcular con un cero de más: 'a' sobre la base de 'b' y
 * 'b' sobre la de 'a' es un catálogo mal configurado, y el momento de enterarse es antes de correr
 * la planilla, no cuando alguien nota que le pagaron mal.
 */
export function ordenarConceptos(
  conceptos: Concepto[],
  bases: BaseDeclarada[],
): Concepto[] {
  const porId = new Map(conceptos.map(c => [c.id, c]))

  // Una base que apunta afuera de la corrida se ignora: el concepto puede no aplicar a esta
  // empresa o estar fuera de vigencia, y eso no es un error del catálogo.
  const dependencias = new Map<string, string[]>()
  for (const c of conceptos) dependencias.set(c.id, [])
  for (const b of bases) {
    if (porId.has(b.conceptoId) && porId.has(b.integraId)) {
      dependencias.get(b.conceptoId)!.push(b.integraId)
    }
  }

  const pendientes = [...conceptos].sort((a, b) => a.orden - b.orden || a.clave.localeCompare(b.clave))
  const resueltos: Concepto[] = []
  const yaResuelto = new Set<string>()

  while (pendientes.length > 0) {
    const listo = pendientes.findIndex(c =>
      dependencias.get(c.id)!.every(dep => yaResuelto.has(dep)),
    )

    if (listo === -1) {
      const trabados = pendientes.map(c => c.clave).join(', ')
      throw new ErrorDeCatalogo(
        `Hay un ciclo en las bases del catálogo: ${trabados}. Un concepto no puede calcularse sobre sí mismo, ni directa ni indirectamente.`,
      )
    }

    const [c] = pendientes.splice(listo, 1)
    resueltos.push(c)
    yaResuelto.add(c.id)
  }

  return resueltos
}
```

- [ ] **Step 4: Correr el test para verlo pasar**

Run: `npx vitest run lib/rrhh/planilla/motor/orden.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/planilla/motor/orden.ts lib/rrhh/planilla/motor/orden.test.ts
git commit -m "feat(nomina): orden topologico de conceptos, con ciclos rechazados"
```

---

### Task 7: El motor, que compone todo

**Files:**
- Create: `lib/rrhh/planilla/motor/index.ts`
- Test: `lib/rrhh/planilla/motor/index.test.ts`

**Interfaces:**
- Consumes: `ordenarConceptos` de `./orden`; `montoFijo`, `porcentajeSobreBase`, `porcentajeSobreExcedente`, `tramosProgresivos`, `proporcionalPorDias`, `redondear` de `./formulas`; `parametrosDe`, `ErrorDeCatalogo` y los tipos de `../tipos`.
- Produces:
  - `interface EntradaMotor { conceptos: Concepto[]; bases: BaseDeclarada[]; tramosPorConcepto: Record<string, Tramo[]>; montosFijosPorConcepto: Record<string, number>; salarioBase: number; diasCausados: number; diasDelPeriodo: number; aniosDeAntiguedad: number }`
  - `interface LineaCalculada { conceptoId: string; clave: string; nombre: string; naturaleza: Naturaleza; base: number; monto: number }`
  - `interface ResultadoMotor { lineas: LineaCalculada[]; totalDevengado: number; totalDeducido: number; totalAportePatronal: number; neto: number }`
  - `const VERSION_MOTOR = 1`
  - `calcular(entrada: EntradaMotor): ResultadoMotor`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/rrhh/planilla/motor/index.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { calcular, VERSION_MOTOR, type EntradaMotor } from './index'
import type { Concepto, BaseDeclarada } from '../tipos'

const concepto = (
  id: string,
  naturaleza: Concepto['naturaleza'],
  tipoFormula: Concepto['tipoFormula'],
  parametros: unknown,
  orden: number,
): Concepto => ({ id, clave: id, nombre: id, naturaleza, tipoFormula, parametros, orden })

/**
 * Una quincena mínima con la forma real: sueldo devengado, IHSS con techo sobre el sueldo, e ISR
 * sobre el sueldo menos el IHSS. Los números son de prueba, no los del año.
 */
const entradaBase = (): EntradaMotor => ({
  conceptos: [
    concepto('sueldo', 'devengado', 'monto_fijo', { monto: 15000 }, 10),
    concepto('ihss', 'deduccion', 'porcentaje_sobre_base', { tasa: 0.025, techo: 11000 }, 20),
    concepto('isr', 'deduccion', 'tramos_progresivos', {}, 30),
  ],
  bases: [
    { conceptoId: 'ihss', integraId: 'sueldo', signo: 1 },
    { conceptoId: 'isr', integraId: 'sueldo', signo: 1 },
    { conceptoId: 'isr', integraId: 'ihss', signo: -1 },
  ] as BaseDeclarada[],
  tramosPorConcepto: {
    isr: [
      { desde: 0, hasta: 10000, tasa: 0, cuotaFija: 0 },
      { desde: 10000, hasta: null, tasa: 0.15, cuotaFija: 0 },
    ],
  },
  montosFijosPorConcepto: {},
  salarioBase: 15000,
  diasCausados: 15,
  diasDelPeriodo: 15,
  aniosDeAntiguedad: 3,
})

describe('calcular', () => {
  it('devuelve una linea por concepto', () => {
    expect(calcular(entradaBase()).lineas).toHaveLength(3)
  })

  it('aplica el techo del IHSS sobre el sueldo', () => {
    const r = calcular(entradaBase())
    expect(r.lineas.find(l => l.clave === 'ihss')?.monto).toBe(275)
  })

  it('la base del ISR resta el IHSS, porque su base lo declara con signo negativo', () => {
    const r = calcular(entradaBase())
    // 15000 - 275 = 14725; (14725 - 10000) * 0.15 = 708.75
    expect(r.lineas.find(l => l.clave === 'isr')?.base).toBe(14725)
    expect(r.lineas.find(l => l.clave === 'isr')?.monto).toBe(708.75)
  })

  it('el neto es el devengado menos lo deducido', () => {
    const r = calcular(entradaBase())
    expect(r.totalDevengado).toBe(15000)
    expect(r.totalDeducido).toBe(983.75)
    expect(r.neto).toBe(14016.25)
  })

  it('el aporte patronal no toca el neto', () => {
    const entrada = entradaBase()
    entrada.conceptos.push(
      concepto('infop', 'aporte_patronal', 'porcentaje_sobre_base', { tasa: 0.01 }, 40),
    )
    entrada.bases.push({ conceptoId: 'infop', integraId: 'sueldo', signo: 1 })

    const r = calcular(entrada)
    expect(r.totalAportePatronal).toBe(150)
    expect(r.neto).toBe(14016.25)
  })

  it('la suma de las lineas cuadra con los totales', () => {
    const r = calcular(entradaBase())
    const devengado = r.lineas.filter(l => l.naturaleza === 'devengado').reduce((s, l) => s + l.monto, 0)
    expect(devengado).toBe(r.totalDevengado)
  })

  it('es determinista: la misma entrada da el mismo resultado', () => {
    expect(calcular(entradaBase())).toEqual(calcular(entradaBase()))
  })

  it('lo capturado a mano gana sobre el monto del catalogo', () => {
    // El catálogo dice que el concepto existe; la novedad del período dice cuánto es esta vez.
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('bono', 'devengado', 'monto_fijo', { monto: 0 }, 15))
    entrada.montosFijosPorConcepto = { bono: 2500 }

    const r = calcular(entrada)
    expect(r.lineas.find(l => l.clave === 'bono')?.monto).toBe(2500)
    expect(r.totalDevengado).toBe(17500)
  })

  it('resuelve un concepto por antiguedad con su escala', () => {
    // La escala viaja en tramosPorConcepto: `desde` son los años y `cuotaFija` el valor del escalón.
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('vacaciones', 'devengado', 'tabla_por_antiguedad', {}, 50))
    entrada.tramosPorConcepto.vacaciones = [
      { desde: 1, hasta: null, tasa: 0, cuotaFija: 10 },
      { desde: 3, hasta: null, tasa: 0, cuotaFija: 15 },
    ]
    entrada.aniosDeAntiguedad = 3

    expect(calcular(entrada).lineas.find(l => l.clave === 'vacaciones')?.monto).toBe(15)
  })

  it('rechaza un concepto por antiguedad sin escala, nombrandolo', () => {
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('vacaciones', 'devengado', 'tabla_por_antiguedad', {}, 50))

    expect(() => calcular(entrada)).toThrow(/vacaciones/)
  })

  it('rechaza un concepto progresivo sin tramos en vez de no cobrarlo', () => {
    const entrada = entradaBase()
    entrada.tramosPorConcepto = {}
    expect(() => calcular(entrada)).toThrow(/sin tramos/)
  })
})

describe('VERSION_MOTOR', () => {
  it('es un entero que las planillas cerradas van a guardar', () => {
    expect(Number.isInteger(VERSION_MOTOR)).toBe(true)
  })
})
```

- [ ] **Step 2: Correr el test para verlo fallar**

Run: `npx vitest run lib/rrhh/planilla/motor/index.test.ts`
Expected: FAIL con "Cannot find module './index'".

- [ ] **Step 3: Escribir la implementación mínima**

Crear `lib/rrhh/planilla/motor/index.ts`:

```typescript
import {
  ErrorDeCatalogo,
  parametrosDe,
  type BaseDeclarada,
  type Concepto,
  type Naturaleza,
  type Tramo,
} from '../tipos'
import {
  montoFijo,
  porcentajeSobreBase,
  porcentajeSobreExcedente,
  proporcionalPorDias,
  redondear,
  tablaPorAntiguedad,
  tramosProgresivos,
} from './formulas'
import { ordenarConceptos } from './orden'

/**
 * El motor: dado un catálogo y los datos de un colaborador en un período, devuelve las líneas de su
 * planilla.
 *
 * PURO. No lee la base, no lee la fecha de hoy, no consulta nada: todo lo que necesita entra por la
 * firma. Es lo que permite probarlo contra la ley con números calculados a mano, y lo que hace que
 * el mismo período dé el mismo resultado dentro de dos años.
 *
 * Ver §6 del diseño: docs/superpowers/specs/2026-09-18-nomina-design.md
 */

/**
 * Se incrementa cuando cambia CÓMO calcula el motor, no cuando cambia un parámetro.
 *
 * Cada planilla cerrada la guarda en su snapshot: sin esto, un recálculo que difiere del original
 * no se puede explicar — no se sabría si cambió el dato o cambió el código.
 */
export const VERSION_MOTOR = 1

export interface EntradaMotor {
  conceptos: Concepto[]
  bases: BaseDeclarada[]
  /** Los tramos de cada concepto progresivo, por id de concepto. */
  tramosPorConcepto: Record<string, Tramo[]>
  /** Lo capturado a mano para este colaborador y período: bonos, comisiones, cuota de préstamo. */
  montosFijosPorConcepto: Record<string, number>
  salarioBase: number
  diasCausados: number
  diasDelPeriodo: number
  aniosDeAntiguedad: number
}

export interface LineaCalculada {
  conceptoId: string
  clave: string
  nombre: string
  naturaleza: Naturaleza
  base: number
  monto: number
}

export interface ResultadoMotor {
  lineas: LineaCalculada[]
  totalDevengado: number
  totalDeducido: number
  totalAportePatronal: number
  neto: number
}

export function calcular(entrada: EntradaMotor): ResultadoMotor {
  const orden = ordenarConceptos(entrada.conceptos, entrada.bases)

  // Lo ya calculado, para que los conceptos que vienen después puedan armar su base con esto.
  const montoPorConcepto = new Map<string, number>()
  const lineas: LineaCalculada[] = []

  for (const concepto of orden) {
    const base = baseDe(concepto, entrada.bases, montoPorConcepto, entrada.salarioBase)
    const monto = evaluar(concepto, base, entrada)

    montoPorConcepto.set(concepto.id, monto)
    lineas.push({
      conceptoId: concepto.id,
      clave: concepto.clave,
      nombre: concepto.nombre,
      naturaleza: concepto.naturaleza,
      base,
      monto,
    })
  }

  const sumar = (n: Naturaleza) =>
    redondear(lineas.filter(l => l.naturaleza === n).reduce((s, l) => s + l.monto, 0))

  const totalDevengado = sumar('devengado')
  const totalDeducido = sumar('deduccion')

  return {
    lineas,
    totalDevengado,
    totalDeducido,
    totalAportePatronal: sumar('aporte_patronal'),
    // El aporte patronal NO entra: es costo de la empresa, no algo que se le descuente a nadie.
    neto: redondear(totalDevengado - totalDeducido),
  }
}

/**
 * La base de un concepto: la suma de los conceptos que la integran, con su signo.
 *
 * Un concepto sin base declarada se calcula sobre el salario base. Es el caso del IHSS de un
 * catálogo mínimo, y evita tener que declarar una base para lo más común.
 */
function baseDe(
  concepto: Concepto,
  bases: BaseDeclarada[],
  calculados: Map<string, number>,
  salarioBase: number,
): number {
  const suyas = bases.filter(b => b.conceptoId === concepto.id)
  if (suyas.length === 0) return salarioBase

  const total = suyas.reduce((suma, b) => suma + b.signo * (calculados.get(b.integraId) ?? 0), 0)
  return redondear(total)
}

function evaluar(concepto: Concepto, base: number, entrada: EntradaMotor): number {
  const p = parametrosDe(concepto)

  switch (p.tipo) {
    case 'monto_fijo':
      // Lo capturado a mano para este colaborador gana sobre el monto del catálogo: el catálogo
      // define que el concepto existe, la novedad dice cuánto es esta vez.
      return montoFijo({ monto: entrada.montosFijosPorConcepto[concepto.id] ?? p.monto })

    case 'porcentaje_sobre_base':
      return porcentajeSobreBase(base, { tasa: p.tasa, techo: p.techo, piso: p.piso })

    case 'porcentaje_sobre_excedente':
      return porcentajeSobreExcedente(base, { tasa: p.tasa, umbral: p.umbral })

    case 'tramos_progresivos':
      return tramosProgresivos(base, entrada.tramosPorConcepto[concepto.id] ?? [])

    case 'proporcional_por_dias':
      return proporcionalPorDias(base, {
        diasCausados: entrada.diasCausados,
        diasDelPeriodo: p.diasDelPeriodo || entrada.diasDelPeriodo,
      })

    case 'tabla_por_antiguedad': {
      const escala = (entrada.tramosPorConcepto[concepto.id] ?? []).map(t => ({
        desdeAnios: t.desde,
        valor: t.cuotaFija,
      }))
      if (escala.length === 0) {
        throw new ErrorDeCatalogo(
          `El concepto '${concepto.clave}' es por antigüedad pero no tiene escala cargada`,
        )
      }
      return redondear(tablaPorAntiguedad(entrada.aniosDeAntiguedad, escala))
    }
  }
}
```

- [ ] **Step 4: Correr el test para verlo pasar**

Run: `npx vitest run lib/rrhh/planilla/motor/index.test.ts`
Expected: PASS, 12 tests.

- [ ] **Step 5: Correr todo y verificar que nada se rompió**

Run: `npx vitest run` y `npm run lint`
Expected: lint en 0 errores; en los tests solo los 4 fallos preexistentes de `lib/rrhh/edicion.test.ts` y `lib/rrhh/edicion-actions.test.ts`.

- [ ] **Step 6: Commit**

```bash
git add lib/rrhh/planilla/motor/index.ts lib/rrhh/planilla/motor/index.test.ts
git commit -m "feat(nomina): el motor que evalua el catalogo y arma las lineas"
```

---

### Task 8: Los casos de la ley, como suite aparte

**Files:**
- Create: `lib/rrhh/planilla/motor/casos-ley.test.ts`

**Interfaces:**
- Consumes: `calcular`, `EntradaMotor` de `./index`.
- Produces: nada de código. Es la suite que el contador puede leer para confirmar que el motor hace lo que la ley dice.

- [ ] **Step 1: Escribir los casos**

Crear `lib/rrhh/planilla/motor/casos-ley.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { calcular, type EntradaMotor } from './index'
import type { Concepto } from '../tipos'

/**
 * Los casos de borde del marco hondureño, calculados a mano.
 *
 * Esta suite está escrita para que la pueda leer alguien que sabe de nómina y no de TypeScript: un
 * caso por situación real, con el número esperado y de dónde sale. Las tasas son de PRUEBA — las
 * reales las carga el contador en el catálogo, y por eso el motor no las conoce.
 */

const c = (
  id: string,
  naturaleza: Concepto['naturaleza'],
  tipoFormula: Concepto['tipoFormula'],
  parametros: unknown,
  orden: number,
): Concepto => ({ id, clave: id, nombre: id, naturaleza, tipoFormula, parametros, orden })

const base = (salario: number): EntradaMotor => ({
  conceptos: [c('sueldo', 'devengado', 'monto_fijo', { monto: salario }, 10)],
  bases: [],
  tramosPorConcepto: {},
  montosFijosPorConcepto: {},
  salarioBase: salario,
  diasCausados: 15,
  diasDelPeriodo: 15,
  aniosDeAntiguedad: 1,
})

describe('el sueldo que llega al techo del IHSS', () => {
  it('cotiza sobre el techo y no sobre el sueldo', () => {
    const e = base(30000)
    e.conceptos.push(c('ihss', 'deduccion', 'porcentaje_sobre_base', { tasa: 0.025, techo: 11000 }, 20))
    e.bases.push({ conceptoId: 'ihss', integraId: 'sueldo', signo: 1 })

    // 11000 * 0.025 = 275, no 30000 * 0.025 = 750.
    expect(calcular(e).lineas.find(l => l.clave === 'ihss')?.monto).toBe(275)
  })
})

describe('el RAP, que aplica sobre el excedente del techo', () => {
  it('cobra solo sobre lo que pasa del techo', () => {
    const e = base(30000)
    e.conceptos.push(c('rap', 'deduccion', 'porcentaje_sobre_excedente', { tasa: 0.015, umbral: 11000 }, 30))
    e.bases.push({ conceptoId: 'rap', integraId: 'sueldo', signo: 1 })

    // (30000 - 11000) * 0.015 = 285
    expect(calcular(e).lineas.find(l => l.clave === 'rap')?.monto).toBe(285)
  })

  it('no cobra nada a quien no llega al techo', () => {
    const e = base(9000)
    e.conceptos.push(c('rap', 'deduccion', 'porcentaje_sobre_excedente', { tasa: 0.015, umbral: 11000 }, 30))
    e.bases.push({ conceptoId: 'rap', integraId: 'sueldo', signo: 1 })

    expect(calcular(e).lineas.find(l => l.clave === 'rap')?.monto).toBe(0)
  })
})

describe('quien entro a mitad del periodo de causacion del decimo', () => {
  it('cobra la parte proporcional', () => {
    const e = base(12000)
    e.conceptos.push(c('decimo', 'devengado', 'proporcional_por_dias', { diasDelPeriodo: 360 }, 40))
    e.diasCausados = 180

    // 12000 * 180/360 = 6000
    expect(calcular(e).lineas.find(l => l.clave === 'decimo')?.monto).toBe(6000)
  })
})

describe('el INFOP, que es solo patronal', () => {
  it('no le baja el neto al colaborador', () => {
    const e = base(15000)
    e.conceptos.push(c('infop', 'aporte_patronal', 'porcentaje_sobre_base', { tasa: 0.01 }, 50))
    e.bases.push({ conceptoId: 'infop', integraId: 'sueldo', signo: 1 })

    const r = calcular(e)
    expect(r.totalAportePatronal).toBe(150)
    expect(r.neto).toBe(15000)
  })
})

describe('un catalogo mal configurado', () => {
  it('rechaza la corrida cuando un concepto se calcula sobre si mismo', () => {
    const e = base(15000)
    e.conceptos.push(c('a', 'deduccion', 'porcentaje_sobre_base', { tasa: 0.1 }, 20))
    e.conceptos.push(c('b', 'deduccion', 'porcentaje_sobre_base', { tasa: 0.1 }, 30))
    e.bases.push({ conceptoId: 'a', integraId: 'b', signo: 1 })
    e.bases.push({ conceptoId: 'b', integraId: 'a', signo: 1 })

    expect(() => calcular(e)).toThrow(/ciclo/)
  })

  it('rechaza la corrida cuando a un concepto le faltan parametros', () => {
    const e = base(15000)
    e.conceptos.push(c('malo', 'deduccion', 'porcentaje_sobre_base', {}, 20))

    expect(() => calcular(e)).toThrow(/malo/)
  })
})
```

- [ ] **Step 2: Correr la suite**

Run: `npx vitest run lib/rrhh/planilla/motor/casos-ley.test.ts`
Expected: PASS, 8 tests. Si alguno falla, es el motor el que está mal, no el caso: estos números salen de la ley y se verificaron a mano.

- [ ] **Step 3: Commit**

```bash
git add lib/rrhh/planilla/motor/casos-ley.test.ts
git commit -m "test(nomina): los casos de borde del marco hondureno, calculados a mano"
```

---

### Task 9: El guardián de que el motor sigue siendo puro

**Files:**
- Create: `lib/rrhh/planilla/motor/pureza.test.ts`

**Interfaces:**
- Consumes: nada del código de producción; lee los archivos del motor.
- Produces: nada. Es una red que impide que el motor se llene de IO con el tiempo.

- [ ] **Step 1: Escribir el guardián**

Crear `lib/rrhh/planilla/motor/pureza.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

/**
 * El motor es puro, y esto lo mantiene así.
 *
 * Es fácil que dentro de seis meses alguien necesite "un dato más" y lo consulte desde acá. El día
 * que eso pase, el motor deja de poder probarse contra la ley sin base de datos, y los casos de
 * `casos-ley.test.ts` dejan de valer. Este test lo impide antes de que se vuelva costumbre.
 *
 * Comprueba COMPORTAMIENTO textual, igual que los guardianes de `lib/empresas/tablas.test.ts`: mira
 * lo que el archivo importa, no lo que hace.
 */

const DIR = 'lib/rrhh/planilla/motor'

const archivosDelMotor = () =>
  readdirSync(DIR).filter(
    f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !esCopiaDeConflicto(f),
  )

describe('el motor no hace IO', () => {
  it('ningun archivo del motor importa supabase', () => {
    for (const f of archivosDelMotor()) {
      const fuente = readFileSync(`${DIR}/${f}`, 'utf8')
      expect(fuente.includes('supabase'), `${DIR}/${f} importa supabase`).toBe(false)
    }
  })

  it('ningun archivo del motor lee la fecha de hoy', () => {
    for (const f of archivosDelMotor()) {
      const fuente = readFileSync(`${DIR}/${f}`, 'utf8')
      expect(fuente.includes('new Date()'), `${DIR}/${f} lee la fecha de hoy`).toBe(false)
      expect(fuente.includes('Date.now()'), `${DIR}/${f} lee la fecha de hoy`).toBe(false)
    }
  })

  it('hay al menos un archivo que revisar, para que el test no pase por vacio', () => {
    expect(archivosDelMotor().length).toBeGreaterThan(0)
  })
})
```

- [ ] **Step 2: Correr el guardián**

Run: `npx vitest run lib/rrhh/planilla/motor/pureza.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 3: Probar que el guardián de verdad atrapa algo**

Agregar temporalmente `import { getSupabase } from '@/lib/supabase/server'` al principio de `lib/rrhh/planilla/motor/formulas.ts` y correr:

Run: `npx vitest run lib/rrhh/planilla/motor/pureza.test.ts`
Expected: FAIL con "lib/rrhh/planilla/motor/formulas.ts importa supabase".

Quitar el import y volver a correr. Expected: PASS. **Un guardián que nunca se vio fallar no protege nada.**

- [ ] **Step 4: Verificación final de todo el plan**

Run: `npm run lint`
Expected: 0 errores.

Run: `npx vitest run`
Expected: solo los 4 fallos preexistentes de `lib/rrhh/edicion.test.ts` y `lib/rrhh/edicion-actions.test.ts`.

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: sin salida.

- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/planilla/motor/pureza.test.ts
git commit -m "test(nomina): el guardian de que el motor sigue sin hacer IO"
```

---

## Qué queda para el Plan 2

Este plan deja el motor completo y probado, pero **todavía no calcula ninguna planilla real**: nadie
lee el catálogo de la base ni guarda un resultado. Eso es el Plan 2, que necesita de este las firmas
de `calcular`, `EntradaMotor` y `ResultadoMotor`, y la constante `VERSION_MOTOR` para el snapshot.

El Plan 2 cubre: las tablas `rrhh_planillas`, `rrhh_planilla_lineas` y
`rrhh_planilla_linea_conceptos`; la lectura del catálogo con ámbito; `rrhh_novedades` y la grilla de
captura; `rrhh_prestamos` con su amortización; la máquina de estados con los dos cierres; y la
pantalla de comparación contra el Excel para la corrida en paralelo.

El Plan 3 —comprobante firmable, TXT de Davivienda, archivos de RAP, ISR, IHSS e INFOP, asiento para
QuickBooks e importación del reloj— espera los formatos de §13 del diseño.
