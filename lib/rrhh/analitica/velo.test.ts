import { describe, it, expect } from 'vitest'
import { TIPO_AUSENCIA_VELADA } from '../estados-solicitud'
import { velarSegunAlcance } from './velo'

const filas = () => [
  { employee_id: 'yo', tipo: 'incapacidad' },
  { employee_id: 'otro', tipo: 'incapacidad' },
  { employee_id: 'otro', tipo: 'falta_injustificada' },
  { employee_id: 'otro', tipo: 'vacaciones' },
  { employee_id: 'otro', tipo: 'home_office' },
]

describe('velarSegunAlcance', () => {
  it("'todos' deja los tipos reales", () => {
    const r = velarSegunAlcance(filas(), 'todos', 'yo')
    expect(r.map(x => x.tipo)).toEqual(filas().map(x => x.tipo))
  })

  it("'equipo' vela lo sensible ajeno y conserva lo propio", () => {
    const r = velarSegunAlcance(filas(), 'equipo', 'yo')
    expect(r[0]!.tipo).toBe('incapacidad')
    expect(r[1]!.tipo).toBe(TIPO_AUSENCIA_VELADA)
    expect(r[2]!.tipo).toBe(TIPO_AUSENCIA_VELADA)
    expect(r[1]!.tipo).not.toBe('incapacidad')
    expect(r[2]!.tipo).not.toBe('falta_injustificada')
  })

  it("'equipo' sin id propio vela TODO lo sensible (falla cerrado)", () => {
    const r = velarSegunAlcance(filas(), 'equipo', null)
    for (const x of r.filter((_, i) => i < 3)) expect(x.tipo).toBe(TIPO_AUSENCIA_VELADA)
  })

  it("'propio' sin id propio también vela", () => {
    const r = velarSegunAlcance(filas(), 'propio', null)
    expect(r[0]!.tipo).toBe(TIPO_AUSENCIA_VELADA)
  })

  it('los tipos no sensibles no cambian en ningún modo', () => {
    for (const modo of ['todos', 'equipo', 'propio'] as const) {
      for (const id of ['yo', null]) {
        const r = velarSegunAlcance(filas(), modo, id)
        expect(r[3]!.tipo).toBe('vacaciones')
        expect(r[4]!.tipo).toBe('home_office')
      }
    }
  })

  it('no muta la entrada', () => {
    const entrada = filas()
    velarSegunAlcance(entrada, 'equipo', null)
    velarSegunAlcance(entrada, 'todos', null)
    expect(entrada).toEqual(filas())
  })
})
