import { describe, it, expect } from 'vitest'
import { fechaRenovacion, diasHastaRenovacion, estadoRenovacion } from './fechas'

describe('fechaRenovacion', () => {
  it('devuelve el último día del mes, a medianoche local', () => {
    const f = fechaRenovacion('2026-08')!
    expect(f.getFullYear()).toBe(2026)
    expect(f.getMonth()).toBe(7)   // agosto
    expect(f.getDate()).toBe(31)
    expect(f.getHours()).toBe(0)
  })

  it('maneja febrero de año bisiesto', () => {
    expect(fechaRenovacion('2028-02')!.getDate()).toBe(29)
  })

  it('maneja febrero de año no bisiesto', () => {
    expect(fechaRenovacion('2027-02')!.getDate()).toBe(28)
  })

  it('devuelve null para vacío, null y undefined', () => {
    expect(fechaRenovacion('')).toBeNull()
    expect(fechaRenovacion(null)).toBeNull()
    expect(fechaRenovacion(undefined)).toBeNull()
  })

  it('devuelve null para formatos inválidos', () => {
    expect(fechaRenovacion('2026-13')).toBeNull()
    expect(fechaRenovacion('2026-00')).toBeNull()
    expect(fechaRenovacion('2026-08-15')).toBeNull()
    expect(fechaRenovacion('agosto')).toBeNull()
  })
})

describe('diasHastaRenovacion', () => {
  it('el primer día del mes faltan los días que quedan del mes', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 1))).toBe(30)
  })

  it('el último día del mes es 0, no negativo', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 31))).toBe(0)
  })

  it('una licencia del mes en curso NO está vencida a mitad de mes', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 15))).toBeGreaterThanOrEqual(0)
  })

  it('el mes siguiente ya está vencida', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 8, 1))).toBe(-1)
  })

  it('ignora la hora del día', () => {
    expect(diasHastaRenovacion('2026-08', new Date(2026, 7, 15, 23, 59))).toBe(
      diasHastaRenovacion('2026-08', new Date(2026, 7, 15, 0, 1)),
    )
  })

  it('devuelve null si no hay fecha de renovación', () => {
    expect(diasHastaRenovacion('', new Date(2026, 7, 1))).toBeNull()
  })
})

describe('estadoRenovacion', () => {
  it('clasifica por umbrales', () => {
    expect(estadoRenovacion(-1)).toBe('vencida')
    expect(estadoRenovacion(0)).toBe('urgente')
    expect(estadoRenovacion(7)).toBe('urgente')
    expect(estadoRenovacion(8)).toBe('proxima')
    expect(estadoRenovacion(30)).toBe('proxima')
    expect(estadoRenovacion(31)).toBe('lejana')
  })
})
