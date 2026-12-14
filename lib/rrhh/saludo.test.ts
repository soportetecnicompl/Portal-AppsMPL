import { describe, it, expect } from 'vitest'
import { saludoSegunHora, fechaLarga } from './saludo'

// Honduras es UTC-6 todo el año, sin horario de verano.
const aLas = (horaHn: number) => new Date(Date.UTC(2026, 11, 11, horaHn + 6, 0))

describe('saludoSegunHora', () => {
  it('por la mañana', () => {
    expect(saludoSegunHora(aLas(6))).toBe('Buenos días')
    expect(saludoSegunHora(aLas(11))).toBe('Buenos días')
  })
  it('por la tarde', () => {
    expect(saludoSegunHora(aLas(12))).toBe('Buenas tardes')
    expect(saludoSegunHora(aLas(18))).toBe('Buenas tardes')
  })
  it('por la noche, también pasada la medianoche', () => {
    expect(saludoSegunHora(aLas(19))).toBe('Buenas noches')
    expect(saludoSegunHora(aLas(23))).toBe('Buenas noches')
  })
  it('usa la hora de Honduras y no la UTC: a las 7 pm hondureñas ya es de madrugada en UTC', () => {
    expect(saludoSegunHora(new Date(Date.UTC(2026, 11, 12, 1, 0)))).toBe('Buenas noches')
  })
})

describe('fechaLarga', () => {
  it('día de la semana, día y mes en español', () => {
    expect(fechaLarga(aLas(10))).toBe('viernes 11 de diciembre')
  })
})
