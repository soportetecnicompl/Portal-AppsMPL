import { describe, it, expect } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { sellarPdf } from './sellar'

// PNG real de 1x1 píxel.
const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

const HASH = 'a'.repeat(64)
const FECHA = new Date(Date.UTC(2026, 11, 4, 15, 7, 30))

async function pdfDeDosPaginas(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([300, 400])
  doc.addPage([500, 200])
  return doc.save()
}

const png = () => new Uint8Array(Buffer.from(PNG_1X1_B64, 'base64'))

describe('sellarPdf', () => {
  it('agrega una hoja final y conserva las dos primeras páginas', async () => {
    const original = await pdfDeDosPaginas()
    const copia = original.slice()
    const sellado = await sellarPdf(original, {
      nombre: 'María Peña', metodo: 'dibujada', imagenPng: png(), fecha: FECHA, hashOriginal: HASH,
    })
    expect(original).toEqual(copia) // el original no se modifica
    const doc = await PDFDocument.load(sellado)
    expect(doc.getPageCount()).toBe(3)
    expect(doc.getPage(0).getSize()).toEqual({ width: 300, height: 400 })
    expect(doc.getPage(1).getSize()).toEqual({ width: 500, height: 200 })
    // La hoja final toma el tamaño de la primera página.
    expect(doc.getPage(2).getSize()).toEqual({ width: 300, height: 400 })
  })

  it('con método escrita no exige imagen', async () => {
    const sellado = await sellarPdf(await pdfDeDosPaginas(), {
      nombre: 'Juan Pérez', metodo: 'escrita', fecha: FECHA, hashOriginal: HASH,
    })
    expect((await PDFDocument.load(sellado)).getPageCount()).toBe(3)
  })

  it('dibujada sin imagen rechaza con un error claro', async () => {
    await expect(
      sellarPdf(await pdfDeDosPaginas(), { nombre: 'Ana', metodo: 'dibujada', fecha: FECHA, hashOriginal: HASH }),
    ).rejects.toThrow(/imagen/i)
  })

  it('no falla con nombres con emoji o caracteres no codificables', async () => {
    for (const metodo of ['escrita', 'dibujada'] as const) {
      const sellado = await sellarPdf(await pdfDeDosPaginas(), {
        nombre: 'Ana 😀 山田\u0000\n', metodo, imagenPng: png(), fecha: FECHA, hashOriginal: HASH,
      })
      expect((await PDFDocument.load(sellado)).getPageCount()).toBe(3)
    }
  })
})
