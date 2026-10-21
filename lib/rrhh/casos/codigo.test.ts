import { describe, expect, it } from 'vitest'
import { generarCodigo, hashCodigo, normalizarCodigo } from './codigo'

describe('código de seguimiento', () => {
  it('el código son cuatro grupos de cinco del alfabeto Crockford', () => {
    expect(generarCodigo()).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/)
  })

  it('mil códigos, mil distintos', () => {
    expect(new Set(Array.from({ length: 1000 }, generarCodigo)).size).toBe(1000)
  })

  it('normalizar perdona espacios, guiones, minúsculas y O/I/L', () => {
    const c = generarCodigo()
    expect(normalizarCodigo(` ${c.toLowerCase().replaceAll('-', ' ')} `)).toBe(c.replaceAll('-', ''))
    expect(normalizarCodigo('OIL00-00000-00000-00000')).toBe('01100000000000000000')
  })

  it('rechaza lo que no son 20 símbolos válidos', () => {
    for (const malo of ['', 'ABC', 'U'.repeat(20), 'A'.repeat(21)]) {
      expect(normalizarCodigo(malo)).toBeNull()
    }
  })

  it('el hash es sha256 hex, estable, y no contiene el código', () => {
    const n = normalizarCodigo(generarCodigo())!
    expect(hashCodigo(n)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashCodigo(n)).toBe(hashCodigo(n))
    expect(hashCodigo(n)).not.toContain(n.toLowerCase())
  })
})
