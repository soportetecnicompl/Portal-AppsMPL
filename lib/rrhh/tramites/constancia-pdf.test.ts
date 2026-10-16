import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { generarConstanciaPdf, partirEnLineas, type EntradaConstancia } from './constancia-pdf'
import { textoDelPdf } from './leer-pdf'

const ENTRADA: EntradaConstancia = {
  membrete: 'Mercadeo y Publicidad Latina, S.A.',
  titulo: 'CONSTANCIA DE TRABAJO',
  cuerpo: 'Hacemos constar que José Pérez Núñez, con identidad 0801-1990-12345, trabaja con nosotros desde el 3 de marzo de 2021.\r\n\r\nSe extiende a solicitud del interesado.',
  numero: '2026-0007',
  fechaEmision: '15 de octubre de 2026',
  emisor: 'Michelle Ruiz',
  emitidaEl: new Date(Date.UTC(2026, 9, 15, 16, 0, 0)),
}

describe('partirEnLineas', () => {
  const largo = (s: string) => s.length

  it('corta por palabras sin pasar el ancho', () => {
    expect(partirEnLineas('uno dos tres cuatro', 10, largo)).toEqual(['uno dos', 'tres', 'cuatro'])
  })

  it('respeta los párrafos (también con CRLF) y deja la línea en blanco', () => {
    expect(partirEnLineas('a\r\n\r\nb', 10, largo)).toEqual(['a', '', 'b'])
  })

  it('una palabra más ancha que la línea se corta por caracteres', () => {
    expect(partirEnLineas('abcdefghijkl', 5, largo)).toEqual(['abcde', 'fghij', 'kl'])
  })

  it('una palabra larga en medio de la frase no pierde las vecinas', () => {
    expect(partirEnLineas('ab abcdefghij cd', 5, largo)).toEqual(['ab', 'abcde', 'fghij', 'cd'])
  })

  it('el tabulador se vuelve espacios', () => {
    expect(partirEnLineas('a\tb', 20, largo)).toEqual(['a    b'])
  })
})

describe('generarConstanciaPdf', () => {
  it('el PDF dice el membrete, el texto con tildes, el número, la fecha y quién emite', async () => {
    const texto = await textoDelPdf(await generarConstanciaPdf(ENTRADA))
    for (const parte of ['Mercadeo y Publicidad Latina, S.A.', 'José Pérez Núñez', '2026-0007', '15 de octubre de 2026', 'Michelle Ruiz']) {
      expect(texto, parte).toContain(parte)
    }
    expect(texto).not.toContain('{{')
    expect(texto).not.toMatch(/undefined|null|NaN/)
  })

  it('ñ, ¿¡ y la raya (WinAnsi) se escriben tal cual', async () => {
    const cuerpo = '¿Cuántos años? ¡Muchos! Niño — pequeño “comillas” ‘simples’ • 100%'
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo }))
    expect(texto).toContain('¿Cuántos años? ¡Muchos!')
    expect(texto).toContain('Niño')
    expect(texto).toContain('pequeño')
  })

  it('un texto largo pasa a una segunda página sin cortar nada', async () => {
    const bytes = await generarConstanciaPdf({ ...ENTRADA, cuerpo: Array.from({ length: 120 }, (_, i) => `Línea ${i + 1}`).join('\n') })
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1)
    const texto = await textoDelPdf(bytes)
    for (let i = 1; i <= 120; i++) expect(texto).toContain(`Línea ${i}`)
  })

  it('un párrafo larguísimo se parte en renglones y no pierde palabras', async () => {
    const palabras = Array.from({ length: 900 }, (_, i) => `palabra${i}`)
    const bytes = await generarConstanciaPdf({ ...ENTRADA, cuerpo: palabras.join(' ') })
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1)
    const unido = (await textoDelPdf(bytes)).replace(/\s+/g, ' ')
    expect(unido).toContain(palabras.join(' '))
  })

  it('una palabra más ancha que la hoja no se sale: se corta y se conserva', async () => {
    const larga = 'X'.repeat(300)
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo: `antes ${larga} después` }))
    expect(texto.replace(/\s+/g, '').includes(larga)).toBe(true)
    expect(texto).toContain('después')
  })

  it('las líneas en blanco y el tabulador no rompen el PDF', async () => {
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo: 'uno\n\n\ndos\tcon tab' }))
    expect(texto).toContain('uno')
    expect(texto).toContain('dos    con tab')
  })

  it('un carácter que la fuente estándar no escribe se rechaza con un mensaje claro', async () => {
    await expect(generarConstanciaPdf({ ...ENTRADA, cuerpo: 'Trabaja → aquí' }))
      .rejects.toThrow('El texto tiene caracteres que el PDF no puede escribir: →')
  })

  it('un emoji también se rechaza, con el emoji entero en el mensaje', async () => {
    await expect(generarConstanciaPdf({ ...ENTRADA, emisor: 'Ana 😀' }))
      .rejects.toThrow('El texto tiene caracteres que el PDF no puede escribir: 😀')
  })

  it('el rechazo mira todos los campos, no solo el cuerpo', async () => {
    await expect(generarConstanciaPdf({ ...ENTRADA, membrete: 'Empresa ✓' })).rejects.toThrow('✓')
  })

  it('los metadatos salen de la entrada, no del reloj', async () => {
    const doc = await PDFDocument.load(await generarConstanciaPdf(ENTRADA), { updateMetadata: false })
    expect(doc.getCreationDate()?.toISOString()).toBe('2026-10-15T16:00:00.000Z')
    expect(doc.getModificationDate()?.toISOString()).toBe('2026-10-15T16:00:00.000Z')
    expect(doc.getTitle()).toBe('Constancia 2026-0007')
    expect(doc.getAuthor()).toBe('Michelle Ruiz')
    expect(doc.getCreator()).toContain('Portal MPL')
  })

  it('es determinista: la misma entrada da los mismos bytes', async () => {
    const a = await generarConstanciaPdf(ENTRADA)
    const b = await generarConstanciaPdf({ ...ENTRADA })
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
  })
})

describe('leer-pdf es solo de tests', () => {
  it('ningún archivo de producción lo importa', () => {
    const raiz = path.resolve(__dirname, '../../..')
    const ofensores: string[] = []
    const recorrer = (dir: string) => {
      for (const nombre of readdirSync(dir)) {
        if (['node_modules', '.next', '.git', '.superpowers', 'docs'].includes(nombre)) continue
        const ruta = path.join(dir, nombre)
        if (statSync(ruta).isDirectory()) recorrer(ruta)
        else if (/\.(ts|tsx)$/.test(nombre) && !/\.test\.tsx?$/.test(nombre) && nombre !== 'leer-pdf.ts') {
          if (/leer-pdf/.test(readFileSync(ruta, 'utf8'))) ofensores.push(path.relative(raiz, ruta))
        }
      }
    }
    for (const d of ['lib', 'app', 'components']) recorrer(path.join(raiz, d))
    expect(ofensores).toEqual([])
  }, 30_000)
})
