import { describe, it, expect } from 'vitest'
import { redondear, montoFijo, porcentajeSobreBase, porcentajeSobreExcedente, tramosProgresivos, proporcionalPorDias, tablaPorAntiguedad } from './formulas'
import type { Tramo } from '../tipos'

describe('redondear', () => {
  it('deja dos decimales', () => {
    expect(redondear(1234.5678)).toBe(1234.57)
  })

  it('redondea el medio centavo hacia arriba', () => {
    expect(redondear(0.125)).toBe(0.13)
  })

  it('el medio centavo de un negativo tambien va hacia arriba: el criterio es hacia +infinito', () => {
    // No es "hacia arriba en valor absoluto": -0.125 da -0.12, no -0.13. Es lo que hace
    // `Math.round`, y el comentario de `redondear` decía otra cosa.
    expect(redondear(-0.125)).toBe(-0.12)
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

  it('lanza si piso > techo (incluso con base positiva)', () => {
    expect(() => porcentajeSobreBase(10000, { tasa: 0.025, techo: 5000, piso: 6000 })).toThrow()
  })

  it('lanza si piso > techo aunque la base sea 0', () => {
    expect(() => porcentajeSobreBase(0, { tasa: 0.025, techo: 5000, piso: 6000 })).toThrow()
  })

  it('lanza si piso > techo aunque la base sea negativa', () => {
    expect(() => porcentajeSobreBase(-500, { tasa: 0.025, techo: 5000, piso: 6000 })).toThrow()
  })

  it('lanza si base es NaN', () => {
    expect(() => porcentajeSobreBase(NaN, { tasa: 0.025, techo: null, piso: 0 })).toThrow()
  })

  it('lanza si base es Infinity', () => {
    expect(() => porcentajeSobreBase(Infinity, { tasa: 0.025, techo: null, piso: 0 })).toThrow()
  })
})

describe('porcentajeSobreExcedente', () => {
  it('aplica la tasa solo a lo que pasa del umbral: es lo que hace el RAP', () => {
    expect(porcentajeSobreExcedente(15000, { tasa: 0.015, umbral: 11000 })).toBe(60)
  })

  it('no cobra nada cuando la base no llega al umbral', () => {
    expect(porcentajeSobreExcedente(9000, { tasa: 0.015, umbral: 11000 })).toBe(0)
  })

  it('no cobra nada cuando la base es exactamente el umbral', () => {
    expect(porcentajeSobreExcedente(11000, { tasa: 0.015, umbral: 11000 })).toBe(0)
  })

  it('lanza si base es NaN', () => {
    expect(() => porcentajeSobreExcedente(NaN, { tasa: 0.015, umbral: 11000 })).toThrow()
  })

  it('lanza si base es Infinity', () => {
    expect(() => porcentajeSobreExcedente(Infinity, { tasa: 0.015, umbral: 11000 })).toThrow()
  })
})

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

describe('tramosProgresivos - validación de tabla', () => {
  it('tramos desordenados dan el mismo resultado que ordenados', () => {
    const ordenados: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 10000,  hasta: 20000, tasa: 0.15, cuotaFija: 0 },
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
    ]
    const desordenados: Tramo[] = [
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 10000,  hasta: 20000, tasa: 0.15, cuotaFija: 0 },
    ]
    expect(tramosProgresivos(15000, ordenados)).toBe(tramosProgresivos(15000, desordenados))
    expect(tramosProgresivos(25000, ordenados)).toBe(tramosProgresivos(25000, desordenados))
  })

  it('una tabla con hueco entre tramos lanza', () => {
    const conHueco: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 12000,  hasta: 20000, tasa: 0.15, cuotaFija: 0 }, // Hueco: 10000 a 12000
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
    ]
    expect(() => tramosProgresivos(15000, conHueco)).toThrow()
  })

  it('una tabla con solape entre tramos lanza', () => {
    const conSolape: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 9000,   hasta: 20000, tasa: 0.15, cuotaFija: 0 }, // Solape: 9000-10000
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
    ]
    expect(() => tramosProgresivos(15000, conSolape)).toThrow()
  })

  it('un hasta nulo en un tramo que no es el ultimo lanza', () => {
    const hastaNuloEnMedio: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 10000,  hasta: null,  tasa: 0.15, cuotaFija: 0 }, // hasta nulo en el medio
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
    ]
    expect(() => tramosProgresivos(15000, hastaNuloEnMedio)).toThrow()
  })

  it('una base que supera el hasta del ultimo tramo finito lanza', () => {
    const tramoUltimoFinito: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 10000,  hasta: 20000, tasa: 0.15, cuotaFija: 0 },
      { desde: 20000,  hasta: 30000, tasa: 0.20, cuotaFija: 1500 }, // hasta finito
    ]
    expect(() => tramosProgresivos(35000, tramoUltimoFinito)).toThrow()
  })

  it('tabla con hueco + base 0 lanza', () => {
    const conHueco: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 12000,  hasta: 20000, tasa: 0.15, cuotaFija: 0 }, // Hueco: 10000 a 12000
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
    ]
    expect(() => tramosProgresivos(0, conHueco)).toThrow()
  })

  it('tabla con hueco + base negativa lanza', () => {
    const conHueco: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 12000,  hasta: 20000, tasa: 0.15, cuotaFija: 0 }, // Hueco: 10000 a 12000
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
    ]
    expect(() => tramosProgresivos(-100, conHueco)).toThrow()
  })

  it('hasta nulo en el medio + base 0 lanza', () => {
    const hastaNuloEnMedio: Tramo[] = [
      { desde: 0,      hasta: 10000, tasa: 0,    cuotaFija: 0 },
      { desde: 10000,  hasta: null,  tasa: 0.15, cuotaFija: 0 }, // hasta nulo en el medio
      { desde: 20000,  hasta: null,  tasa: 0.20, cuotaFija: 1500 },
    ]
    expect(() => tramosProgresivos(0, hastaNuloEnMedio)).toThrow()
  })

  it('NaN en base lanza', () => {
    expect(() => tramosProgresivos(NaN, TABLA)).toThrow()
  })

  it('Infinity en base lanza', () => {
    expect(() => tramosProgresivos(Infinity, TABLA)).toThrow()
  })
})

describe('proporcionalPorDias - guardas de finitud', () => {
  it('NaN en base lanza', () => {
    expect(() => proporcionalPorDias(NaN, { diasCausados: 180, diasDelPeriodo: 360 })).toThrow()
  })

  it('Infinity en base lanza', () => {
    expect(() => proporcionalPorDias(Infinity, { diasCausados: 180, diasDelPeriodo: 360 })).toThrow()
  })
})

describe('tablaPorAntiguedad - guardas de finitud', () => {
  const ESCALA = [
    { desdeAnios: 1, valor: 10 },
    { desdeAnios: 2, valor: 12 },
  ]

  it('NaN en anos lanza', () => {
    expect(() => tablaPorAntiguedad(NaN, ESCALA)).toThrow()
  })

  it('Infinity en anos lanza', () => {
    expect(() => tablaPorAntiguedad(Infinity, ESCALA)).toThrow()
  })
})
