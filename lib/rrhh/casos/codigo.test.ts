import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('node:crypto', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:crypto')>()
  return { ...real, randomBytes: vi.fn(real.randomBytes) }
})

import * as crypto from 'node:crypto'
import { ALFABETO_CODIGO, generarCodigo, hashCodigo, normalizarCodigo } from './codigo'

describe('código de seguimiento', () => {
  it('el código son cuatro grupos de cinco del alfabeto Crockford', () => {
    expect(generarCodigo()).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(-[0-9A-HJKMNP-TV-Z]{5}){3}$/)
  })

  it('mil códigos, mil distintos', () => {
    expect(new Set(Array.from({ length: 1000 }, generarCodigo)).size).toBe(1000)
  })

  it('cada uno de los 32 símbolos sale la misma cantidad de veces con bytes 0..255 repartidos', () => {
    // 64 códigos x 20 bytes = 1280 bytes = cinco vueltas de 0..255: cada símbolo, 8 x 5 = 40 veces.
    let contador = 0
    vi.mocked(crypto.randomBytes).mockImplementation(((n: number) =>
      Buffer.from(Array.from({ length: n }, () => contador++ % 256))) as typeof crypto.randomBytes)
    try {
      const todos = Array.from({ length: 64 }, generarCodigo).join('').replaceAll('-', '')
      expect(todos).toHaveLength(1280)
      for (const s of ALFABETO_CODIGO) expect(todos.split(s).length - 1).toBe(40)
    } finally {
      vi.mocked(crypto.randomBytes).mockRestore()
    }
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

  it('rechaza lo que no es texto y los caracteres no ASCII que mayúsculas volvería válidos', () => {
    for (const raro of [undefined, null, 42, {}] as unknown[]) {
      expect(normalizarCodigo(raro as string)).toBeNull()
    }
    // 'ı' (i sin punto) pasa a 'I' y 'ß' a 'SS' al subir a mayúsculas: no deben colarse.
    expect(normalizarCodigo('ı' + '0'.repeat(19))).toBeNull()
    expect(normalizarCodigo('ß' + '0'.repeat(18))).toBeNull()
    expect(normalizarCodigo('ſ' + '0'.repeat(19))).toBeNull()
  })

  it('un código pegado con espacios o guiones Unicode normaliza igual que el canónico', () => {
    const c = generarCodigo()
    const grupos = c.split('-')
    const base = hashCodigo(normalizarCodigo(c)!)
    for (const sep of [' ', ' ', ' ', '　', '‐', '‑', '‒', '–', '—', '―', '−']) {
      expect(hashCodigo(normalizarCodigo(grupos.join(sep))!)).toBe(base)
    }
    expect(hashCodigo(normalizarCodigo(` 　${c} `)!)).toBe(base)
    expect(hashCodigo(normalizarCodigo(grupos.join('–').toLowerCase())!)).toBe(base)
  })

  it('el hash es sha256 hex de la forma normalizada, con valor conocido', () => {
    const n = '0'.repeat(20)
    expect(hashCodigo(n)).toBe(createHash('sha256').update(n).digest('hex'))
    // Literal fijo: si cambia el algoritmo, los casos anónimos ya guardados quedan huérfanos.
    expect(hashCodigo(n)).toBe('a7d351f3de399c746064a53c69959ab10312a003ec63985bcd86fb6dc1c402d5')
    expect(hashCodigo(n)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('el mismo código escrito de otra forma da el mismo hash', () => {
    const c = generarCodigo()
    const base = hashCodigo(normalizarCodigo(c)!)
    const sinGuiones = c.replaceAll('-', '')
    for (const variante of [
      c.toLowerCase(),
      c.replaceAll('-', ' '),
      `  ${c}  `,
      sinGuiones,
      sinGuiones.toLowerCase(),
    ]) {
      expect(hashCodigo(normalizarCodigo(variante)!)).toBe(base)
    }
    // O/I/L equivalentes a 0/1/1
    expect(hashCodigo(normalizarCodigo('OIL00-00000-00000-00000')!)).toBe(
      hashCodigo(normalizarCodigo('01100-00000-00000-00000')!),
    )
    expect(hashCodigo(normalizarCodigo('oil00 00000 00000 00000')!)).toBe(
      hashCodigo('01100000000000000000'),
    )
  })
})
