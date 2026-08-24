import { describe, it, expect } from 'vitest'
import { numeroPolizaVisible, etiquetaTipo } from './presentacion'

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
