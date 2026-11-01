import { describe, it, expect } from 'vitest'
import { formatearPorcentaje, formatearVariacion, variacion } from './variacion'

describe('variacion', () => {
  it('diferencia y porcentaje respecto del anterior', () => {
    expect(variacion(12, 10)).toEqual({ diferencia: 2, porcentaje: 0.2 })
    expect(variacion(8, 10)).toEqual({ diferencia: -2, porcentaje: -0.2 })
  })
  it('con anterior cero no hay porcentaje, no infinito', () => {
    expect(variacion(5, 0)).toEqual({ diferencia: 5, porcentaje: null })
    expect(variacion(0, 0)).toEqual({ diferencia: 0, porcentaje: null })
  })
  it('si falta alguno de los dos valores no hay variación', () => {
    expect(variacion(null, 3)).toBeNull()
    expect(variacion(3, null)).toBeNull()
  })
})

describe('formatearPorcentaje', () => {
  it('una decimal con coma y espacio antes del signo', () => {
    expect(formatearPorcentaje(0.1234)).toBe('12,3 %')
    expect(formatearPorcentaje(0)).toBe('0,0 %')
  })
  it('null es una raya, no cero', () => {
    expect(formatearPorcentaje(null)).toBe('—')
  })
})

describe('formatearVariacion', () => {
  it('sube, baja y sin cambio llevan texto además de la flecha', () => {
    expect(formatearVariacion({ diferencia: 2, porcentaje: 0.2 })).toBe('▲ +2 (+20,0 %)')
    expect(formatearVariacion({ diferencia: -1, porcentaje: -0.1 })).toBe('▼ -1 (-10,0 %)')
    expect(formatearVariacion({ diferencia: 0, porcentaje: null })).toBe('= sin cambio')
  })
  it('sin porcentaje muestra solo la diferencia', () => {
    expect(formatearVariacion({ diferencia: 5, porcentaje: null })).toBe('▲ +5')
  })
  it('para razones (rotación, tasa) la diferencia va en puntos porcentuales', () => {
    expect(formatearVariacion({ diferencia: 0.012, porcentaje: 1.2 }, 'razon')).toBe('▲ +1,2 pp')
    expect(formatearVariacion({ diferencia: -0.005, porcentaje: -0.1 }, 'razon')).toBe('▼ -0,5 pp')
  })
  it('null es una raya', () => {
    expect(formatearVariacion(null)).toBe('—')
  })
})
