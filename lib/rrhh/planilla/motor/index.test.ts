import { describe, it, expect } from 'vitest'
import { calcular, VERSION_MOTOR, type EntradaMotor } from './index'
import { ErrorDeCatalogo, type Concepto, type BaseDeclarada } from '../tipos'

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
  escalasPorConcepto: {},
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
    // La escala tiene su propio campo, separado de los tramos progresivos: no comparte forma con
    // un tramo (no tiene techo ni tasa), así que no tiene sentido reinterpretar `Tramo` para esto.
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('vacaciones', 'devengado', 'tabla_por_antiguedad', {}, 50))
    entrada.escalasPorConcepto.vacaciones = [
      { desdeAnios: 1, valor: 10 },
      { desdeAnios: 3, valor: 15 },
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

  it('proporcional_por_dias se resuelve a traves de calcular, con los dias de la corrida', () => {
    // Este camino quedaba invisible a la suite: solo se probaba la formula pura, nunca a traves
    // del motor, que es donde el bug del Critico (el `||` en vez de `??`) vivía.
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('decimo', 'devengado', 'proporcional_por_dias', {}, 60))
    entrada.diasCausados = 10
    entrada.diasDelPeriodo = 20

    const r = calcular(entrada)
    // La base por defecto (sin BaseDeclarada propia) es el salarioBase: 15000 * (10/20) = 7500.
    expect(r.lineas.find(l => l.clave === 'decimo')?.monto).toBe(7500)
  })

  it('rechaza un proporcional_por_dias con diasDelPeriodo en 0 en su catalogo, en vez de sustituirlo en silencio', () => {
    // Es el test que habria detectado el Critico: un `diasDelPeriodo: 0` en los parametros del
    // concepto tiene que LANZAR, no caer silenciosamente al `diasDelPeriodo` de la corrida.
    const entrada = entradaBase()
    entrada.conceptos.push(
      concepto('decimo', 'devengado', 'proporcional_por_dias', { diasDelPeriodo: 0 }, 60),
    )

    expect(() => calcular(entrada)).toThrow()
  })

  it('lo capturado a mano en 0 gana sobre un monto del catalogo distinto de cero', () => {
    // El caso que distingue `??` de `||`: 0 es un valor legítimo capturado a mano (el bono de este
    // período fue cero), y no tiene que "caer" al monto del catálogo porque sea falsy.
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('bono', 'devengado', 'monto_fijo', { monto: 500 }, 15))
    entrada.montosFijosPorConcepto = { bono: 0 }

    const r = calcular(entrada)
    expect(r.lineas.find(l => l.clave === 'bono')?.monto).toBe(0)
    expect(r.totalDevengado).toBe(15000)
  })

  it('la suma de las lineas cuadra con los totales, tambien para deduccion y aporte_patronal', () => {
    const entrada = entradaBase()
    entrada.conceptos.push(
      concepto('infop', 'aporte_patronal', 'porcentaje_sobre_base', { tasa: 0.01 }, 40),
    )
    entrada.bases.push({ conceptoId: 'infop', integraId: 'sueldo', signo: 1 })

    const r = calcular(entrada)
    const deducido = r.lineas.filter(l => l.naturaleza === 'deduccion').reduce((s, l) => s + l.monto, 0)
    const aportado = r.lineas.filter(l => l.naturaleza === 'aporte_patronal').reduce((s, l) => s + l.monto, 0)
    expect(deducido).toBe(r.totalDeducido)
    expect(aportado).toBe(r.totalAportePatronal)
  })
})

