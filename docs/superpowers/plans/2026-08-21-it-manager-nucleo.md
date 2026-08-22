# IT Manager — Núcleo: datos, validación y trazabilidad — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cerrar los tres bugs del módulo, validar toda la entrada con zod, registrar quién hace cada cambio, y volver atómicas y sin N+1 las operaciones de onboarding/offboarding.

**Architecture:** Se extraen a `lib/it-manager/` cuatro módulos puros nuevos (`fechas`, `schemas`, `errores`, `notificaciones`) más `lib/formato.ts`, todos con tests. La integridad que hoy solo vive en el cliente (cupo de licencias) o en ningún lado (atomicidad del onboarding) baja a Postgres: dos funciones RPC y un trigger de cupo. Las Server Actions pasan a un patrón único: `guard → zod → escritura → log con actor → revalidate`.

**Tech Stack:** Next.js 16 App Router (Server Actions), Supabase/Postgres 17 con `service_role`, zod 4, vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-it-manager-mejoras-design.md` (Parte B, secciones B1-B4 y B6)

## Global Constraints

- Todo el texto de interfaz y los mensajes de error, **en español**.
- Supabase solo server-side con `service_role` (`lib/supabase/server.ts`). No reintroducir grants a `anon`/`authenticated` (migración `20260820000000_seguridad_revocar_anon.sql`).
- zod 4: `z.object`, `z.string().trim()`, `error:` (no `required_error:`), igual que `lib/reclamos/schemas.ts`.
- Tests con vitest, `environment: 'node'`, solo se recogen `lib/**/*.test.ts`. Ejecutar con `npx vitest run <ruta>`.
- `renewal_date` es texto `YYYY-MM` y la renovación es el **último día** de ese mes, calculado con fechas **locales** (Honduras es UTC−6 sin horario de verano).
- Migraciones idempotentes en `supabase/migrations/`, aplicadas **a mano** por el usuario en el SQL Editor: el proyecto de Supabase no está conectado al MCP de esta sesión.
- Las funciones nuevas de Postgres son `security invoker` (el default). Se revocan explícitamente de `public`, `anon` y `authenticated`.
- `activity_log.type` no tiene CHECK: se pueden añadir tipos nuevos sin migrar constraints.

---

### Task 1: `lib/it-manager/fechas.ts` — un solo cálculo de renovaciones

**Files:**
- Create: `lib/it-manager/fechas.ts`
- Test: `lib/it-manager/fechas.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `MES_ISO: RegExp`
  - `fechaRenovacion(renewalDate: string | null | undefined): Date | null`
  - `diasHastaRenovacion(renewalDate: string | null | undefined, hoy?: Date): number | null`
  - `type EstadoRenovacion = 'vencida' | 'urgente' | 'proxima' | 'lejana'`
  - `estadoRenovacion(dias: number): EstadoRenovacion`

- [ ] **Step 1: Write the failing test**

`lib/it-manager/fechas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { fechaRenovacion, diasHastaRenovacion, estadoRenovacion } from './fechas'

describe('fechaRenovacion', () => {
  it('devuelve el último día del mes, a medianoche local', () => {
    const f = fechaRenovacion('2026-08')!
    expect(f.getFullYear()).toBe(2026)
    expect(f.getMonth()).toBe(7)   // agosto
    expect(f.getDate()).toBe(31)
    expect(f.getHours()).toBe(0)
  })

  it('maneja febrero de año bisiesto', () => {
    expect(fechaRenovacion('2028-02')!.getDate()).toBe(29)
  })

  it('maneja febrero de año no bisiesto', () => {
    expect(fechaRenovacion('2027-02')!.getDate()).toBe(28)
  })

  it('devuelve null para vacío, null y undefined', () => {
    expect(fechaRenovacion('')).toBeNull()
    expect(fechaRenovacion(null)).toBeNull()
    expect(fechaRenovacion(undefined)).toBeNull()
  })

  it('devuelve null para formatos inválidos', () => {
    expect(fechaRenovacion('2026-13')).toBeNull()
    expect(fechaRenovacion('2026-00')).toBeNull()
    expect(fechaRenovacion('2026-08-15')).toBeNull()
    expect(fechaRenovacion('agosto')).toBeNull()
  })
})

describe('diasHastaRenovacion', () => {
  it('el primer día del mes faltan los días que quedan del mes', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 1))).toBe(30)
  })

  it('el último día del mes es 0, no negativo', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 31))).toBe(0)
  })

  it('una licencia del mes en curso NO está vencida a mitad de mes', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 15))).toBeGreaterThanOrEqual(0)
  })

  it('el mes siguiente ya está vencida', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 8, 1))).toBe(-1)
  })

  it('ignora la hora del día', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 15, 23, 59))).toBe(
      diasHastaRenovacion('2026-08', new Date(2026, 7, 15, 0, 1)),
    )
  })

  it('devuelve null si no hay fecha de renovación', () => {
    expect(diasHastaRenovacion('', new Date(2026, 7, 1))).toBeNull()
  })
})

describe('estadoRenovacion', () => {
  it('clasifica por umbrales', () => {
    expect(estadoRenovacion(-1)).toBe('vencida')
    expect(estadoRenovacion(0)).toBe('urgente')
    expect(estadoRenovacion(7)).toBe('urgente')
    expect(estadoRenovacion(8)).toBe('proxima')
    expect(estadoRenovacion(30)).toBe('proxima')
    expect(estadoRenovacion(31)).toBe('lejana')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/it-manager/fechas.test.ts`
Expected: FAIL — `Failed to resolve import "./fechas"`

- [ ] **Step 3: Write minimal implementation**

`lib/it-manager/fechas.ts`:

