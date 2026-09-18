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
