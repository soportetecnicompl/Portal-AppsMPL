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
    const r = ordenarConceptos([c('a')], [base('a', 'fantasma')])
    expect(r.map(x => x.id)).toEqual(['a'])
  })
})