```ts
/**
 * `licenses.renewal_date` se guarda como texto 'YYYY-MM' porque el formulario
 * usa un input `type="month"`.
 */
export const MES_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * Fecha efectiva de la renovación: el ÚLTIMO día de ese mes, a medianoche
 * local. Una licencia que "renueva en agosto 2026" no está vencida hasta el 1
 * de septiembre.
 *
 * Antes esto se calculaba en tres sitios como `new Date(renewal_date + '-01')`,
 * lo que (a) la trataba como vencida desde el día 2 del mes y (b) parseaba en
 * UTC contra un `now` local, desfasando un día en Honduras (UTC−6).
 */
export function fechaRenovacion(renewalDate: string | null | undefined): Date | null {
  if (!renewalDate || !MES_ISO.test(renewalDate)) return null
  const [anio, mes] = renewalDate.split('-').map(Number)
  // El día 0 del mes siguiente es el último día de este mes, en hora local.
  return new Date(anio, mes, 0)
}

/**
 * Días desde hoy hasta la renovación. Negativo si ya venció, 0 el último día
 * del mes de renovación. Ambos extremos se normalizan a medianoche local, así
 * que la hora del día no altera el resultado.
 */
export function diasHastaRenovacion(
  renewalDate: string | null | undefined,
  hoy: Date = new Date(),
): number | null {
  const fecha = fechaRenovacion(renewalDate)
  if (!fecha) return null
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  return Math.round((fecha.getTime() - base.getTime()) / 86_400_000)
}

export type EstadoRenovacion = 'vencida' | 'urgente' | 'proxima' | 'lejana'

/** Clasificación compartida por el dashboard, Licencias y Renovaciones. */
export function estadoRenovacion(dias: number): EstadoRenovacion {
  if (dias < 0) return 'vencida'
  if (dias <= 7) return 'urgente'
  if (dias <= 30) return 'proxima'
  return 'lejana'
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/it-manager/fechas.test.ts`
Expected: PASS (14 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/fechas.ts lib/it-manager/fechas.test.ts
git commit -m "feat(it-manager): helper unico de fechas de renovacion"
```

---

### Task 2: Arreglar el `NaN` de SLA y cubrir `sla.ts` con tests

**Files:**
- Modify: `lib/it-manager/sla.ts:53-80` (`slaComplianceStats`)
- Test: `lib/it-manager/sla.test.ts`

**Interfaces:**
- Consumes: `Ticket` de `lib/it-manager/types.ts`.
- Produces: `slaComplianceStats` gana el campo `resueltosSinFecha: number`. El resto de la firma no cambia.

- [ ] **Step 1: Write the failing test**

`lib/it-manager/sla.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { getSlaInfo, slaComplianceStats, SLA_HOURS } from './sla'
import type { Ticket } from './types'

const HORA = 3_600_000

function ticket(p: Partial<Ticket>): Ticket {
  return {
    id: 'id', number: 1, title: 't', description: '', type: 'soporte',
    status: 'abierto', priority: 'media', employee_id: null, asset_id: null,
    license_id: null, assigned_to: '', created_by: '', notes: '',
    resolved_at: null, created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...p,
  }
}

describe('getSlaInfo', () => {
  it('un ticket crítico recién creado está en ok', () => {
    const info = getSlaInfo(ticket({ priority: 'critica' }))
    expect(info.status).toBe('ok')
    expect(info.remainingMs).toBeGreaterThan(0)
  })

  it('marca breached cuando pasó el plazo', () => {
    const creado = new Date(Date.now() - (SLA_HOURS.critica + 1) * HORA).toISOString()
    expect(getSlaInfo(ticket({ priority: 'critica', created_at: creado })).status).toBe('breached')
  })

  it('marca warning bajo el 25% del plazo restante', () => {
    // media = 24h; a 23h de creado queda 1h ≈ 4% del plazo
    const creado = new Date(Date.now() - 23 * HORA).toISOString()
    expect(getSlaInfo(ticket({ priority: 'media', created_at: creado })).status).toBe('warning')
  })

  it('un resuelto dentro del plazo es ok y resolvedOnTime', () => {
    const creado = new Date(Date.now() - 3 * HORA).toISOString()
    const resuelto = new Date(Date.now() - 2 * HORA).toISOString()
    const info = getSlaInfo(ticket({ status: 'resuelto', created_at: creado, resolved_at: resuelto }))
    expect(info.resolvedOnTime).toBe(true)
    expect(info.status).toBe('ok')
  })

  it('un resuelto fuera del plazo es breached', () => {
    const creado = new Date(Date.now() - 50 * HORA).toISOString()
    const resuelto = new Date(Date.now() - 1 * HORA).toISOString()
    const info = getSlaInfo(ticket({ status: 'resuelto', priority: 'media', created_at: creado, resolved_at: resuelto }))
    expect(info.resolvedOnTime).toBe(false)
    expect(info.status).toBe('breached')
  })
})

describe('slaComplianceStats', () => {
  it('no devuelve NaN cuando un resuelto no tiene resolved_at', () => {
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', resolved_at: null }),
    ])
    expect(stats.avgResolutionLabel).toBeNull()
    expect(stats.compliancePct).toBeNull()
    expect(stats.resueltosSinFecha).toBe(1)
  })

  it('calcula el promedio solo con los resueltos que tienen fecha', () => {
    const creado = new Date(Date.now() - 4 * HORA).toISOString()
    const resuelto = new Date(Date.now() - 2 * HORA).toISOString()
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', created_at: creado, resolved_at: resuelto }),
      ticket({ id: 'b', status: 'resuelto', resolved_at: null }),
    ])
    expect(stats.avgResolutionLabel).toBe('2.0h')
    expect(stats.resueltosSinFecha).toBe(1)
  })

  it('cuenta activos por estado de SLA', () => {
    const viejo = new Date(Date.now() - 100 * HORA).toISOString()
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'abierto' }),
      ticket({ id: 'b', status: 'abierto', priority: 'critica', created_at: viejo }),
      ticket({ id: 'c', status: 'cancelado' }),
    ])
    expect(stats.ok).toBe(1)
    expect(stats.breached).toBe(1)
  })

  it('con lista vacía devuelve ceros y nulls, sin NaN', () => {
    const stats = slaComplianceStats([])
    expect(stats.ok).toBe(0)
    expect(stats.compliancePct).toBeNull()
    expect(stats.avgResolutionLabel).toBeNull()
  })

  it('el cumplimiento es un porcentaje entero', () => {
    const creado = new Date(Date.now() - 2 * HORA).toISOString()
    const aTiempo = new Date(Date.now() - 1 * HORA).toISOString()
    const tarde = new Date(Date.now()).toISOString()
    const stats = slaComplianceStats([
      ticket({ id: 'a', status: 'resuelto', priority: 'critica', created_at: creado, resolved_at: aTiempo }),
      ticket({ id: 'b', status: 'resuelto', priority: 'critica', created_at: new Date(Date.now() - 10 * HORA).toISOString(), resolved_at: tarde }),
    ])
    expect(stats.compliancePct).toBe(50)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/it-manager/sla.test.ts`
Expected: FAIL — `resueltosSinFecha` no existe y el primer test da `NaNh` en `avgResolutionLabel`

- [ ] **Step 3: Write minimal implementation**

Reemplazar `slaComplianceStats` en `lib/it-manager/sla.ts` (líneas 53-80) por:

```ts
export function slaComplianceStats(tickets: Ticket[]) {
  const active = tickets.filter(t => t.status !== 'resuelto' && t.status !== 'cancelado')

  // Solo los resueltos CON fecha entran en las métricas de tiempo: un
  // 'resuelto' sin `resolved_at` (dato heredado o editado a mano en la BD)
  // producía NaN en el promedio.
  const resolved         = tickets.filter(t => t.status === 'resuelto')
  const resolvedConFecha = resolved.filter(t => !!t.resolved_at)
  const resueltosSinFecha = resolved.length - resolvedConFecha.length

  const breached = active.filter(t => getSlaInfo(t).status === 'breached').length
  const warning  = active.filter(t => getSlaInfo(t).status === 'warning').length
  const ok       = active.filter(t => getSlaInfo(t).status === 'ok').length

  const resolvedOnTime  = resolvedConFecha.filter(t => getSlaInfo(t).resolvedOnTime === true).length
  const resolvedOffTime = resolvedConFecha.filter(t => getSlaInfo(t).resolvedOnTime === false).length

  const compliancePct = resolvedConFecha.length > 0
    ? Math.round((resolvedOnTime / resolvedConFecha.length) * 100)
    : null

  const avgResolutionMs = resolvedConFecha.length > 0
    ? resolvedConFecha.reduce((sum, t) => {
        return sum + (new Date(t.resolved_at as string).getTime() - new Date(t.created_at).getTime())
      }, 0) / resolvedConFecha.length
    : null

  const avgResolutionLabel = avgResolutionMs !== null
    ? avgResolutionMs > 3_600_000
      ? `${(avgResolutionMs / 3_600_000).toFixed(1)}h`
      : `${Math.round(avgResolutionMs / 60_000)}m`
    : null

  return {
    breached, warning, ok,
    resolvedOnTime, resolvedOffTime,
    resueltosSinFecha,
    compliancePct, avgResolutionLabel,
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/it-manager/sla.test.ts`
Expected: PASS (10 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/sla.ts lib/it-manager/sla.test.ts
git commit -m "fix(it-manager): el promedio de resolucion ya no da NaN sin resolved_at"
```

---

### Task 3: `lib/formato.ts` — moneda y números en un solo lugar

**Files:**
- Create: `lib/formato.ts`
- Test: `lib/formato.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `moneda(n: number, opciones?: { decimales?: number }): string` → `"$1,234"` / `"$1,234.56"`
  - `numero(n: number): string` → `"1,234"`
  - `porcentaje(n: number): string` → `"85%"`

- [ ] **Step 1: Write the failing test**

`lib/formato.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { moneda, numero, porcentaje } from './formato'

describe('moneda', () => {
  it('sin decimales por defecto', () => {
    expect(moneda(1234)).toBe('$1,234')
  })

  it('con decimales cuando se piden', () => {
    expect(moneda(1234.567, { decimales: 2 })).toBe('$1,234.57')
  })

  it('agrupa miles y millones', () => {
    expect(moneda(1234567)).toBe('$1,234,567')
  })

  it('cero y negativos', () => {
    expect(moneda(0)).toBe('$0')
    expect(moneda(-50)).toBe('-$50')
  })

  it('valores no finitos caen a $0', () => {
    expect(moneda(NaN)).toBe('$0')
    expect(moneda(Infinity)).toBe('$0')
  })
})

describe('numero', () => {
  it('agrupa miles sin símbolo', () => {
    expect(numero(1234567)).toBe('1,234,567')
  })

  it('valores no finitos caen a 0', () => {
    expect(numero(NaN)).toBe('0')
  })
})

describe('porcentaje', () => {
  it('redondea a entero y añade el signo', () => {
    expect(porcentaje(85.4)).toBe('85%')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/formato.test.ts`
Expected: FAIL — `Failed to resolve import "./formato"`

- [ ] **Step 3: Write minimal implementation**

`lib/formato.ts`:

```ts
// Formateo de montos y números para toda la interfaz. Antes cada vista lo
// hacía a mano con `toFixed` + una regex de miles, y el símbolo `$` estaba
// repartido en más de quince sitios.
//
// La moneda es USD: es lo que el portal muestra hoy. Guardar la moneda por
// licencia es una mejora aparte (ver spec, "Fuera de alcance").

const CONFIG_BASE = { style: 'currency', currency: 'USD' } as const

export function moneda(n: number, opciones: { decimales?: number } = {}): string {
  const valor = Number.isFinite(n) ? n : 0
  const decimales = opciones.decimales ?? 0
  return new Intl.NumberFormat('en-US', {
    ...CONFIG_BASE,
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(valor)
}

export function numero(n: number): string {
  const valor = Number.isFinite(n) ? n : 0
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(valor)
}

export function porcentaje(n: number): string {
  const valor = Number.isFinite(n) ? n : 0
  return `${Math.round(valor)}%`
}
```

Nota: se usa el locale `en-US` a propósito. Los montos del portal se escriben
con coma de miles y punto decimal (`$1,234.56`), que es lo que ya muestran
todas las vistas; `es-HN` invertiría los separadores y cambiaría el símbolo.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/formato.test.ts`
Expected: PASS (9 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/formato.ts lib/formato.test.ts
git commit -m "feat: helper unico de formato de moneda y numeros"
```

---

### Task 4: `lib/it-manager/errores.ts` — mensajes de BD en español

**Files:**
- Create: `lib/it-manager/errores.ts`
- Test: `lib/it-manager/errores.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - `type ErrorBD = { code?: string; message?: string } | null | undefined`
  - `mensajeDeError(error: ErrorBD, opciones?: { porDefecto?: string; porCodigo?: Record<string, string> }): string`
  - `falla(error: ErrorBD, opciones?: …): { error: string }` — registra en el log del servidor y devuelve la forma que ya esperan las Server Actions.

- [ ] **Step 1: Write the failing test**

`lib/it-manager/errores.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { mensajeDeError } from './errores'

describe('mensajeDeError', () => {
  it('propaga tal cual los raise de nuestros triggers (P0001)', () => {
    expect(mensajeDeError({ code: 'P0001', message: 'La licencia Zoom ya no tiene cupo disponible.' }))
      .toBe('La licencia Zoom ya no tiene cupo disponible.')
  })

  it('traduce la violación de unicidad', () => {
    expect(mensajeDeError({ code: '23505', message: 'duplicate key value violates unique constraint' }))
      .toBe('Ese registro ya existe.')
  })

  it('traduce la violación de llave foránea', () => {
    expect(mensajeDeError({ code: '23503' })).toBe('El registro al que apunta ya no existe.')
  })

  it('permite sobreescribir el mensaje de un código concreto', () => {
    expect(mensajeDeError(
      { code: '23505' },
      { porCodigo: { '23505': 'Esa licencia ya está asignada a esa persona.' } },
    )).toBe('Esa licencia ya está asignada a esa persona.')
  })

  it('usa el mensaje por defecto para códigos desconocidos', () => {
    expect(mensajeDeError({ code: 'XX999', message: 'boom' }))
      .toBe('No se pudo completar la operación. Intenta de nuevo.')
  })

  it('acepta un mensaje por defecto propio', () => {
    expect(mensajeDeError({ code: 'XX999' }, { porDefecto: 'No se pudo guardar el equipo.' }))
      .toBe('No se pudo guardar el equipo.')
  })

  it('nunca filtra el texto crudo de Postgres', () => {
    const msg = mensajeDeError({ code: '23505', message: 'duplicate key value violates unique constraint "license_assignments_license_id_employee_id_key"' })
    expect(msg).not.toContain('constraint')
    expect(msg).not.toContain('duplicate')
  })

  it('tolera null y undefined', () => {
    expect(mensajeDeError(null)).toBe('No se pudo completar la operación. Intenta de nuevo.')
    expect(mensajeDeError(undefined)).toBe('No se pudo completar la operación. Intenta de nuevo.')
  })

  it('P0001 sin mensaje cae al genérico', () => {
    expect(mensajeDeError({ code: 'P0001' })).toBe('No se pudo completar la operación. Intenta de nuevo.')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/it-manager/errores.test.ts`
Expected: FAIL — `Failed to resolve import "./errores"`

- [ ] **Step 3: Write minimal implementation**

`lib/it-manager/errores.ts`:

```ts
export type ErrorBD = { code?: string; message?: string } | null | undefined

const POR_DEFECTO = 'No se pudo completar la operación. Intenta de nuevo.'

const MENSAJES: Record<string, string> = {
  '23505': 'Ese registro ya existe.',
  '23503': 'El registro al que apunta ya no existe.',
  '23514': 'Los datos no cumplen una regla de la base de datos.',
  '23502': 'Falta un dato obligatorio.',
  '22P02': 'Uno de los datos enviados tiene un formato inválido.',
}

interface Opciones {
  porDefecto?: string
  porCodigo?: Record<string, string>
}

/**
 * Traduce un error de Supabase/Postgres a un mensaje para el usuario.
 *
 * `P0001` es el código de un `raise exception` de nuestras propias funciones y
 * triggers: ese texto ya está escrito en español y pensado para el usuario, así
 * que se propaga tal cual. Cualquier otro código se mapea a un mensaje neutro:
 * el texto crudo de Postgres no debe llegar a la interfaz.
 */
export function mensajeDeError(error: ErrorBD, opciones: Opciones = {}): string {
  const porDefecto = opciones.porDefecto ?? POR_DEFECTO
  if (!error) return porDefecto

  if (error.code === 'P0001' && error.message) return error.message

  if (error.code) {
    const propio = opciones.porCodigo?.[error.code]
    if (propio) return propio
    const conocido = MENSAJES[error.code]
    if (conocido) return conocido
  }

  return porDefecto
}

/**
 * Forma estándar de devolver un fallo desde una Server Action: deja el error
 * crudo en el log del servidor (para poder diagnosticar) y devuelve al cliente
 * solo el mensaje en español.
 */
export function falla(error: ErrorBD, opciones: Opciones = {}): { error: string } {
  if (error) {
    console.error('[it-manager] error de base de datos', {
      code: error.code,
      message: error.message,
    })
  }
  return { error: mensajeDeError(error, opciones) }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/it-manager/errores.test.ts`
Expected: PASS (9 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/errores.ts lib/it-manager/errores.test.ts
git commit -m "feat(it-manager): traduce los errores de Postgres a mensajes en espanol"
```

---

### Task 5: `lib/it-manager/schemas.ts` — validación con zod

**Files:**
- Create: `lib/it-manager/schemas.ts`
- Test: `lib/it-manager/schemas.test.ts`

**Interfaces:**
- Consumes: `MES_ISO` de `./fechas`.
- Produces (todos exportados de `lib/it-manager/schemas.ts`):
  - `empleadoCrearSchema`, `empleadoEditarSchema`
  - `equipoCrearSchema`, `equipoEditarSchema`
  - `licenciaCrearSchema`, `licenciaEditarSchema`
  - `ticketCrearSchema`, `ticketEditarSchema`, `ticketPublicoSchema`
  - `comentarioSchema`
  - `idSchema`, `idsSchema`
  - `primerError(resultado: { success: boolean; error?: { issues: { message: string }[] } }): string`

- [ ] **Step 1: Write the failing test**

`lib/it-manager/schemas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  empleadoCrearSchema, empleadoEditarSchema,
  equipoCrearSchema, licenciaCrearSchema,
  ticketCrearSchema, ticketPublicoSchema, comentarioSchema,
  idSchema, primerError,
} from './schemas'

const empleadoOk = {
  first_name: 'Ana', last_name: 'López', email: 'ana@mpl.hn',
  sede: 'TGU', dept: 'Finanzas', status: 'active',
  start_date: '2026-01-15', end_date: null, id_usuario: 'alopez', notes: '',
}

describe('empleadoCrearSchema', () => {
  it('acepta un empleado válido', () => {
    expect(empleadoCrearSchema.safeParse(empleadoOk).success).toBe(true)
  })

  it('recorta espacios', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, first_name: '  Ana  ' })
    expect(r.success && r.data.first_name).toBe('Ana')
  })

  it('exige nombre y apellido', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, first_name: '' }).success).toBe(false)
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, last_name: '   ' }).success).toBe(false)
  })

  it('exige un correo válido', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, email: 'no-es-correo' }).success).toBe(false)
  })

  it('rechaza sedes fuera del catálogo', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, sede: 'XYZ' }).success).toBe(false)
  })

  it('descarta campos que el cliente no debe poder escribir', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, id: 'inyectado', created_at: '1999-01-01' })
    expect(r.success).toBe(true)
    expect(r.success && 'id' in r.data).toBe(false)
    expect(r.success && 'created_at' in r.data).toBe(false)
  })

  it('acepta fechas vacías como null', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, start_date: '' })
    expect(r.success && r.data.start_date).toBeNull()
  })

  it('rechaza fechas con formato inválido', () => {
    expect(empleadoCrearSchema.safeParse({ ...empleadoOk, start_date: '15/01/2026' }).success).toBe(false)
  })
})

