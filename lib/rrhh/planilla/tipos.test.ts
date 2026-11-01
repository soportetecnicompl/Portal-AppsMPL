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

describe('una clave desconocida en los parametros', () => {
  /**
   * El caso que motiva `.strict()`: zod descarta por defecto lo que no reconoce, y `techo` tiene
   * `.default(null)` (= sin techo). Con `techho` mal escrito, el concepto quedaba
   * `{ tasa: 0.025, techo: null, piso: 0 }` — un IHSS sobre 30000 cobraba 750 en vez de 275, sin
   * un solo error. Una clave que nadie lee no es un detalle cosmético: es un parámetro que se
   * perdió.
   */
  it('lanza en vez de descartarla en silencio', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: 0.025, techho: 11000 })))
      .toThrow(ErrorDeCatalogo)
  })

  it('el error nombra la clave del concepto, para poder ir a arreglarlo', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: 0.025, techho: 11000 })))
      .toThrow(/prueba/)
  })

  it('el error nombra la clave sobrante, para no tener que buscarla a ojo', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: 0.025, techho: 11000 })))
      .toThrow(/techho/)
  })

  it('vale para los seis tipos de formula, no solo para el que tiene defaults', () => {
    const conParametrosValidos: Record<Concepto['tipoFormula'], Record<string, unknown>> = {
      monto_fijo: { monto: 500 },
      porcentaje_sobre_base: { tasa: 0.025 },
      porcentaje_sobre_excedente: { tasa: 0.015, umbral: 11000 },
      tramos_progresivos: {},
      proporcional_por_dias: {},
      tabla_por_antiguedad: {},
    }

    for (const [tipo, parametros] of Object.entries(conParametrosValidos)) {
      const c = concepto(tipo as Concepto['tipoFormula'], { ...parametros, sobrante: 1 })
      expect(() => parametrosDe(c), `${tipo} acepto una clave desconocida`).toThrow(ErrorDeCatalogo)
    }
  })
})

describe('la cota superior de la tasa', () => {
  /**
   * La convención es la FRACCIÓN (0.025), no el porcentaje (2.5). Quien escribe `25` queriendo
   * decir 25% generaba una deducción de 375000 sobre un sueldo de 15000 y un neto de -360000, sin
   * que nada lo detectara.
   */
  it('rechaza una tasa mayor que 1, que es alguien escribiendo el porcentaje', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_base', { tasa: 25 })))
      .toThrow(ErrorDeCatalogo)
  })

  it('tambien en porcentaje_sobre_excedente', () => {
    expect(() => parametrosDe(concepto('porcentaje_sobre_excedente', { tasa: 25, umbral: 11000 })))
      .toThrow(ErrorDeCatalogo)
  })

  it('acepta la tasa 1, que es el 100% y es un valor legitimo', () => {
    const p = parametrosDe(concepto('porcentaje_sobre_base', { tasa: 1 }))
    expect(p).toEqual({ tipo: 'porcentaje_sobre_base', tasa: 1, techo: null, piso: 0 })
  })
})
