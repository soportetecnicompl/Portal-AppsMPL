import { describe, it, expect } from 'vitest'
import { transicionesValidas, puedeTransicionar } from './estados'

describe('transicionesValidas', () => {
  it('desde nuevo permite documentacion_incompleta y en_proceso', () => {
    expect(transicionesValidas('nuevo', false).sort()).toEqual(['documentacion_incompleta', 'en_proceso'])
  })

  it('documentacion_incompleta y en_proceso son bidireccionales', () => {
    expect(transicionesValidas('documentacion_incompleta', false)).toContain('en_proceso')
    expect(transicionesValidas('en_proceso', false)).toContain('documentacion_incompleta')
  })

  it('enviado_aseguradora permite aprobado y rechazado', () => {
    expect(transicionesValidas('enviado_aseguradora', false).sort()).toEqual(['aprobado', 'rechazado'])
  })

  it('aprobado y rechazado avanzan a pagado_cerrado', () => {
    expect(transicionesValidas('aprobado', false)).toEqual(['pagado_cerrado'])
    expect(transicionesValidas('rechazado', false)).toEqual(['pagado_cerrado'])
  })

  it('pagado_cerrado es terminal para no-admin', () => {
    expect(transicionesValidas('pagado_cerrado', false)).toEqual([])
  })

  it('pagado_cerrado solo lo reabre un admin (a en_proceso)', () => {
    expect(transicionesValidas('pagado_cerrado', true)).toEqual(['en_proceso'])
  })

  it('devuelve una copia, no la referencia interna (no se puede mutar el estado del módulo)', () => {
    const a = transicionesValidas('nuevo', false)
    a.push('pagado_cerrado')
    const b = transicionesValidas('nuevo', false)
    expect(b).not.toContain('pagado_cerrado')
    expect(b.length).toBe(2)
  })
})

describe('puedeTransicionar', () => {
  it('acepta una transición válida', () => {
    expect(puedeTransicionar('nuevo', 'en_proceso', false)).toBe(true)
  })
  it('rechaza un salto inválido', () => {
    expect(puedeTransicionar('nuevo', 'pagado_cerrado', false)).toBe(false)
  })
  it('rechaza reabrir si no es admin', () => {
    expect(puedeTransicionar('pagado_cerrado', 'en_proceso', false)).toBe(false)
  })
  it('permite reabrir si es admin', () => {
    expect(puedeTransicionar('pagado_cerrado', 'en_proceso', true)).toBe(true)
  })
})
