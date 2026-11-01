# Paquete B1 — Tablero de analítica de RRHH: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un tablero en `/portales/rrhh/analitica` con plantilla y movimiento, ausentismo, vacaciones y saldos, y contratos y desempeño, con rango libre de fechas, botones de mes/trimestre/año, comparación con el periodo anterior y exportación a CSV, que cada quien ve acotado a su alcance y ámbito.

**Architecture:** Cada indicador es una función pura en `lib/rrhh/analitica/` con tests. Un agregador puro (`armarAnalitica`) arma el objeto que pinta la pantalla. Un único módulo de servidor (`analitica-server.ts`) consulta con ámbito y alcance, filtra en memoria por el conjunto de ids de `getColaboradores` y entrega los datos al agregador. No hay tablas ni migraciones nuevas.

**Tech Stack:** Next.js (App Router), React, TypeScript, Tailwind con tokens propios, Vitest + Testing Library + jsdom, Supabase vía `getSupabase()`.

**Spec:** `docs/superpowers/specs/2026-10-10-analitica-rrhh-design.md`

## Global Constraints

- Idioma: interfaz, comentarios y commits en español.
- Fechas: siempre ISO `YYYY-MM-DD`, nunca la hora local del servidor (Vercel corre en UTC). La fecha de hoy sale de `fechaEnHonduras()` (`lib/it-manager/fechas.ts`).
- Rango máximo: 1826 días (5 años). Un rango inválido, invertido o demasiado largo vuelve al mes en curso y se avisa.
- Sin migraciones ni tablas nuevas. Ningún cálculo lee `salario_base`, `moneda`, `diagnostico`, `medico`, `centro_medico`, `notas`, `motivo` ni comentarios.
- Solo cuenta la incapacidad `registrada` (no `reportada` ni `anulada`).
- Ausentismo: cuentan `permiso_con_sueldo`, `permiso_sin_sueldo`, `incapacidad` y `falta_injustificada`; `vacaciones` y `home_office` no cuentan.
- Plantilla a una fecha `f`: `start_date ≤ f` y (`end_date` vacío o `end_date > f`). Plantilla inicial de un periodo = plantilla a `desde − 1 día`; final = plantilla a `hasta`. Inactivo sin `end_date` se excluye y se avisa.
- Umbral de saldo: 30 días (estrictamente más de 30). Ventana de "por vencer": 90 días.
- Alcance primero: toda consulta pasa por `aplicarAlcance`, y **además** lo leído se filtra en memoria por el conjunto de ids de `getColaboradores(ámbito, alcance, { incluirInactivos: true })`. Ninguna cifra sale de filas fuera de ese conjunto.
- Tests de componente: `// @vitest-environment jsdom` en la primera línea. Los tests no recortan el fuente por línea vacía (`\n\n`): con CRLF no coincide; se parte por `/\r?\n/`.
- Git: `env -u GITHUB_TOKEN` y `git -c credential.helper=manager` para operaciones con red. Antes de cada commit, `git branch --show-current` y `git status --short`.
- Verificar en worktree limpio **después del último commit** (ver "Procedimiento de verificación"). Hay 4 tests de `rrhh/edicion` que fallan en `main` desde antes: no cuentan como regresión.

## Dependencia del paquete A