describe('empleadoEditarSchema', () => {
  it('acepta un cambio parcial', () => {
    const r = empleadoEditarSchema.safeParse({ dept: 'TI' })
    expect(r.success && r.data).toEqual({ dept: 'TI' })
  })

  it('rechaza un objeto vacío', () => {
    expect(empleadoEditarSchema.safeParse({}).success).toBe(false)
  })

  it('sigue validando los campos que sí vienen', () => {
    expect(empleadoEditarSchema.safeParse({ email: 'malo' }).success).toBe(false)
  })
})

describe('equipoCrearSchema', () => {
  const equipoOk = {
    type: 'laptop', brand: 'Dell', model: 'Latitude', serie: 'SN1',
    purchase_date: '2026-02-01', purchase_price: 950, status: 'available',
    assigned_to_id: null, assigned_date: null, anydesk: '', it_tag: '', notes: '',
  }

  it('acepta un equipo válido', () => {
    expect(equipoCrearSchema.safeParse(equipoOk).success).toBe(true)
  })

  it('exige marca', () => {
    expect(equipoCrearSchema.safeParse({ ...equipoOk, brand: '' }).success).toBe(false)
  })

  it('rechaza precios negativos', () => {
    expect(equipoCrearSchema.safeParse({ ...equipoOk, purchase_price: -1 }).success).toBe(false)
  })

  it('rechaza tipos y estados fuera del catálogo', () => {
    expect(equipoCrearSchema.safeParse({ ...equipoOk, type: 'tostadora' }).success).toBe(false)
    expect(equipoCrearSchema.safeParse({ ...equipoOk, status: 'perdido' }).success).toBe(false)
  })
})

describe('licenciaCrearSchema', () => {
  const licOk = {
    name: 'Zoom', provider: 'Zoom', plan: 'Pro', company: 'MPL Asesores',
    cost_per_unit: 15, billing_cycle: 'monthly', total_units: 10,
    renewal_date: '2026-12', payment_method: 'Tarjeta', notes: '',
  }

  it('acepta una licencia válida', () => {
    expect(licenciaCrearSchema.safeParse(licOk).success).toBe(true)
  })

  it('exige nombre', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, name: '' }).success).toBe(false)
  })

  it('exige al menos una unidad', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, total_units: 0 }).success).toBe(false)
  })

  it('rechaza unidades no enteras', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, total_units: 2.5 }).success).toBe(false)
  })

  it('acepta renewal_date vacío pero rechaza formatos que no sean AAAA-MM', () => {
    expect(licenciaCrearSchema.safeParse({ ...licOk, renewal_date: '' }).success).toBe(true)
    expect(licenciaCrearSchema.safeParse({ ...licOk, renewal_date: '2026-12-01' }).success).toBe(false)
    expect(licenciaCrearSchema.safeParse({ ...licOk, renewal_date: '2026-13' }).success).toBe(false)
  })
})

describe('ticketCrearSchema', () => {
  const tOk = { title: 'No enciende', description: 'detalle', type: 'soporte', priority: 'alta' }

  it('acepta un ticket válido', () => {
    expect(ticketCrearSchema.safeParse(tOk).success).toBe(true)
  })

  it('exige título', () => {
    expect(ticketCrearSchema.safeParse({ ...tOk, title: '   ' }).success).toBe(false)
  })

  it('limita el largo del título', () => {
    expect(ticketCrearSchema.safeParse({ ...tOk, title: 'x'.repeat(201) }).success).toBe(false)
  })

  it('convierte cadenas vacías de relaciones en null', () => {
    const r = ticketCrearSchema.safeParse({ ...tOk, employee_id: '', asset_id: '', license_id: '' })
    expect(r.success && r.data.employee_id).toBeNull()
  })

  it('rechaza un employee_id que no sea uuid', () => {
    expect(ticketCrearSchema.safeParse({ ...tOk, employee_id: '123' }).success).toBe(false)
  })

  it('no permite que el cliente fije el estado', () => {
    const r = ticketCrearSchema.safeParse({ ...tOk, status: 'resuelto' })
    expect(r.success && 'status' in r.data).toBe(false)
  })

  it('no permite que el cliente fije created_by ni created_by_email', () => {
    const r = ticketCrearSchema.safeParse({ ...tOk, created_by: 'Otro', created_by_email: 'otro@mpl.hn' })
    expect(r.success && 'created_by' in r.data).toBe(false)
    expect(r.success && 'created_by_email' in r.data).toBe(false)
  })
})

describe('ticketPublicoSchema', () => {
  it('exige sede del catálogo', () => {
    const base = { title: 'Internet caído', description: '', type: 'soporte', sede: 'TGU' }
    expect(ticketPublicoSchema.safeParse(base).success).toBe(true)
    expect(ticketPublicoSchema.safeParse({ ...base, sede: 'XX' }).success).toBe(false)
  })

  it('no acepta prioridad del cliente: la decide el servidor', () => {
    const r = ticketPublicoSchema.safeParse({ title: 't', description: '', type: 'soporte', sede: 'TGU', priority: 'critica' })
    expect(r.success && 'priority' in r.data).toBe(false)
  })
})

describe('comentarioSchema', () => {
  it('exige mensaje no vacío', () => {
    expect(comentarioSchema.safeParse({ ticket_id: '3f4d2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f', message: '' }).success).toBe(false)
  })

  it('acepta un comentario válido', () => {
    expect(comentarioSchema.safeParse({ ticket_id: '3f4d2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f', message: 'Ya se revisó' }).success).toBe(true)
  })
})

describe('idSchema', () => {
  it('exige uuid', () => {
    expect(idSchema.safeParse('3f4d2b7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f').success).toBe(true)
    expect(idSchema.safeParse('123').success).toBe(false)
  })
})

