import { describe, expect, it } from 'vitest'
import { createHmac } from 'node:crypto'
import { claveDeIntentos, MAX_FALLIDOS_POR_DIA } from './intentos'

describe('claveDeIntentos', () => {
  it('la clave es HMAC hex, cambia con el día y el secreto, y no contiene el correo', () => {
    const k = claveDeIntentos('Ana@MPL.hn ', '2026-10-21', 's')
    expect(k).toMatch(/^[0-9a-f]{64}$/)
    expect(k).toBe(claveDeIntentos('ana@mpl.hn', '2026-10-21', 's'))
    expect(k).not.toBe(claveDeIntentos('ana@mpl.hn', '2026-10-22', 's'))
    expect(k).not.toBe(claveDeIntentos('ana@mpl.hn', '2026-10-21', 'otro'))
    expect(k).not.toContain('ana')
  })

  it('es exactamente HMAC-SHA256(secreto, correo|día)', () => {
    const esperada = createHmac('sha256', 's').update('ana@mpl.hn|2026-10-21').digest('hex')
    expect(claveDeIntentos('Ana@MPL.hn', '2026-10-21', 's')).toBe(esperada)
  })

  it('sin secreto lanza: nunca una clave adivinable', () => {
    expect(() => claveDeIntentos('ana@mpl.hn', '2026-10-21', '')).toThrow()
  })

  it('el tope es 10 por día', () => {
    expect(MAX_FALLIDOS_POR_DIA).toBe(10)
  })
})
