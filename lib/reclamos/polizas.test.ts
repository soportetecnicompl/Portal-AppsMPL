import { describe, it, expect } from 'vitest'
import { normalizarReclamosSF } from './polizas'

describe('normalizarReclamosSF', () => {
  it('devuelve vacío cuando el campo no viene', () => {
    expect(normalizarReclamosSF(undefined)).toEqual([])
  })

  it('devuelve vacío cuando el campo no es un arreglo', () => {
    expect(normalizarReclamosSF({ numero: '1' })).toEqual([])
  })

  it('normaliza un reclamo completo', () => {
    const r = normalizarReclamosSF([{
      numero: '00001234',
      estado: 'Cerrado',
      diagnostico: 'Rinitis',
      monto: 1500,
      total_reclamado: 1500,
      valor_reclamado: 1500,
      importe_pago: 1200,
      deducible: 200,
      coaseguro: 100,
      fecha: '2026-05-10T00:00:00.000Z',
      asegurado: 'Juan Pérez',
    }])
    expect(r).toHaveLength(1)
    expect(r[0].numero).toBe('00001234')
    expect(r[0].importe_pago).toBe(1200)
  })

  it('rellena con valores neutros los campos que falten, sin romperse', () => {
    const r = normalizarReclamosSF([{ numero: '99' }])
    expect(r[0]).toEqual({
      numero: '99',
      estado: 'Sin estado',
      diagnostico: '',
      monto: 0,
      total_reclamado: 0,
      valor_reclamado: 0,
      importe_pago: 0,
      deducible: 0,
      coaseguro: 0,
      fecha: '',
      asegurado: '',
    })
  })

  it('descarta entradas que no son objetos', () => {
    expect(normalizarReclamosSF([null, 'x', 5])).toEqual([])
  })

  it('convierte montos que llegan como texto', () => {
    const r = normalizarReclamosSF([{ numero: '1', monto: '2500.50' }])
    expect(r[0].monto).toBe(2500.5)
  })
})