describe('primerError', () => {
  it('devuelve el primer mensaje de validación', () => {
    const r = empleadoCrearSchema.safeParse({ ...empleadoOk, first_name: '' })
    expect(primerError(r)).toBe('El nombre es requerido')
  })

  it('devuelve un genérico si no hay issues', () => {
    expect(primerError({ success: true })).toBe('Los datos enviados no son válidos')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/it-manager/schemas.test.ts`
Expected: FAIL — `Failed to resolve import "./schemas"`

- [ ] **Step 3: Write minimal implementation**

`lib/it-manager/schemas.ts`:

```ts
import { z } from 'zod'
import { MES_ISO } from './fechas'

// Validación de todo lo que entra por Server Action al portal de IT Manager.
//
// Una Server Action es un endpoint público: antes estas funciones recibían un
// `Partial<Employee>` y lo pasaban tal cual a Supabase, así que se podía
// escribir cualquier columna (incluidas `id`, `created_at`) y sin límites de
// largo. Estos esquemas son listas blancas: zod descarta lo que no declaren.

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

const SEDES = ['TGU', 'SPS', 'OS', 'CHL', ''] as const
const SEDES_REALES = ['TGU', 'SPS', 'OS', 'CHL'] as const

export const idSchema  = z.string().uuid('El identificador no es válido')
export const idsSchema = z.array(idSchema).max(200, 'Demasiados elementos seleccionados')

/** Fecha opcional 'AAAA-MM-DD'; la cadena vacía se guarda como null. */
const fechaOpcional = z
  .union([z.literal(''), z.null(), z.string().regex(FECHA_ISO, 'La fecha debe tener el formato AAAA-MM-DD')])
  .transform(v => (v === '' ? null : v))

/** UUID opcional de una relación; la cadena vacía se guarda como null. */
const relacionOpcional = z
  .union([z.literal(''), z.null(), idSchema])
  .transform(v => (v === '' ? null : v))

const texto = (max: number) => z.string().trim().max(max, `El texto no puede pasar de ${max} caracteres`)

// ─── Empleados ──────────────────────────────────────────────
export const empleadoCrearSchema = z.object({
  first_name: z.string().trim().min(1, 'El nombre es requerido').max(80, 'El nombre es demasiado largo'),
  last_name:  z.string().trim().min(1, 'El apellido es requerido').max(80, 'El apellido es demasiado largo'),
  email:      z.string().trim().toLowerCase().email('El correo no es válido'),
  sede:       z.enum(SEDES, { error: 'La sede no es válida' }).default(''),
  dept:       texto(80).default(''),
  status:     z.enum(['active', 'inactive'], { error: 'El estado no es válido' }).default('active'),
  start_date: fechaOpcional.default(null),
  end_date:   fechaOpcional.default(null),
  id_usuario: texto(80).default(''),
  notes:      texto(2000).default(''),
})

export const empleadoEditarSchema = empleadoCrearSchema
  .partial()
  .refine(d => Object.keys(d).length > 0, 'No hay cambios que guardar')

// ─── Equipos ────────────────────────────────────────────────
export const equipoCrearSchema = z.object({
  type:   z.enum(['laptop', 'desktop', 'monitor', 'phone', 'accessory', 'other'], { error: 'El tipo de equipo no es válido' }),
  brand:  z.string().trim().min(1, 'La marca es requerida').max(80, 'La marca es demasiado larga'),
  model:  texto(80).default(''),
  serie:  texto(80).default(''),
  purchase_date:  fechaOpcional.default(null),
  purchase_price: z.number({ error: 'El precio debe ser un número' }).min(0, 'El precio no puede ser negativo').default(0),
  status: z.enum(['available', 'assigned', 'maintenance', 'retired'], { error: 'El estado no es válido' }).default('available'),
  assigned_to_id: relacionOpcional.default(null),
  assigned_date:  fechaOpcional.default(null),
  anydesk: texto(80).default(''),
  it_tag:  texto(80).default(''),
  notes:   texto(2000).default(''),
})

export const equipoEditarSchema = equipoCrearSchema
  .partial()
  .refine(d => Object.keys(d).length > 0, 'No hay cambios que guardar')

// ─── Licencias ──────────────────────────────────────────────
export const licenciaCrearSchema = z.object({
  name:     z.string().trim().min(1, 'El nombre de la licencia es requerido').max(120, 'El nombre es demasiado largo'),
  provider: texto(80).default(''),
  plan:     texto(80).default(''),
  company:  texto(80).default('MPL Asesores'),
  cost_per_unit: z.number({ error: 'El costo debe ser un número' }).min(0, 'El costo no puede ser negativo').default(0),
  billing_cycle: z.enum(['monthly', 'annual'], { error: 'El ciclo de facturación no es válido' }).default('annual'),
  total_units:   z.number({ error: 'Las unidades deben ser un número' }).int('Las unidades deben ser un número entero').min(1, 'Debe haber al menos una unidad').default(1),
  renewal_date:  z.union([z.literal(''), z.string().regex(MES_ISO, 'La fecha de renovación debe tener el formato AAAA-MM')]).default(''),
  payment_method: texto(80).default(''),
  notes:          texto(2000).default(''),
})

export const licenciaEditarSchema = licenciaCrearSchema
  .partial()
  .refine(d => Object.keys(d).length > 0, 'No hay cambios que guardar')

// ─── Tickets ────────────────────────────────────────────────
// `status`, `created_by` y `created_by_email` NO están: el estado lo fija el
// servidor y la identidad se deriva de la sesión, no del cliente.
export const ticketCrearSchema = z.object({
  title:       z.string().trim().min(1, 'El título es requerido').max(200, 'El título es demasiado largo'),
  description: texto(5000).default(''),
  type:        z.enum(['soporte', 'acceso', 'equipo', 'incidente'], { error: 'El tipo de solicitud no es válido' }),
  priority:    z.enum(['baja', 'media', 'alta', 'critica'], { error: 'La prioridad no es válida' }).default('media'),
  employee_id: relacionOpcional.default(null),
  asset_id:    relacionOpcional.default(null),
  license_id:  relacionOpcional.default(null),
  assigned_to: texto(120).default(''),
  notes:       texto(5000).default(''),
})

export const ticketEditarSchema = ticketCrearSchema
  .extend({
    status: z.enum(['abierto', 'en_progreso', 'pendiente', 'resuelto', 'cancelado', 'escalado'], { error: 'El estado no es válido' }),
  })
  .partial()
  .refine(d => Object.keys(d).length > 0, 'No hay cambios que guardar')

/** Alta desde /portales/soporte: la prioridad la decide el servidor por tipo. */
export const ticketPublicoSchema = z.object({
  title:       z.string().trim().min(1, 'Escribe un título para tu solicitud').max(200, 'El título es demasiado largo'),
  description: texto(5000).default(''),
  type:        z.enum(['soporte', 'acceso', 'equipo', 'incidente'], { error: 'Selecciona el tipo de solicitud' }),
  sede:        z.enum(SEDES_REALES, { error: 'Selecciona tu sede' }),
})

export const comentarioSchema = z.object({
  ticket_id: idSchema,
  message:   z.string().trim().min(1, 'El comentario no puede estar vacío').max(5000, 'El comentario es demasiado largo'),
})

// ─── Utilidad ───────────────────────────────────────────────
/** Primer mensaje de validación de un `safeParse`, listo para la interfaz. */
export function primerError(
  resultado: { success: boolean; error?: { issues: { message: string }[] } },
): string {
  return resultado.error?.issues[0]?.message ?? 'Los datos enviados no son válidos'
}

export type EmpleadoCrear  = z.infer<typeof empleadoCrearSchema>
export type EmpleadoEditar = z.infer<typeof empleadoEditarSchema>
export type EquipoCrear    = z.infer<typeof equipoCrearSchema>
export type EquipoEditar   = z.infer<typeof equipoEditarSchema>
export type LicenciaCrear  = z.infer<typeof licenciaCrearSchema>
export type LicenciaEditar = z.infer<typeof licenciaEditarSchema>
export type TicketCrear    = z.infer<typeof ticketCrearSchema>
export type TicketEditar   = z.infer<typeof ticketEditarSchema>
export type TicketPublico  = z.infer<typeof ticketPublicoSchema>
export type Comentario     = z.infer<typeof comentarioSchema>
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/it-manager/schemas.test.ts`
Expected: PASS. Si zod 4 rechaza alguna combinación de `.default()` sobre
`.transform()`, ajustar el esquema (no el test) hasta que pase.

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/schemas.ts lib/it-manager/schemas.test.ts
git commit -m "feat(it-manager): esquemas zod para toda la entrada de las actions"
```

---

### Task 6: Migración — actor, índices, vista de conteos, cupo y RPC atómicas

**Files:**
- Create: `supabase/migrations/20260821010000_it_manager_nucleo.sql`

**Interfaces:**
- Consumes: `employees`, `assets`, `licenses`, `license_assignments`, `activity_log`, `tickets`.
- Produces:
  - `activity_log.actor_email text not null default ''`
  - `tickets.created_by_email text not null default ''`
  - vista `license_assignment_counts (license_id uuid, assigned_count int)`
  - trigger `license_assignments_cupo`
  - `it_onboarding_confirmar(p_employee_id uuid, p_asset_ids uuid[], p_license_ids uuid[], p_actor text) returns void`
  - `it_offboarding_confirmar(p_employee_id uuid, p_asset_ids uuid[], p_license_ids uuid[], p_actor text) returns void`
  - índices `idx_activity_created_at`, `idx_assets_assigned_to`, `idx_license_assignments_emp`, `idx_tickets_created_by_email`

- [ ] **Step 1: Escribir la migración**

`supabase/migrations/20260821010000_it_manager_nucleo.sql`:

```sql
-- IT Manager — núcleo (auditoría 2026-08-21).
--
-- 1) Trazabilidad: quién hizo cada movimiento (activity_log.actor_email) y
--    quién reportó cada ticket (tickets.created_by_email).
-- 2) Índices que faltaban para los ORDER BY / filtros más usados.
-- 3) Vista de conteos, para no traer license_assignments completa solo para
--    contar.
-- 4) Cupo de licencias: hasta ahora solo lo comprobaba el navegador.
-- 5) Onboarding y offboarding atómicos: antes eran 3-4 escrituras sueltas más
--    un SELECT por equipo y por licencia dentro de un bucle en Node.
--
-- Idempotente: se puede correr más de una vez.

begin;

-- ── 1. Trazabilidad ───────────────────────────────────────────
alter table activity_log add column if not exists actor_email text not null default '';
alter table tickets      add column if not exists created_by_email text not null default '';

comment on column activity_log.actor_email is
  'Correo del usuario del portal que originó el movimiento. Vacío = registro anterior a la auditoría 2026-08-21.';
comment on column tickets.created_by_email is
  'Correo (de la sesión) de quien reportó el ticket. Permite la vista "mis tickets".';

-- ── 2. Índices ────────────────────────────────────────────────
-- Todas las consultas de historial ordenan por created_at desc.
create index if not exists idx_activity_created_at      on activity_log(created_at desc);
create index if not exists idx_assets_assigned_to       on assets(assigned_to_id) where assigned_to_id is not null;
create index if not exists idx_license_assignments_emp  on license_assignments(employee_id);
create index if not exists idx_tickets_created_by_email on tickets(created_by_email) where created_by_email <> '';

-- ── 3. Conteo de asignaciones por licencia ────────────────────
create or replace view license_assignment_counts as
  select license_id, count(*)::int as assigned_count
  from license_assignments
  group by license_id;

revoke all on license_assignment_counts from public, anon, authenticated;
grant select on license_assignment_counts to service_role;

-- ── 4. Cupo de licencias ──────────────────────────────────────
create or replace function it_verificar_cupo_licencia()
returns trigger
language plpgsql
as $$
declare
  v_cupo   integer;
  v_nombre text;
  v_usados integer;
begin
  -- FOR UPDATE serializa las asignaciones de la MISMA licencia: sin el lock,
  -- dos inserciones simultáneas podrían pasar las dos la comprobación.
  select total_units, name into v_cupo, v_nombre
  from licenses where id = new.license_id
  for update;

  if v_cupo is null then
    raise exception 'La licencia indicada no existe.';
  end if;

  select count(*) into v_usados from license_assignments where license_id = new.license_id;

  if v_usados >= v_cupo then
    raise exception 'La licencia % no tiene cupo disponible (% de % asignadas). Aumenta las unidades o libera una.',
      v_nombre, v_usados, v_cupo;
  end if;

  return new;
end;
$$;

drop trigger if exists license_assignments_cupo on license_assignments;
create trigger license_assignments_cupo
  before insert on license_assignments
  for each row execute function it_verificar_cupo_licencia();

-- ── 5. Onboarding atómico ─────────────────────────────────────
create or replace function it_onboarding_confirmar(
  p_employee_id uuid,
  p_asset_ids   uuid[],
  p_license_ids uuid[],
  p_actor       text
)
returns void
language plpgsql
as $$
declare
  v_nombre   text;
  v_hoy      date := current_date;
  v_equipos  integer := coalesce(array_length(p_asset_ids, 1), 0);
  v_licencias integer := coalesce(array_length(p_license_ids, 1), 0);
  r          record;
begin
  select first_name || ' ' || last_name into v_nombre
  from employees where id = p_employee_id;

  if v_nombre is null then
    raise exception 'El empleado indicado no existe.';
  end if;

  if v_equipos > 0 then
    update assets
       set status = 'assigned',
           assigned_to_id = p_employee_id,
           assigned_date = v_hoy
     where id = any(p_asset_ids);

    for r in select id, brand, model from assets where id = any(p_asset_ids) loop
      insert into activity_log (type, description, employee_id, asset_id, actor_email)
      values ('asset_assign', r.brand || ' ' || r.model || ' asignado a ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;
  end if;

  if v_licencias > 0 then
    -- El trigger de cupo se dispara por fila; si una licencia está llena,
    -- toda la función revierte.
    insert into license_assignments (license_id, employee_id, assigned_date)
    select unnest(p_license_ids), p_employee_id, v_hoy;

    for r in select id, name from licenses where id = any(p_license_ids) loop
      insert into activity_log (type, description, employee_id, license_id, actor_email)
      values ('license_assign', 'Licencia ' || r.name || ' asignada a ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;
  end if;

  insert into activity_log (type, description, employee_id, actor_email)
  values ('onboarding',
          'Onboarding: ' || v_nombre || ' — ' || v_equipos || ' equipo(s), ' || v_licencias || ' licencia(s)',
          p_employee_id, p_actor);
end;
$$;

-- ── 6. Offboarding atómico ────────────────────────────────────
create or replace function it_offboarding_confirmar(
  p_employee_id uuid,
  p_asset_ids   uuid[],
  p_license_ids uuid[],
  p_actor       text
)
returns void
language plpgsql
as $$
declare
  v_nombre    text;
  v_equipos   integer := coalesce(array_length(p_asset_ids, 1), 0);
  v_licencias integer := coalesce(array_length(p_license_ids, 1), 0);
  r           record;
begin
  select first_name || ' ' || last_name into v_nombre
  from employees where id = p_employee_id;

  if v_nombre is null then
    raise exception 'El empleado indicado no existe.';
  end if;

  if v_equipos > 0 then
    update assets
       set status = 'available',
           assigned_to_id = null,
           assigned_date = null
     where id = any(p_asset_ids);

    for r in select id, brand, model from assets where id = any(p_asset_ids) loop
      insert into activity_log (type, description, employee_id, asset_id, actor_email)
      values ('asset_return', r.brand || ' ' || r.model || ' devuelto por ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;
  end if;

  if v_licencias > 0 then
    for r in select id, name from licenses where id = any(p_license_ids) loop
      insert into activity_log (type, description, employee_id, license_id, actor_email)
      values ('license_revoke', 'Licencia ' || r.name || ' revocada de ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;

    delete from license_assignments
     where employee_id = p_employee_id
       and license_id = any(p_license_ids);
  end if;

  update employees
     set status = 'inactive',
         end_date = current_date
   where id = p_employee_id;

  insert into activity_log (type, description, employee_id, actor_email)
  values ('offboarding',
          'Offboarding: ' || v_nombre || ' — ' || v_equipos || ' equipo(s) recuperado(s), ' || v_licencias || ' licencia(s) revocada(s)',
          p_employee_id, p_actor);
end;
$$;

-- ── 7. Permisos de las funciones nuevas ───────────────────────
-- Son `security invoker` (el default), así que un anon no podría tocar las
-- tablas ni llamándolas; se revoca igual para no dejar superficie de más.
revoke all on function it_verificar_cupo_licencia()                        from public, anon, authenticated;
revoke all on function it_onboarding_confirmar(uuid, uuid[], uuid[], text)  from public, anon, authenticated;
revoke all on function it_offboarding_confirmar(uuid, uuid[], uuid[], text) from public, anon, authenticated;
grant execute on function it_onboarding_confirmar(uuid, uuid[], uuid[], text)  to service_role;
grant execute on function it_offboarding_confirmar(uuid, uuid[], uuid[], text) to service_role;

commit;
```

- [ ] **Step 2: Revisar la migración**

No hay Postgres local ni conexión MCP a este proyecto, así que la verificación
es por lectura:

Run: `grep -c '\$\$' supabase/migrations/20260821010000_it_manager_nucleo.sql`
Expected: `6` (tres funciones × dos delimitadores)

Revisar a ojo: `begin;`/`commit;`, cada `create or replace function` cerrada,
y que los tipos de la firma en los `revoke`/`grant` coincidan exactamente con
los de la definición (si no, Postgres da "function does not exist").

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260821010000_it_manager_nucleo.sql
git commit -m "feat(it-manager): migracion de actor, indices, cupo y RPC atomicas"
```

- [ ] **Step 4: Aplicarla en Supabase (acción del usuario)**

El usuario la pega en Supabase → SQL Editor → New query. Verificación:

```sql
select column_name from information_schema.columns
 where table_name = 'activity_log' and column_name = 'actor_email';

select proname from pg_proc
 where proname in ('it_onboarding_confirmar','it_offboarding_confirmar','it_verificar_cupo_licencia');

select * from license_assignment_counts limit 5;
```

---

### Task 7: `queries.ts` — vista de conteos, helper de fechas y cliente único

**Files:**
- Modify: `lib/supabase/server.ts` (singleton)
- Modify: `lib/it-manager/queries.ts:21-32` (`getLicenses`) y `:89-135` (`getDashboardStats`)
- Modify: `lib/it-manager/types.ts:120-130` (`DashboardStats`)

**Interfaces:**
- Consumes: `diasHastaRenovacion` de `./fechas`; vista `license_assignment_counts`.
- Produces: `getSupabase()` devuelve siempre la misma instancia. `DashboardStats.upcomingRenewals` pasa a `(License & { assigned_count: number; daysUntil: number })[]`.

- [ ] **Step 1: Cliente de Supabase como singleton**

Reemplazar `lib/supabase/server.ts` por:

```ts
import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Una sola instancia por proceso: antes se creaba un cliente nuevo en cada
// llamada, y hay cuatro o cinco por página.
let cliente: SupabaseClient | null = null

export function getSupabase(): SupabaseClient {
  if (!cliente) {
    cliente = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false } },
    )
  }
  return cliente
}
```

- [ ] **Step 2: `getLicenses` usa la vista**

Reemplazar `getLicenses` en `lib/it-manager/queries.ts` por:

```ts
export async function getLicenses() {
  const sb = getSupabase()
  const [{ data: licenses }, { data: counts }] = await Promise.all([
    sb.from('licenses').select('*').order('name'),
    sb.from('license_assignment_counts').select('license_id, assigned_count'),
  ])

  const countMap = new Map<string, number>((counts ?? []).map(c => [c.license_id, c.assigned_count]))
  return (licenses ?? []).map(l => ({ ...l, assigned_count: countMap.get(l.id) ?? 0 }))
}
```

- [ ] **Step 3: `getDashboardStats` usa la vista y el helper de fechas**

Reemplazar `getDashboardStats` en `lib/it-manager/queries.ts` por:

```ts
export async function getDashboardStats(): Promise<DashboardStats> {
  const sb = getSupabase()

  const [empRes, astRes, licRes, countRes, actRes] = await Promise.all([
    sb.from('employees').select('status'),
    sb.from('assets').select('status'),
    sb.from('licenses').select('*'),
    sb.from('license_assignment_counts').select('license_id, assigned_count'),
    sb.from('activity_log')
      .select('*, employee:employees(id,first_name,last_name)')
      .order('created_at', { ascending: false })
      .limit(10),
  ])

  const employees = empRes.data ?? []
  const assets    = astRes.data ?? []
  const licenses  = (licRes.data ?? []) as License[]
  const activity  = actRes.data ?? []

  const countMap = new Map<string, number>((countRes.data ?? []).map(c => [c.license_id, c.assigned_count]))

  // La renovación es el último día del mes indicado (ver lib/it-manager/fechas).
  // Con el cálculo anterior, una licencia que renovaba este mes desaparecía de
  // aquí el día 2 y la página de Renovaciones la daba por vencida.
  const upcomingRenewals = licenses
    .map(l => ({ ...l, assigned_count: countMap.get(l.id) ?? 0, daysUntil: diasHastaRenovacion(l.renewal_date) }))
    .filter((l): l is typeof l & { daysUntil: number } => l.daysUntil !== null)
    .filter(l => l.daysUntil >= 0 && l.daysUntil <= 90)
    .sort((a, b) => a.daysUntil - b.daysUntil)

  const annualLicenseCost = licenses.reduce((s, l) => s + licAnnualCost(l) * l.total_units, 0)

  return {
    activeEmployees:   employees.filter(e => e.status === 'active').length,
    inactiveEmployees: employees.filter(e => e.status === 'inactive').length,
    availableAssets:   assets.filter(a => a.status === 'available').length,
    assignedAssets:    assets.filter(a => a.status === 'assigned').length,
    totalLicenses:     licenses.length,
    monthlyLicenses:   licenses.filter(l => l.billing_cycle === 'monthly').length,
    annualLicenseCost,
    upcomingRenewals,
    recentActivity: activity,
  }
}
```

Y añadir el import al inicio del archivo:

```ts
import { diasHastaRenovacion } from './fechas'
```

- [ ] **Step 4: Ajustar el tipo de `DashboardStats`**

En `lib/it-manager/types.ts`, cambiar la línea de `upcomingRenewals` por:

```ts
  upcomingRenewals: (License & { assigned_count: number; daysUntil: number })[]
```

Y añadir `actor_email: string` a `ActivityLog`, más los tipos de actividad
nuevos en `ActivityType`:

```ts
export type ActivityType =
  | 'onboarding'
  | 'offboarding'
  | 'asset_assign'
  | 'asset_return'
  | 'license_assign'
  | 'license_revoke'
  | 'employee_create'
  | 'employee_update'
  | 'employee_delete'
  | 'asset_create'
  | 'asset_update'
  | 'asset_delete'
  | 'license_create'
  | 'license_update'
  | 'license_delete'
  | 'ticket_create'
  | 'ticket_update'
  | 'ticket_delete'
  | 'ticket_comment'
```

Y en `Ticket`, añadir `created_by_email: string`.

- [ ] **Step 5: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: puede fallar en `components/it-manager/activity-feed.tsx` por el
`META` que no cubre los tipos nuevos — se arregla en el plan de UI. Si aparece,
dejar `META` como `Partial<Record<ActivityType, …>>` y mantener el fallback que
ya existe en la línea 66.

- [ ] **Step 6: Commit**

```bash
git add lib/supabase/server.ts lib/it-manager/queries.ts lib/it-manager/types.ts
git commit -m "perf(it-manager): conteos por vista, cliente unico y fechas centralizadas"
```

---

### Task 8: `actions.ts` — zod, actor, log completo y RPC

**Files:**
- Modify: `lib/it-manager/actions.ts` (archivo completo)

**Interfaces:**
- Consumes: `requireITManagerPerms` (`./guard`), esquemas de `./schemas`, `falla`/`mensajeDeError` de `./errores`, RPC `it_onboarding_confirmar`/`it_offboarding_confirmar`.
- Produces: mismas firmas públicas que hoy (`createEmployee`, `updateEmployee`, `deleteEmployee`, `createAsset`, `updateAsset`, `deleteAsset`, `assignAsset`, `createLicense`, `updateLicense`, `deleteLicense`, `assignLicense`, `revokeLicense`, `confirmOnboarding`, `confirmOffboarding`), todas devolviendo `{ error: string }` o `{ success: true }` / `{ data }`.

- [ ] **Step 1: Reescribir el archivo**

Contenido completo de `lib/it-manager/actions.ts`:

```ts
'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import { falla } from './errores'
import {
  empleadoCrearSchema, empleadoEditarSchema,
  equipoCrearSchema, equipoEditarSchema,
  licenciaCrearSchema, licenciaEditarSchema,
  idSchema, idsSchema, primerError,
} from './schemas'
import type { ActivityType } from './types'

const PATH = '/portales/it-manager'
const revalidate = async () => {
  revalidatePath(PATH, 'layout')
  await notifyITManagerChange()
}

const NO_AUTORIZADO = { error: 'No tienes permiso para esta acción' }

// ─── Activity Log ───────────────────────────────────────────
/**
 * Registra un movimiento. `actor` es el correo de la sesión: sin él el
 * historial no dice quién hizo el cambio, que era el hueco más grande de la
 * auditoría 2026-08-21.
 */
async function logActivity(
  actor: string,
  type: ActivityType,
  description: string,
  ids: { employeeId?: string | null; assetId?: string | null; licenseId?: string | null } = {},
) {
  const sb = getSupabase()
  const { error } = await sb.from('activity_log').insert({
    type,
    description,
    employee_id: ids.employeeId ?? null,
    asset_id:    ids.assetId    ?? null,
    license_id:  ids.licenseId  ?? null,
    actor_email: actor,
  })
  // El log es best-effort: no debe tumbar la mutación que ya se hizo, pero
  // tampoco desaparecer en silencio.
  if (error) console.error('[it-manager] no se pudo registrar la actividad', error.message)
}

// ─── Empleados ──────────────────────────────────────────────
export async function createEmployee(input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canCreate) return NO_AUTORIZADO

  const parsed = empleadoCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: emp, error } = await sb.from('employees').insert(parsed.data).select().single()
  if (error) return falla(error, { porCodigo: { '23505': 'Ya existe un usuario con ese correo.' } })

  await logActivity(email, 'onboarding', `Nuevo usuario: ${parsed.data.first_name} ${parsed.data.last_name}`, { employeeId: emp.id })
  await revalidate()
  return { data: emp }
}

