import { describe, it, expect } from 'vitest'
import { generarToken, hashToken } from './token'

describe('token de firma', () => {
  it('dos tokens generados difieren', () => {
    expect(generarToken().token).not.toBe(generarToken().token)
  })

  it('es base64url de 32 bytes (43 caracteres)', () => {
    expect(generarToken().token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('hashToken(token) iguala el hash devuelto', () => {
    const { token, hash } = generarToken()
    expect(hashToken(token)).toBe(hash)
  })

  it('el hash es SHA-256 hex y no contiene el token', () => {
    const { token, hash } = generarToken()
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toContain(token)
  })
})