Los PR 1 y 2 (cálculo y servidor) **no** dependen de nada del paquete A. El PR 3 (pantalla) usa `Button`, `EstadoVacio`, `EsqueletoPagina`, `ErrorDeSeccion` (de `components/ui/`, PR #74) y el patrón de `loading.tsx` por portal (PR #77). **Antes de la Task 10**, comprobar que están en `main`:

```bash
git fetch origin main && git ls-tree origin/main components/ui/button.tsx components/ui/estado-vacio.tsx
```

Expected: dos líneas. Si no hay salida, el paquete A todavía no se mergeó: **detenerse y avisar al usuario**, no copiar esos componentes.

## Desvíos y rulings ya decididos

1. **Evaluaciones "del periodo":** `rrhh_evaluaciones.periodo` es texto libre. Se cuenta por fecha de creación (`created_at`) dentro del rango. Las "sin firmar hace más de 30 días" no dependen del rango.
2. **Ausencias en ventanas mensuales:** `getAusenciasDelRango` lanza si un rango trae 5000 filas o más. El servidor consulta de a un mes y junta los resultados, así que un año entero no revienta.
3. **Brecha previa descubierta al planificar:** `getAusenciasDelRango(alcance, …)` solo aplica el alcance, no el ámbito de empresa. Con alcance `todos` en una sola empresa, devuelve ausencias de todas. B1 no se apoya en eso (filtra por el conjunto de ids); queda como hallazgo aparte para el usuario.
4. **Entrega:** PR 1 sigue en la rama del spec (`docs/analitica-rrhh-spec`); PR 2, 3 y 4 se apilan sobre el anterior.

## Review Focus

1. **Rango degenerado** (de un día, invertido, de más de 5 años, con fechas inexistentes como `2026-02-30`) — no debe romper ni devolver NaN (Task 1, Task 11).
2. **Plantilla promedio cero** — rotación y tasa de ausentismo son `null` ("—"), nunca `NaN`, `Infinity` ni `0` engañoso (Tasks 2, 3, 5).
3. **Inactivo sin fecha de baja** — fuera de la plantilla y contado en el aviso, no inventa fecha (Task 2).
4. **Fila de otra empresa o de otro equipo** presente en cualquiera de las lecturas — no entra en ningún número (Task 5).
5. **Columnas sensibles** — ninguna consulta ni CSV pide ni emite salario, diagnóstico, médico, centro médico, notas ni motivos (Tasks 5 y 14).

---

# PR 1 — Cálculo puro

Rama: se continúa en `docs/analitica-rrhh-spec` (ya contiene el spec). Título del PR: `feat(rrhh): cálculo puro de la analítica — periodos, plantilla, ausentismo, vacaciones, contratos (B1, 1/4)`.

### Task 0: Guardar este plan

**Files:** Create: `docs/superpowers/plans/2026-10-10-analitica-rrhh.md` (este archivo).

- [ ] **Step 1:** `git branch --show-current` → `docs/analitica-rrhh-spec`.
- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/plans/2026-10-10-analitica-rrhh.md
git commit -m "docs: plan del paquete B1, tablero de analítica de RRHH

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 1: Tipos compartidos, periodos y formato

**Files:**
- Create: `lib/rrhh/analitica/tipos.ts`, `lib/rrhh/analitica/periodos.ts`, `lib/rrhh/analitica/variacion.ts`
- Test: `lib/rrhh/analitica/periodos.test.ts`, `lib/rrhh/analitica/variacion.test.ts`

**Interfaces:**
- Produces (`tipos.ts`): `Rango { desde: string; hasta: string }`; `PersonaAnalitica { id: string; empresa_id: string | null; departamento_id: string | null; sede: string; estado_laboral: string; start_date: string | null; end_date: string | null }` (un `Colaborador` es asignable a él).
- Produces (`periodos.ts`): `Preset = 'mes' | 'trimestre' | 'anio'`; `MAX_DIAS_RANGO = 1826`; `esFechaIso(s: unknown): s is string`; `rangoDePreset(preset: Preset, hoy: string): Rango`; `validarRango(entrada: { desde?: string; hasta?: string }, hoy: string): { rango: Rango; corregido: boolean; motivo?: string }`; `periodoAnterior(r: Rango): Rango`; `diasHabiles(r: Rango, feriados: ReadonlySet<string>): number`; `ventanasMensuales(r: Rango): Rango[]`; `mesesDelRango(r: Rango): string[]`; `presetActivo(r: Rango, hoy: string): Preset | null`.
- Produces (`variacion.ts`): `Variacion { diferencia: number; porcentaje: number | null }`; `variacion(actual: number | null, anterior: number | null): Variacion | null`; `formatearPorcentaje(n: number | null): string`; `formatearVariacion(v: Variacion | null, unidad?: 'numero' | 'razon'): string`.

- [ ] **Step 1: Escribir los tests que fallan**

`lib/rrhh/analitica/periodos.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  diasHabiles, esFechaIso, mesesDelRango, periodoAnterior, presetActivo,
  rangoDePreset, validarRango, ventanasMensuales, MAX_DIAS_RANGO,
} from './periodos'

describe('esFechaIso', () => {
  it('acepta fechas reales y rechaza las inexistentes o mal formadas', () => {
    expect(esFechaIso('2026-02-28')).toBe(true)
    expect(esFechaIso('2028-02-29')).toBe(true)
    expect(esFechaIso('2026-02-29')).toBe(false)
    expect(esFechaIso('2026-02-30')).toBe(false)
    expect(esFechaIso('2026-13-01')).toBe(false)
    expect(esFechaIso('26-01-01')).toBe(false)
    expect(esFechaIso(undefined)).toBe(false)
    expect(esFechaIso(20260101)).toBe(false)
  })
})

describe('rangoDePreset', () => {
  it('el mes contiene a hoy', () => {
    expect(rangoDePreset('mes', '2026-02-14')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' })
  })
  it('febrero bisiesto tiene 29 días', () => {
    expect(rangoDePreset('mes', '2028-02-10')).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' })
  })
  it('el trimestre es el calendario que contiene a hoy', () => {
    expect(rangoDePreset('trimestre', '2026-05-20')).toEqual({ desde: '2026-04-01', hasta: '2026-06-30' })
    expect(rangoDePreset('trimestre', '2026-12-31')).toEqual({ desde: '2026-10-01', hasta: '2026-12-31' })
    expect(rangoDePreset('trimestre', '2026-01-01')).toEqual({ desde: '2026-01-01', hasta: '2026-03-31' })
  })
  it('el año es el calendario que contiene a hoy', () => {
    expect(rangoDePreset('anio', '2026-07-01')).toEqual({ desde: '2026-01-01', hasta: '2026-12-31' })
  })
})

describe('validarRango', () => {
  const HOY = '2026-05-20'
  it('sin parámetros usa el mes en curso y NO avisa (es la primera carga)', () => {
    expect(validarRango({}, HOY)).toEqual({ rango: { desde: '2026-05-01', hasta: '2026-05-31' }, corregido: false })
  })
  it('un rango válido pasa tal cual, incluso de un solo día', () => {
    expect(validarRango({ desde: '2026-03-10', hasta: '2026-03-10' }, HOY))
      .toEqual({ rango: { desde: '2026-03-10', hasta: '2026-03-10' }, corregido: false })
  })
  it('un rango invertido vuelve al mes y avisa', () => {
    const r = validarRango({ desde: '2026-04-10', hasta: '2026-04-01' }, HOY)
    expect(r.rango).toEqual({ desde: '2026-05-01', hasta: '2026-05-31' })
    expect(r.corregido).toBe(true)
    expect(r.motivo).toMatch(/posterior/)
  })
  it('una fecha inexistente vuelve al mes y avisa', () => {
    const r = validarRango({ desde: '2026-02-30', hasta: '2026-03-10' }, HOY)
    expect(r.corregido).toBe(true)
    expect(r.motivo).toMatch(/no son válidas/)
  })
  it('con una sola de las dos fechas también corrige', () => {
    expect(validarRango({ desde: '2026-02-01' }, HOY).corregido).toBe(true)
  })
  it('más de cinco años vuelve al mes y avisa', () => {
    const r = validarRango({ desde: '2020-01-01', hasta: '2026-12-31' }, HOY)
    expect(r.corregido).toBe(true)
    expect(r.motivo).toMatch(/5 años/)
  })
  it('justo el máximo pasa y un día más no', () => {
    expect(MAX_DIAS_RANGO).toBe(1826)
    expect(validarRango({ desde: '2021-01-01', hasta: '2025-12-31' }, HOY).corregido).toBe(false) // 1826 días
    expect(validarRango({ desde: '2020-12-31', hasta: '2025-12-31' }, HOY).corregido).toBe(true)  // 1827 días
  })
})

describe('periodoAnterior', () => {
  it('es el tramo inmediato anterior de igual duración', () => {
    expect(periodoAnterior({ desde: '2026-03-01', hasta: '2026-03-31' }))
      .toEqual({ desde: '2026-01-29', hasta: '2026-02-28' })
  })
  it('un día tiene como anterior el día anterior', () => {
    expect(periodoAnterior({ desde: '2026-03-10', hasta: '2026-03-10' }))
      .toEqual({ desde: '2026-03-09', hasta: '2026-03-09' })
  })
  it('cruza el cambio de año', () => {
    expect(periodoAnterior({ desde: '2026-01-01', hasta: '2026-01-31' }))
      .toEqual({ desde: '2025-12-01', hasta: '2025-12-31' })
  })
})

describe('diasHabiles', () => {
  const SIN = new Set<string>()
  it('cuenta de lunes a viernes', () => {
    expect(diasHabiles({ desde: '2026-03-02', hasta: '2026-03-08' }, SIN)).toBe(5) // lun-dom
  })
  it('un feriado entre semana resta', () => {
    expect(diasHabiles({ desde: '2026-03-02', hasta: '2026-03-08' }, new Set(['2026-03-04']))).toBe(4)
  })
  it('un feriado en domingo no resta', () => {
    expect(diasHabiles({ desde: '2026-03-02', hasta: '2026-03-08' }, new Set(['2026-03-08']))).toBe(5)
  })
  it('un rango de solo fin de semana tiene cero', () => {
    expect(diasHabiles({ desde: '2026-03-07', hasta: '2026-03-08' }, SIN)).toBe(0)
  })
})

describe('ventanasMensuales y mesesDelRango', () => {
  it('parte un rango en tramos por mes calendario', () => {
    expect(ventanasMensuales({ desde: '2026-01-15', hasta: '2026-03-10' })).toEqual([
      { desde: '2026-01-15', hasta: '2026-01-31' },
      { desde: '2026-02-01', hasta: '2026-02-28' },
      { desde: '2026-03-01', hasta: '2026-03-10' },
    ])
  })
  it('un rango dentro de un mes es una sola ventana', () => {
    expect(ventanasMensuales({ desde: '2026-03-05', hasta: '2026-03-05' }))
      .toEqual([{ desde: '2026-03-05', hasta: '2026-03-05' }])
  })
  it('febrero bisiesto cierra el 29', () => {
    expect(ventanasMensuales({ desde: '2028-02-01', hasta: '2028-02-29' }))
      .toEqual([{ desde: '2028-02-01', hasta: '2028-02-29' }])
  })
  it('los meses del rango salen como YYYY-MM', () => {
    expect(mesesDelRango({ desde: '2025-12-20', hasta: '2026-02-03' })).toEqual(['2025-12', '2026-01', '2026-02'])
  })
})

describe('presetActivo', () => {
  const HOY = '2026-05-20'
  it('reconoce cada botón rápido', () => {
    expect(presetActivo(rangoDePreset('mes', HOY), HOY)).toBe('mes')
    expect(presetActivo(rangoDePreset('trimestre', HOY), HOY)).toBe('trimestre')
    expect(presetActivo(rangoDePreset('anio', HOY), HOY)).toBe('anio')
  })
  it('un rango libre no activa ninguno', () => {
    expect(presetActivo({ desde: '2026-05-02', hasta: '2026-05-31' }, HOY)).toBeNull()
  })
})
```

`lib/rrhh/analitica/variacion.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { formatearPorcentaje, formatearVariacion, variacion } from './variacion'

describe('variacion', () => {
  it('diferencia y porcentaje respecto del anterior', () => {
    expect(variacion(12, 10)).toEqual({ diferencia: 2, porcentaje: 0.2 })
    expect(variacion(8, 10)).toEqual({ diferencia: -2, porcentaje: -0.2 })
  })
  it('con anterior cero no hay porcentaje, no infinito', () => {
    expect(variacion(5, 0)).toEqual({ diferencia: 5, porcentaje: null })
    expect(variacion(0, 0)).toEqual({ diferencia: 0, porcentaje: null })
  })
  it('si falta alguno de los dos valores no hay variación', () => {
    expect(variacion(null, 3)).toBeNull()
    expect(variacion(3, null)).toBeNull()
  })
})

describe('formatearPorcentaje', () => {
  it('una decimal con coma y espacio antes del signo', () => {
    expect(formatearPorcentaje(0.1234)).toBe('12,3 %')
    expect(formatearPorcentaje(0)).toBe('0,0 %')
  })
  it('null es una raya, no cero', () => {
    expect(formatearPorcentaje(null)).toBe('—')
  })
})

describe('formatearVariacion', () => {
  it('sube, baja y sin cambio llevan texto además de la flecha', () => {
    expect(formatearVariacion({ diferencia: 2, porcentaje: 0.2 })).toBe('▲ +2 (+20,0 %)')
    expect(formatearVariacion({ diferencia: -1, porcentaje: -0.1 })).toBe('▼ -1 (-10,0 %)')
    expect(formatearVariacion({ diferencia: 0, porcentaje: null })).toBe('= sin cambio')
  })
  it('sin porcentaje muestra solo la diferencia', () => {
    expect(formatearVariacion({ diferencia: 5, porcentaje: null })).toBe('▲ +5')
  })
  it('para razones (rotación, tasa) la diferencia va en puntos porcentuales', () => {
    expect(formatearVariacion({ diferencia: 0.012, porcentaje: 1.2 }, 'razon')).toBe('▲ +1,2 pp')
    expect(formatearVariacion({ diferencia: -0.005, porcentaje: -0.1 }, 'razon')).toBe('▼ -0,5 pp')
  })
  it('null es una raya', () => {
    expect(formatearVariacion(null)).toBe('—')
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/rrhh/analitica`
Expected: FAIL — no se resuelven `./periodos` ni `./variacion`.

- [ ] **Step 3: Implementar**

`lib/rrhh/analitica/tipos.ts`:

```ts
/** Un rango de fechas ISO, ambos extremos incluidos. */
export interface Rango {
  desde: string
  hasta: string
}

/**
 * Lo que la analítica necesita de una persona. Un `Colaborador` (lib/rrhh/types.ts) es asignable a
 * esto: se declara aparte para que los tests armen personas sin inventar nombres ni correos.
 */
export interface PersonaAnalitica {
  id: string
  empresa_id: string | null
  departamento_id: string | null
  sede: string
  estado_laboral: string
  start_date: string | null
  end_date: string | null
}
```

`lib/rrhh/analitica/periodos.ts`:

```ts
import { diasDelRango } from '@/lib/rrhh/calendario'
import { diferenciaEnDias, sumarDias } from '@/lib/rrhh/tablero'
import type { Rango } from './tipos'

/**
 * Todo lo que tiene que ver con rangos de fechas de la analítica. Fechas ISO (YYYY-MM-DD) y
 * aritmética en UTC: la hora local del servidor no interviene (Vercel corre en UTC, no en Honduras).
 */
export type Preset = 'mes' | 'trimestre' | 'anio'

/** Cinco años. Más que eso casi seguro es un error de captura, y cada mes cuesta una consulta. */
export const MAX_DIAS_RANGO = 1826

const ISO = /^\d{4}-\d{2}-\d{2}$/
const pad = (n: number) => String(n).padStart(2, '0')

/** ¿Es una fecha ISO que existe? '2026-02-30' tiene el formato pero no existe. */
export function esFechaIso(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO.test(s)) return false
  const [a, m, d] = s.split('-').map(Number)
  const t = new Date(Date.UTC(a!, m! - 1, d!))
  return t.getUTCFullYear() === a && t.getUTCMonth() === m! - 1 && t.getUTCDate() === d
}

function ultimoDia(anio: number, mes: number): string {
  // Día 0 del mes siguiente = último día de este (mes va de 1 a 12).
  return `${anio}-${pad(mes)}-${pad(new Date(Date.UTC(anio, mes, 0)).getUTCDate())}`
}

/** El mes, trimestre o año calendario que contiene a `hoy`. */
export function rangoDePreset(preset: Preset, hoy: string): Rango {
  const [a, m] = hoy.split('-').map(Number) as [number, number]
  if (preset === 'anio') return { desde: `${a}-01-01`, hasta: `${a}-12-31` }
  if (preset === 'trimestre') {
    const inicio = Math.floor((m - 1) / 3) * 3 + 1
    return { desde: `${a}-${pad(inicio)}-01`, hasta: ultimoDia(a, inicio + 2) }
  }
  return { desde: `${a}-${pad(m)}-01`, hasta: ultimoDia(a, m) }
}

export interface RangoValidado {
  rango: Rango
  /** `true` si lo que llegó no servía y se usó el mes en curso. Sin parámetros NO es corrección. */
  corregido: boolean
  motivo?: string
}

/**
 * El rango que llega por la URL, corregido si hace falta. Nunca lanza: una URL editada a mano no
 * puede tumbar la pantalla, y tampoco se queda con un rango que no se pueda calcular.
 */
export function validarRango(entrada: { desde?: string; hasta?: string }, hoy: string): RangoValidado {
  const defecto = rangoDePreset('mes', hoy)
  if (entrada.desde === undefined && entrada.hasta === undefined) {
    return { rango: defecto, corregido: false }
  }
  const { desde, hasta } = entrada
  if (!esFechaIso(desde) || !esFechaIso(hasta)) {
    return { rango: defecto, corregido: true, motivo: 'Las fechas no son válidas; se muestra el mes en curso.' }
  }
  if (desde > hasta) {
    return { rango: defecto, corregido: true, motivo: 'La fecha "desde" es posterior a "hasta"; se muestra el mes en curso.' }
  }
  if (diferenciaEnDias(desde, hasta) + 1 > MAX_DIAS_RANGO) {
    return { rango: defecto, corregido: true, motivo: 'El rango supera los 5 años; se muestra el mes en curso.' }
  }
  return { rango: { desde, hasta }, corregido: false }
}

/** El tramo inmediatamente anterior, de igual duración en días. */
export function periodoAnterior(r: Rango): Rango {
  const dias = diferenciaEnDias(r.desde, r.hasta) + 1
  return { desde: sumarDias(r.desde, -dias), hasta: sumarDias(r.desde, -1) }
}

/** Días de lunes a viernes que no son feriado. Los días del rango van de `desde` a `hasta`. */
export function diasHabiles(r: Rango, feriados: ReadonlySet<string>): number {
  return diasDelRango(r.desde, r.hasta).filter(f => {
    const dia = new Date(`${f}T00:00:00Z`).getUTCDay() // 0 = domingo, 6 = sábado
    return dia >= 1 && dia <= 5 && !feriados.has(f)
  }).length
}

/** El rango partido en tramos por mes calendario (el primero y el último pueden ser parciales). */
export function ventanasMensuales(r: Rango): Rango[] {
  const ventanas: Rango[] = []
  let inicio = r.desde
  while (inicio <= r.hasta) {
    const [a, m] = inicio.split('-').map(Number) as [number, number]
    const finMes = ultimoDia(a, m)
    const fin = finMes < r.hasta ? finMes : r.hasta
    ventanas.push({ desde: inicio, hasta: fin })
    inicio = sumarDias(fin, 1)
  }
  return ventanas
}

/** Los meses que toca el rango, como 'YYYY-MM'. */
export function mesesDelRango(r: Rango): string[] {
  return ventanasMensuales(r).map(v => v.desde.slice(0, 7))
}

/** ¿Alguno de los tres botones rápidos coincide exactamente con este rango? */
export function presetActivo(r: Rango, hoy: string): Preset | null {
  for (const p of ['mes', 'trimestre', 'anio'] as const) {
    const candidato = rangoDePreset(p, hoy)
    if (candidato.desde === r.desde && candidato.hasta === r.hasta) return p
  }
  return null
}
```

`lib/rrhh/analitica/variacion.ts`:

```ts
export interface Variacion {
  diferencia: number
  /** `null` cuando el valor anterior era 0: dividir por cero no es un porcentaje. */
  porcentaje: number | null
}

export function variacion(actual: number | null, anterior: number | null): Variacion | null {
  if (actual === null || anterior === null) return null
  const diferencia = actual - anterior
  return { diferencia, porcentaje: anterior === 0 ? null : diferencia / anterior }
}

const coma = (n: number, decimales: number) => n.toFixed(decimales).replace('.', ',')

/** 0.1234 → '12,3 %'. `null` → '—' (no es cero: es "no hay base para calcularlo"). */
export function formatearPorcentaje(n: number | null): string {
  return n === null ? '—' : `${coma(n * 100, 1)} %`
}

/**
 * La variación como texto. Lleva flecha Y signo: el color no es el único portador del sentido.
 * `razon` es para rotación y tasa de ausentismo, donde la diferencia se lee en puntos porcentuales.
 */
export function formatearVariacion(v: Variacion | null, unidad: 'numero' | 'razon' = 'numero'): string {
  if (v === null) return '—'
  if (v.diferencia === 0) return '= sin cambio'
  const flecha = v.diferencia > 0 ? '▲' : '▼'
  const signo = v.diferencia > 0 ? '+' : '-'
  if (unidad === 'razon') return `${flecha} ${signo}${coma(Math.abs(v.diferencia) * 100, 1)} pp`
  const base = `${flecha} ${signo}${Math.abs(v.diferencia)}`
  return v.porcentaje === null
    ? base
    : `${base} (${v.porcentaje > 0 ? '+' : '-'}${coma(Math.abs(v.porcentaje) * 100, 1)} %)`
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/rrhh/analitica`
Expected: PASS (periodos y variación).

- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica
git commit -m "feat(rrhh): periodos y variaciones de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 2: Plantilla y movimiento

**Files:**
- Create: `lib/rrhh/analitica/plantilla.ts`
- Test: `lib/rrhh/analitica/plantilla.test.ts`

**Interfaces:**
- Consumes: `PersonaAnalitica`, `Rango` (`tipos.ts`); `sumarDias` (`lib/rrhh/tablero`); `antiguedad` (`lib/rrhh/organigrama`).
- Produces: `sinFechaDeBaja(p)`, `estaEnPlantilla(p, f)`, `plantillaA(personas, f): PersonaAnalitica[]`, `altasEn(personas, r)`, `bajasEn(personas, r)`, `plantillaInicial(personas, r): number`, `plantillaFinal(personas, r): number`, `plantillaPromedio(personas, r): number`, `rotacion(bajas: number, promedio: number): number | null`, `antiguedadPromedioMeses(personas, f): number | null`, `datosIncompletos(personas): number`, `Desglose { clave: string | null; valor: number }`, `desglosarPlantilla(personas, f, por: 'departamento_id' | 'sede' | 'empresa_id'): Desglose[]`.

- [ ] **Step 1: Test que falla**

```ts
import { describe, it, expect } from 'vitest'
import type { PersonaAnalitica } from './tipos'
import {
  altasEn, antiguedadPromedioMeses, bajasEn, datosIncompletos, desglosarPlantilla, estaEnPlantilla,
  plantillaA, plantillaFinal, plantillaInicial, plantillaPromedio, rotacion, sinFechaDeBaja,
} from './plantilla'

const p = (
  id: string, start: string | null, end: string | null = null,
  extra: Partial<PersonaAnalitica> = {},
): PersonaAnalitica => ({
  id, empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: 'activo',
  start_date: start, end_date: end, ...extra,
})

describe('estaEnPlantilla', () => {
  it('el día del ingreso ya cuenta, el día anterior no', () => {
    const a = p('a', '2026-01-10')
    expect(estaEnPlantilla(a, '2026-01-10')).toBe(true)
    expect(estaEnPlantilla(a, '2026-01-09')).toBe(false)
  })
  it('el día de la baja ya no cuenta, el anterior sí', () => {
    const a = p('a', '2025-01-01', '2026-03-31')
    expect(estaEnPlantilla(a, '2026-03-30')).toBe(true)
    expect(estaEnPlantilla(a, '2026-03-31')).toBe(false)
  })
  it('sin fecha de ingreso no se puede ubicar: no cuenta', () => {
    expect(estaEnPlantilla(p('a', null), '2026-01-10')).toBe(false)
  })
  it('un inactivo sin fecha de baja no cuenta en ninguna fecha', () => {
    const a = p('a', '2020-01-01', null, { estado_laboral: 'inactivo' })
    expect(sinFechaDeBaja(a)).toBe(true)
    expect(estaEnPlantilla(a, '2026-01-10')).toBe(false)
  })
  it('un activo sin fecha de baja es normal', () => {
    expect(sinFechaDeBaja(p('a', '2020-01-01'))).toBe(false)
  })
  it('un inactivo CON fecha de baja se ubica por sus fechas', () => {
    const a = p('a', '2020-01-01', '2026-02-01', { estado_laboral: 'inactivo' })
    expect(sinFechaDeBaja(a)).toBe(false)
    expect(estaEnPlantilla(a, '2026-01-31')).toBe(true)
  })
})

describe('movimiento de un periodo', () => {
  const R = { desde: '2026-03-01', hasta: '2026-03-31' }
  const personas = [
    p('A', '2025-01-01'),                 // está antes y después
    p('B', '2025-01-01', '2026-03-10'),   // baja dentro
    p('C', '2026-03-05'),                 // alta dentro
    p('D', '2026-03-31'),                 // alta el último día
    p('E', '2024-01-01', '2026-03-31'),   // baja el último día
    p('F', '2026-04-01'),                 // todavía no entra
  ]
  it('altas y bajas incluyen ambos extremos', () => {
    expect(altasEn(personas, R).map(x => x.id).sort()).toEqual(['C', 'D'])
    expect(bajasEn(personas, R).map(x => x.id).sort()).toEqual(['B', 'E'])
  })
  it('la plantilla inicial es la del día anterior al desde y la final la del hasta', () => {
    expect(plantillaInicial(personas, R)).toBe(3) // A, B, E
    expect(plantillaFinal(personas, R)).toBe(3)   // A, C, D
  })
  it('la plantilla final es la inicial más altas menos bajas', () => {
    const f = plantillaInicial(personas, R) + altasEn(personas, R).length - bajasEn(personas, R).length
    expect(plantillaFinal(personas, R)).toBe(f)
  })
  it('el promedio es la media entre inicial y final', () => {
    expect(plantillaPromedio(personas, R)).toBe(3)
  })
  it('alta y baja el mismo día de la misma persona cuenta en ambas', () => {
    const x = p('X', '2026-03-10', '2026-03-10')
    expect(altasEn([x], R)).toHaveLength(1)
    expect(bajasEn([x], R)).toHaveLength(1)
    expect(plantillaFinal([x], R)).toBe(0)
  })
})

describe('rotacion', () => {
  it('bajas entre plantilla promedio', () => {
    expect(rotacion(2, 3)).toBeCloseTo(2 / 3)
  })
  it('con promedio cero no hay rotación: null, ni NaN ni infinito', () => {
    expect(rotacion(0, 0)).toBeNull()
    expect(rotacion(3, 0)).toBeNull()
  })
})

describe('antiguedadPromedioMeses', () => {
  it('promedia los meses cumplidos de quienes están en plantilla a esa fecha', () => {
    const personas = [p('a', '2024-03-31'), p('b', '2026-03-31')]
    expect(antiguedadPromedioMeses(personas, '2026-03-31')).toBe(12) // (24 + 0) / 2
  })
  it('sin nadie en plantilla es null', () => {
    expect(antiguedadPromedioMeses([], '2026-03-31')).toBeNull()
  })
})

describe('desglosarPlantilla', () => {
  it('cuenta por departamento solo a quienes están en plantilla y ordena de mayor a menor', () => {
    const personas = [
      p('a', '2025-01-01', null, { departamento_id: 'd2' }),
      p('b', '2025-01-01', null, { departamento_id: 'd1' }),
      p('c', '2025-01-01', null, { departamento_id: 'd1' }),
      p('d', '2025-01-01', '2026-01-01', { departamento_id: 'd1' }), // ya salió
      p('e', '2025-01-01', null, { departamento_id: null }),
    ]
    expect(desglosarPlantilla(personas, '2026-03-31', 'departamento_id')).toEqual([
      { clave: 'd1', valor: 2 },
      { clave: 'd2', valor: 1 },
      { clave: null, valor: 1 },
    ])
  })
})

describe('datosIncompletos', () => {
  it('cuenta los inactivos sin fecha de baja', () => {
    const personas = [
      p('a', '2020-01-01', null, { estado_laboral: 'inactivo' }),
      p('b', '2020-01-01', '2026-01-01', { estado_laboral: 'inactivo' }),
      p('c', '2020-01-01'),
    ]
    expect(datosIncompletos(personas)).toBe(1)
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/plantilla.test.ts` → FAIL (`./plantilla` no existe).

- [ ] **Step 3: Implementar** `lib/rrhh/analitica/plantilla.ts`:

```ts
import { antiguedad } from '@/lib/rrhh/organigrama'
import { sumarDias } from '@/lib/rrhh/tablero'
import type { PersonaAnalitica, Rango } from './tipos'

/**
 * Plantilla y movimiento de personal. Todo se deriva de `start_date` y `end_date`: reconstruir el
 * pasado no necesita una tabla de snapshots.
 *
 * `end_date` es el día en que la persona deja de estar: en esa fecha ya no cuenta en la plantilla y
 * esa misma fecha es su baja. Por eso la plantilla INICIAL de un periodo es la del día anterior al
 * `desde`, y con esa convención cierra la cuenta: final = inicial + altas − bajas.
 */

/** Inactivo sin fecha de baja: no se sabe CUÁNDO salió, y inventar una fecha falsea todo el pasado. */
export function sinFechaDeBaja(p: PersonaAnalitica): boolean {
  return p.estado_laboral === 'inactivo' && !p.end_date
}

export function estaEnPlantilla(p: PersonaAnalitica, f: string): boolean {
  if (!p.start_date || sinFechaDeBaja(p)) return false
  return p.start_date <= f && (!p.end_date || p.end_date > f)
}

export function plantillaA(personas: readonly PersonaAnalitica[], f: string): PersonaAnalitica[] {
  return personas.filter(p => estaEnPlantilla(p, f))
}

const dentro = (fecha: string | null, r: Rango) => !!fecha && fecha >= r.desde && fecha <= r.hasta

export function altasEn(personas: readonly PersonaAnalitica[], r: Rango): PersonaAnalitica[] {
  return personas.filter(p => !sinFechaDeBaja(p) && dentro(p.start_date, r))
}

export function bajasEn(personas: readonly PersonaAnalitica[], r: Rango): PersonaAnalitica[] {
  return personas.filter(p => dentro(p.end_date, r))
}

export function plantillaInicial(personas: readonly PersonaAnalitica[], r: Rango): number {
  return plantillaA(personas, sumarDias(r.desde, -1)).length
}

export function plantillaFinal(personas: readonly PersonaAnalitica[], r: Rango): number {
  return plantillaA(personas, r.hasta).length
}

export function plantillaPromedio(personas: readonly PersonaAnalitica[], r: Rango): number {
  return (plantillaInicial(personas, r) + plantillaFinal(personas, r)) / 2
}

/** Bajas entre plantilla promedio. Sin base (promedio 0) no hay rotación: `null`, no 0 ni infinito. */
export function rotacion(bajas: number, promedio: number): number | null {
  return promedio > 0 ? bajas / promedio : null
}

/** Meses cumplidos promedio, a la fecha `f`, de quienes están en plantilla ese día. */
export function antiguedadPromedioMeses(personas: readonly PersonaAnalitica[], f: string): number | null {
  const meses = plantillaA(personas, f)
    .map(p => antiguedad(p.start_date, f))
    .filter((a): a is NonNullable<typeof a> => a !== null)
    .map(a => a.anios * 12 + a.meses)
  if (meses.length === 0) return null
  return meses.reduce((s, m) => s + m, 0) / meses.length
}

export function datosIncompletos(personas: readonly PersonaAnalitica[]): number {
  return personas.filter(sinFechaDeBaja).length
}

export interface Desglose {
  clave: string | null
  valor: number
}

export function desglosarPlantilla(
  personas: readonly PersonaAnalitica[],
  f: string,
  por: 'departamento_id' | 'sede' | 'empresa_id',
): Desglose[] {
  const cuenta = new Map<string | null, number>()
  for (const p of plantillaA(personas, f)) {
    const clave = p[por] || null
    cuenta.set(clave, (cuenta.get(clave) ?? 0) + 1)
  }
  return [...cuenta].map(([clave, valor]) => ({ clave, valor })).sort((a, b) => b.valor - a.valor)
}
```

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica/plantilla.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica/plantilla.ts lib/rrhh/analitica/plantilla.test.ts
git commit -m "feat(rrhh): plantilla, altas, bajas y rotación de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 3: Ausentismo

**Files:** Create `lib/rrhh/analitica/ausentismo.ts`; Test `lib/rrhh/analitica/ausentismo.test.ts`.

**Interfaces:**
- Consumes: `Rango`; `diasDelRango` (`lib/rrhh/calendario`); `mesesDelRango` (`./periodos`); `Desglose` (`./plantilla`).
- Produces: `TIPOS_AUSENTISMO`; `AusenciaAnalitica { employee_id: string; fecha: string; tipo: string; departamentoId: string | null }`; `IncapacidadAnalitica { employee_id: string; tipo: string; desde: string; hasta: string; estado: string }`; `cuentaComoAusentismo(tipo: string): boolean`; `diasDeAusentismo(a, r): number`; `tasaDeAusentismo(dias, promedio, habiles): number | null`; `serieMensual(a, r): { mes: string; dias: number }[]`; `desgloseAusenciasPorTipo(a, r): { tipo: string; dias: number; cuenta: boolean }[]`; `ausentismoPorDepartamento(a, r): Desglose[]`; `incapacidadesPorTipo(i, r): { tipo: string; casos: number; dias: number }[]`.

- [ ] **Step 1: Test que falla**

```ts
import { describe, it, expect } from 'vitest'
import {
  ausentismoPorDepartamento, cuentaComoAusentismo, desgloseAusenciasPorTipo, diasDeAusentismo,
  incapacidadesPorTipo, serieMensual, tasaDeAusentismo, type AusenciaAnalitica,
} from './ausentismo'

const a = (employee_id: string, fecha: string, tipo: string, departamentoId: string | null = 'd1'): AusenciaAnalitica =>
  ({ employee_id, fecha, tipo, departamentoId })

const R = { desde: '2026-03-01', hasta: '2026-03-31' }

describe('cuentaComoAusentismo', () => {
  it('cuentan permisos, incapacidad y faltas; no cuentan vacaciones ni home office', () => {
    for (const t of ['permiso_con_sueldo', 'permiso_sin_sueldo', 'incapacidad', 'falta_injustificada']) {
      expect(cuentaComoAusentismo(t)).toBe(true)
    }
    for (const t of ['vacaciones', 'home_office', 'otro_tipo_nuevo']) {
      expect(cuentaComoAusentismo(t)).toBe(false)
    }
  })
})

describe('diasDeAusentismo', () => {
  it('cuenta las filas del rango que cuentan, una fila es un día', () => {
    const filas = [
      a('1', '2026-03-02', 'incapacidad'),
      a('1', '2026-03-03', 'incapacidad'),
      a('2', '2026-03-04', 'vacaciones'),       // no cuenta
      a('3', '2026-02-28', 'incapacidad'),      // fuera del rango
      a('3', '2026-03-31', 'falta_injustificada'), // último día, entra
    ]
    expect(diasDeAusentismo(filas, R)).toBe(3)
  })
})

describe('tasaDeAusentismo', () => {
  it('días entre plantilla promedio por días hábiles', () => {
    expect(tasaDeAusentismo(10, 50, 20)).toBeCloseTo(0.01)
  })
  it('sin plantilla o sin días hábiles no hay tasa: null', () => {
    expect(tasaDeAusentismo(10, 0, 20)).toBeNull()
    expect(tasaDeAusentismo(10, 50, 0)).toBeNull()
  })
})

describe('serieMensual', () => {
  it('rellena con cero los meses sin ausencias y cuenta solo lo que cuenta dentro del rango', () => {
    const rango = { desde: '2026-01-15', hasta: '2026-03-10' }
    const filas = [
      a('1', '2026-01-20', 'incapacidad'),
      a('1', '2026-03-02', 'permiso_con_sueldo'),
      a('1', '2026-03-03', 'vacaciones'),       // no cuenta
      a('1', '2026-01-10', 'incapacidad'),      // antes del rango
    ]
    expect(serieMensual(filas, rango)).toEqual([
      { mes: '2026-01', dias: 1 },
      { mes: '2026-02', dias: 0 },
      { mes: '2026-03', dias: 1 },
    ])
  })
})

describe('desgloseAusenciasPorTipo', () => {
  it('separa lo que cuenta de lo que es contexto y omite los tipos sin días', () => {
    const filas = [
      a('1', '2026-03-02', 'incapacidad'),
      a('1', '2026-03-03', 'incapacidad'),
      a('2', '2026-03-04', 'vacaciones'),
    ]
    expect(desgloseAusenciasPorTipo(filas, R)).toEqual([
      { tipo: 'incapacidad', dias: 2, cuenta: true },
      { tipo: 'vacaciones', dias: 1, cuenta: false },
    ])
  })
})

describe('ausentismoPorDepartamento', () => {
  it('suma solo lo que cuenta, por departamento, de mayor a menor', () => {
    const filas = [
      a('1', '2026-03-02', 'incapacidad', 'd1'),
      a('2', '2026-03-02', 'incapacidad', 'd2'),
      a('2', '2026-03-03', 'incapacidad', 'd2'),
      a('3', '2026-03-03', 'vacaciones', 'd1'),    // no cuenta
      a('4', '2026-03-04', 'falta_injustificada', null),
    ]
    expect(ausentismoPorDepartamento(filas, R)).toEqual([
      { clave: 'd2', valor: 2 },
      { clave: 'd1', valor: 1 },
      { clave: null, valor: 1 },
    ])
  })
})

describe('incapacidadesPorTipo', () => {
  const inc = (tipo: string, desde: string, hasta: string, estado = 'registrada') =>
    ({ employee_id: '1', tipo, desde, hasta, estado })

  it('cuenta casos que tocan el rango y los días de solape (corridos)', () => {
    const r = incapacidadesPorTipo([inc('enfermedad', '2026-02-25', '2026-03-05')], R)
    expect(r).toEqual([{ tipo: 'enfermedad', casos: 1, dias: 5 }])
  })
  it('una incapacidad fuera del rango no cuenta', () => {
    expect(incapacidadesPorTipo([inc('enfermedad', '2026-04-01', '2026-04-05')], R)).toEqual([])
  })
  it('solo cuenta la registrada: ni reportada ni anulada', () => {
    expect(incapacidadesPorTipo([
      inc('enfermedad', '2026-03-02', '2026-03-03', 'reportada'),
      inc('enfermedad', '2026-03-02', '2026-03-03', 'anulada'),
    ], R)).toEqual([])
  })
  it('agrupa por tipo', () => {
    const r = incapacidadesPorTipo([
      inc('enfermedad', '2026-03-02', '2026-03-03'),
      inc('enfermedad', '2026-03-10', '2026-03-10'),
      inc('maternidad', '2026-03-01', '2026-03-31'),
    ], R)
    expect(r).toEqual([
      { tipo: 'maternidad', casos: 1, dias: 31 },
      { tipo: 'enfermedad', casos: 2, dias: 3 },
    ])
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/ausentismo.test.ts` → FAIL.

- [ ] **Step 3: Implementar** `lib/rrhh/analitica/ausentismo.ts`:

```ts
import { diasDelRango } from '@/lib/rrhh/calendario'
import { mesesDelRango } from './periodos'
import type { Desglose } from './plantilla'
import type { Rango } from './tipos'

/**
 * Ausentismo: lo que la gente deja de trabajar sin haberlo planeado como descanso.
 *
 * Cuentan los permisos (con y sin sueldo), la incapacidad y la falta injustificada. NO cuentan las
 * vacaciones ni el home office: las primeras son descanso planeado y el segundo no es ausencia. Se
 * muestran aparte, como contexto. La lista es explícita: un tipo nuevo que alguien agregue a la base
 * no entra al ausentismo hasta que se decida aquí.
 */
export const TIPOS_AUSENTISMO = [
  'permiso_con_sueldo', 'permiso_sin_sueldo', 'incapacidad', 'falta_injustificada',
] as const

export interface AusenciaAnalitica {
  employee_id: string
  fecha: string
  tipo: string
  departamentoId: string | null
}

export interface IncapacidadAnalitica {
  employee_id: string
  tipo: string
  desde: string
  hasta: string
  estado: string
}

export function cuentaComoAusentismo(tipo: string): boolean {
  return (TIPOS_AUSENTISMO as readonly string[]).includes(tipo)
}

const enRango = (f: string, r: Rango) => f >= r.desde && f <= r.hasta

/** `rrhh_ausencias` guarda una fila por día (y solo en días hábiles): contar filas es contar días. */
export function diasDeAusentismo(ausencias: readonly AusenciaAnalitica[], r: Rango): number {
  return ausencias.filter(a => cuentaComoAusentismo(a.tipo) && enRango(a.fecha, r)).length
}

/** Sin plantilla o sin días hábiles no hay base: `null`, nunca NaN ni infinito. */
export function tasaDeAusentismo(dias: number, plantillaPromedio: number, diasHabiles: number): number | null {
  const base = plantillaPromedio * diasHabiles
  return base > 0 ? dias / base : null
}

export function serieMensual(ausencias: readonly AusenciaAnalitica[], r: Rango): { mes: string; dias: number }[] {
  const porMes = new Map(mesesDelRango(r).map(m => [m, 0]))
  for (const a of ausencias) {
    if (!cuentaComoAusentismo(a.tipo) || !enRango(a.fecha, r)) continue
    const mes = a.fecha.slice(0, 7)
    porMes.set(mes, (porMes.get(mes) ?? 0) + 1)
  }
  return [...porMes].map(([mes, dias]) => ({ mes, dias }))
}

export function desgloseAusenciasPorTipo(
  ausencias: readonly AusenciaAnalitica[], r: Rango,
): { tipo: string; dias: number; cuenta: boolean }[] {
  const porTipo = new Map<string, number>()
  for (const a of ausencias) {
    if (enRango(a.fecha, r)) porTipo.set(a.tipo, (porTipo.get(a.tipo) ?? 0) + 1)
  }
  return [...porTipo]
    .map(([tipo, dias]) => ({ tipo, dias, cuenta: cuentaComoAusentismo(tipo) }))
    .sort((x, y) => Number(y.cuenta) - Number(x.cuenta) || y.dias - x.dias)
}

export function ausentismoPorDepartamento(ausencias: readonly AusenciaAnalitica[], r: Rango): Desglose[] {
  const porDepto = new Map<string | null, number>()
  for (const a of ausencias) {
    if (!cuentaComoAusentismo(a.tipo) || !enRango(a.fecha, r)) continue
    porDepto.set(a.departamentoId, (porDepto.get(a.departamentoId) ?? 0) + 1)
  }
  return [...porDepto].map(([clave, valor]) => ({ clave, valor })).sort((x, y) => y.valor - x.valor)
}

/**
 * Casos y días de incapacidad por tipo, solo la `registrada`. NO se lee ningún dato clínico: el tipo
 * (enfermedad, maternidad, riesgo profesional) es una categoría administrativa, no un diagnóstico.
 * Los días son corridos y solo los que caen dentro del rango.
 */
export function incapacidadesPorTipo(
  incapacidades: readonly IncapacidadAnalitica[], r: Rango,
): { tipo: string; casos: number; dias: number }[] {
  const porTipo = new Map<string, { casos: number; dias: number }>()
  for (const i of incapacidades) {
    if (i.estado !== 'registrada' || i.hasta < r.desde || i.desde > r.hasta) continue
    const solape = diasDelRango(i.desde > r.desde ? i.desde : r.desde, i.hasta < r.hasta ? i.hasta : r.hasta).length
    const previo = porTipo.get(i.tipo) ?? { casos: 0, dias: 0 }
    porTipo.set(i.tipo, { casos: previo.casos + 1, dias: previo.dias + solape })
  }
  return [...porTipo].map(([tipo, v]) => ({ tipo, ...v })).sort((x, y) => y.dias - x.dias)
}
```

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica/ausentismo.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica/ausentismo.ts lib/rrhh/analitica/ausentismo.test.ts
git commit -m "feat(rrhh): ausentismo e incapacidades de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 4: Vacaciones, contratos y desempeño

**Files:** Create `lib/rrhh/analitica/vacaciones.ts`, `lib/rrhh/analitica/contratos.ts`; Test `vacaciones.test.ts`, `contratos.test.ts` (mismo directorio).

**Interfaces:**
- Consumes: `Rango`, `Desglose`; `diferenciaEnDias` (`lib/rrhh/tablero`).
- Produces (`vacaciones.ts`): `UMBRAL_SALDO_DIAS = 30`; `VENTANA_VENCIMIENTO_DIAS = 90`; `SaldoAnalitico { employee_id: string; departamentoId: string | null; disponible: number; vencimiento: { numero: number; dias: number; fecha: string } | null }`; `saldoTotal(s)`; `saldoPorDepartamento(s): Desglose[]`; `porVencer(s, hoy, ventana?)`; `sobreUmbral(s, umbral?)`.
- Produces (`contratos.ts`): `ContratoAnalitico { employee_id: string; tipo: string; fecha_fin: string | null; vigente: boolean }`; `EvaluacionAnalitica { employee_id: string; estado: string; enviada_el: string | null; created_at: string }`; `ProcesoAnalitico { employee_id: string; tipo: string; estado: string }`; `cubetasDeVencimiento(c, hoy): { vencidos: number; d30: number; d60: number; d90: number; proximos: ContratoAnalitico[] }`; `evaluacionesDelPeriodo(e, r): { borrador: number; enviada: number; firmada: number }`; `evaluacionesSinFirmar(e, hoy, dias?): number`; `procesosEnCurso(p): { onboarding: number; offboarding: number }`.

- [ ] **Step 1: Tests que fallan**

`vacaciones.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  porVencer, saldoPorDepartamento, saldoTotal, sobreUmbral, UMBRAL_SALDO_DIAS, type SaldoAnalitico,
} from './vacaciones'

const s = (
  id: string, disponible: number, departamentoId: string | null = 'd1',
  vencimiento: SaldoAnalitico['vencimiento'] = null,
): SaldoAnalitico => ({ employee_id: id, departamentoId, disponible, vencimiento })

describe('saldos', () => {
  it('suma el total y por departamento, de mayor a menor', () => {
    const items = [s('1', 10, 'd1'), s('2', 5, 'd2'), s('3', 7, 'd1'), s('4', 2, null)]
    expect(saldoTotal(items)).toBe(24)
    expect(saldoPorDepartamento(items)).toEqual([
      { clave: 'd1', valor: 17 }, { clave: 'd2', valor: 5 }, { clave: null, valor: 2 },
    ])
  })
  it('un saldo negativo (adelanto) resta, no se esconde', () => {
    expect(saldoTotal([s('1', 10), s('2', -3)])).toBe(7)
  })
})

describe('sobreUmbral', () => {
  it('es estrictamente más que el umbral: 30 no, 31 sí', () => {
    expect(UMBRAL_SALDO_DIAS).toBe(30)
    const r = sobreUmbral([s('a', 30), s('b', 31), s('c', 12)])
    expect(r.map(x => x.employee_id)).toEqual(['b'])
  })
})

describe('porVencer', () => {
  const HOY = '2026-03-01'
  const v = (fecha: string) => ({ numero: 1, dias: 8, fecha })
  it('incluye hasta 90 días y excluye el 91', () => {
    const items = [
      s('hoy', 5, 'd1', v('2026-03-01')),
      s('90', 5, 'd1', v('2026-05-30')),   // +90 días
      s('91', 5, 'd1', v('2026-05-31')),   // +91 días
      s('sin', 5, 'd1', null),
    ]
    expect(porVencer(items, HOY).map(x => x.employee_id)).toEqual(['hoy', '90'])
  })
  it('ordena por fecha de vencimiento', () => {
    const items = [s('b', 5, 'd1', v('2026-04-10')), s('a', 5, 'd1', v('2026-03-10'))]
    expect(porVencer(items, HOY).map(x => x.employee_id)).toEqual(['a', 'b'])
  })
})
```

`contratos.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  cubetasDeVencimiento, evaluacionesDelPeriodo, evaluacionesSinFirmar, procesosEnCurso,
} from './contratos'

const HOY = '2026-03-01'
const c = (id: string, fecha_fin: string | null, vigente = true) =>
  ({ employee_id: id, tipo: 'temporal', fecha_fin, vigente })

describe('cubetasDeVencimiento', () => {
  it('reparte en 0-30, 31-60 y 61-90 días, con los bordes en su cubeta', () => {
    const r = cubetasDeVencimiento([
      c('hoy', '2026-03-01'),   // 0 días  → d30
      c('30', '2026-03-31'),    // 30 días → d30
      c('31', '2026-04-01'),    // 31 días → d60
      c('60', '2026-04-30'),    // 60 días → d60
      c('61', '2026-05-01'),    // 61 días → d90
      c('90', '2026-05-30'),    // 90 días → d90
      c('91', '2026-05-31'),    // 91 días → fuera
    ], HOY)
    expect({ d30: r.d30, d60: r.d60, d90: r.d90 }).toEqual({ d30: 2, d60: 2, d90: 2 })
    expect(r.proximos.map(x => x.employee_id)).toEqual(['hoy', '30', '31', '60', '61', '90'])
  })
  it('un contrato vigente cuya fecha ya pasó es "vencido sin cerrar"', () => {
    const r = cubetasDeVencimiento([c('a', '2026-02-27')], HOY)
    expect(r.vencidos).toBe(1)
    expect(r.proximos).toEqual([])
  })
  it('no cuenta los no vigentes ni los sin fecha de fin', () => {
    const r = cubetasDeVencimiento([c('a', '2026-03-10', false), c('b', null)], HOY)
    expect(r).toEqual({ vencidos: 0, d30: 0, d60: 0, d90: 0, proximos: [] })
  })
})

describe('evaluaciones', () => {
  const e = (estado: string, created_at: string, enviada_el: string | null = null) =>
    ({ employee_id: '1', estado, created_at, enviada_el })

  it('cuenta por estado las creadas dentro del rango', () => {
    const r = evaluacionesDelPeriodo([
      e('borrador', '2026-03-05T10:00:00Z'),
      e('enviada', '2026-03-10T10:00:00Z', '2026-03-12T10:00:00Z'),
      e('firmada', '2026-03-31T23:00:00Z'),
      e('firmada', '2026-04-01T00:00:00Z'),   // fuera
      e('borrador', '2026-02-28T23:59:59Z'),  // fuera
    ], { desde: '2026-03-01', hasta: '2026-03-31' })
    expect(r).toEqual({ borrador: 1, enviada: 1, firmada: 1 })
  })
  it('sin firmar hace más de 30 días: 30 no, 31 sí', () => {
    const items = [
      e('enviada', '2026-01-01T00:00:00Z', '2026-01-30T12:00:00Z'), // 30 días
      e('enviada', '2026-01-01T00:00:00Z', '2026-01-29T12:00:00Z'), // 31 días
      e('firmada', '2026-01-01T00:00:00Z', '2026-01-01T12:00:00Z'), // ya firmada
      e('borrador', '2026-01-01T00:00:00Z'),                        // ni enviada
    ]
    expect(evaluacionesSinFirmar(items, HOY)).toBe(1)
  })
})

describe('procesosEnCurso', () => {
  it('cuenta onboarding y offboarding abiertos o bloqueados', () => {
    const p = (tipo: string, estado: string) => ({ employee_id: '1', tipo, estado })
    expect(procesosEnCurso([
      p('onboarding', 'abierto'), p('onboarding', 'bloqueado'), p('offboarding', 'abierto'),
      p('onboarding', 'completado'), p('offboarding', 'cancelado'),
    ])).toEqual({ onboarding: 2, offboarding: 1 })
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/vacaciones.test.ts lib/rrhh/analitica/contratos.test.ts` → FAIL.

- [ ] **Step 3: Implementar**

`lib/rrhh/analitica/vacaciones.ts`:

```ts
import { diferenciaEnDias } from '@/lib/rrhh/tablero'
import type { Desglose } from './plantilla'

/** Más de esto es acumulación a vigilar. Constante a propósito: es una política de la empresa. */
export const UMBRAL_SALDO_DIAS = 30
export const VENTANA_VENCIMIENTO_DIAS = 90

/** Lo que la analítica necesita del saldo de una persona (se arma desde `SaldoDeColaborador`). */
export interface SaldoAnalitico {
  employee_id: string
  departamentoId: string | null
  disponible: number
  /** El primer vencimiento próximo, o `null` si no hay nada por vencerse. */
  vencimiento: { numero: number; dias: number; fecha: string } | null
}

export function saldoTotal(saldos: readonly SaldoAnalitico[]): number {
  return saldos.reduce((s, x) => s + x.disponible, 0)
}

export function saldoPorDepartamento(saldos: readonly SaldoAnalitico[]): Desglose[] {
  const porDepto = new Map<string | null, number>()
  for (const s of saldos) porDepto.set(s.departamentoId, (porDepto.get(s.departamentoId) ?? 0) + s.disponible)
  return [...porDepto].map(([clave, valor]) => ({ clave, valor })).sort((a, b) => b.valor - a.valor)
}

export function sobreUmbral(saldos: readonly SaldoAnalitico[], umbral = UMBRAL_SALDO_DIAS): SaldoAnalitico[] {
  return saldos.filter(s => s.disponible > umbral)
}

export function porVencer(
  saldos: readonly SaldoAnalitico[], hoy: string, ventana = VENTANA_VENCIMIENTO_DIAS,
): SaldoAnalitico[] {
  return saldos
    .filter(s => s.vencimiento !== null && diferenciaEnDias(hoy, s.vencimiento.fecha) <= ventana)
    .sort((a, b) => a.vencimiento!.fecha.localeCompare(b.vencimiento!.fecha))
}
```

`lib/rrhh/analitica/contratos.ts`:

```ts
import { diferenciaEnDias } from '@/lib/rrhh/tablero'
import type { Rango } from './tipos'

/**
 * Contratos por vencer, evaluaciones y procesos. NADA de compensación: `ContratoAnalitico` no tiene
 * campo de salario, y la consulta del servidor tampoco lo pide (ver columnas.ts).
 */
export interface ContratoAnalitico {
  employee_id: string
  tipo: string
  fecha_fin: string | null
  vigente: boolean
}

export interface EvaluacionAnalitica {
  employee_id: string
  estado: string
  enviada_el: string | null
  created_at: string
}

export interface ProcesoAnalitico {
  employee_id: string
  tipo: string
  estado: string
}

/**
 * Los contratos vigentes con fecha de fin, repartidos por cuánto falta: 0-30, 31-60 y 61-90 días.
 * Uno vigente cuya fecha ya pasó es un "vencido sin cerrar": un dato sucio que RRHH debe resolver.
 */
export function cubetasDeVencimiento(contratos: readonly ContratoAnalitico[], hoy: string) {
  let vencidos = 0, d30 = 0, d60 = 0, d90 = 0
  const proximos: ContratoAnalitico[] = []
  for (const c of contratos) {
    if (!c.vigente || !c.fecha_fin) continue
    const dias = diferenciaEnDias(hoy, c.fecha_fin)
    if (dias < 0) { vencidos++; continue }
    if (dias > 90) continue
    if (dias <= 30) d30++
    else if (dias <= 60) d60++
    else d90++
    proximos.push(c)
  }
  proximos.sort((a, b) => a.fecha_fin!.localeCompare(b.fecha_fin!))
  return { vencidos, d30, d60, d90, proximos }
}

/** `periodo` es texto libre en la base: se cuenta por la fecha de creación dentro del rango. */
export function evaluacionesDelPeriodo(evals: readonly EvaluacionAnalitica[], r: Rango) {
  const cuenta = { borrador: 0, enviada: 0, firmada: 0 }
  for (const e of evals) {
    const dia = e.created_at.slice(0, 10)
    if (dia < r.desde || dia > r.hasta) continue
    if (e.estado === 'borrador' || e.estado === 'enviada' || e.estado === 'firmada') cuenta[e.estado]++
  }
  return cuenta
}

/** Enviadas y sin firmar hace MÁS de `dias` días (30 días justos todavía no cuentan). */
export function evaluacionesSinFirmar(evals: readonly EvaluacionAnalitica[], hoy: string, dias = 30): number {
  return evals.filter(
    e => e.estado === 'enviada' && e.enviada_el && diferenciaEnDias(e.enviada_el.slice(0, 10), hoy) > dias,
  ).length
}

export function procesosEnCurso(procesos: readonly ProcesoAnalitico[]) {
  const cuenta = { onboarding: 0, offboarding: 0 }
  for (const p of procesos) {
    if (p.estado !== 'abierto' && p.estado !== 'bloqueado') continue
    if (p.tipo === 'onboarding' || p.tipo === 'offboarding') cuenta[p.tipo]++
  }
  return cuenta
}
```

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica` → PASS (todos los módulos).
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica
git commit -m "feat(rrhh): saldos, contratos, evaluaciones y procesos de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 5: Verificar y abrir el PR 1

- [ ] **Step 1:** Verificación en worktree limpio (`N=1`, ver "Procedimiento de verificación").
- [ ] **Step 2:** Push y PR.

```bash
env -u GITHUB_TOKEN git -c credential.helper=manager push -u origin docs/analitica-rrhh-spec
env -u GITHUB_TOKEN gh pr create --base main --title "feat(rrhh): cálculo puro de la analítica — periodos, plantilla, ausentismo, vacaciones, contratos (B1, 1/4)" --body "$(cat <<'EOF'
PR 1 de 4 del paquete B1 (spec y plan incluidos en `docs/superpowers/`).

- `lib/rrhh/analitica/`: periodos y rangos, variaciones, plantilla y movimiento, ausentismo, saldos, contratos, evaluaciones y procesos. Todo puro y con tests.
- Solo agrega; no hay migraciones ni pantallas todavía.

Verificado en worktree limpio: lint, vitest (solo los 4 fallos preexistentes de rrhh/edicion) y build.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

# PR 2 — Servidor y agregador

Rama: `feat/analitica-servidor` desde `docs/analitica-rrhh-spec` (apilada sobre el PR 1). Título: `feat(rrhh): consultas con alcance y agregador de la analítica (B1, 2/4)`.

### Task 6: Columnas y filtro por conjunto

**Files:**
- Create: `lib/rrhh/analitica/columnas.ts`, `lib/rrhh/analitica/conjunto.ts`
- Test: `lib/rrhh/analitica/columnas.test.ts`, `lib/rrhh/analitica/conjunto.test.ts`

**Interfaces:**
- Produces (`columnas.ts`): `COLUMNAS_INCAPACIDAD`, `COLUMNAS_CONTRATO`, `COLUMNAS_EVALUACION`, `COLUMNAS_PROCESO` (strings de columnas separadas por coma) y `COLUMNAS_PROHIBIDAS: readonly string[]`.
- Produces (`conjunto.ts`): `idsDelConjunto(personas: readonly { id: string }[]): Set<string>`; `soloDelConjunto<T extends { employee_id: string }>(filas: readonly T[], ids: ReadonlySet<string>): T[]`.

- [ ] **Step 1: Tests que fallan**

`columnas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  COLUMNAS_CONTRATO, COLUMNAS_EVALUACION, COLUMNAS_INCAPACIDAD, COLUMNAS_PROCESO, COLUMNAS_PROHIBIDAS,
} from './columnas'

const TODAS = { COLUMNAS_INCAPACIDAD, COLUMNAS_CONTRATO, COLUMNAS_EVALUACION, COLUMNAS_PROCESO }

describe('las columnas que la analítica pide', () => {
  for (const [nombre, lista] of Object.entries(TODAS)) {
    it(`${nombre} es una lista explícita, sin comodín`, () => {
      expect(lista).not.toContain('*')
      expect(lista.split(',').length).toBeGreaterThan(2)
    })
    it(`${nombre} no incluye salario, diagnóstico ni texto libre`, () => {
      for (const columna of lista.split(',')) {
        for (const prohibida of COLUMNAS_PROHIBIDAS) expect(columna).not.toContain(prohibida)
      }
    })
  }

  it('la lista de prohibidas cubre compensación, datos clínicos y texto libre', () => {
    for (const p of ['salario', 'moneda', 'diagnostico', 'medico', 'centro_medico', 'notas', 'motivo', 'comentario']) {
      expect(COLUMNAS_PROHIBIDAS).toContain(p)
    }
  })

})
```


`conjunto.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { idsDelConjunto, soloDelConjunto } from './conjunto'

describe('soloDelConjunto', () => {
  const ids = idsDelConjunto([{ id: 'a' }, { id: 'b' }])
  it('deja pasar solo las filas de personas del conjunto', () => {
    const filas = [
      { employee_id: 'a', x: 1 }, { employee_id: 'z', x: 2 }, { employee_id: 'b', x: 3 },
    ]
    expect(soloDelConjunto(filas, ids)).toEqual([{ employee_id: 'a', x: 1 }, { employee_id: 'b', x: 3 }])
  })
  it('con el conjunto vacío no pasa nada: vacío es vacío, no "sin filtro"', () => {
    expect(soloDelConjunto([{ employee_id: 'a' }], idsDelConjunto([]))).toEqual([])
  })
  it('no muta la entrada', () => {
    const filas = [{ employee_id: 'z' }]
    soloDelConjunto(filas, ids)
    expect(filas).toHaveLength(1)
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/columnas.test.ts lib/rrhh/analitica/conjunto.test.ts` → FAIL (módulos inexistentes).

- [ ] **Step 3: Implementar**

`columnas.ts`:

```ts
/**
 * Las columnas que la analítica lee de cada tabla satélite. Enumeradas a mano, nunca `select('*')`:
 * el día que alguien agregue una columna sensible a una de estas tablas, la analítica no la arrastra.
 *
 * Quedan FUERA a propósito: salario y moneda (compensación), diagnóstico, médico y centro médico
 * (salud) y cualquier texto libre (notas, motivos, comentarios).
 */
export const COLUMNAS_INCAPACIDAD = 'id,employee_id,tipo,desde,hasta,estado'
export const COLUMNAS_CONTRATO = 'id,employee_id,tipo,fecha_fin,vigente'
export const COLUMNAS_EVALUACION = 'id,employee_id,estado,enviada_el,created_at'
export const COLUMNAS_PROCESO = 'id,employee_id,tipo,estado'

export const COLUMNAS_PROHIBIDAS: readonly string[] = [
  'salario', 'moneda', 'diagnostico', 'medico', 'centro_medico', 'boleta', 'notas', 'motivo',
  'comentario', 'plan_accion',
]
```

`conjunto.ts`:

```ts
/**
 * El conjunto de personas que ESTA persona puede ver: el resultado de `getColaboradores(ámbito,
 * alcance)`. Toda lectura de una tabla satélite se filtra por él en memoria, además de aplicar el
 * alcance en la consulta, porque no todas las lecturas existentes aplican el ámbito de empresa.
 */
export function idsDelConjunto(personas: readonly { id: string }[]): Set<string> {
  return new Set(personas.map(p => p.id))
}

/** Un conjunto vacío deja pasar NADA. Nunca se interpreta como "sin filtro". */
export function soloDelConjunto<T extends { employee_id: string }>(
  filas: readonly T[], ids: ReadonlySet<string>,
): T[] {
  return filas.filter(f => ids.has(f.employee_id))
}
```

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica` → PASS.
- [ ] **Step 5: Commit**

```bash
git switch -c feat/analitica-servidor
git add lib/rrhh/analitica
git commit -m "feat(rrhh): columnas permitidas y filtro por conjunto de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 7: El agregador `armarAnalitica`

**Files:**
- Create: `lib/rrhh/analitica/analitica.ts`
- Test: `lib/rrhh/analitica/analitica.test.ts`

**Interfaces:**
- Consumes: todos los módulos de las Tasks 1–4.
- Produces: `Par { actual: number | null; anterior: number | null }`; `Etiquetado { clave: string | null; etiqueta: string; valor: number }`; `FueraHoy { colaborador: string; tipos: string[] }`; `EntradaAnalitica`; `DatosAnalitica`; `armarAnalitica(e: EntradaAnalitica): DatosAnalitica`.

```ts
export interface EntradaAnalitica {
  hoy: string
  rango: Rango
  comparar: boolean
  personas: PersonaAnalitica[]          // del conjunto, con inactivos
  ausencias: AusenciaAnalitica[]        // ya filtradas por el conjunto; cubren también el periodo anterior
  incapacidades: IncapacidadAnalitica[]
  saldos: SaldoAnalitico[]
  contratos: ContratoAnalitico[]
  evaluaciones: EvaluacionAnalitica[]
  procesos: ProcesoAnalitico[]
  feriados: ReadonlySet<string>
  fueraHoy: FueraHoy[]
  nombresDepartamento: ReadonlyMap<string, string>
  nombresEmpresa: ReadonlyMap<string, string>
  consolidado: boolean
}
```

- [ ] **Step 1: Test que falla** (`analitica.test.ts`)

```ts
import { describe, it, expect } from 'vitest'
import { armarAnalitica, type EntradaAnalitica } from './analitica'
import type { PersonaAnalitica } from './tipos'

const p = (id: string, start: string, end: string | null = null, x: Partial<PersonaAnalitica> = {}): PersonaAnalitica => ({
  id, empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: 'activo',
  start_date: start, end_date: end, ...x,
})

const base = (extra: Partial<EntradaAnalitica> = {}): EntradaAnalitica => ({
  hoy: '2026-03-20',
  rango: { desde: '2026-03-01', hasta: '2026-03-31' },
  comparar: true,
  personas: [
    p('A', '2025-01-01'), p('B', '2025-01-01', '2026-03-10'), p('C', '2026-03-05'),
    p('D', '2026-03-31'), p('E', '2024-01-01', '2026-03-31'), p('F', '2026-04-01'),
  ],
  ausencias: [], incapacidades: [], saldos: [], contratos: [], evaluaciones: [], procesos: [],
  feriados: new Set(), fueraHoy: [],
  nombresDepartamento: new Map([['d1', 'Operaciones']]),
  nombresEmpresa: new Map([['e1', 'MPL']]),
  consolidado: false,
  ...extra,
})

describe('armarAnalitica — plantilla', () => {
  it('calcula inicial, final, altas, bajas y rotación del periodo', () => {
    const d = armarAnalitica(base())
    expect(d.plantilla.inicial).toBe(3)
    expect(d.plantilla.final).toBe(3)
    expect(d.plantilla.altas.actual).toBe(2)
    expect(d.plantilla.bajas.actual).toBe(2)
    expect(d.plantilla.rotacion.actual).toBeCloseTo(2 / 3)
  })
  it('compara con el periodo anterior de igual duración solo si se pide', () => {
    expect(armarAnalitica(base()).anterior).toEqual({ desde: '2026-01-29', hasta: '2026-02-28' })
    const sin = armarAnalitica(base({ comparar: false }))
    expect(sin.anterior).toBeNull()
    expect(sin.plantilla.altas.anterior).toBeNull()
  })
  it('el desglose por empresa existe solo en el consolidado', () => {
    expect(armarAnalitica(base()).plantilla.porEmpresa).toBeNull()
    const c = armarAnalitica(base({ consolidado: true }))
    expect(c.plantilla.porEmpresa).toEqual([{ clave: 'e1', etiqueta: 'MPL', valor: 3 }])
  })
  it('etiqueta los departamentos y marca "Sin departamento" cuando falta', () => {
    const d = armarAnalitica(base({ personas: [p('A', '2025-01-01'), p('B', '2025-01-01', null, { departamento_id: null })] }))
    expect(d.plantilla.porDepartamento.map(x => x.etiqueta).sort()).toEqual(['Operaciones', 'Sin departamento'])
  })
  it('cuenta los inactivos sin fecha de baja y no los pone en la plantilla', () => {
    const d = armarAnalitica(base({ personas: [p('A', '2020-01-01', null, { estado_laboral: 'inactivo' })] }))
    expect(d.plantilla.datosIncompletos).toBe(1)
    expect(d.plantilla.final).toBe(0)
  })
})

describe('armarAnalitica — sin base de cálculo', () => {
  it('sin personas la rotación y la tasa son null, y nada es NaN ni infinito', () => {
    const d = armarAnalitica(base({ personas: [] }))
    expect(d.plantilla.rotacion.actual).toBeNull()
    expect(d.ausentismo.tasa.actual).toBeNull()
    const json = JSON.stringify(d)
    expect(json).not.toMatch(/NaN|Infinity/)
  })
})

describe('armarAnalitica — ausentismo', () => {
  it('suma días y tasa del periodo y del anterior con los feriados descontados', () => {
    const d = armarAnalitica(base({
      ausencias: [
        { employee_id: 'A', fecha: '2026-03-03', tipo: 'incapacidad', departamentoId: 'd1' },
        { employee_id: 'A', fecha: '2026-02-10', tipo: 'incapacidad', departamentoId: 'd1' }, // periodo anterior
        { employee_id: 'A', fecha: '2026-03-04', tipo: 'vacaciones', departamentoId: 'd1' },  // no cuenta
      ],
    }))
    expect(d.ausentismo.diasAusencia.actual).toBe(1)
    expect(d.ausentismo.diasAusencia.anterior).toBe(1)
    expect(d.ausentismo.diasHabiles).toBe(22) // marzo 2026 tiene 22 días hábiles sin feriados
    expect(d.ausentismo.tasa.actual).toBeCloseTo(1 / (3 * 22))
  })
})

describe('armarAnalitica — vacaciones, contratos y desempeño', () => {
  it('calcula saldos, vencimientos y umbral', () => {
    const d = armarAnalitica(base({
      saldos: [
        { employee_id: 'A', departamentoId: 'd1', disponible: 31, vencimiento: { numero: 1, dias: 5, fecha: '2026-04-01' } },
        { employee_id: 'C', departamentoId: 'd1', disponible: 10, vencimiento: null },
      ],
    }))
    expect(d.vacaciones.total).toBe(41)
    expect(d.vacaciones.sobreUmbral).toBe(1)
    expect(d.vacaciones.porVencer).toBe(1)
  })
  it('lleva contratos, evaluaciones y procesos', () => {
    const d = armarAnalitica(base({
      contratos: [{ employee_id: 'A', tipo: 'temporal', fecha_fin: '2026-03-25', vigente: true }],
      procesos: [{ employee_id: 'C', tipo: 'onboarding', estado: 'abierto' }],
    }))
    expect(d.contratos.d30).toBe(1)
    expect(d.contratos.procesos).toEqual({ onboarding: 1, offboarding: 0 })
  })
})

describe('armarAnalitica — nada de compensación', () => {
  it('ninguna clave del resultado habla de salario, diagnóstico ni datos clínicos', () => {
    const json = JSON.stringify(armarAnalitica(base()))
    for (const prohibida of ['salario', 'moneda', 'diagnostico', 'medico', 'centro_medico']) {
      expect(json.toLowerCase()).not.toContain(prohibida)
    }
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/analitica.test.ts` → FAIL.

- [ ] **Step 3: Implementar** `lib/rrhh/analitica/analitica.ts`:

```ts
import {
  ausentismoPorDepartamento, desgloseAusenciasPorTipo, diasDeAusentismo, incapacidadesPorTipo,
  serieMensual, tasaDeAusentismo, type AusenciaAnalitica, type IncapacidadAnalitica,
} from './ausentismo'
import {
  cubetasDeVencimiento, evaluacionesDelPeriodo, evaluacionesSinFirmar, procesosEnCurso,
  type ContratoAnalitico, type EvaluacionAnalitica, type ProcesoAnalitico,
} from './contratos'
import { diasHabiles, periodoAnterior } from './periodos'
import {
  altasEn, antiguedadPromedioMeses, bajasEn, datosIncompletos, desglosarPlantilla, plantillaFinal,
  plantillaInicial, plantillaPromedio, rotacion, type Desglose,
} from './plantilla'
import type { PersonaAnalitica, Rango } from './tipos'
import {
  porVencer, saldoPorDepartamento, saldoTotal, sobreUmbral, type SaldoAnalitico,
} from './vacaciones'

/**
 * El agregador: recibe datos YA filtrados por el conjunto de personas del usuario y devuelve todo
 * lo que la pantalla (y el CSV) necesitan. Es puro: no consulta nada, así que cada número se puede
 * probar sin base de datos. El alcance se aplica ANTES, en `analitica-server.ts`.
 */
export interface Par {
  actual: number | null
  anterior: number | null
}

export interface Etiquetado {
  clave: string | null
  etiqueta: string
  valor: number
}

export interface FueraHoy {
  colaborador: string
  tipos: string[]
}

export interface EntradaAnalitica {
  hoy: string
  rango: Rango
  comparar: boolean
  personas: PersonaAnalitica[]
  ausencias: AusenciaAnalitica[]
  incapacidades: IncapacidadAnalitica[]
  saldos: SaldoAnalitico[]
  contratos: ContratoAnalitico[]
  evaluaciones: EvaluacionAnalitica[]
  procesos: ProcesoAnalitico[]
  feriados: ReadonlySet<string>
  fueraHoy: FueraHoy[]
  nombresDepartamento: ReadonlyMap<string, string>
  nombresEmpresa: ReadonlyMap<string, string>
  consolidado: boolean
}

export interface DatosAnalitica {
  hoy: string
  rango: Rango
  anterior: Rango | null
  plantilla: {
    inicial: number
    final: number
    altas: Par
    bajas: Par
    rotacion: Par
    promedio: Par
    antiguedadMeses: number | null
    porDepartamento: Etiquetado[]
    porSede: Etiquetado[]
    porEmpresa: Etiquetado[] | null
    datosIncompletos: number
  }
  ausentismo: {
    tasa: Par
    diasAusencia: Par
    diasHabiles: number
    serie: { mes: string; dias: number }[]
    porDepartamento: Etiquetado[]
    porTipo: { tipo: string; dias: number; cuenta: boolean }[]
    incapacidades: { tipo: string; casos: number; dias: number }[]
    fueraHoy: FueraHoy[]
  }
  vacaciones: {
    total: number
    porDepartamento: Etiquetado[]
    sobreUmbral: number
    porVencer: number
    listaSobreUmbral: { employee_id: string; disponible: number }[]
    listaPorVencer: { employee_id: string; dias: number; fecha: string }[]
  }
  contratos: {
    vencidos: number
    d30: number
    d60: number
    d90: number
    evaluaciones: { borrador: number; enviada: number; firmada: number }
    evaluacionesSinFirmar: number
    procesos: { onboarding: number; offboarding: number }
  }
}

function etiquetar(
  desglose: readonly Desglose[], nombres: ReadonlyMap<string, string> | null, sinClave: string,
): Etiquetado[] {
  return desglose.map(d => ({
    clave: d.clave,
    etiqueta: d.clave === null ? sinClave : (nombres?.get(d.clave) ?? d.clave),
    valor: d.valor,
  }))
}

export function armarAnalitica(e: EntradaAnalitica): DatosAnalitica {
  const anterior = e.comparar ? periodoAnterior(e.rango) : null
  const par = (f: (r: Rango) => number | null): Par => ({
    actual: f(e.rango),
    anterior: anterior ? f(anterior) : null,
  })

  const promedio = (r: Rango) => plantillaPromedio(e.personas, r)
  const dias = (r: Rango) => diasDeAusentismo(e.ausencias, r)

  return {
    hoy: e.hoy,
    rango: e.rango,
    anterior,
    plantilla: {
      inicial: plantillaInicial(e.personas, e.rango),
      final: plantillaFinal(e.personas, e.rango),
      altas: par(r => altasEn(e.personas, r).length),
      bajas: par(r => bajasEn(e.personas, r).length),
      rotacion: par(r => rotacion(bajasEn(e.personas, r).length, promedio(r))),
      promedio: par(promedio),
      antiguedadMeses: antiguedadPromedioMeses(e.personas, e.rango.hasta),
      porDepartamento: etiquetar(
        desglosarPlantilla(e.personas, e.rango.hasta, 'departamento_id'), e.nombresDepartamento, 'Sin departamento',
      ),
      porSede: etiquetar(desglosarPlantilla(e.personas, e.rango.hasta, 'sede'), null, 'Sin sede'),
      porEmpresa: e.consolidado
        ? etiquetar(desglosarPlantilla(e.personas, e.rango.hasta, 'empresa_id'), e.nombresEmpresa, 'Sin empresa')
        : null,
      datosIncompletos: datosIncompletos(e.personas),
    },
    ausentismo: {
      tasa: par(r => tasaDeAusentismo(dias(r), promedio(r), diasHabiles(r, e.feriados))),
      diasAusencia: par(dias),
      diasHabiles: diasHabiles(e.rango, e.feriados),
      serie: serieMensual(e.ausencias, e.rango),
      porDepartamento: etiquetar(
        ausentismoPorDepartamento(e.ausencias, e.rango), e.nombresDepartamento, 'Sin departamento',
      ),
      porTipo: desgloseAusenciasPorTipo(e.ausencias, e.rango),
      incapacidades: incapacidadesPorTipo(e.incapacidades, e.rango),
      fueraHoy: e.fueraHoy,
    },
    vacaciones: {
      total: saldoTotal(e.saldos),
      porDepartamento: etiquetar(saldoPorDepartamento(e.saldos), e.nombresDepartamento, 'Sin departamento'),
      sobreUmbral: sobreUmbral(e.saldos).length,
      porVencer: porVencer(e.saldos, e.hoy).length,
      listaSobreUmbral: sobreUmbral(e.saldos).map(s => ({ employee_id: s.employee_id, disponible: s.disponible })),
      listaPorVencer: porVencer(e.saldos, e.hoy).map(s => ({
        employee_id: s.employee_id, dias: s.vencimiento!.dias, fecha: s.vencimiento!.fecha,
      })),
    },
    contratos: (() => {
      const c = cubetasDeVencimiento(e.contratos, e.hoy)
      return {
        vencidos: c.vencidos, d30: c.d30, d60: c.d60, d90: c.d90,
        evaluaciones: evaluacionesDelPeriodo(e.evaluaciones, e.rango),
        evaluacionesSinFirmar: evaluacionesSinFirmar(e.evaluaciones, e.hoy),
        procesos: procesosEnCurso(e.procesos),
      }
    })(),
  }
}
```

> Nota para el ejecutor: `listaSobreUmbral` y `listaPorVencer` llevan `employee_id`; la pantalla los traduce a nombres con la lista de colaboradores que ya tiene el servidor (ver Task 8, `nombresDePersonas`). El agregador no ve nombres de personas.

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica/analitica.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica/analitica.ts lib/rrhh/analitica/analitica.test.ts
git commit -m "feat(rrhh): agregador puro de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 8: El servidor `getAnalitica`

**Files:**
- Create: `lib/rrhh/analitica/analitica-server.ts`
- Modify: `lib/rrhh/analitica/columnas.test.ts` (agregar el test que lee el fuente del servidor)

**Interfaces:**
- Consumes: `armarAnalitica` y tipos (Task 7); `COLUMNAS_*` (Task 6); `idsDelConjunto`, `soloDelConjunto` (Task 6); `ventanasMensuales`, `periodoAnterior` (Task 1); de `lib/rrhh`: `getColaboradores` (`queries`), `getAusenciasDelRango`, `getFeriados` (`solicitudes`), `getSaldosDelPadron` (`saldo-server`), `proximoVencimiento` (`saldo`), `ausentesHoy` (`tablero`), `velarAjenas` (`calendario`), `aplicarAlcance`, `Alcance` (`alcance`), `ClienteRrhh` (`cliente`); `Ambito`, `esConsolidado` (`lib/empresas/ambito`); `Empresa` (`lib/empresas/types`).
- Produces: `getAnalitica(ctx: ContextoAnalitica, params: { rango: Rango; comparar: boolean; hoy: string }): Promise<DatosAnalitica & { nombresDePersonas: Record<string, string> }>` con `ContextoAnalitica { ambito: Ambito; alcance: Alcance; empresas: Empresa[]; miEmployeeId: string | null }`.

Este módulo toca la base y no se puede probar con vitest (no hay mocks de Supabase en el repo): su seguridad descansa en las funciones puras probadas (`soloDelConjunto`, columnas, agregador) y en el test de fuente de la Task 6.

- [ ] **Step 1: Escribir el módulo**

```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { esConsolidado, nombresDeEmpresa, type Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { aplicarAlcance, type Alcance } from '../alcance'
import { velarAjenas } from '../calendario'
import type { ClienteRrhh } from '../cliente'
import { getColaboradores } from '../queries'
import { proximoVencimiento } from '../saldo'
import { getSaldosDelPadron } from '../saldo-server'
import { getAusenciasDelRango, getFeriados } from '../solicitudes'
import { ausentesHoy } from '../tablero'
import { armarAnalitica, type DatosAnalitica, type FueraHoy } from './analitica'
import type { AusenciaAnalitica, IncapacidadAnalitica } from './ausentismo'
import {
  COLUMNAS_CONTRATO, COLUMNAS_EVALUACION, COLUMNAS_INCAPACIDAD, COLUMNAS_PROCESO,
} from './columnas'
import { idsDelConjunto, soloDelConjunto } from './conjunto'
import type { ContratoAnalitico, EvaluacionAnalitica, ProcesoAnalitico } from './contratos'
import { periodoAnterior, ventanasMensuales } from './periodos'
import type { Rango } from './tipos'
import type { SaldoAnalitico } from './vacaciones'

export interface ContextoAnalitica {
  ambito: Ambito
  alcance: Alcance
  empresas: Empresa[]
  /** El id del colaborador de quien mira, para velar los motivos sensibles ajenos. */
  miEmployeeId: string | null
}

export interface ParametrosAnalitica {
  rango: Rango
  comparar: boolean
  hoy: string
}

export type ResultadoAnalitica = DatosAnalitica & { nombresDePersonas: Record<string, string> }

/**
 * Lee con ámbito y alcance y entrega el resultado ya armado.
 *
 * Dos cerrojos, a propósito:
 *  1. Cada consulta aplica el ALCANCE (`aplicarAlcance`).
 *  2. Lo leído se filtra en memoria por el conjunto de ids de `getColaboradores(ámbito, alcance)`.
 *     Hace falta porque `getAusenciasDelRango` y las tablas satélite NO aplican el ámbito de
 *     empresa: con alcance `todos` en una sola empresa traerían filas de las demás.
 * Una lectura que falla lanza: nunca se convierte en lista vacía, porque "no hay datos" y "la
 * consulta falló" no pueden verse igual en un tablero.
 */
export async function getAnalitica(
  ctx: ContextoAnalitica, params: ParametrosAnalitica,
): Promise<ResultadoAnalitica> {
  const { ambito, alcance } = ctx
  const { rango, comparar, hoy } = params
  const anterior = comparar ? periodoAnterior(rango) : null
  const desdeConsulta = anterior ? anterior.desde : rango.desde

  const personas = await getColaboradores(ambito, alcance, { incluirInactivos: true })
  const ids = idsDelConjunto(personas)

  const cliente = getSupabase() as unknown as ClienteRrhh
  const leer = async <T extends { employee_id: string }>(
    tabla: string, columnas: string, filtrar: (q: any) => any = q => q, // eslint-disable-line @typescript-eslint/no-explicit-any
  ): Promise<T[]> => {
    let q = cliente.from(tabla).select(columnas)
    q = filtrar(q)
    q = aplicarAlcance(q, alcance, 'employee_id')
    const { data, error } = await q
    if (error) throw new Error(`No se pudo leer ${tabla} para la analítica: ${error.message}`)
    return soloDelConjunto((data ?? []) as unknown as T[], ids)
  }

  const ventanas = ventanasMensuales({ desde: desdeConsulta, hasta: rango.hasta })
  const [
    ausenciasPorVentana, ausenciasHoy, incapacidades, contratos, evaluaciones, procesos, feriados,
    saldosMapa,
  ] = await Promise.all([
    Promise.all(ventanas.map(v => getAusenciasDelRango(alcance, v.desde, v.hasta))),
    getAusenciasDelRango(alcance, hoy, hoy),
    leer<IncapacidadAnalitica & { employee_id: string }>(
      'rrhh_incapacidades', COLUMNAS_INCAPACIDAD,
      q => q.eq('estado', 'registrada').not('hasta', 'lt', desdeConsulta).not('desde', 'gt', rango.hasta),
    ),
    leer<ContratoAnalitico>('rrhh_contratos', COLUMNAS_CONTRATO, q => q.eq('vigente', true)),
    leer<EvaluacionAnalitica>('rrhh_evaluaciones', COLUMNAS_EVALUACION),
    leer<ProcesoAnalitico>('rrhh_procesos', COLUMNAS_PROCESO, q => q.in('estado', ['abierto', 'bloqueado'])),
    getFeriados(),
    getSaldosDelPadron(rango.hasta > hoy ? hoy : rango.hasta, ambito),
  ])

  const ausencias: AusenciaAnalitica[] = soloDelConjunto(ausenciasPorVentana.flat(), ids).map(a => ({
    employee_id: a.employee_id, fecha: a.fecha, tipo: a.tipo, departamentoId: a.departamentoId,
  }))

  // Quién está fuera hoy. Con alcance de equipo los motivos sensibles ajenos se velan en el
  // SERVIDOR (velarAjenas): velar en el componente dejaría el tipo real viajando en el HTML.
  const deHoy = soloDelConjunto(ausenciasHoy, ids)
  const visibles = alcance.tipo === 'equipo' && ctx.miEmployeeId ? velarAjenas(deHoy, ctx.miEmployeeId) : deHoy
  const fueraHoy: FueraHoy[] = ausentesHoy(visibles, hoy, ctx.miEmployeeId)
    .map(x => ({ colaborador: x.colaborador, tipos: x.tipos }))

  const departamentoDe = new Map(personas.map(p => [p.id, p.departamento_id]))
  const saldos: SaldoAnalitico[] = []
  for (const id of ids) {
    const s = saldosMapa.get(id)
    if (!s) continue
    saldos.push({
      employee_id: id,
      departamentoId: departamentoDe.get(id) ?? null,
      disponible: s.saldo.disponible,
      vencimiento: proximoVencimiento(s.saldo),
    })
  }

  // Los nombres de departamento salen del padrón ya leído: un departamento sin nadie no aparece.
  const nombresDepartamento = await nombresDeDepartamentos(cliente, personas.map(p => p.departamento_id))

  const datos = armarAnalitica({
    hoy, rango, comparar,
    personas, ausencias,
    incapacidades,
    saldos, contratos, evaluaciones, procesos,
    feriados: feriados.fechas,
    fueraHoy,
    nombresDepartamento,
    nombresEmpresa: nombresDeEmpresa(ctx.empresas),
    consolidado: esConsolidado(ambito),
  })

  return {
    ...datos,
    nombresDePersonas: Object.fromEntries(personas.map(p => [p.id, `${p.first_name} ${p.last_name}`])),
  }
}

async function nombresDeDepartamentos(
  cliente: ClienteRrhh, ids: readonly (string | null)[],
): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((i): i is string => !!i))]
  if (unicos.length === 0) return new Map()
  const { data, error } = await cliente.from('rrhh_departamentos').select('id,nombre').in('id', unicos)
  if (error) throw new Error(`No se pudieron leer los departamentos para la analítica: ${error.message}`)
  return new Map(((data ?? []) as unknown as { id: string; nombre: string }[]).map(d => [d.id, d.nombre]))
}
```

> Si el compilador rechaza el tipo de `q` (el repo castea a `ClienteRrhh` para esto), seguir el mismo patrón que `getProcesos` en `lib/rrhh/procesos-server.ts`; no cambiar la lógica de los dos cerrojos.

- [ ] **Step 2: Test del fuente del servidor.** En `lib/rrhh/analitica/columnas.test.ts` agregar arriba `import { readFileSync } from 'node:fs'` e `import path from 'node:path'` y, dentro del `describe`, este test. Si algo prohibido se coló en el servidor, falla aquí y se corrige el servidor:

```ts
  it('el servidor no menciona ninguna columna prohibida ni pide select(*)', () => {
    const fuente = readFileSync(path.join(process.cwd(), 'lib/rrhh/analitica/analitica-server.ts'), 'utf8')
    for (const p of COLUMNAS_PROHIBIDAS) expect(fuente).not.toContain(p)
    expect(fuente).not.toMatch(/select\(\s*['"`]\*['"`]/)
  })