export async function updateEmployee(id: string, input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = empleadoEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('employees').select('first_name,last_name').eq('id', id).single()
  const { error } = await sb.from('employees').update(parsed.data).eq('id', id)
  if (error) return falla(error, { porCodigo: { '23505': 'Ya existe un usuario con ese correo.' } })

  const nombre = antes ? `${antes.first_name} ${antes.last_name}` : 'usuario'
  const campos = Object.keys(parsed.data).join(', ')
  await logActivity(email, 'employee_update', `Usuario actualizado: ${nombre} (${campos})`, { employeeId: id })
  await revalidate()
  return { success: true }
}

export async function deleteEmployee(id: string) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('employees').select('first_name,last_name,email').eq('id', id).single()
  const { error } = await sb.from('employees').delete().eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar el usuario.' })

  // Sin employeeId: la fila ya no existe y la FK es ON DELETE SET NULL.
  const nombre = antes ? `${antes.first_name} ${antes.last_name} (${antes.email})` : id
  await logActivity(email, 'employee_delete', `Usuario eliminado: ${nombre}`)
  await revalidate()
  return { success: true }
}

// ─── Equipos ────────────────────────────────────────────────
export async function createAsset(input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canCreate) return NO_AUTORIZADO

  const parsed = equipoCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: asset, error } = await sb.from('assets').insert(parsed.data).select('id').single()
  if (error) return falla(error, { porDefecto: 'No se pudo crear el equipo.' })

  await logActivity(email, 'asset_create', `Equipo agregado al inventario: ${parsed.data.brand} ${parsed.data.model}`, { assetId: asset.id })
  await revalidate()
  return { success: true }
}

