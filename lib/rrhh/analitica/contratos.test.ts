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
      e('firmada', '2026-04-01T06:00:00Z'),   // fuera: medianoche del 1 de abril en Honduras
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