```

- [ ] **Step 3: Correr**

Run: `npx vitest run lib/rrhh/analitica && npm run lint`
Expected: PASS y lint sin errores. Si el test del servidor falla por una palabra prohibida (p. ej. un comentario que menciona "diagnostico"), reescribir el comentario, no relajar el test.

- [ ] **Step 4:** Verificación de tipos con el build: `npm run build` (en el worktree limpio, ver Task 9). `tsc` solo no basta.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica
git commit -m "feat(rrhh): getAnalitica con ámbito, alcance y filtro por conjunto

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 9: Verificar y abrir el PR 2

- [ ] **Step 1:** Verificación en worktree limpio (`N=2`).
- [ ] **Step 2:** Push de `feat/analitica-servidor` y `gh pr create --base docs/analitica-rrhh-spec --title "feat(rrhh): consultas con alcance y agregador de la analítica (B1, 2/4)"`. En el cuerpo: los dos cerrojos, que no hay pantalla todavía, y la brecha previa de `getAusenciasDelRango` (ver Desvío 3).

---

# PR 3 — Pantalla

**Antes de empezar:** comprobar la dependencia del paquete A (sección "Dependencia del paquete A"). Rama: `feat/analitica-pantalla` desde `feat/analitica-servidor`. Título: `feat(rrhh): pantalla de analítica con pestañas y periodo (B1, 3/4)`.

### Task 10: Entrada en el menú

**Files:** Modify `lib/rrhh/menu.ts`, `lib/rrhh/menu.test.ts`, `components/rrhh/sidebar.tsx`.

- [ ] **Step 1: Test que falla.** En `menu.test.ts`, dentro de `describe('menuDeAlcance')`, agregar:

```ts
  it('la analítica aparece para alcance todos y equipo, y no para propio', () => {
    expect(claves(menuDeAlcance('todos'))).toContain('analitica')
    expect(claves(menuDeAlcance('equipo'))).toContain('analitica')
    expect(claves(menuDeAlcance('propio'))).not.toContain('analitica')
  })

  it('la analítica apunta a /portales/rrhh/analitica', () => {
    const item = menuDeAlcance('todos').flatMap(s => s.items).find(i => i.clave === 'analitica')
    expect(item?.href).toBe('/portales/rrhh/analitica')
  })
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/menu.test.ts` → FAIL.
- [ ] **Step 3: Implementar.** En `lib/rrhh/menu.ts`, dentro de `gestion()`, agregar a la sección `Expediente` la entrada:

```ts
        { clave: 'analitica', label: 'Analítica', href: `${RAIZ}/analitica` },