export async function updateAsset(id: string, input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = equipoEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('assets').select('brand,model').eq('id', id).single()
  const { error } = await sb.from('assets').update(parsed.data).eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo guardar el equipo.' })

  const etiqueta = antes ? `${antes.brand} ${antes.model}` : 'Equipo'
  await logActivity(email, 'asset_update', `Equipo actualizado: ${etiqueta} (${Object.keys(parsed.data).join(', ')})`, { assetId: id })
  await revalidate()
  return { success: true }
}

export async function deleteAsset(id: string) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('assets').select('brand,model,serie').eq('id', id).single()
  const { error } = await sb.from('assets').delete().eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar el equipo.' })

  const etiqueta = antes ? `${antes.brand} ${antes.model}${antes.serie ? ` · ${antes.serie}` : ''}` : id
  await logActivity(email, 'asset_delete', `Equipo eliminado: ${etiqueta}`)
  await revalidate()
  return { success: true }
}

export async function assignAsset(assetId: string, employeeId: string | null) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const assetOk = idSchema.safeParse(assetId)
  if (!assetOk.success) return { error: primerError(assetOk) }
  if (employeeId !== null) {
    const empOk = idSchema.safeParse(employeeId)
    if (!empOk.success) return { error: primerError(empOk) }
  }

  const sb = getSupabase()
  const { data: asset } = await sb.from('assets').select('brand,model,assigned_to_id').eq('id', assetId).single()
  if (!asset) return { error: 'El equipo indicado no existe.' }

  const update = employeeId
    ? { status: 'assigned', assigned_to_id: employeeId, assigned_date: new Date().toISOString().slice(0, 10) }
    : { status: 'available', assigned_to_id: null, assigned_date: null }

  const { error } = await sb.from('assets').update(update).eq('id', assetId)
  if (error) return falla(error, { porDefecto: 'No se pudo asignar el equipo.' })

  const label = `${asset.brand} ${asset.model}`

  if (employeeId) {
    const { data: emp } = await sb.from('employees').select('first_name,last_name').eq('id', employeeId).single()
    const quien = emp ? `${emp.first_name} ${emp.last_name}` : 'un usuario'
    await logActivity(email, 'asset_assign', `${label} asignado a ${quien}`, { employeeId, assetId })
  } else if (asset.assigned_to_id) {
    const { data: prev } = await sb.from('employees').select('first_name,last_name').eq('id', asset.assigned_to_id).single()
    const desc = prev
      ? `${label} devuelto por ${prev.first_name} ${prev.last_name}`
      : `${label} liberado al inventario`
    await logActivity(email, 'asset_return', desc, { employeeId: asset.assigned_to_id, assetId })
  }

  await revalidate()
  return { success: true }
}

// ─── Licencias ──────────────────────────────────────────────
export async function createLicense(input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canCreate) return NO_AUTORIZADO

  const parsed = licenciaCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: lic, error } = await sb.from('licenses').insert(parsed.data).select('id').single()
  if (error) return falla(error, { porDefecto: 'No se pudo crear la licencia.' })

  await logActivity(email, 'license_create', `Licencia creada: ${parsed.data.name} (${parsed.data.total_units} unidad(es))`, { licenseId: lic.id })
  await revalidate()
  return { success: true }
}

