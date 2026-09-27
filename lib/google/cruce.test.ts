import { describe, it, expect } from 'vitest'
import { ultimoAccesoReal } from './cruce'

describe('ultimoAccesoReal', () => {
  // Google devuelve el epoch cuando la persona NUNCA entró. Sin esto la pantalla
  // diría que el último acceso fue en 1970.
  it('el epoch de Google significa "nunca entró"', () => {
    expect(ultimoAccesoReal('1970-01-01T00:00:00.000Z')).toBeNull()
  })

  it('cualquier fecha del epoch cuenta como nunca', () => {
    expect(ultimoAccesoReal('1970-01-01T00:00:00Z')).toBeNull()
  })

  it('una fecha real se devuelve tal cual', () => {
    expect(ultimoAccesoReal('2026-09-01T12:00:00.000Z')).toBe('2026-09-01T12:00:00.000Z')
  })

  it('la cadena vacía es nunca', () => {
    expect(ultimoAccesoReal('')).toBeNull()
  })
})
