import { describe, it, expect } from 'vitest'
import { moneda, numero, porcentaje } from './formato'

describe('moneda', () => {
  it('sin decimales por defecto', () => {
    expect(moneda(1234)).toBe('$1,234')
  })

  it('con decimales cuando se piden', () => {
    expect(moneda(1234.567, { decimales: 2 })).toBe('$1,234.57')
  })

  it('agrupa miles y millones', () => {
    expect(moneda(1234567)).toBe('$1,234,567')
  })

  it('cero y negativos', () => {
    expect(moneda(0)).toBe('$0')
    expect(moneda(-50)).toBe('-$50')
  })

  it('valores no finitos caen a $0', () => {
    expect(moneda(NaN)).toBe('$0')
    expect(moneda(Infinity)).toBe('$0')
  })
})

describe('numero', () => {
  it('agrupa miles sin símbolo', () => {
    expect(numero(1234567)).toBe('1,234,567')
  })

  it('valores no finitos caen a 0', () => {
    expect(numero(NaN)).toBe('0')
  })
})

describe('porcentaje', () => {
  it('redondea a entero y añade el signo', () => {
    expect(porcentaje(85.4)).toBe('85%')
  })
})
