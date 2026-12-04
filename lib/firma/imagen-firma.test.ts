import { describe, it, expect } from 'vitest'
import { validarImagenFirma } from './imagen-firma'

// PNG real de 1x1 píxel.
const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PREFIJO = 'data:image/png;base64,'

// Construye un PNG sintético con un IHDR de las dimensiones dadas (sin datos de imagen).
function pngConDimensiones(ancho: number, alto: number): string {
  const b = Buffer.from(PNG_1X1_B64, 'base64')
  b.writeUInt32BE(ancho, 16)
  b.writeUInt32BE(alto, 20)
  return PREFIJO + b.toString('base64')
}

describe('validarImagenFirma', () => {
  it('acepta un PNG mínimo válido', () => {
    const r = validarImagenFirma(PREFIJO + PNG_1X1_B64)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.bytes[0]).toBe(0x89)
      expect(r.bytes.length).toBeGreaterThan(8)
    }
  })

  it('rechaza data:image/jpeg', () => {
    const r = validarImagenFirma('data:image/jpeg;base64,' + PNG_1X1_B64)
    expect(r.ok).toBe(false)
  })

  it('rechaza texto sin prefijo', () => {
    expect(validarImagenFirma(PNG_1X1_B64).ok).toBe(false)
    expect(validarImagenFirma('').ok).toBe(false)
  })

  it('rechaza base64 inválido (caracteres y relleno)', () => {
    expect(validarImagenFirma(PREFIJO + 'abc$%&').ok).toBe(false)
    expect(validarImagenFirma(PREFIJO + PNG_1X1_B64.slice(0, -1)).ok).toBe(false)
    expect(validarImagenFirma(PREFIJO + PNG_1X1_B64 + '=').ok).toBe(false)
    expect(validarImagenFirma(PREFIJO + 'iVBO Rw0K').ok).toBe(false)
  })

  it('rechaza una imagen de más de 200 KB', () => {
    const grande = Buffer.concat([Buffer.from(PNG_1X1_B64, 'base64'), Buffer.alloc(200 * 1024)])
    const r = validarImagenFirma(PREFIJO + grande.toString('base64'))
    expect(r.ok).toBe(false)
  })

  it('rechaza bytes que no son PNG aunque tengan el prefijo', () => {
    const r = validarImagenFirma(PREFIJO + Buffer.from('esto no es un png, es texto').toString('base64'))
    expect(r.ok).toBe(false)
  })

  it('rechaza dimensiones absurdas y acepta el límite', () => {
    expect(validarImagenFirma(pngConDimensiones(2001, 100)).ok).toBe(false)
    expect(validarImagenFirma(pngConDimensiones(100, 1001)).ok).toBe(false)
    expect(validarImagenFirma(pngConDimensiones(0, 10)).ok).toBe(false)
    expect(validarImagenFirma(pngConDimensiones(2000, 1000)).ok).toBe(true)
  })

  it('exige IHDR como primer chunk', () => {
    const b = Buffer.from(PNG_1X1_B64, 'base64')
    b.write('IDAT', 12, 'ascii')
    expect(validarImagenFirma(PREFIJO + b.toString('base64')).ok).toBe(false)
  })
})
