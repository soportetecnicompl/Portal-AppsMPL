import { describe, it, expect } from 'vitest'
import { numeroPolizaVisible, subtipoRamo, fechaTablero } from './presentacion'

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

describe('subtipoRamo', () => {
  it('distingue Colectiva de Individual según el ramo', () => {
    expect(subtipoRamo('Gastos Médicos Colectivo')).toBe('Colectiva')
    expect(subtipoRamo('Gastos Médicos Individual')).toBe('Individual')
  })

  it('null cuando el ramo no viene', () => {
    expect(subtipoRamo(undefined)).toBeNull()
    expect(subtipoRamo('')).toBeNull()
    expect(subtipoRamo(123)).toBeNull()
  })
})

describe('fechaTablero', () => {
  it('convierte el instante UTC a día y hora de Honduras (UTC-6), compactos', () => {
    expect(fechaTablero('2026-08-24T18:42:22.000Z')).toEqual({ dia: '24/08/26', hora: '12:42' })
  })

  it('el corrimiento de zona puede cambiar el día', () => {
    expect(fechaTablero('2026-08-25T03:10:00.000Z')).toEqual({ dia: '24/08/26', hora: '21:10' })
  })

  it('null con fechas ausentes o inválidas', () => {
    expect(fechaTablero('')).toBeNull()
    expect(fechaTablero('no-es-fecha')).toBeNull()
  })
})
