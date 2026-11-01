import { describe, it, expect } from 'vitest'
import { construirQuery, leerParametros } from './parametros'

const HOY = '2026-05-20'

describe('leerParametros', () => {
  it('sin parámetros: mes en curso, comparar activo, pestaña plantilla, sin aviso', () => {
    expect(leerParametros({}, HOY)).toEqual({
      rango: { desde: '2026-05-01', hasta: '2026-05-31' }, comparar: true, pestana: 'plantilla', aviso: null,
    })
  })
  it('lee desde, hasta, comparar y pestaña', () => {
    const r = leerParametros({ desde: '2026-03-01', hasta: '2026-03-31', comparar: '0', pestana: 'ausentismo' }, HOY)
    expect(r.rango).toEqual({ desde: '2026-03-01', hasta: '2026-03-31' })
    expect(r.comparar).toBe(false)
    expect(r.pestana).toBe('ausentismo')
  })
  it('una pestaña desconocida vuelve a plantilla', () => {
    expect(leerParametros({ pestana: 'salarios' }, HOY).pestana).toBe('plantilla')
  })
  it('un rango inválido vuelve al mes y trae aviso', () => {
    const r = leerParametros({ desde: '2026-04-10', hasta: '2026-04-01' }, HOY)
    expect(r.rango).toEqual({ desde: '2026-05-01', hasta: '2026-05-31' })
    expect(r.aviso).toMatch(/posterior/)
  })
  it('un parámetro repetido (array) usa el primero', () => {
    const r = leerParametros({ desde: ['2026-03-01', '2026-04-01'], hasta: '2026-03-31' }, HOY)
    expect(r.rango.desde).toBe('2026-03-01')
  })
})

describe('construirQuery', () => {
  it('arma los parámetros en un orden estable', () => {
    expect(construirQuery({ desde: '2026-03-01', hasta: '2026-03-31', comparar: true, pestana: 'plantilla' }))
      .toBe('desde=2026-03-01&hasta=2026-03-31&comparar=1&pestana=plantilla')
    expect(construirQuery({ desde: '2026-03-01', hasta: '2026-03-31', comparar: false, pestana: 'contratos' }))
      .toBe('desde=2026-03-01&hasta=2026-03-31&comparar=0&pestana=contratos')
  })
})
