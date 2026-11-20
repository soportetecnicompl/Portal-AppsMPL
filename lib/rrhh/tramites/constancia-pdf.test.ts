import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import {
  generarConstanciaPdf,
  partirEnLineas,
  CaracterNoImprimibleError,
  ConstanciaDemasiadoLargaError,
  esCaracterNoImprimible,
  type EntradaConstancia,
} from './constancia-pdf'
import { textoDelPdf, lineasDelPdf } from './leer-pdf'
import { esCopiaDeConflicto } from '@/lib/copias-de-conflicto'

const ENTRADA: EntradaConstancia = {
  membrete: 'Mercadeo y Publicidad Latina, S.A.',
  titulo: 'CONSTANCIA DE TRABAJO',
  cuerpo: 'Hacemos constar que José Pérez Núñez, con identidad 0801-1990-12345, trabaja con nosotros desde el 3 de marzo de 2021.\r\n\r\nSe extiende a solicitud del interesado.',
  numero: '2026-0007',
  fechaEmision: '15 de octubre de 2026',
  emisor: 'Michelle Ruiz',
  emitidaEl: new Date(Date.UTC(2026, 9, 15, 16, 0, 0)),
}

const MARGEN = 72
const ALTO = 792

async function rechazo(e: EntradaConstancia): Promise<unknown> {
  try {
    await generarConstanciaPdf(e)
  } catch (err) {
    return err
  }
  throw new Error('no se rechazó')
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

  it('conserva la sangría del principio del párrafo', () => {
    expect(partirEnLineas('  abc', 10, largo)).toEqual(['  abc'])
    expect(partirEnLineas('\tabc', 10, largo)).toEqual(['    abc'])
    expect(partirEnLineas('x\n   y z', 10, largo)).toEqual(['x', '   y z'])
  })

  it('una palabra larga tras la sangría no se sale de la línea', () => {
    for (const l of partirEnLineas('   abcdefghijkl', 6, largo)) expect(l.length).toBeLessThanOrEqual(6)
  })

  it('un espacio final no desborda ni deja una línea vacía de más', () => {
    expect(partirEnLineas('abc ', 3, largo)).toEqual(['abc'])
    expect(partirEnLineas('abc def ', 7, largo)).toEqual(['abc def'])
  })

  it('un párrafo de solo espacios es una línea en blanco', () => {
    expect(partirEnLineas('a\n   \nb', 10, largo)).toEqual(['a', '', 'b'])
  })
})

describe('generarConstanciaPdf', () => {
  it('el PDF dice el membrete, el texto con tildes, el número, la fecha y quién emite', async () => {
    const texto = await textoDelPdf(await generarConstanciaPdf(ENTRADA))
    for (const parte of ['Mercadeo y Publicidad Latina, S.A.', 'José Pérez Núñez', '2026-0007', '15 de octubre de 2026', 'Michelle Ruiz']) {
      expect(texto, parte).toContain(parte)
    }
    expect(texto).not.toContain('{{')
    expect(texto).not.toMatch(/\bundefined\b|\bnull\b|\bNaN\b/)
  })

  it('las palabras prohibidas se buscan enteras: "nulo" es español válido', async () => {
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo: 'El contrato nulo y el undefinedo no cuentan' }))
    expect(texto).toContain('nulo')
    expect(texto).not.toMatch(/\bundefined\b|\bnull\b|\bNaN\b/)
  })

  it('ñ, ¿¡, raya, comillas, viñeta y euro (WinAnsi) se escriben tal cual', async () => {
    const cuerpo = '¿Cuántos años? ¡Muchos! Niño — pequeño “comillas” ‘simples’ • 100% € … –'
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo }))
    for (const p of ['¿Cuántos años? ¡Muchos!', 'Niño', 'pequeño', '—', '“comillas”', '‘simples’', '•', '€', '…', '–']) {
      expect(texto, p).toContain(p)
    }
  })

  it('un texto largo pasa a una segunda página sin cortar nada', async () => {
    const bytes = await generarConstanciaPdf({ ...ENTRADA, cuerpo: Array.from({ length: 120 }, (_, i) => `Línea ${i + 1}`).join('\n') })
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1)
    const texto = await textoDelPdf(bytes)
    for (let i = 1; i <= 120; i++) expect(texto).toContain(`Línea ${i}`)
  })

  it('nada se dibuja bajo el margen inferior ni sobre el superior, en ninguna página', async () => {
    const bytes = await generarConstanciaPdf({ ...ENTRADA, cuerpo: Array.from({ length: 300 }, (_, i) => `Línea ${i + 1}`).join('\n') })
    const lineas = await lineasDelPdf(bytes)
    expect(new Set(lineas.map(l => l.pagina)).size).toBeGreaterThan(2)
    for (const l of lineas) {
      expect(l.y, l.texto).toBeGreaterThanOrEqual(MARGEN)
      expect(l.y, l.texto).toBeLessThanOrEqual(ALTO - MARGEN)
    }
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

  it('5000 caracteres sin espacios pasan por el corte real y se conservan todos', async () => {
    const larga = 'W'.repeat(5000)
    const bytes = await generarConstanciaPdf({ ...ENTRADA, cuerpo: larga })
    const texto = await textoDelPdf(bytes)
    expect(texto.replace(/\s+/g, '').split('W').length - 1).toBe(5000)
    for (const l of await lineasDelPdf(bytes)) expect(l.y).toBeGreaterThanOrEqual(MARGEN)
  })

  it('las líneas en blanco y el tabulador no rompen el PDF', async () => {
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo: 'uno\n\n\ndos\tcon tab' }))
    expect(texto).toContain('uno')
    expect(texto).toContain('dos    con tab')
  })

  it('la sangría se imprime', async () => {
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo: 'a\n    sangrado' }))
    expect(texto).toContain('    sangrado')
  })
})

