import { describe, it, expect } from 'vitest'
import { generarCsv } from './csv'

interface Fila { nombre: string; monto: number; nota: string | null }

const columnas = [
  { encabezado: 'Nombre', valor: (f: Fila) => f.nombre },
  { encabezado: 'Monto',  valor: (f: Fila) => f.monto },
  { encabezado: 'Nota',   valor: (f: Fila) => f.nota },
]

describe('generarCsv', () => {
  it('escribe encabezados y filas', () => {
    const csv = generarCsv([{ nombre: 'Ana', monto: 10, nota: 'ok' }], columnas)
    expect(csv).toBe('Nombre,Monto,Nota\r\nAna,10,ok')
  })

  it('entrecomilla los valores con coma', () => {
    const csv = generarCsv([{ nombre: 'López, Ana', monto: 1, nota: null }], columnas)
    expect(csv).toContain('"López, Ana"')
  })

  it('duplica las comillas internas', () => {
    const csv = generarCsv([{ nombre: 'Ana "La Jefa"', monto: 1, nota: null }], columnas)
    expect(csv).toContain('"Ana ""La Jefa"""')
  })

  it('entrecomilla los valores con salto de línea', () => {
    const csv = generarCsv([{ nombre: 'linea1\nlinea2', monto: 1, nota: null }], columnas)
    expect(csv).toContain('"linea1\nlinea2"')
  })

  it('convierte null y undefined en cadena vacía', () => {
    const csv = generarCsv([{ nombre: 'Ana', monto: 0, nota: null }], columnas)
    expect(csv.split('\r\n')[1]).toBe('Ana,0,')
  })

  it('neutraliza las fórmulas para que Excel no las ejecute', () => {
    const csv = generarCsv([{ nombre: '=SUM(A1:A9)', monto: 1, nota: null }], columnas)
    expect(csv).toContain("'=SUM(A1:A9)")
  })

  it('con lista vacía deja solo los encabezados', () => {
    expect(generarCsv([], columnas)).toBe('Nombre,Monto,Nota')
  })
})
