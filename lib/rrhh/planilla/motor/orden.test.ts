import { describe, it, expect } from 'vitest'
import { ordenarConceptos } from './orden'
import { ErrorDeCatalogo, type Concepto, type BaseDeclarada } from '../tipos'

const c = (id: string, orden = 100): Concepto => ({
  id,
  clave: id,
  nombre: id,
  naturaleza: 'deduccion',
  tipoFormula: 'monto_fijo',
  parametros: { monto: 0 },
  orden,
})

const base = (conceptoId: string, integraId: string): BaseDeclarada =>
  ({ conceptoId, integraId, signo: 1 })

describe('ordenarConceptos', () => {
  it('respeta el orden declarado cuando no hay dependencias', () => {
    const r = ordenarConceptos([c('b', 200), c('a', 100)], [])
    expect(r.map(x => x.id)).toEqual(['a', 'b'])
  })

  it('pone antes al concepto que integra la base de otro', () => {
    // El ISR necesita el IHSS calculado para restarlo de su base, aunque su orden diga lo contrario.
    const r = ordenarConceptos([c('isr', 100), c('ihss', 900)], [base('isr', 'ihss')])
    expect(r.map(x => x.id)).toEqual(['ihss', 'isr'])
  })

  it('resuelve una cadena de tres', () => {
    const r = ordenarConceptos(
      [c('c'), c('b'), c('a')],
      [base('c', 'b'), base('b', 'a')],
    )
    expect(r.map(x => x.id)).toEqual(['a', 'b', 'c'])
  })

  it('rechaza un ciclo en vez de colgarse', () => {
    expect(() => ordenarConceptos([c('a'), c('b')], [base('a', 'b'), base('b', 'a')]))
      .toThrow(ErrorDeCatalogo)
  })

  it('el error del ciclo nombra los conceptos involucrados', () => {
    expect(() => ordenarConceptos([c('a'), c('b')], [base('a', 'b'), base('b', 'a')]))
      .toThrow(/a|b/)
  })

  it('ignora una base que apunta a un concepto que no esta en la corrida', () => {
    // Acá se IGNORA a propósito: el trabajo de esta función es ordenar lo que hay. Quien no la deja
    // pasar es `baseDe` en index.ts, que es donde valuarla en cero pagaría mal.
    const r = ordenarConceptos([c('a')], [base('a', 'fantasma')])
    expect(r.map(x => x.id)).toEqual(['a'])
  })
})

describe('dos conceptos con la misma identidad en una corrida', () => {
  /**
   * El índice único de la base es PARCIAL (`where vigente_hasta is null`), así que dos filas con la
   * misma clave y vigencias solapadas son legales en Postgres. El motor calculaba las dos: doble
   * descuento, sin aviso.
   */
  it('rechaza dos conceptos con la misma clave', () => {
    const uno = c('id1')
    const otro = { ...c('id2'), clave: uno.clave }
    expect(() => ordenarConceptos([uno, otro], [])).toThrow(ErrorDeCatalogo)
  })

  it('el error nombra la clave repetida', () => {
    const uno = { ...c('id1'), clave: 'ihss' }
    const otro = { ...c('id2'), clave: 'ihss' }
    expect(() => ordenarConceptos([uno, otro], [])).toThrow(/ihss/)
  })

  it('rechaza dos conceptos con el mismo id', () => {
    const uno = c('mismo')
    const otro = { ...c('mismo'), clave: 'otra' }
    expect(() => ordenarConceptos([uno, otro], [])).toThrow(ErrorDeCatalogo)
  })
})
