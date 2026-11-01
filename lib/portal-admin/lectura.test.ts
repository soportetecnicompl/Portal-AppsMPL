import { describe, it, expect } from 'vitest'
import { interpretarFila, interpretarLista, ErrorBaseInaccesible, SIN_FILAS } from './lectura'

const fila = { id: 'u1', email: 'ana@mpl.hn' }

describe('interpretarFila', () => {
  it('devuelve la fila cuando la lectura trajo datos', () => {
    expect(interpretarFila({ data: fila, error: null })).toEqual(fila)
  })

  it('devuelve null cuando la consulta no encontró la fila', () => {
    expect(interpretarFila({ data: null, error: { code: SIN_FILAS, message: 'no rows' } })).toBeNull()
  })

  it('devuelve null cuando no hay fila ni error', () => {
    expect(interpretarFila({ data: null, error: null })).toBeNull()
  })

  it('lanza cuando la base no se pudo consultar', () => {
    expect(() =>
      interpretarFila({ data: null, error: { code: '', message: 'fetch failed' } }),
    ).toThrow(ErrorBaseInaccesible)
  })

  it('conserva el mensaje de origen para poder diagnosticar', () => {
    expect(() =>
      interpretarFila({ data: null, error: { code: '57P03', message: 'the database system is starting up' } }),
    ).toThrow(/the database system is starting up/)
  })
})

describe('interpretarLista', () => {
  it('devuelve las filas cuando la lectura trajo datos', () => {
    expect(interpretarLista({ data: [fila], error: null })).toEqual([fila])
  })

  it('devuelve [] cuando la consulta no encontró nada', () => {
    expect(interpretarLista({ data: [], error: null })).toEqual([])
  })

  it('lanza en vez de devolver [] cuando la base no se pudo consultar', () => {
    expect(() =>
      interpretarLista({ data: null, error: { code: '', message: 'fetch failed' } }),
    ).toThrow(ErrorBaseInaccesible)
  })
})