```

(`gestion` solo se usa para `todos` y `equipo`; `AUTOSERVICIO` no se toca.) En `components/rrhh/sidebar.tsx`, importar `BarChart3` de `lucide-react` y agregar `analitica: BarChart3` al mapa `ICONOS`.

- [ ] **Step 4:** `npx vitest run lib/rrhh/menu.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git switch -c feat/analitica-pantalla
git add lib/rrhh/menu.ts lib/rrhh/menu.test.ts components/rrhh/sidebar.tsx
git commit -m "feat(rrhh): entrada Analítica en el menú de gestión

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 11: Leer los parámetros de la URL

**Files:** Create `lib/rrhh/analitica/parametros.ts`; Test `lib/rrhh/analitica/parametros.test.ts`.

**Interfaces:**
- Consumes: `validarRango` (`./periodos`).
- Produces: `PESTANAS = ['plantilla','ausentismo','vacaciones','contratos'] as const`; `Pestana`; `leerParametros(sp: Record<string, string | string[] | undefined>, hoy: string): { rango: Rango; comparar: boolean; pestana: Pestana; aviso: string | null }`; `construirQuery(p: { desde: string; hasta: string; comparar: boolean; pestana: Pestana }): string`.

- [ ] **Step 1: Test que falla**

```ts
import { describe, it, expect } from 'vitest'
import { construirQuery, leerParametros } from './parametros'

const HOY = '2026-05-20'

describe('leerParametros', () => {
  it('sin parámetros: mes en curso, comparar activo, pestaña plantilla, sin aviso', () => {
    expect(leerParametros({}, HOY)).toEqual({
      rango: { desde: '2026-05-01', hasta: '2026-05-31' }, comparar: true, pestana: 'plantilla', aviso: null,
    })
  })
  it('lee desde, hasta, comparar y pestaña', () => {
    const r = leerParametros({ desde: '2026-03-01', hasta: '2026-03-31', comparar: '0', pestana: 'ausentismo' }, HOY)
    expect(r.rango).toEqual({ desde: '2026-03-01', hasta: '2026-03-31' })
    expect(r.comparar).toBe(false)
    expect(r.pestana).toBe('ausentismo')
  })
  it('una pestaña desconocida vuelve a plantilla', () => {
    expect(leerParametros({ pestana: 'salarios' }, HOY).pestana).toBe('plantilla')
  })
  it('un rango inválido vuelve al mes y trae aviso', () => {
    const r = leerParametros({ desde: '2026-04-10', hasta: '2026-04-01' }, HOY)
    expect(r.rango).toEqual({ desde: '2026-05-01', hasta: '2026-05-31' })
    expect(r.aviso).toMatch(/posterior/)
  })
  it('un parámetro repetido (array) usa el primero', () => {
    const r = leerParametros({ desde: ['2026-03-01', '2026-04-01'], hasta: '2026-03-31' }, HOY)
    expect(r.rango.desde).toBe('2026-03-01')
  })
})

describe('construirQuery', () => {
  it('arma los parámetros en un orden estable', () => {
    expect(construirQuery({ desde: '2026-03-01', hasta: '2026-03-31', comparar: true, pestana: 'plantilla' }))
      .toBe('desde=2026-03-01&hasta=2026-03-31&comparar=1&pestana=plantilla')
    expect(construirQuery({ desde: '2026-03-01', hasta: '2026-03-31', comparar: false, pestana: 'contratos' }))
      .toBe('desde=2026-03-01&hasta=2026-03-31&comparar=0&pestana=contratos')
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/parametros.test.ts` → FAIL.
- [ ] **Step 3: Implementar**

