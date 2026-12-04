import { describe, it, expect } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream, PDFArray, StandardFonts } from 'pdf-lib'
import { sellarPdf, lineasHoja } from './sellar'

// PNG real de 1x1 píxel.
const PNG_1X1_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

const HASH = 'a'.repeat(64)
const FECHA = new Date(Date.UTC(2026, 11, 4, 15, 7, 30))

async function pdfDeDosPaginas(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const fuente = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([300, 400]).drawText('Pagina uno', { x: 20, y: 300, size: 14, font: fuente })
  doc.addPage([500, 200]).drawText('Pagina dos', { x: 20, y: 100, size: 14, font: fuente })
  return doc.save()
}

// Bytes de los content streams de una página.
function contenido(doc: PDFDocument, i: number): string {
  const c = doc.getPage(i).node.lookup(PDFName.of('Contents'))
  const flujos = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c]
  return flujos.map((f) => Buffer.from((f as PDFRawStream).getContents()).toString('latin1')).join('|')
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
    // El contenido de las dos primeras páginas es idéntico al original.
    const orig = await PDFDocument.load(original)
    expect(contenido(doc, 0)).toBe(contenido(orig, 0))
    expect(contenido(doc, 1)).toBe(contenido(orig, 1))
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

  it('un PDF corrupto, vacío o ilegible da un error claro en español', async () => {
    const f = { nombre: 'Ana', metodo: 'escrita' as const, fecha: FECHA, hashOriginal: HASH }
    await expect(sellarPdf(new Uint8Array(), f)).rejects.toThrow(/PDF original no se puede abrir/)
    await expect(sellarPdf(new TextEncoder().encode('no soy un pdf'), f)).rejects.toThrow(/PDF original no se puede abrir/)
    const bueno = await pdfDeDosPaginas()
    await expect(sellarPdf(bueno.slice(0, 40), f)).rejects.toThrow(/PDF original no se puede abrir/)
  })

  it('un PNG corrupto da un error claro', async () => {
    const roto = png().slice(0, 40)
    await expect(
      sellarPdf(await pdfDeDosPaginas(), { nombre: 'Ana', metodo: 'dibujada', imagenPng: roto, fecha: FECHA, hashOriginal: HASH }),
    ).rejects.toThrow('La imagen de la firma no es válida')
  })

  it('un nombre de 100 000 caracteres no falla y se trunca', async () => {
    const nombre = 'W'.repeat(100_000)
    const sellado = await sellarPdf(await pdfDeDosPaginas(), { nombre, metodo: 'escrita', fecha: FECHA, hashOriginal: HASH })
    expect((await PDFDocument.load(sellado)).getPageCount()).toBe(3)
    const doc = await PDFDocument.create()
    const fuente = await doc.embedFont(StandardFonts.Helvetica)
    const l = lineasHoja({ nombre, fecha: FECHA, hashOriginal: HASH }, fuente)
    expect(l.nombre.length).toBe(80)
    expect(l.nombre.endsWith('...')).toBe(true)
  })

  it('una primera página diminuta produce una hoja del tamaño mínimo', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([100, 100])
    const sellado = await sellarPdf(await doc.save(), { nombre: 'Ana', metodo: 'escrita', fecha: FECHA, hashOriginal: HASH })
    expect((await PDFDocument.load(sellado)).getPage(1).getSize()).toEqual({ width: 300, height: 300 })
  })

  it('lineasHoja: 16 caracteres del hash, fecha UTC y nombre saneado', async () => {
    const doc = await PDFDocument.create()
    const fuente = await doc.embedFont(StandardFonts.Helvetica)
    const l = lineasHoja({ nombre: ' Ñandú 😀 ', fecha: FECHA, hashOriginal: '0123456789abcdefFFFF' }, fuente)
    expect(l.huella).toBe('Huella del documento original (SHA-256): 0123456789abcdef')
    expect(l.fecha).toBe('2026-12-04 15:07 UTC')
    expect(l.nombre).toBe('Ñandú ?')
    expect(l.titulo).toBe('Hoja de firma')
  })
})
