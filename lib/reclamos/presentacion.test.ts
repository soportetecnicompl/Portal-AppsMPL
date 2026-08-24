import { describe, it, expect } from 'vitest'
import { numeroPolizaVisible, etiquetaTipo, fechaTablero } from './presentacion'

describe('numeroPolizaVisible', () => {
  it('prefiere la póliza maestra, que es la que muestra el selector de búsqueda', () => {
    expect(numeroPolizaVisible({ poliza_maestra: 'GM-45720', numero_poliza: '609886' })).toBe('GM-45720')
  })

  it('cae al número del certificado cuando la maestra no viene o es N/A', () => {
    expect(numeroPolizaVisible({ numero_poliza: '609886' })).toBe('609886')
    expect(numeroPolizaVisible({ poliza_maestra: 'N/A', numero_poliza: '609886' })).toBe('609886')
    expect(numeroPolizaVisible({ poliza_maestra: '', numero_poliza: '609886' })).toBe('609886')
  })
})

describe('etiquetaTipo', () => {
  it('agrega Colectiva o Individual según el ramo', () => {
    expect(etiquetaTipo('Gastos Médicos', 'Gastos Médicos Colectivo')).toBe('Gastos Médicos · Colectiva')
    expect(etiquetaTipo('Gastos Médicos', 'Gastos Médicos Individual')).toBe('Gastos Médicos · Individual')
  })

  it('deja solo el nombre cuando el ramo no viene (reclamos viejos)', () => {
    expect(etiquetaTipo('Gastos Médicos', undefined)).toBe('Gastos Médicos')
    expect(etiquetaTipo('Gastos Médicos', '')).toBe('Gastos Médicos')
    expect(etiquetaTipo('Gastos Médicos', 123)).toBe('Gastos Médicos')
  })
})

describe('fechaTablero', () => {
  it('convierte el instante UTC a día y hora de Honduras (UTC-6), compactos', () => {
    expect(fechaTablero('2026-08-24T18:42:22.000Z')).toEqual({ dia: '24 ago 2026', hora: '12:42' })
  })

  it('el corrimiento de zona puede cambiar el día', () => {
    expect(fechaTablero('2026-08-25T03:10:00.000Z')).toEqual({ dia: '24 ago 2026', hora: '21:10' })
  })

  it('null con fechas ausentes o inválidas', () => {
    expect(fechaTablero('')).toBeNull()
    expect(fechaTablero('no-es-fecha')).toBeNull()
  })
})
