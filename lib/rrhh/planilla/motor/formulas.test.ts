import { describe, it, expect } from 'vitest'
import { redondear, montoFijo, porcentajeSobreBase, porcentajeSobreExcedente } from './formulas'

describe('redondear', () => {
  it('deja dos decimales', () => {
    expect(redondear(1234.5678)).toBe(1234.57)
  })

  it('redondea el medio centavo hacia arriba', () => {
    expect(redondear(0.125)).toBe(0.13)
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
