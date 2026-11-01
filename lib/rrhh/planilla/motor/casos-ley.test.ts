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
  // Ninguno de estos casos ejercita una tabla por antigüedad; se deja vacío para que la entrada
  // compile contra la interfaz real de EntradaMotor.
  escalasPorConcepto: {},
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