export async function updateLicense(id: string, input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = licenciaEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('licenses').select('name').eq('id', id).single()
  const { error } = await sb.from('licenses').update(parsed.data).eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo guardar la licencia.' })

  await logActivity(email, 'license_update', `Licencia actualizada: ${antes?.name ?? id} (${Object.keys(parsed.data).join(', ')})`, { licenseId: id })
  await revalidate()
  return { success: true }
}

export async function deleteLicense(id: string) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('licenses').select('name').eq('id', id).single()
  const { error } = await sb.from('licenses').delete().eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar la licencia.' })

  await logActivity(email, 'license_delete', `Licencia eliminada: ${antes?.name ?? id}`)
  await revalidate()
  return { success: true }
}

// ─── Asignaciones de licencias ──────────────────────────────
export async function assignLicense(licenseId: string, employeeId: string) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const licOk = idSchema.safeParse(licenseId)
  if (!licOk.success) return { error: primerError(licOk) }
  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }

  const sb = getSupabase()

  // El cupo lo garantiza el trigger `license_assignments_cupo`; esto es para
  // dar un mensaje mejor sin esperar el error de Postgres.
  const [{ data: lic }, { count: usados }] = await Promise.all([
    sb.from('licenses').select('name,total_units').eq('id', licenseId).single(),
    sb.from('license_assignments').select('*', { count: 'exact', head: true }).eq('license_id', licenseId),
  ])
  if (!lic) return { error: 'La licencia indicada no existe.' }
  if ((usados ?? 0) >= lic.total_units) {
    return { error: `La licencia ${lic.name} no tiene cupo disponible (${usados} de ${lic.total_units} asignadas). Aumenta las unidades o libera una.` }
  }

  const { error } = await sb.from('license_assignments').insert({
    license_id: licenseId,
    employee_id: employeeId,
    assigned_date: new Date().toISOString().slice(0, 10),
  })
  if (error) {
    return falla(error, { porCodigo: { '23505': `${lic.name} ya está asignada a esa persona.` } })
  }

  const { data: emp } = await sb.from('employees').select('first_name,last_name').eq('id', employeeId).single()
  const quien = emp ? `${emp.first_name} ${emp.last_name}` : 'un usuario'
  await logActivity(email, 'license_assign', `Licencia ${lic.name} asignada a ${quien}`, { employeeId, licenseId })

  await revalidate()
  return { success: true }
}

export async function revokeLicense(licenseId: string, employeeId: string) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const licOk = idSchema.safeParse(licenseId)
  if (!licOk.success) return { error: primerError(licOk) }
  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }

  const sb = getSupabase()
  const [{ data: emp }, { data: lic }] = await Promise.all([
    sb.from('employees').select('first_name,last_name').eq('id', employeeId).single(),
    sb.from('licenses').select('name').eq('id', licenseId).single(),
  ])

  const { error } = await sb
    .from('license_assignments')
    .delete()
    .eq('license_id', licenseId)
    .eq('employee_id', employeeId)
  if (error) return falla(error, { porDefecto: 'No se pudo revocar la licencia.' })

  const quien = emp ? `${emp.first_name} ${emp.last_name}` : 'un usuario'
  await logActivity(email, 'license_revoke', `Licencia ${lic?.name ?? ''} revocada de ${quien}`.replace('  ', ' '), { employeeId, licenseId })

  await revalidate()
  return { success: true }
}