describe('texto que parece válido', () => {
  it('"José Pérez" con tildes descompuestas (NFD) se escribe como José Pérez', async () => {
    const nfd = 'José Pérez'
    expect(nfd).not.toBe('José Pérez')
    const texto = await textoDelPdf(await generarConstanciaPdf({ ...ENTRADA, cuerpo: `Hacemos constar que ${nfd} trabaja`, emisor: 'María Nuñez' }))
    expect(texto).toContain('José Pérez')
    expect(texto).toContain('Emitida por: María Nuñez')
  })

  it('los espacios de ancho cero se quitan en todos los campos', async () => {
    const zw = '​'
    const texto = await textoDelPdf(await generarConstanciaPdf({
      ...ENTRADA,
      membrete: `Mercadeo${zw} y Publicidad`,
      cuerpo: `Jo${zw}sé‌ Pé‍rez﻿ y⁠ más`,
      emisor: `Mi${zw}chelle`,
      numero: `2026${zw}-0007`,
    }))
    expect(texto).toContain('Mercadeo y Publicidad')
    expect(texto).toContain('José Pérez y más')
    expect(texto).toContain('Michelle')
    expect(texto).toContain('2026-0007')
    expect(/[​-‍﻿⁠]/.test(texto)).toBe(false)
  })

  it('un emoji sigue rechazado con el error tipado', async () => {
    const err = await rechazo({ ...ENTRADA, emisor: 'Ana 😀' })
    expect(err).toBeInstanceOf(CaracterNoImprimibleError)
    expect(esCaracterNoImprimible(err)).toBe(true)
    expect((err as CaracterNoImprimibleError).caracteres).toEqual(['😀'])
    expect((err as Error).message).toContain('«😀» (U+1F600)')
  })

  it('una letra de otro alfabeto (Ł) sigue rechazada', async () => {
    const err = await rechazo({ ...ENTRADA, cuerpo: 'Łukasz trabaja aquí' })
    expect(esCaracterNoImprimible(err)).toBe(true)
    expect((err as CaracterNoImprimibleError).caracteres).toEqual(['Ł'])
  })

  it('el mensaje nombra cada carácter con su código y está en español', async () => {
    const err = await rechazo({ ...ENTRADA, cuerpo: 'Trabaja → aquí' })
    expect((err as Error).message).toBe('El texto tiene caracteres que el PDF no puede escribir: «→» (U+2192)')
  })

  it('el control invisible que no se normaliza se muestra con su código', async () => {
    const err = await rechazo({ ...ENTRADA, cuerpo: 'a\u0007b‮c' })
    const msg = (err as Error).message
    expect(msg).toContain('(U+0007)')
    expect(msg).toContain('(U+202E)')
  })

  it('el rechazo mira todos los campos, no solo el cuerpo', async () => {
    const err = await rechazo({ ...ENTRADA, membrete: 'Empresa ✓' })
    expect((err as CaracterNoImprimibleError).caracteres).toEqual(['✓'])
  })

  it('un error cualquiera no es del tipo', () => {
    expect(esCaracterNoImprimible(new Error('x'))).toBe(false)
    expect(esCaracterNoImprimible(null)).toBe(false)
  })
})

describe('tope de páginas', () => {
  it('un texto de 6000 saltos de línea se rechaza con un error tipado en español', async () => {
    const err = await rechazo({ ...ENTRADA, cuerpo: '\n'.repeat(6000) + 'fin' })
    expect(err).toBeInstanceOf(ConstanciaDemasiadoLargaError)
    expect((err as Error).message).toMatch(/demasiado largo/i)
    expect((err as Error).message).toContain('20')
  })

  it('un texto que cabe en 20 páginas pasa', async () => {
    const bytes = await generarConstanciaPdf({ ...ENTRADA, cuerpo: Array.from({ length: 800 }, (_, i) => `L${i}`).join('\n') })
    const n = (await PDFDocument.load(bytes)).getPageCount()
    expect(n).toBeGreaterThan(1)
    expect(n).toBeLessThanOrEqual(20)
  })
})

describe('metadatos y determinismo', () => {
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
        // Ver lib/copias-de-conflicto.ts: una copia de OneDrive que importara leer-pdf no
        // sería un archivo de producción, y denunciarla sería un rojo de nadie.
        if (esCopiaDeConflicto(nombre)) continue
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
