import { describe, it, expect } from 'vitest'
import { clasificarSoltados, mismoArchivo, vistaPreviaDe, MAX_EN_COLA } from './documentos-cola'

const pdf = { name: 'a.pdf', type: 'application/pdf', size: 1000 }
const png = { name: 'b.png', type: 'image/png', size: 2000 }

describe('clasificarSoltados', () => {
  it('acepta PDF e imagen dentro del límite', () => {
    const r = clasificarSoltados([pdf, png], 0)
    expect(r.aceptados).toEqual([0, 1])
    expect(r.rechazados).toEqual([])
  })

  it('rechaza un tipo no permitido con el motivo de validarDocumento', () => {
    const r = clasificarSoltados([{ name: 'x.exe', type: 'application/x-msdownload', size: 10 }, pdf], 0)
    expect(r.aceptados).toEqual([1])
    expect(r.rechazados).toEqual([
      { nombre: 'x.exe', error: 'El tipo de x.exe no está permitido. Solo PDF e imágenes.' },
    ])
  })

  it('rechaza un archivo de más de 10 MB', () => {
    const r = clasificarSoltados([{ name: 'grande.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 }], 0)
    expect(r.aceptados).toEqual([])
    expect(r.rechazados[0].nombre).toBe('grande.pdf')
    expect(r.rechazados[0].error).toContain('10 MB')
  })

  it("el undécimo archivo se rechaza con 'hasta 10 archivos'", () => {
    const r = clasificarSoltados([pdf, png, { ...pdf, name: 'c.pdf' }], MAX_EN_COLA - 1)
    expect(r.aceptados).toEqual([0])
    expect(r.rechazados).toHaveLength(2)
    expect(r.rechazados[0].error).toBe('La cola admite hasta 10 archivos')
  })
})

describe('mismoArchivo', () => {
  it('distingue por nombre, tamaño o tipo', () => {
    expect(mismoArchivo(pdf, { ...pdf })).toBe(true)
    expect(mismoArchivo(pdf, { ...pdf, name: 'otro.pdf' })).toBe(false)
    expect(mismoArchivo(pdf, { ...pdf, size: 1001 })).toBe(false)
    expect(mismoArchivo(pdf, { ...pdf, type: 'image/png' })).toBe(false)
  })
})

describe('vistaPreviaDe', () => {
  it('pdf→pdf, png→imagen, heic→ninguna, desconocido→ninguna', () => {
    expect(vistaPreviaDe('application/pdf')).toBe('pdf')
    expect(vistaPreviaDe('image/png')).toBe('imagen')
    expect(vistaPreviaDe('image/jpeg')).toBe('imagen')
    expect(vistaPreviaDe('image/webp')).toBe('imagen')
    expect(vistaPreviaDe('image/heic')).toBe('ninguna')
    expect(vistaPreviaDe('text/plain')).toBe('ninguna')
  })
})
