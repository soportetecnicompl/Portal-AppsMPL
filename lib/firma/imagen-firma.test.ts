import { describe, it, expect } from 'vitest'
import { deflateSync } from 'node:zlib'
import { validarImagenFirma } from './imagen-firma'

// PNG real de 1x1 píxel.
const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const PREFIJO = 'data:image/png;base64,'

function crc32(buf: Buffer): number {
  let c, crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = (crc ^ buf[i]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(tipo: string, datos: Buffer): Buffer {
  const cab = Buffer.alloc(4); cab.writeUInt32BE(datos.length)
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'ascii'), datos])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(cuerpo))
  return Buffer.concat([cab, cuerpo, crc])
}
// Construye un PNG real con los parámetros dados; `inflado` permite meter un IDAT de otro tamaño.
function construirPng(ancho: number, alto: number, opc: { color?: number; prof?: number; entrelazado?: number; inflado?: Buffer; iend?: boolean } = {}): Buffer {
  const color = opc.color ?? 6
  const canales = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color as 0 | 2 | 3 | 4 | 6] ?? 4
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(ancho, 0); ihdr.writeUInt32BE(alto, 4)
  ihdr[8] = opc.prof ?? 8; ihdr[9] = color; ihdr[12] = opc.entrelazado ?? 0
  const crudo = opc.inflado ?? Buffer.alloc(alto * (1 + ancho * canales), 7)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(crudo)),
    ...(opc.iend === false ? [] : [chunk('IEND', Buffer.alloc(0))]),
  ])
}
const url = (b: Buffer) => PREFIJO + b.toString('base64')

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
    expect(validarImagenFirma(url(construirPng(2001, 10, { color: 0 }))).ok).toBe(false)
    expect(validarImagenFirma(url(construirPng(10, 1001, { color: 0 }))).ok).toBe(false)
    expect(validarImagenFirma(url(construirPng(2000, 1000, { color: 0 }))).ok).toBe(true)
  })

  it('acepta un PNG RGBA 4x4 real', () => {
    expect(validarImagenFirma(url(construirPng(4, 4))).ok).toBe(true)
  })

  it('rechaza una bomba de descompresión rápidamente', () => {
    // ~150 MB de ceros comprimidos en pocos KB, declarados como 2x2.
    const bomba = construirPng(2, 2, { inflado: Buffer.alloc(150 * 1024 * 1024) })
    expect(bomba.length).toBeLessThan(200 * 1024)
    const t = Date.now()
    expect(validarImagenFirma(url(bomba)).ok).toBe(false)
    expect(Date.now() - t).toBeLessThan(1000)
  })

  it('rechaza un inflado más corto que lo esperado', () => {
    expect(validarImagenFirma(url(construirPng(4, 4, { inflado: Buffer.alloc(10) }))).ok).toBe(false)
  })

  it('rechaza PNG truncado, corrupto, sin IEND o menor de 24 bytes', () => {
    const b = construirPng(4, 4)
    expect(validarImagenFirma(url(b.subarray(0, b.length - 20))).ok).toBe(false)
    expect(validarImagenFirma(url(b.subarray(0, 40))).ok).toBe(false)
    expect(validarImagenFirma(url(b.subarray(0, 23))).ok).toBe(false)
    expect(validarImagenFirma(url(construirPng(4, 4, { iend: false }))).ok).toBe(false)
    const corrupto = Buffer.from(b); corrupto.fill(0xff, 40, 50)
    expect(validarImagenFirma(url(corrupto)).ok).toBe(false)
  })

  it('rechaza bit depth, color type o entrelazado no admitidos', () => {
    expect(validarImagenFirma(url(construirPng(4, 4, { prof: 16 }))).ok).toBe(false)
    expect(validarImagenFirma(url(construirPng(4, 4, { color: 5 }))).ok).toBe(false)
    expect(validarImagenFirma(url(construirPng(4, 4, { entrelazado: 1 }))).ok).toBe(false)
  })

  it('exige IHDR como primer chunk', () => {
    const b = Buffer.from(PNG_1X1_B64, 'base64')
    b.write('IDAT', 12, 'ascii')
    expect(validarImagenFirma(PREFIJO + b.toString('base64')).ok).toBe(false)
  })
})
