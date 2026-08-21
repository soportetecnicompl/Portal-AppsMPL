import { describe, it, expect } from 'vitest'
import { edadDe, resumirBeneficiarios, validarBeneficiarios } from './detalle'

const HOY = '2026-08-21'
const b = (nombre: string, porcentaje: number | null, es_beneficiario = true) =>
  ({ nombre, porcentaje, es_beneficiario, activo: true })

/**
 * La validación que la base NO puede dar: un CHECK acota el porcentaje de UNA fila (0 a 100) pero
 * no puede mirar las otras, así que no puede exigir que la suma sea 100. Es la misma clase de
 * regla que el ciclo del organigrama, y vive acá por el mismo motivo.
 *
 * Importa de verdad: si los porcentajes no suman 100, el día que haya que pagar un beneficio
 * queda una parte sin dueño — y ese es exactamente el día en que nadie quiere descubrir el error.
 */
describe('validarBeneficiarios', () => {
  it('sin beneficiarios designados es válido', () => {
    expect(validarBeneficiarios([]).ok).toBe(true)
    expect(validarBeneficiarios([b('Hijo', null, false)]).ok).toBe(true)
  })

  it('un solo beneficiario con 100 es válido', () => {
    expect(validarBeneficiarios([b('Cónyuge', 100)]).ok).toBe(true)
  })

  it('varios que suman 100 es válido', () => {
    expect(validarBeneficiarios([b('A', 50), b('B', 30), b('C', 20)]).ok).toBe(true)
  })

  it('rechaza cuando suman menos de 100 y dice cuánto falta', () => {
    const r = validarBeneficiarios([b('A', 50), b('B', 30)])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('80')
  })

  it('rechaza cuando suman más de 100', () => {
    const r = validarBeneficiarios([b('A', 60), b('B', 60)])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('120')
  })

  /**
   * 33.33 tres veces da 99.99, no 100. Sumar en centavos y no en flotantes evita que un reparto
   * legítimo se rechace por el error de representación de los decimales.
   */
  it('acepta un reparto con decimales que suma exactamente 100', () => {
    expect(validarBeneficiarios([b('A', 33.34), b('B', 33.33), b('C', 33.33)]).ok).toBe(true)
  })

  it('rechaza 33.33 tres veces, que suman 99.99', () => {
    expect(validarBeneficiarios([b('A', 33.33), b('B', 33.33), b('C', 33.33)]).ok).toBe(false)
  })

  it('un beneficiario sin porcentaje asignado se señala', () => {
    const r = validarBeneficiarios([b('A', 100), b('B', null)])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('B')
  })

  it('ignora a los inactivos', () => {
    const inactivo = { ...b('Ex', 50), activo: false }
    expect(validarBeneficiarios([b('A', 100), inactivo]).ok).toBe(true)
  })
})

describe('resumirBeneficiarios', () => {
  it('cuenta y suma solo a los designados y activos', () => {
    const r = resumirBeneficiarios([b('A', 60), b('B', 40), b('Hijo', null, false)])
    expect(r.cuantos).toBe(2)
    expect(r.suma).toBe(100)
    expect(r.completo).toBe(true)
  })

  it('marca incompleto cuando no llega a 100', () => {
    expect(resumirBeneficiarios([b('A', 60)]).completo).toBe(false)
  })

  it('sin designados no está incompleto: no hay nada que repartir', () => {
    const r = resumirBeneficiarios([b('Hijo', null, false)])
    expect(r.cuantos).toBe(0)
    expect(r.completo).toBe(true)
  })
})

describe('edadDe', () => {
  it('calcula la edad en años cumplidos', () => {
    expect(edadDe('2000-08-21', HOY)).toBe(26)
    expect(edadDe('2000-08-22', HOY)).toBe(25)
  })

  it('sin fecha no inventa una edad', () => {
    expect(edadDe(null, HOY)).toBeNull()
  })

  it('un recién nacido tiene 0, no null', () => {
    expect(edadDe('2026-08-01', HOY)).toBe(0)
  })
})
