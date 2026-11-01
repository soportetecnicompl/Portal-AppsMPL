import { describe, expect, it } from 'vitest'
import { fechaDeDia, rangoDeSolicitud, textoDiasHabiles } from './presentacion'

const NBSP = ' '

describe('presentación de fechas y días', () => {
  it('una fecha se lee en español, en el día de Honduras, y no se parte en dos líneas', () => {
    const f = fechaDeDia('2026-10-23')
    expect(f).toBe(`23${NBSP}de${NBSP}oct${NBSP}de${NBSP}2026`)
    expect(f).not.toContain(' ')
    // El 1 de enero no cae en el 31 de diciembre por la zona horaria.
    expect(fechaDeDia('2027-01-01')).toContain('01')
  })

  it('un solo día muestra una sola fecha; un rango, las dos', () => {
    expect(rangoDeSolicitud({ desde: '2026-10-23', hasta: '2026-10-23' })).toBe(fechaDeDia('2026-10-23'))
    expect(rangoDeSolicitud({ desde: '2026-10-26', hasta: '2026-10-30' }))
      .toBe(`${fechaDeDia('2026-10-26')} a ${fechaDeDia('2026-10-30')}`)
  })

  it('las solicitudes por horas llevan su franja', () => {
    expect(rangoDeSolicitud({ desde: '2026-10-22', hasta: '2026-10-22', hora_desde: '17:00:00', hora_hasta: '19:00:00' }))
      .toBe(`${fechaDeDia('2026-10-22')} · 17:00 a 19:00`)
  })

  it('1 día hábil, N días hábiles', () => {
    expect(textoDiasHabiles(1)).toBe('día hábil')
    expect(textoDiasHabiles(0)).toBe('días hábiles')
    expect(textoDiasHabiles(5)).toBe('días hábiles')
  })
})
