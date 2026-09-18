import { describe, it, expect } from 'vitest'
import { parametrosDe, ErrorDeCatalogo, type Concepto } from './tipos'

const concepto = (tipoFormula: Concepto['tipoFormula'], parametros: unknown): Concepto => ({
  id: 'c1',
  clave: 'prueba',
  nombre: 'Prueba',
  naturaleza: 'deduccion',
  tipoFormula,
  parametros,
  orden: 100,
})

describe('parametrosDe', () => {
  it('acepta un monto fijo', () => {
    const p = parametrosDe(concepto('monto_fijo', { monto: 500 }))
    expect(p).toEqual({ tipo: 'monto_fijo', monto: 500 })
  })

  it('acepta un porcentaje sobre base con techo', () => {
    const p = parametrosDe(concepto('porcentaje_sobre_base', { tasa: 0.025, techo: 11000 }))
    expect(p).toEqual({ tipo: 'porcentaje_sobre_base', tasa: 0.025, techo: 11000, piso: 0 })
  })

  it('rechaza una tasa que no es un numero', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: 'mucho' })))
      .toThrow(ErrorDeCatalogo)
  })

  it('nombra la clave del concepto en el error, para poder ir a arreglarlo', () => {
    expect(() => parametrosDe(concepto('monto_fijo', {})))
      .toThrow(/prueba/)
  })

  it('rechaza una tasa negativa', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: -0.1 })))
      .toThrow(ErrorDeCatalogo)
  })
})