describe('el borde de la entrada', () => {
  /**
   * Las guardas de finitud del motor cubrían `base`, que es un valor INTERNO. Los campos que llegan
   * de afuera no las tenían, y por ahí va a entrar el pegado desde Excel de la grilla de novedades
   * del Plan 2: un `NaN` se propagaba hasta el neto y una novedad negativa sobre una deducción
   * SUMABA al neto, las dos cosas sin lanzar.
   */
  it('rechaza un salarioBase que no es un numero utilizable', () => {
    const entrada = entradaBase()
    entrada.salarioBase = Number.NaN
    expect(() => calcular(entrada)).toThrow(/salarioBase/)
  })

  it('rechaza diasCausados NaN, que los guards de <= 0 no atrapan', () => {
    const entrada = entradaBase()
    entrada.diasCausados = Number.NaN
    expect(() => calcular(entrada)).toThrow(/diasCausados/)
  })

  it('rechaza diasDelPeriodo NaN', () => {
    const entrada = entradaBase()
    entrada.diasDelPeriodo = Number.NaN
    expect(() => calcular(entrada)).toThrow(/diasDelPeriodo/)
  })

  it('rechaza aniosDeAntiguedad infinito', () => {
    const entrada = entradaBase()
    entrada.aniosDeAntiguedad = Number.POSITIVE_INFINITY
    expect(() => calcular(entrada)).toThrow(/aniosDeAntiguedad/)
  })

  it('rechaza una novedad NaN, nombrando el concepto', () => {
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('bono', 'devengado', 'monto_fijo', { monto: 0 }, 15))
    entrada.montosFijosPorConcepto = { bono: Number.NaN }
    expect(() => calcular(entrada)).toThrow(/bono/)
  })

  it('rechaza una novedad negativa: sobre una deduccion seria un pago', () => {
    // -5000 capturado sobre una deducción daba un neto de 20000 con un sueldo de 15000.
    const entrada = entradaBase()
    entrada.conceptos.push(concepto('prestamo', 'deduccion', 'monto_fijo', { monto: 0 }, 15))
    entrada.montosFijosPorConcepto = { prestamo: -5000 }
    expect(() => calcular(entrada)).toThrow(/prestamo/)
  })

  it('rechaza una novedad sobre un concepto que no es monto_fijo, en vez de descartarla', () => {
    // El IHSS se calcula con su fórmula: una novedad de 999 sobre él no se aplicaba ni avisaba.
    const entrada = entradaBase()
    entrada.montosFijosPorConcepto = { ihss: 999 }
    expect(() => calcular(entrada)).toThrow(/ihss/)
  })

  it('valida el borde ANTES de evaluar nada', () => {
    // Si validara sobre la marcha, un catálogo que lanza por otra razón taparía el error de datos.
    const entrada = entradaBase()
    entrada.salarioBase = Number.NaN
    entrada.tramosPorConcepto = {}
    expect(() => calcular(entrada)).toThrow(/salarioBase/)
  })
})

describe('una base que apunta fuera de la corrida', () => {
  /**
   * `ordenarConceptos` las ignora a propósito —su trabajo es ordenar lo que hay—, pero valuarlas en
   * cero es otra cosa: si el concepto que forma tu base no aplica en este período, tu base cambió
   * de significado y nadie decidió eso. Con `signo: -1` es peor: el ISR sobre `sueldo − ihss` con
   * el IHSS afuera se calculaba sobre el sueldo entero y deducía de más.
   */
  it('lanza en vez de sumarla como cero', () => {
    const entrada = entradaBase()
    entrada.conceptos = entrada.conceptos.filter(c => c.id !== 'ihss')
    expect(() => calcular(entrada)).toThrow(ErrorDeCatalogo)
  })

  it('el error nombra los dos conceptos: el que declara la base y el que falta', () => {
    const entrada = entradaBase()
    entrada.conceptos = entrada.conceptos.filter(c => c.id !== 'ihss')
    expect(() => calcular(entrada)).toThrow(/isr/)
    expect(() => calcular(entrada)).toThrow(/ihss/)
  })
})

describe('VERSION_MOTOR', () => {
  it('es un entero que las planillas cerradas van a guardar', () => {
    expect(Number.isInteger(VERSION_MOTOR)).toBe(true)
  })
})