```ts
import { validarRango } from './periodos'
import type { Rango } from './tipos'

export const PESTANAS = ['plantilla', 'ausentismo', 'vacaciones', 'contratos'] as const
export type Pestana = (typeof PESTANAS)[number]

type Params = Record<string, string | string[] | undefined>

const primero = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

/** Lee la URL y la corrige: una URL editada a mano no puede tumbar la pantalla. */
export function leerParametros(
  sp: Params, hoy: string,
): { rango: Rango; comparar: boolean; pestana: Pestana; aviso: string | null } {
  const validado = validarRango({ desde: primero(sp.desde), hasta: primero(sp.hasta) }, hoy)
  const pestana = PESTANAS.find(p => p === primero(sp.pestana)) ?? 'plantilla'
  return {
    rango: validado.rango,
    comparar: primero(sp.comparar) !== '0',
    pestana,
    aviso: validado.corregido ? (validado.motivo ?? null) : null,
  }
}

export function construirQuery(p: { desde: string; hasta: string; comparar: boolean; pestana: Pestana }): string {
  return `desde=${p.desde}&hasta=${p.hasta}&comparar=${p.comparar ? '1' : '0'}&pestana=${p.pestana}`
}
```

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica/parametros.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica/parametros.ts lib/rrhh/analitica/parametros.test.ts
git commit -m "feat(rrhh): lectura y construcción de los parámetros de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 12: La vista y la página

