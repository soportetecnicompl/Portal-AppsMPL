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

describe('fechas incompletas o incoherentes', () => {
  const R = { desde: '2026-03-01', hasta: '2026-03-31' }
  it('sin fecha de ingreso pero con baja en el periodo: no cuenta como baja y la cuenta cierra', () => {
    const x = p('X', null, '2026-03-10')
    expect(bajasEn([x], R)).toHaveLength(0)
    expect(plantillaFinal([x], R)).toBe(
      plantillaInicial([x], R) + altasEn([x], R).length - bajasEn([x], R).length,
    )
    expect(plantillaFinal([x], R)).toBe(0)
  })
  it('con baja anterior al ingreso: ni alta, ni baja, ni plantilla', () => {
    const x = p('Y', '2026-03-20', '2026-03-10')
    expect(altasEn([x], R)).toHaveLength(0)
    expect(bajasEn([x], R)).toHaveLength(0)
    expect(plantillaA([x], '2026-03-31')).toHaveLength(0)
    expect(plantillaA([x], '2026-03-15')).toHaveLength(0)
  })
})

describe('datosIncompletos', () => {
  it('cuenta los tres tipos de fechas que no se pueden ubicar y no a una persona coherente', () => {
    const personas = [
      p('a', '2020-01-01', null, { estado_laboral: 'inactivo' }),
      p('b', '2020-01-01', '2026-01-01', { estado_laboral: 'inactivo' }),
      p('c', '2020-01-01'),
      p('d', null, '2026-03-10'),
      p('e', '2026-03-20', '2026-03-10'),
      p('f', '2026-03-10', '2026-03-10'),
    ]
    expect(datosIncompletos(personas)).toBe(3)
  })
})