// ─── Onboarding / Offboarding ───────────────────────────────
// Las dos operaciones son atómicas en Postgres (`it_onboarding_confirmar` /
// `it_offboarding_confirmar`). Antes eran 3-4 escrituras sueltas más un SELECT
// por equipo y por licencia dentro de un bucle: un fallo a mitad dejaba
// equipos asignados a alguien que ya salió.
export async function confirmOnboarding(employeeId: string, assetIds: string[], licenseIds: string[]) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }
  const assetsOk = idsSchema.safeParse(assetIds)
  if (!assetsOk.success) return { error: primerError(assetsOk) }
  const licsOk = idsSchema.safeParse(licenseIds)
  if (!licsOk.success) return { error: primerError(licsOk) }

  const { error } = await getSupabase().rpc('it_onboarding_confirmar', {
    p_employee_id: employeeId,
    p_asset_ids:   assetsOk.data,
    p_license_ids: licsOk.data,
    p_actor:       email,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo completar el onboarding.' })

  await revalidate()
  return { success: true }
}

export async function confirmOffboarding(employeeId: string, assetIds: string[], licenseIds: string[]) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }
  const assetsOk = idsSchema.safeParse(assetIds)
  if (!assetsOk.success) return { error: primerError(assetsOk) }
  const licsOk = idsSchema.safeParse(licenseIds)
  if (!licsOk.success) return { error: primerError(licsOk) }

  const { error } = await getSupabase().rpc('it_offboarding_confirmar', {
    p_employee_id: employeeId,
    p_asset_ids:   assetsOk.data,
    p_license_ids: licsOk.data,
    p_actor:       email,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo completar el offboarding.' })

  await revalidate()
  return { success: true }
}
```

- [ ] **Step 2: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: errores esperados en los componentes que llaman a estas actions con
tipos concretos (`createEmployee(data: Omit<Employee, …>)` pasa a `unknown`,
que acepta cualquier cosa, así que no debería romper). Si `tsc` se queja de
rutas de `app/`, correr primero `rm -rf .next && npm run build`.

- [ ] **Step 3: Commit**

```bash
git add lib/it-manager/actions.ts
git commit -m "feat(it-manager): actions con zod, actor en el log y onboarding atomico"
```

---

### Task 9: `notificaciones.ts` — aviso opcional a n8n

**Files:**
- Create: `lib/it-manager/notificaciones.ts`
- Test: `lib/it-manager/notificaciones.test.ts`

**Interfaces:**
- Consumes: `IT_MANAGER_WEBHOOK_URL`, `IT_MANAGER_WEBHOOK_TOKEN` del entorno.
- Produces:
  - `type EventoTicket = { evento: 'ticket_creado' | 'ticket_escalado'; numero: number; titulo: string; prioridad: string; tipo: string; sede: string; reportado_por: string; url: string }`
  - `debeNotificar(prioridad: string, evento: EventoTicket['evento']): boolean`
  - `notificarTicket(evento: EventoTicket): Promise<void>` — best-effort, no lanza.

- [ ] **Step 1: Write the failing test**

`lib/it-manager/notificaciones.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { debeNotificar } from './notificaciones'

describe('debeNotificar', () => {
  it('notifica la creación de tickets críticos y altos', () => {
    expect(debeNotificar('critica', 'ticket_creado')).toBe(true)
    expect(debeNotificar('alta', 'ticket_creado')).toBe(true)
  })

  it('no notifica la creación de tickets medios ni bajos', () => {
    expect(debeNotificar('media', 'ticket_creado')).toBe(false)
    expect(debeNotificar('baja', 'ticket_creado')).toBe(false)
  })

  it('notifica cualquier escalado, sin importar la prioridad', () => {
    expect(debeNotificar('baja', 'ticket_escalado')).toBe(true)
    expect(debeNotificar('media', 'ticket_escalado')).toBe(true)
  })

  it('tolera una prioridad desconocida sin notificar', () => {
    expect(debeNotificar('inventada', 'ticket_creado')).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/it-manager/notificaciones.test.ts`
Expected: FAIL — `Failed to resolve import "./notificaciones"`

- [ ] **Step 3: Write minimal implementation**

`lib/it-manager/notificaciones.ts`:

```ts
import 'server-only'

// Aviso saliente para tickets que no pueden esperar a que alguien mire el
// portal. Sigue el patrón de los webhooks de reclamos: POST con Header Auth y
// best-effort (un fallo aquí nunca debe tumbar la mutación).
//
// Es OPT-IN: si `IT_MANAGER_WEBHOOK_URL` no está configurada, no hace nada. El
// workflow de n8n que lo consuma se construye aparte.

export interface EventoTicket {
  evento: 'ticket_creado' | 'ticket_escalado'
  numero: number
  titulo: string
  prioridad: string
  tipo: string
  sede: string
  reportado_por: string
  url: string
}

const PRIORIDADES_URGENTES = new Set(['critica', 'alta'])

/** Un escalado siempre avisa; una creación, solo si es crítica o alta. */
export function debeNotificar(prioridad: string, evento: EventoTicket['evento']): boolean {
  if (evento === 'ticket_escalado') return true
  return PRIORIDADES_URGENTES.has(prioridad)
}

export async function notificarTicket(evento: EventoTicket): Promise<void> {
  const url = process.env.IT_MANAGER_WEBHOOK_URL
  if (!url) return

  const token = process.env.IT_MANAGER_WEBHOOK_TOKEN
  try {
    await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify(evento),
      cache: 'no-store',
    })
  } catch (e) {
    console.error('[it-manager] no se pudo notificar el ticket', e)
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/it-manager/notificaciones.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Documentar las variables**

Añadir al final de `.env.local.example`:

```
# Aviso opcional de tickets urgentes a n8n. Si se deja vacío, no se notifica.
IT_MANAGER_WEBHOOK_URL=
IT_MANAGER_WEBHOOK_TOKEN=
```

- [ ] **Step 6: Commit**

```bash
git add lib/it-manager/notificaciones.ts lib/it-manager/notificaciones.test.ts .env.local.example
git commit -m "feat(it-manager): aviso opcional a n8n para tickets urgentes"
```

---

### Task 10: `ticket-actions.ts` — identidad de la sesión, zod, log y aviso

**Files:**
- Modify: `lib/it-manager/ticket-actions.ts` (archivo completo)

**Interfaces:**
- Consumes: `auth` de `@/auth`, `requireITManagerPerms`, esquemas de `./schemas`, `falla` de `./errores`, `debeNotificar`/`notificarTicket` de `./notificaciones`.
- Produces:
  - `createTicket(input: unknown)`
  - `updateTicket(id: string, input: unknown)`
  - `deleteTicket(id: string)`
  - `addComment(input: unknown)` — **cambia de firma**: ya no recibe `author`, lo toma de la sesión. Firma nueva: `addComment({ ticket_id, message })`.
  - `createTicketPublic(input: unknown)` — ya no recibe `created_by`; lo deriva de la sesión. Devuelve `{ number }` o `{ error }`.

- [ ] **Step 1: Reescribir el archivo**

Contenido completo de `lib/it-manager/ticket-actions.ts`:

```ts
'use server'
import { revalidatePath } from 'next/cache'
import { auth } from '@/auth'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import { falla } from './errores'
import { ticketCrearSchema, ticketEditarSchema, ticketPublicoSchema, comentarioSchema, idSchema, primerError } from './schemas'
import { debeNotificar, notificarTicket } from './notificaciones'
import type { TicketPriority, TicketType } from './types'

const revalidate = async () => {
  revalidatePath('/portales/it-manager', 'layout')
  await notifyITManagerChange()
}

const NO_AUTORIZADO = { error: 'No tienes permiso para esta acción' }

/**
 * Identidad de quien actúa, tomada de la sesión. Antes el autor de un
 * comentario y el `created_by` de un ticket se escribían a mano en un input:
 * fricción innecesaria y falsificable, con el usuario ya autenticado.
 */
async function identidad(): Promise<{ nombre: string; email: string } | null> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return null
  return { nombre: session?.user?.name?.trim() || email, email }
}

async function logTicket(
  actor: string,
  type: 'ticket_create' | 'ticket_update' | 'ticket_delete' | 'ticket_comment',
  description: string,
  employeeId?: string | null,
) {
  const { error } = await getSupabase().from('activity_log').insert({
    type, description, employee_id: employeeId ?? null, actor_email: actor,
  })
  if (error) console.error('[it-manager] no se pudo registrar la actividad del ticket', error.message)
}

export async function createTicket(input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const parsed = ticketCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const quien = await identidad()
  const sb = getSupabase()
  const { data: ticket, error } = await sb
    .from('tickets')
    .insert({
      ...parsed.data,
      status: 'abierto',
      created_by: quien?.nombre ?? email,
      created_by_email: email,
    })
    .select('number')
    .single()
  if (error) return falla(error, { porDefecto: 'No se pudo crear el ticket.' })

  await logTicket(email, 'ticket_create', `Ticket #${ticket.number} creado: ${parsed.data.title}`, parsed.data.employee_id)

  if (debeNotificar(parsed.data.priority, 'ticket_creado')) {
    await notificarTicket({
      evento: 'ticket_creado',
      numero: ticket.number,
      titulo: parsed.data.title,
      prioridad: parsed.data.priority,
      tipo: parsed.data.type,
      sede: '',
      reportado_por: quien?.nombre ?? email,
      url: `/portales/it-manager/tickets`,
    })
  }

  await revalidate()
  return { success: true, number: ticket.number }
}

export async function updateTicket(id: string, input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = ticketEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('tickets').select('number,title,status,priority,type,employee_id').eq('id', id).single()
  if (!antes) return { error: 'El ticket indicado no existe.' }

  const update: Record<string, unknown> = { ...parsed.data, updated_at: new Date().toISOString() }
  if (parsed.data.status === 'resuelto') update.resolved_at = new Date().toISOString()
  if (parsed.data.status && parsed.data.status !== 'resuelto') update.resolved_at = null

  const { error } = await sb.from('tickets').update(update).eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo guardar el ticket.' })

  const detalle = parsed.data.status && parsed.data.status !== antes.status
    ? `Ticket #${antes.number} pasó de ${antes.status} a ${parsed.data.status}`
    : `Ticket #${antes.number} actualizado (${Object.keys(parsed.data).join(', ')})`
  await logTicket(email, 'ticket_update', detalle, antes.employee_id)

  if (parsed.data.status === 'escalado' && antes.status !== 'escalado') {
    await notificarTicket({
      evento: 'ticket_escalado',
      numero: antes.number,
      titulo: antes.title,
      prioridad: (parsed.data.priority ?? antes.priority) as TicketPriority,
      tipo: antes.type as TicketType,
      sede: '',
      reportado_por: email,
      url: `/portales/it-manager/tickets`,
    })
  }

  await revalidate()
  return { success: true }
}

export async function deleteTicket(id: string) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('tickets').select('number,title').eq('id', id).single()
  const { error } = await sb.from('tickets').delete().eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar el ticket.' })

  await logTicket(email, 'ticket_delete', `Ticket #${antes?.number ?? '?'} eliminado: ${antes?.title ?? id}`)
  await revalidate()
  return { success: true }
}

export async function addComment(input: unknown) {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canTicket) return NO_AUTORIZADO

  const parsed = comentarioSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const quien = await identidad()
  const sb = getSupabase()
  const { error } = await sb.from('ticket_comments').insert({
    ticket_id: parsed.data.ticket_id,
    author: quien?.nombre ?? email,
    message: parsed.data.message,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo guardar el comentario.' })

  await sb.from('tickets').update({ updated_at: new Date().toISOString() }).eq('id', parsed.data.ticket_id)

  const { data: t } = await sb.from('tickets').select('number').eq('id', parsed.data.ticket_id).single()
  await logTicket(email, 'ticket_comment', `Comentario en el ticket #${t?.number ?? '?'}`)

  await revalidate()
  return { success: true }
}

/**
 * Alta desde /portales/soporte. Intencionalmente sin guard de rol: cualquier
 * colaborador reporta una incidencia. La ruta está detrás de la puerta de
 * autenticación de `proxy.ts`, así que sí exige sesión — y de ahí sale la
 * identidad, en vez de que el usuario escriba su nombre y correo a mano.
 */
export async function createTicketPublic(input: unknown) {
  const quien = await identidad()
  if (!quien) return { error: 'Tu sesión expiró. Vuelve a iniciar sesión.' }

  const parsed = ticketPublicoSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const prioridad: TicketPriority = parsed.data.type === 'incidente' ? 'alta' : 'media'

  const sb = getSupabase()
  const { data: ticket, error } = await sb
    .from('tickets')
    .insert({
      title: parsed.data.title,
      description: parsed.data.description,
      type: parsed.data.type,
      priority: prioridad,
      status: 'abierto',
      created_by: quien.nombre,
      created_by_email: quien.email,
      notes: `Sede: ${parsed.data.sede}`,
    })
    .select('number')
    .single()
  if (error) return falla(error, { porDefecto: 'No se pudo enviar tu solicitud. Intenta de nuevo.' })

  await logTicket(quien.email, 'ticket_create', `Ticket #${ticket.number} reportado desde Soporte: ${parsed.data.title}`)

  if (debeNotificar(prioridad, 'ticket_creado')) {
    await notificarTicket({
      evento: 'ticket_creado',
      numero: ticket.number,
      titulo: parsed.data.title,
      prioridad,
      tipo: parsed.data.type,
      sede: parsed.data.sede,
      reportado_por: quien.nombre,
      url: `/portales/it-manager/tickets`,
    })
  }

  revalidatePath('/portales/soporte')
  await notifyITManagerChange()
  return { number: ticket.number }
}
```

- [ ] **Step 2: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: errores en los llamadores (`components/it-manager/tickets-view.tsx`
llama `addComment(ticket.id, author, message)` y
`app/portales/soporte/page.tsx` pasa `created_by`). Se arreglan en el plan de
UI; si se quiere dejar el árbol compilando en este PR, aplicar ya los dos
cambios de llamada:

- `tickets-view.tsx`: `addComment({ ticket_id: ticket.id, message: commentText.trim() })` y quitar el input de autor.
- `soporte/page.tsx`: quitar `created_by` del payload.

- [ ] **Step 3: Commit**

```bash
git add lib/it-manager/ticket-actions.ts
git commit -m "feat(it-manager): la identidad de tickets y comentarios sale de la sesion"
```

---

### Task 11: Consultas de "mis tickets" y de catálogos

**Files:**
- Modify: `lib/it-manager/ticket-queries.ts`
- Create: `app/api/it-manager/catalogos/route.ts`

**Interfaces:**
- Consumes: `getSupabase`, `ensureITManagerAccess` de `./guard`.
- Produces:
  - `getTicketsDeUsuario(email: string): Promise<Ticket[]>`
  - `GET /api/it-manager/catalogos` → `{ employees, assets, licenses }` con solo los campos que necesitan los `<select>`.

- [ ] **Step 1: Añadir `getTicketsDeUsuario`**

Al final de `lib/it-manager/ticket-queries.ts`:

```ts
/** Tickets reportados por una persona, para la vista "mis tickets" de Soporte. */
export async function getTicketsDeUsuario(email: string): Promise<Ticket[]> {
  const { data } = await getSupabase()
    .from('tickets')
    .select('*, employee:employees(id,first_name,last_name,email,sede,dept), asset:assets(id,brand,model,type), license:licenses(id,name,plan)')
    .eq('created_by_email', email.toLowerCase())
    .order('created_at', { ascending: false })
  return (data ?? []) as Ticket[]
}
```

- [ ] **Step 2: Ruta de catálogos**

`app/api/it-manager/catalogos/route.ts`:

```ts
import { NextResponse } from 'next/server'
import { getSupabase } from '@/lib/supabase/server'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'

/**
 * Catálogos mínimos para poblar los `<select>` de los modales de tickets. La
 * página de tickets cargaba empleados, equipos y licencias COMPLETOS en el
 * servidor solo para esto; aquí se piden al abrir el modal y con los campos
 * justos.
 */
export async function GET() {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const sb = getSupabase()
  const [empRes, astRes, licRes] = await Promise.all([
    sb.from('employees').select('id,first_name,last_name,email,sede,dept,status').eq('status', 'active').order('first_name'),
    sb.from('assets').select('id,brand,model,serie,type').order('brand'),
    sb.from('licenses').select('id,name,plan').order('name'),
  ])

  return NextResponse.json({
    employees: empRes.data ?? [],
    assets:    astRes.data ?? [],
    licenses:  licRes.data ?? [],
  })
}
```

- [ ] **Step 3: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos en estos dos archivos

- [ ] **Step 4: Commit**

```bash
git add lib/it-manager/ticket-queries.ts app/api/it-manager/catalogos/route.ts
git commit -m "feat(it-manager): consulta de mis tickets y ruta de catalogos"
```

---

## Verificación final

- [ ] `npx vitest run lib/it-manager lib/formato.test.ts` → todo pasa
- [ ] `rm -rf .next && npm run build` → compila
- [ ] `npx tsc --noEmit` → limpio (después del plan de UI)
- [ ] El usuario aplica `20260821010000_it_manager_nucleo.sql` y confirma las
      tres consultas de verificación del Task 6 Step 4
- [ ] Prueba manual en preview: onboarding de un empleado con 2 equipos y 2
      licencias registra 5 filas en `activity_log`, todas con `actor_email`
- [ ] Prueba manual: asignar una licencia sin cupo devuelve el mensaje en
      español, no un error de Postgres