**Files:**
- Create: `components/rrhh/analitica/analitica-view.tsx`, `app/portales/rrhh/analitica/page.tsx`, `app/portales/rrhh/analitica/loading.tsx`
- Test: `components/rrhh/analitica/analitica-view.test.tsx`

**Interfaces:**
- Consumes: `ResultadoAnalitica` (Task 8), `Pestana`, `PESTANAS`, `construirQuery` (Task 11), `presetActivo`, `rangoDePreset` (Task 1), `formatearVariacion`, `formatearPorcentaje`, `variacion` (Task 1), `Button`, `EstadoVacio`, `usePestanas` (`components/it-manager/ui`).
- Produces: `AnaliticaView({ datos: ResultadoAnalitica; pestanaInicial: Pestana; aviso: string | null })`.

- [ ] **Step 1: Test que falla** (`analitica-view.test.tsx`)

```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AnaliticaView } from './analitica-view'
import type { ResultadoAnalitica } from '@/lib/rrhh/analitica/analitica-server'

const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }))

const par = (actual: number | null, anterior: number | null = null) => ({ actual, anterior })

const DATOS: ResultadoAnalitica = {
  hoy: '2026-05-20',
  rango: { desde: '2026-05-01', hasta: '2026-05-31' },
  anterior: { desde: '2026-03-31', hasta: '2026-04-30' },
  plantilla: {
    inicial: 10, final: 12, altas: par(3, 1), bajas: par(1, 2), rotacion: par(0.0909, 0.2), promedio: par(11, 10),
    antiguedadMeses: 30,
    porDepartamento: [{ clave: 'd1', etiqueta: 'Operaciones', valor: 8 }],
    porSede: [{ clave: 'TGU', etiqueta: 'TGU', valor: 12 }],
    porEmpresa: null, datosIncompletos: 0,
  },
  ausentismo: {
    tasa: par(0.02, 0.03), diasAusencia: par(10, 12), diasHabiles: 21, serie: [{ mes: '2026-05', dias: 10 }],
    porDepartamento: [], porTipo: [], incapacidades: [], fueraHoy: [{ colaborador: 'Ana Pérez', tipos: ['permiso_con_sueldo'] }],
  },
  vacaciones: {
    total: 120, porDepartamento: [], sobreUmbral: 1, porVencer: 2, listaSobreUmbral: [], listaPorVencer: [],
  },
  contratos: {
    vencidos: 0, d30: 2, d60: 1, d90: 0, evaluaciones: { borrador: 1, enviada: 2, firmada: 3 },
    evaluacionesSinFirmar: 1, procesos: { onboarding: 1, offboarding: 0 },
  },
  nombresDePersonas: {},
}

beforeEach(() => { replace.mockClear(); window.history.replaceState(null, '', '/portales/rrhh/analitica') })

describe('AnaliticaView — periodo', () => {
  it('el botón Trimestre navega al trimestre que contiene a hoy', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    await userEvent.click(screen.getByRole('button', { name: 'Trimestre' }))
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace.mock.calls[0]![0]).toContain('desde=2026-04-01&hasta=2026-06-30')
  })
  it('el botón del mes vigente está marcado como activo y los demás no', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.getByRole('button', { name: 'Mes' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Trimestre' })).toHaveAttribute('aria-pressed', 'false')
  })
  it('un rango libre no marca ningún botón rápido', () => {
    const libre = { ...DATOS, rango: { desde: '2026-05-02', hasta: '2026-05-31' } }
    render(<AnaliticaView datos={libre} pestanaInicial="plantilla" aviso={null} />)
    for (const n of ['Mes', 'Trimestre', 'Año']) {
      expect(screen.getByRole('button', { name: n })).toHaveAttribute('aria-pressed', 'false')
    }
  })
  it('cambiar la fecha Desde navega con el nuevo rango', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    const desde = screen.getByLabelText('Desde')
    await userEvent.clear(desde)
    await userEvent.type(desde, '2026-05-10')
    expect(replace.mock.calls.at(-1)![0]).toContain('desde=2026-05-10&hasta=2026-05-31')
  })
  it('apagar Comparar navega con comparar=0', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    await userEvent.click(screen.getByLabelText('Comparar con el periodo anterior'))
    expect(replace.mock.calls.at(-1)![0]).toContain('comparar=0')
  })
})

describe('AnaliticaView — pestañas y contenido', () => {
  it('cambia de pestaña, lo anuncia y guarda la pestaña en la URL', async () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Ausentismo' }))
    expect(screen.getByRole('tab', { name: 'Ausentismo' })).toHaveAttribute('aria-selected', 'true')
    expect(window.location.search).toContain('pestana=ausentismo')
  })
  it('la plantilla muestra las altas con su variación en texto', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    const tarjeta = screen.getByRole('group', { name: 'Altas' })
    expect(within(tarjeta).getByText('3')).toBeInTheDocument()
    expect(within(tarjeta).getByText(/▲ \+2/)).toBeInTheDocument()
  })
  it('sin comparar no hay variaciones', () => {
    render(<AnaliticaView datos={{ ...DATOS, anterior: null }} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.queryByText(/▲|▼/)).toBeNull()
  })
  it('una razón sin base se muestra como raya, no como cero', () => {
    const sinBase = { ...DATOS, plantilla: { ...DATOS.plantilla, rotacion: par(null, null) } }
    render(<AnaliticaView datos={sinBase} pestanaInicial="plantilla" aviso={null} />)
    expect(within(screen.getByRole('group', { name: 'Rotación' })).getByText('—')).toBeInTheDocument()
  })
  it('avisa de los datos incompletos cuando los hay', () => {
    const sucio = { ...DATOS, plantilla: { ...DATOS.plantilla, datosIncompletos: 2 } }
    render(<AnaliticaView datos={sucio} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.getByText(/2 personas inactivas sin fecha de baja/)).toBeInTheDocument()
  })
  it('muestra el aviso de rango corregido', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso="El rango supera los 5 años; se muestra el mes en curso." />)
    expect(screen.getByRole('status')).toHaveTextContent('supera los 5 años')
  })
  it('lista quién está fuera hoy en la pestaña de ausentismo', () => {
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null} />)
    expect(screen.getByText('Ana Pérez')).toBeInTheDocument()
  })
  it('el desglose por empresa solo aparece en el consolidado', () => {
    const { rerender } = render(<AnaliticaView datos={DATOS} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.queryByText('Por empresa')).toBeNull()
    rerender(<AnaliticaView datos={{ ...DATOS, plantilla: { ...DATOS.plantilla, porEmpresa: [{ clave: 'e1', etiqueta: 'MPL', valor: 12 }] } }} pestanaInicial="plantilla" aviso={null} />)
    expect(screen.getByText('Por empresa')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2:** `npx vitest run components/rrhh/analitica` → FAIL (`./analitica-view` no existe). (Si más adelante el test de la fecha Desde se porta raro con `userEvent.type` sobre un `<input type="date">` controlado, sustituir esas dos líneas por `fireEvent.change(desde, { target: { value: '2026-05-10' } })`.)

- [ ] **Step 3: Implementar la vista** `components/rrhh/analitica/analitica-view.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { usePestanas } from '@/components/it-manager/ui'
import { BarChart3 } from 'lucide-react'
import type { ResultadoAnalitica } from '@/lib/rrhh/analitica/analitica-server'
import type { Etiquetado, Par } from '@/lib/rrhh/analitica/analitica'
import { PESTANAS, construirQuery, type Pestana } from '@/lib/rrhh/analitica/parametros'
import { presetActivo, rangoDePreset, type Preset } from '@/lib/rrhh/analitica/periodos'
import { formatearPorcentaje, formatearVariacion, variacion } from '@/lib/rrhh/analitica/variacion'

const NOMBRE_PESTANA: Record<Pestana, string> = {
  plantilla: 'Plantilla y movimiento', ausentismo: 'Ausentismo',
  vacaciones: 'Vacaciones y saldos', contratos: 'Contratos y desempeño',
}
const NOMBRE_TIPO: Record<string, string> = {
  permiso_con_sueldo: 'Permiso con sueldo', permiso_sin_sueldo: 'Permiso sin sueldo',
  incapacidad: 'Incapacidad', falta_injustificada: 'Falta injustificada',
  vacaciones: 'Vacaciones', home_office: 'Home office', enfermedad: 'Enfermedad',
  maternidad: 'Maternidad', riesgo_profesional: 'Riesgo profesional',
}
const nombreTipo = (t: string) => NOMBRE_TIPO[t] ?? t

const CAMPO = 'px-3 py-1.5 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand'

function Tarjeta({
  titulo, valor, par, razon = false, ayuda,
}: { titulo: string; valor: string; par?: Par; razon?: boolean; ayuda?: string }) {
  const delta = par && par.anterior !== null ? variacion(par.actual, par.anterior) : null
  return (
    <div role="group" aria-label={titulo} className="rounded-md border border-brand-10 bg-ink-0 p-4">
      <p className="text-xs font-medium text-ink-60">{titulo}</p>
      <p className="mt-1 text-2xl font-bold text-brand-100">{valor}</p>
      {par && par.anterior !== null && (
        <p className="mt-1 text-xs text-ink-60">{formatearVariacion(delta, razon ? 'razon' : 'numero')} frente al periodo anterior</p>
      )}
      {ayuda && <p className="mt-1 text-[11px] text-ink-40">{ayuda}</p>}
    </div>
  )
}

function Barras({ titulo, items }: { titulo: string; items: Etiquetado[] }) {
  const max = Math.max(1, ...items.map(i => i.valor))
  return (
    <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
      <h3 className="mb-3 text-sm font-semibold text-brand-100">{titulo}</h3>
      {items.length === 0 ? <p className="text-sm text-ink-40">Sin datos.</p> : (
        <ul className="space-y-2">
          {items.map(i => (
            <li key={i.clave ?? 'sin'} className="text-sm">
              <div className="flex justify-between"><span className="text-ink-100">{i.etiqueta}</span><span className="font-medium text-ink-100">{i.valor}</span></div>
              <div className="mt-1 h-2 rounded-full bg-brand-10"><div className="h-2 rounded-full bg-brand-hover" style={{ width: `${(i.valor / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const num = (n: number | null) => (n === null ? '—' : String(Math.round(n * 10) / 10).replace('.', ','))

export function AnaliticaView({
  datos, pestanaInicial, aviso,
}: { datos: ResultadoAnalitica; pestanaInicial: Pestana; aviso: string | null }) {
  const router = useRouter()
  const [pestana, setPestana] = useState<Pestana>(pestanaInicial)
  const comparar = datos.anterior !== null
  const activo = presetActivo(datos.rango, datos.hoy)
  /** Sin comparar no se pasa el par: la tarjeta no muestra variación. */
  const vp = (x: Par) => (comparar ? x : undefined)

  function ir(cambios: Partial<{ desde: string; hasta: string; comparar: boolean }>) {
    router.replace(`?${construirQuery({
      desde: datos.rango.desde, hasta: datos.rango.hasta, comparar, pestana, ...cambios,
    })}`)
  }
  function cambiarPestana(id: Pestana) {
    setPestana(id)
    window.history.replaceState(null, '', `?${construirQuery({
      desde: datos.rango.desde, hasta: datos.rango.hasta, comparar, pestana: id,
    })}`)
  }
  const tabs = usePestanas(PESTANAS, pestana, cambiarPestana)

  const presets: { id: Preset; etiqueta: string }[] = [
    { id: 'mes', etiqueta: 'Mes' }, { id: 'trimestre', etiqueta: 'Trimestre' }, { id: 'anio', etiqueta: 'Año' },
  ]
  const p = datos.plantilla, a = datos.ausentismo, v = datos.vacaciones, c = datos.contratos

  return (
    <div className="p-6 space-y-5">
      <header className="flex flex-wrap items-end gap-3">
        <div className="flex gap-1.5" role="group" aria-label="Periodos rápidos">
          {presets.map(pr => (
            <Button key={pr.id} tamano="sm" variante={activo === pr.id ? 'primario' : 'secundario'}
                    aria-pressed={activo === pr.id}
                    onClick={() => { const r = rangoDePreset(pr.id, datos.hoy); ir({ desde: r.desde, hasta: r.hasta }) }}>
              {pr.etiqueta}
            </Button>
          ))}
        </div>
        <label className="text-xs text-ink-60">Desde
          <input type="date" aria-label="Desde" className={`${CAMPO} ml-2`} value={datos.rango.desde}
                 onChange={e => e.target.value && ir({ desde: e.target.value })} />
        </label>
        <label className="text-xs text-ink-60">Hasta
          <input type="date" aria-label="Hasta" className={`${CAMPO} ml-2`} value={datos.rango.hasta}
                 onChange={e => e.target.value && ir({ hasta: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-100">
          <input type="checkbox" aria-label="Comparar con el periodo anterior" checked={comparar}
                 onChange={e => ir({ comparar: e.target.checked })} />
          Comparar con el periodo anterior
        </label>
      </header>

      {aviso && <p role="status" className="rounded-sm border border-warning-150/30 bg-warning-10 px-3 py-2 text-sm text-warning-200">{aviso}</p>}

      <div {...tabs.tablist} className="flex gap-1 border-b border-brand-10">
        {PESTANAS.map(id => (
          <button key={id} {...tabs.tab(id)} className={`px-3 py-2 text-sm font-medium border-b-2 ${pestana === id ? 'border-brand text-brand-100' : 'border-transparent text-ink-60 hover:text-brand-100'}`}>
            {NOMBRE_PESTANA[id]}
          </button>
        ))}
      </div>

      <div {...tabs.panel} className="space-y-4 outline-none">
        {pestana === 'plantilla' && (
          <>
            {p.datosIncompletos > 0 && (
              <p role="status" className="rounded-sm border border-warning-150/30 bg-warning-10 px-3 py-2 text-sm text-warning-200">
                {p.datosIncompletos} {p.datosIncompletos === 1 ? 'persona inactiva' : 'personas inactivas'} sin fecha de baja: no cuentan en la plantilla hasta que RRHH la registre.
              </p>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta titulo="Plantilla al cierre" valor={String(p.final)} ayuda={`Al inicio: ${p.inicial}`} />
              <Tarjeta titulo="Altas" valor={num(p.altas.actual)} par={vp(p.altas)} />
              <Tarjeta titulo="Bajas" valor={num(p.bajas.actual)} par={vp(p.bajas)} />
              <Tarjeta titulo="Rotación" valor={formatearPorcentaje(p.rotacion.actual)} par={vp(p.rotacion)} razon ayuda="Bajas ÷ plantilla promedio del periodo" />
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              <Barras titulo="Por departamento" items={p.porDepartamento} />
              <Barras titulo="Por sede" items={p.porSede} />
              {p.porEmpresa && <Barras titulo="Por empresa" items={p.porEmpresa} />}
            </div>
            {p.antiguedadMeses !== null && (
              <p className="text-sm text-ink-60">Antigüedad promedio: {Math.floor(p.antiguedadMeses / 12)} años y {Math.round(p.antiguedadMeses % 12)} meses.</p>
            )}
          </>
        )}

        {pestana === 'ausentismo' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Tarjeta titulo="Tasa de ausentismo" valor={formatearPorcentaje(a.tasa.actual)} par={vp(a.tasa)} razon ayuda="Días de ausencia ÷ (plantilla promedio × días hábiles). No incluye vacaciones ni home office." />
              <Tarjeta titulo="Días de ausencia" valor={num(a.diasAusencia.actual)} par={vp(a.diasAusencia)} />
              <Tarjeta titulo="Días hábiles del periodo" valor={String(a.diasHabiles)} />
            </div>
            <Barras titulo="Por mes" items={a.serie.map(s => ({ clave: s.mes, etiqueta: s.mes, valor: s.dias }))} />
            <div className="grid gap-3 lg:grid-cols-2">
              <Barras titulo="Por departamento" items={a.porDepartamento} />
              <Barras titulo="Por tipo" items={a.porTipo.map(t => ({ clave: t.tipo, etiqueta: `${nombreTipo(t.tipo)}${t.cuenta ? '' : ' (contexto)'}`, valor: t.dias }))} />
            </div>
            <Barras titulo="Incapacidades registradas (días)" items={a.incapacidades.map(i => ({ clave: i.tipo, etiqueta: `${nombreTipo(i.tipo)} · ${i.casos} ${i.casos === 1 ? 'caso' : 'casos'}`, valor: i.dias }))} />
            <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
              <h3 className="mb-2 text-sm font-semibold text-brand-100">Fuera hoy</h3>
              {a.fueraHoy.length === 0
                ? <EstadoVacio icono={BarChart3} titulo="Nadie está fuera hoy." className="p-6" />
                : <ul className="space-y-1 text-sm">{a.fueraHoy.map(f => <li key={f.colaborador}><span className="text-ink-100">{f.colaborador}</span> <span className="text-ink-60">· {f.tipos.map(nombreTipo).join(', ')}</span></li>)}</ul>}
            </section>
          </>
        )}

        {pestana === 'vacaciones' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <Tarjeta titulo="Días de vacaciones acumulados" valor={String(v.total)} />
              <Tarjeta titulo="Con más de 30 días" valor={String(v.sobreUmbral)} ayuda="Personas con más de 30 días de saldo" />
              <Tarjeta titulo="Por vencer en 90 días" valor={String(v.porVencer)} />
            </div>
            <Barras titulo="Saldo por departamento" items={v.porDepartamento} />
            {v.listaPorVencer.length > 0 && (
              <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
                <h3 className="mb-2 text-sm font-semibold text-brand-100">Saldos por vencer</h3>
                <ul className="space-y-1 text-sm">{v.listaPorVencer.map(x => <li key={x.employee_id}><span className="text-ink-100">{datos.nombresDePersonas[x.employee_id] ?? '—'}</span> <span className="text-ink-60">· {x.dias} días el {x.fecha}</span></li>)}</ul>
              </section>
            )}
            {v.listaSobreUmbral.length > 0 && (
              <section className="rounded-md border border-brand-10 bg-ink-0 p-4">
                <h3 className="mb-2 text-sm font-semibold text-brand-100">Con más de 30 días acumulados</h3>
                <ul className="space-y-1 text-sm">{v.listaSobreUmbral.map(x => <li key={x.employee_id}><span className="text-ink-100">{datos.nombresDePersonas[x.employee_id] ?? '—'}</span> <span className="text-ink-60">· {x.disponible} días</span></li>)}</ul>
              </section>
            )}
          </>
        )}

        {pestana === 'contratos' && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta titulo="Contratos que vencen en 30 días" valor={String(c.d30)} />
              <Tarjeta titulo="En 31 a 60 días" valor={String(c.d60)} />
              <Tarjeta titulo="En 61 a 90 días" valor={String(c.d90)} />
              <Tarjeta titulo="Vencidos sin cerrar" valor={String(c.vencidos)} ayuda="Siguen vigentes con fecha de fin pasada" />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Tarjeta titulo="Evaluaciones en borrador" valor={String(c.evaluaciones.borrador)} />
              <Tarjeta titulo="Evaluaciones enviadas" valor={String(c.evaluaciones.enviada)} />
              <Tarjeta titulo="Evaluaciones firmadas" valor={String(c.evaluaciones.firmada)} />
              <Tarjeta titulo="Sin firmar hace más de 30 días" valor={String(c.evaluacionesSinFirmar)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Tarjeta titulo="Altas en curso" valor={String(c.procesos.onboarding)} />
              <Tarjeta titulo="Bajas en curso" valor={String(c.procesos.offboarding)} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Página y carga**

`app/portales/rrhh/analitica/loading.tsx`:

```tsx
import { EsqueletoPagina } from '@/components/ui/esqueleto-pagina'

export default function Loading() {
  return <EsqueletoPagina variante="tablero" />
}
```

`app/portales/rrhh/analitica/page.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { fechaEnHonduras } from '@/lib/it-manager/fechas'
import { getAnalitica } from '@/lib/rrhh/analitica/analitica-server'
import { leerParametros } from '@/lib/rrhh/analitica/parametros'
import { AnaliticaView } from '@/components/rrhh/analitica/analitica-view'
import { Migaja } from '@/components/migaja'

/**
 * El tablero de analítica. Quien se alcanza solo a sí mismo no tiene nada que agregar: se le manda
 * a su inicio. El resto ve lo que su ámbito y su alcance ya le dejan ver; el cálculo está en
 * `getAnalitica`, que filtra por el conjunto de personas del usuario.
 */
export default async function AnaliticaPage({
  searchParams,
}: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { email, alcance, ambito, empresas } = await requireRrhhPerms()
  if (alcance.tipo === 'propio') redirect('/portales/rrhh/inicio')

  const hoy = fechaEnHonduras()
  const { rango, comparar, pestana, aviso } = leerParametros(await searchParams, hoy)
  const miEmployeeId = await miColaboradorId(email)

  const datos = await getAnalitica({ ambito, alcance, empresas, miEmployeeId }, { rango, comparar, hoy })

  return (
    <div>
      <div className="px-6 pt-6"><Migaja /></div>
      <h1 className="px-6 pt-2 text-title text-brand-100">Analítica</h1>
      <AnaliticaView datos={datos} pestanaInicial={pestana} aviso={aviso} />
    </div>
  )
}
```

- [ ] **Step 5:** `npx vitest run components/rrhh/analitica` → PASS.
- [ ] **Step 6: Commit**

```bash
git add components/rrhh/analitica app/portales/rrhh/analitica
git commit -m "feat(rrhh): pantalla de analítica con pestañas, periodo y comparación

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 13: Verificar y abrir el PR 3

- [ ] **Step 1:** Verificación en worktree limpio (`N=3`). Si `npm run build` falla con TS2589 o por el tipo de `q` en `analitica-server.ts`, resolver el tipo (patrón de `getProcesos`), no relajar los cerrojos.
- [ ] **Step 2: Recorrido con sesión** (requiere cuenta de Google; si no es posible, anotarlo en el PR): entrar a `/portales/rrhh/analitica` con un rol de alcance `todos`, con una jefatura y con un colaborador (debe redirigir a `inicio`); cambiar de botón rápido, escribir un rango libre, apagar "Comparar", recargar y comprobar que la URL conserva el estado; probar `?desde=2026-04-10&hasta=2026-04-01` y ver el aviso.
- [ ] **Step 3:** Push de `feat/analitica-pantalla` y `gh pr create --base feat/analitica-servidor --title "feat(rrhh): pantalla de analítica con pestañas y periodo (B1, 3/4)"`.

---

# PR 4 — CSV y pulido

Rama: `feat/analitica-csv` desde `feat/analitica-pantalla`. Título: `feat(rrhh): exportar la analítica a CSV y revisar accesibilidad (B1, 4/4)`.

### Task 14: El CSV

**Files:** Create `lib/rrhh/analitica/csv.ts`; Test `lib/rrhh/analitica/csv.test.ts`.

**Interfaces:**
- Consumes: `DatosAnalitica` (`./analitica`), `generarCsv`, `ColumnaCsv` (`lib/csv`), `COLUMNAS_PROHIBIDAS` (`./columnas`), `Pestana` (`./parametros`).
- Produces: `FilaCsv { indicador: string; detalle: string; periodo: string; valor: string | number | null }`; `filasDeCsv(d: DatosAnalitica, pestana: Pestana): FilaCsv[]`; `csvDeAnalitica(d: DatosAnalitica, pestana: Pestana): string`; `nombreDeArchivo(d: DatosAnalitica, pestana: Pestana): string`.

- [ ] **Step 1: Test que falla**

```ts
import { describe, it, expect } from 'vitest'
import { armarAnalitica, type EntradaAnalitica } from './analitica'
import { COLUMNAS_PROHIBIDAS } from './columnas'
import { csvDeAnalitica, filasDeCsv, nombreDeArchivo } from './csv'
import { PESTANAS } from './parametros'

const ENTRADA: EntradaAnalitica = {
  hoy: '2026-03-20', rango: { desde: '2026-03-01', hasta: '2026-03-31' }, comparar: true,
  personas: [{ id: 'A', empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: 'activo', start_date: '2025-01-01', end_date: null }],
  ausencias: [{ employee_id: 'A', fecha: '2026-03-03', tipo: 'incapacidad', departamentoId: 'd1' }],
  incapacidades: [], saldos: [{ employee_id: 'A', departamentoId: 'd1', disponible: 12, vencimiento: null }],
  contratos: [], evaluaciones: [], procesos: [], feriados: new Set(),
  fueraHoy: [{ colaborador: 'Ana, "la Jefa"', tipos: ['incapacidad'] }],
  nombresDepartamento: new Map([['d1', 'Operaciones']]), nombresEmpresa: new Map(), consolidado: false,
}
const D = armarAnalitica(ENTRADA)

describe('filasDeCsv', () => {
  it('cada pestaña produce filas con indicador, detalle, periodo y valor', () => {
    for (const p of PESTANAS) {
      const filas = filasDeCsv(D, p)
      expect(filas.length).toBeGreaterThan(0)
      for (const f of filas) expect(Object.keys(f).sort()).toEqual(['detalle', 'indicador', 'periodo', 'valor'])
    }
  })
  it('la plantilla trae el periodo actual y el anterior cuando se compara', () => {
    const filas = filasDeCsv(D, 'plantilla')
    const altas = filas.filter(f => f.indicador === 'Altas')
    expect(altas.map(f => f.periodo).sort()).toEqual(['2026-01-29 a 2026-02-28', '2026-03-01 a 2026-03-31'])
  })
  it('sin comparar no hay filas del periodo anterior', () => {
    const d = armarAnalitica({ ...ENTRADA, comparar: false })
    expect(filasDeCsv(d, 'plantilla').filter(f => f.indicador === 'Altas')).toHaveLength(1)
  })
  it('una razón sin base sale vacía, no como 0 ni NaN', () => {
    const d = armarAnalitica({ ...ENTRADA, personas: [] })
    const r = filasDeCsv(d, 'plantilla').find(f => f.indicador === 'Rotación' && f.periodo.startsWith('2026-03'))
    expect(r?.valor).toBeNull()
  })
})

describe('csvDeAnalitica', () => {
  it('escapa comas y comillas del texto', () => {
    const csv = csvDeAnalitica(D, 'ausentismo')
    expect(csv).toContain('"Ana, ""la Jefa"""')
  })
  it('la primera línea son los encabezados y se separa con CRLF', () => {
    const csv = csvDeAnalitica(D, 'plantilla')
    expect(csv.split('\r\n')[0]).toBe('Indicador,Detalle,Periodo,Valor')
  })
  it('ninguna pestaña emite salario, diagnóstico ni datos clínicos', () => {
    for (const p of PESTANAS) {
      const csv = csvDeAnalitica(D, p).toLowerCase()
      for (const prohibida of COLUMNAS_PROHIBIDAS) expect(csv).not.toContain(prohibida)
    }
  })
  it('los valores numéricos no llevan NaN ni infinito', () => {
    for (const p of PESTANAS) expect(csvDeAnalitica(D, p)).not.toMatch(/NaN|Infinity/)
  })
})

describe('nombreDeArchivo', () => {
  it('lleva la pestaña y el rango', () => {
    expect(nombreDeArchivo(D, 'ausentismo')).toBe('analitica-ausentismo-2026-03-01-a-2026-03-31.csv')
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/csv.test.ts` → FAIL.

- [ ] **Step 3: Implementar** `lib/rrhh/analitica/csv.ts`:

```ts
import { generarCsv, type ColumnaCsv } from '@/lib/csv'
import type { DatosAnalitica, Par } from './analitica'
import type { Pestana } from './parametros'

/**
 * El CSV de cada pestaña, en formato largo (indicador, detalle, periodo, valor): se abre en Excel y
 * se filtra sin reconstruir columnas. Emite lo mismo que muestra la pantalla y nada más: no hay
 * salarios, diagnósticos ni texto libre, porque la analítica nunca los lee (ver columnas.ts).
 * Una razón sin base sale vacía (null), no como 0.
 */
export interface FilaCsv {
  indicador: string
  detalle: string
  periodo: string
  valor: string | number | null
}

const etiquetaRango = (r: { desde: string; hasta: string }) => `${r.desde} a ${r.hasta}`

function filasDePar(d: DatosAnalitica, indicador: string, par: Par, detalle = ''): FilaCsv[] {
  const filas: FilaCsv[] = [{ indicador, detalle, periodo: etiquetaRango(d.rango), valor: par.actual }]
  if (d.anterior) filas.push({ indicador, detalle, periodo: etiquetaRango(d.anterior), valor: par.anterior })
  return filas
}

export function filasDeCsv(d: DatosAnalitica, pestana: Pestana): FilaCsv[] {
  const periodo = etiquetaRango(d.rango)
  const hoy = d.hoy
  switch (pestana) {
    case 'plantilla': {
      const p = d.plantilla
      return [
        { indicador: 'Plantilla al inicio', detalle: '', periodo, valor: p.inicial },
        { indicador: 'Plantilla al cierre', detalle: '', periodo, valor: p.final },
        ...filasDePar(d, 'Altas', p.altas),
        ...filasDePar(d, 'Bajas', p.bajas),
        ...filasDePar(d, 'Rotación', p.rotacion),
        ...filasDePar(d, 'Plantilla promedio', p.promedio),
        ...p.porDepartamento.map(x => ({ indicador: 'Plantilla por departamento', detalle: x.etiqueta, periodo, valor: x.valor })),
        ...p.porSede.map(x => ({ indicador: 'Plantilla por sede', detalle: x.etiqueta, periodo, valor: x.valor })),
        ...(p.porEmpresa ?? []).map(x => ({ indicador: 'Plantilla por empresa', detalle: x.etiqueta, periodo, valor: x.valor })),
        { indicador: 'Inactivos sin fecha de baja', detalle: '', periodo, valor: p.datosIncompletos },
      ]
    }
    case 'ausentismo': {
      const a = d.ausentismo
      return [
        ...filasDePar(d, 'Tasa de ausentismo', a.tasa),
        ...filasDePar(d, 'Días de ausencia', a.diasAusencia),
        { indicador: 'Días hábiles', detalle: '', periodo, valor: a.diasHabiles },
        ...a.serie.map(s => ({ indicador: 'Ausentismo por mes', detalle: s.mes, periodo, valor: s.dias })),
        ...a.porDepartamento.map(x => ({ indicador: 'Ausentismo por departamento', detalle: x.etiqueta, periodo, valor: x.valor })),
        ...a.porTipo.map(t => ({ indicador: t.cuenta ? 'Ausencias por tipo' : 'Contexto (no cuenta)', detalle: t.tipo, periodo, valor: t.dias })),
        ...a.incapacidades.flatMap(i => [
          { indicador: 'Incapacidades: casos', detalle: i.tipo, periodo, valor: i.casos },
          { indicador: 'Incapacidades: días', detalle: i.tipo, periodo, valor: i.dias },
        ]),
        ...a.fueraHoy.map(f => ({ indicador: 'Fuera hoy', detalle: f.colaborador, periodo: hoy, valor: f.tipos.join(' / ') })),
      ]
    }
    case 'vacaciones': {
      const v = d.vacaciones
      return [
        { indicador: 'Días de vacaciones acumulados', detalle: '', periodo: hoy, valor: v.total },
        ...v.porDepartamento.map(x => ({ indicador: 'Saldo por departamento', detalle: x.etiqueta, periodo: hoy, valor: x.valor })),
        { indicador: 'Personas con más de 30 días', detalle: '', periodo: hoy, valor: v.sobreUmbral },
        { indicador: 'Saldos por vencer en 90 días', detalle: '', periodo: hoy, valor: v.porVencer },
      ]
    }
    case 'contratos': {
      const c = d.contratos
      return [
        { indicador: 'Contratos que vencen en 30 días', detalle: '', periodo: hoy, valor: c.d30 },
        { indicador: 'Contratos que vencen en 31 a 60 días', detalle: '', periodo: hoy, valor: c.d60 },
        { indicador: 'Contratos que vencen en 61 a 90 días', detalle: '', periodo: hoy, valor: c.d90 },
        { indicador: 'Contratos vencidos sin cerrar', detalle: '', periodo: hoy, valor: c.vencidos },
        { indicador: 'Evaluaciones en borrador', detalle: '', periodo, valor: c.evaluaciones.borrador },
        { indicador: 'Evaluaciones enviadas', detalle: '', periodo, valor: c.evaluaciones.enviada },
        { indicador: 'Evaluaciones firmadas', detalle: '', periodo, valor: c.evaluaciones.firmada },
        { indicador: 'Evaluaciones sin firmar hace más de 30 días', detalle: '', periodo: hoy, valor: c.evaluacionesSinFirmar },
        { indicador: 'Altas en curso', detalle: '', periodo: hoy, valor: c.procesos.onboarding },
        { indicador: 'Bajas en curso', detalle: '', periodo: hoy, valor: c.procesos.offboarding },
      ]
    }
  }
}

const COLUMNAS: ColumnaCsv<FilaCsv>[] = [
  { encabezado: 'Indicador', valor: f => f.indicador },
  { encabezado: 'Detalle', valor: f => f.detalle },
  { encabezado: 'Periodo', valor: f => f.periodo },
  { encabezado: 'Valor', valor: f => f.valor },
]

export function csvDeAnalitica(d: DatosAnalitica, pestana: Pestana): string {
  return generarCsv(filasDeCsv(d, pestana), COLUMNAS)
}

export function nombreDeArchivo(d: DatosAnalitica, pestana: Pestana): string {
  return `analitica-${pestana}-${d.rango.desde}-a-${d.rango.hasta}.csv`
}
```

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica/csv.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git switch -c feat/analitica-csv
git add lib/rrhh/analitica/csv.ts lib/rrhh/analitica/csv.test.ts
git commit -m "feat(rrhh): CSV de la analítica por pestaña

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 15: El botón de exportar y la revisión final de la pantalla

**Files:** Modify `components/rrhh/analitica/analitica-view.tsx`, `components/rrhh/analitica/analitica-view.test.tsx`.

- [ ] **Step 1: Test que falla.** Agregar al final de `analitica-view.test.tsx`:

```tsx
vi.mock('@/lib/csv', async orig => ({ ...(await orig<typeof import('@/lib/csv')>()), descargarCsv: vi.fn() }))

describe('AnaliticaView — exportar', () => {
  it('Exportar CSV descarga la pestaña visible con su nombre', async () => {
    const { descargarCsv } = await import('@/lib/csv')
    render(<AnaliticaView datos={DATOS} pestanaInicial="ausentismo" aviso={null} />)
    await userEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    expect(descargarCsv).toHaveBeenCalledTimes(1)
    const [nombre, contenido] = vi.mocked(descargarCsv).mock.calls[0]!
    expect(nombre).toBe('analitica-ausentismo-2026-05-01-a-2026-05-31.csv')
    expect(contenido.split('\r\n')[0]).toBe('Indicador,Detalle,Periodo,Valor')
  })
})
```

- [ ] **Step 2:** `npx vitest run components/rrhh/analitica` → FAIL (no hay botón "Exportar CSV").
- [ ] **Step 3: Implementar.** En `analitica-view.tsx`: importar `Download` de `lucide-react`, `descargarCsv` de `@/lib/csv` y `csvDeAnalitica`, `nombreDeArchivo` de `@/lib/rrhh/analitica/csv`; agregar al final del `<header>` (después del checkbox de comparar):

```tsx
        <Button variante="secundario" tamano="sm" className="ml-auto"
                icono={<Download className="w-4 h-4" strokeWidth={2} aria-hidden />}
                onClick={() => descargarCsv(nombreDeArchivo(datos, pestana), csvDeAnalitica(datos, pestana))}>
          Exportar CSV
        </Button>
```

El resultado de `ResultadoAnalitica` incluye `nombresDePersonas`, que `csvDeAnalitica` ignora: no entra al CSV.

- [ ] **Step 4:** `npx vitest run components/rrhh/analitica lib/rrhh/analitica` → PASS.
- [ ] **Step 5: Accesibilidad.** Comprobar con los guardianes del paquete A: `npx vitest run lib/ui` (el escaneo de botones solo-icono debe seguir verde: el botón de exportar lleva texto). Revisar a mano que cada tarjeta es un `role="group"` con nombre, que las variaciones llevan texto y no solo color, y que `role="status"` anuncia los avisos.
- [ ] **Step 6: Commit**

```bash
git add components/rrhh/analitica
git commit -m "feat(rrhh): botón Exportar CSV en la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 16: Verificar y abrir el PR 4

- [ ] **Step 1:** Verificación en worktree limpio (`N=4`).
- [ ] **Step 2:** Recorrido con sesión: exportar cada pestaña, abrir el CSV en Excel (acentos correctos por el BOM), comprobar que no hay salarios ni diagnósticos y que "Fuera hoy" trae los motivos velados cuando se entra como jefatura.
- [ ] **Step 3:** Push de `feat/analitica-csv` y `gh pr create --base feat/analitica-pantalla --title "feat(rrhh): exportar la analítica a CSV y revisar accesibilidad (B1, 4/4)"`.

---

## Procedimiento de verificación (Tasks 5, 9, 13 y 16)

Después del **último commit** de la rama, con `N` el número de PR:

```bash
git status --short            # sin cambios sin commitear en lo que se verifica
git worktree add --detach "C:/Users/IT/wt-analitica-N" HEAD
cd "C:/Users/IT/wt-analitica-N"
npm ci
npm run lint
npx vitest run
npm run build
cd -
git worktree remove --force "C:/Users/IT/wt-analitica-N"
```

El worktree va **fuera de OneDrive**. Esperado: lint en cero errores; vitest verde salvo los 4 tests de `rrhh/edicion` que ya fallan en `main`; build verde. Si el número de tests no cuadra con el del checkout, repetir la corrida en un worktree nuevo antes de afirmar nada.

## Self-review

- **Cobertura del spec:** §4 acceso y alcance → Tasks 6, 8, 10 y 12 (`redirect` para `propio`, filtro por conjunto, velado en el servidor, menú); §5.1 plantilla → Task 2; §5.2 ausentismo → Task 3; §5.3 vacaciones → Task 4; §5.4 contratos y desempeño → Task 4; §6 pantalla → Tasks 11, 12 y 15; §7 estructura → coincide, con `conjunto.ts`, `columnas.ts`, `analitica.ts` y `parametros.ts` añadidos; §8 pruebas → una por indicador, de alcance (Tasks 6 y 7), de CSV (Task 14) y de componente (Tasks 12 y 15); §9 cuatro PRs → las cuatro secciones; §10 fuera de alcance → no hay tareas para ello.
- **Cambios respecto del spec:** evaluaciones por `created_at` (Desvío 1); ausencias consultadas por ventanas mensuales (Desvío 2); el servidor filtra por el conjunto de ids por la brecha de ámbito (Desvío 3); se añaden `conjunto.ts`, `columnas.ts` y `parametros.ts`, no listados en el spec.
- **Tipos consistentes:** `Rango`, `PersonaAnalitica`, `Par`, `Etiquetado`, `Desglose`, `DatosAnalitica`, `ResultadoAnalitica`, `Pestana` y `FilaCsv` se usan con las mismas firmas en todas las tareas.
- **Lo que el ejecutor debe resolver leyendo el terreno:** el tipo exacto de `q` en `analitica-server.ts` (seguir `getProcesos`); que la columna `estado` de `rrhh_incapacidades` incluya `registrada` (confirmado en `20260903000002_rrhh_incapacidades_reportadas.sql`); que `getSaldosDelPadron` devuelve el saldo por id de empleado (confirmado: `Map<string, SaldoDeColaborador>`).
