import 'server-only'
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'

/**
 * La constancia en PDF (spec §6). Una sola maqueta: membrete, número, título, el cuerpo YA resuelto,
 * fecha de emisión y quién emite. Fuentes estándar (Helvetica): no hay archivos de fuente que subir a
 * Vercel. Sin IO y sin reloj: la fecha de los metadatos entra por `emitidaEl`, así que la misma
 * entrada da siempre los mismos bytes.
 *
 * Helvetica escribe WinAnsi (español completo: tildes, ñ, ¿¡, comillas tipográficas). Antes de
 * comprobar nada, cada campo se normaliza a NFC (las tildes descompuestas de macOS o de un texto
 * pegado pasan a la letra acentuada) y pierde los caracteres de ancho cero (U+200B-U+200D, U+FEFF,
 * U+2060), que no se ven y no son escritura. Lo que aun así no cabe (una flecha, un emoji, otro
 * alfabeto) se rechaza con `CaracterNoImprimibleError`, que los nombra: la emisión se niega y el
 * trámite sigue pendiente. Un texto de más de `MAX_PAGINAS` páginas se rechaza con
 * `ConstanciaDemasiadoLargaError`.
 */

export interface EntradaConstancia {
  membrete: string
  titulo: string
  cuerpo: string
  numero: string
  fechaEmision: string
  emisor: string
  emitidaEl: Date
}

const ANCHO = 612
const ALTO = 792
const MARGEN = 72
const TAM = 11
export const MAX_PAGINAS = 20

/** El texto trae caracteres que la fuente estándar no escribe: quien llama puede mostrarlo tal cual. */
export class CaracterNoImprimibleError extends Error {
  readonly caracteres: string[]
  constructor(caracteres: string[]) {
    const detalle = caracteres
      .map(c => `«${c}» (U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')})`)
      .join(', ')
    super(`El texto tiene caracteres que el PDF no puede escribir: ${detalle}`)
    this.name = 'CaracterNoImprimibleError'
    this.caracteres = caracteres
  }
}

export function esCaracterNoImprimible(e: unknown): e is CaracterNoImprimibleError {
  return e instanceof CaracterNoImprimibleError
}

/** La constancia pasaría de `MAX_PAGINAS` páginas. */
export class ConstanciaDemasiadoLargaError extends Error {
  constructor() {
    super(`El texto es demasiado largo: la constancia no puede pasar de ${MAX_PAGINAS} páginas.`)
    this.name = 'ConstanciaDemasiadoLargaError'
  }
}

export function esConstanciaDemasiadoLarga(e: unknown): e is ConstanciaDemasiadoLargaError {
  return e instanceof ConstanciaDemasiadoLargaError
}

function limpiar(texto: string): string {
  return texto.normalize('NFC').replace(/[​-‍﻿⁠]/g, '')
}

/** Una palabra más ancha que la línea (una URL, un número de cuenta) se corta por caracteres. */
function trozosQueCaben(palabra: string, ancho: number, medir: (s: string) => number): string[] {
  if (medir(palabra) <= ancho) return [palabra]
  const trozos: string[] = []
  let actual = ''
  for (const c of palabra) {
    if (actual !== '' && medir(actual + c) > ancho) {
      trozos.push(actual)
      actual = c
    } else {
      actual += c
    }
  }
  if (actual !== '') trozos.push(actual)
  return trozos
}

/**
 * Parte el texto en líneas que caben en `ancho` según `medir`. Respeta párrafos, líneas en blanco y
 * la sangría del principio de cada párrafo; los espacios del final se descartan.
 */
export function partirEnLineas(texto: string, ancho: number, medir: (s: string) => number): string[] {
  const lineas: string[] = []
  for (const parrafo of texto.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    const sangria = /^ */.exec(parrafo)![0]
    const resto = parrafo.slice(sangria.length).trimEnd()
    const palabras = resto.split(' ')
    if (resto === '') {
      lineas.push('')
      continue
    }
    let actual = sangria
    let hayPalabra = false
    for (const palabra of palabras) {
      if (palabra === '') {
        // Espacio doble dentro del párrafo: se conserva si cabe; nunca provoca un salto por sí solo.
        if (medir(`${actual} `) <= ancho) actual += ' '
        continue
      }
      const cabe = hayPalabra ? ancho : ancho - medir(sangria)
      for (const trozo of trozosQueCaben(palabra, Math.max(cabe, 1), medir)) {
        const candidata = hayPalabra ? `${actual} ${trozo}` : `${actual}${trozo}`
        if (hayPalabra && medir(candidata) > ancho) {
          lineas.push(actual.trimEnd())
          actual = trozo
        } else {
          actual = candidata
        }
        hayPalabra = true
      }
    }
    lineas.push(actual)
  }
  return lineas
}

function noImprimibles(texto: string, fuente: PDFFont): string[] {
  const malos: string[] = []
  for (const c of new Set(texto.replace(/[\r\n\t]/g, ''))) {
    try {
      fuente.encodeText(c)
    } catch {
      malos.push(c)
    }
  }
  return malos
}

/**
 * Los caracteres de `texto` que la constancia no podría escribir, con la MISMA limpieza (NFC, sin
 * ancho cero) y la misma fuente que `generarConstanciaPdf`. Sin IO: crea un documento en memoria solo
 * para tener la fuente. Lo usa Catálogos al guardar una plantilla, para no aceptar una que después no
 * se podría emitir. Vacío si todo se puede escribir.
 */
export async function caracteresNoImprimibles(texto: string): Promise<string[]> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  return noImprimibles(limpiar(texto), await doc.embedFont(StandardFonts.Helvetica))
}

export async function generarConstanciaPdf(entrada: EntradaConstancia): Promise<Uint8Array> {
  const e: EntradaConstancia = {
    ...entrada,
    membrete: limpiar(entrada.membrete),
    titulo: limpiar(entrada.titulo),
    cuerpo: limpiar(entrada.cuerpo),
    numero: limpiar(entrada.numero),
    fechaEmision: limpiar(entrada.fechaEmision),
    emisor: limpiar(entrada.emisor),
  }
  const doc = await PDFDocument.create({ updateMetadata: false })
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)

  const malos = noImprimibles([e.membrete, e.titulo, e.cuerpo, e.numero, e.fechaEmision, e.emisor].join(' '), normal)
  if (malos.length > 0) throw new CaracterNoImprimibleError(malos)

  doc.setTitle(`Constancia ${e.numero}`)
  doc.setAuthor(e.emisor)
  doc.setCreator('Portal MPL — Trámites de RRHH')
  doc.setProducer('pdf-lib')
  doc.setCreationDate(e.emitidaEl)
  doc.setModificationDate(e.emitidaEl)

  const ancho = ANCHO - 2 * MARGEN
  let pagina: PDFPage = doc.addPage([ANCHO, ALTO])
  let y = ALTO - MARGEN
  const escribir = (texto: string, fuente: PDFFont, tam = TAM) => {
    if (y < MARGEN) {
      if (doc.getPageCount() >= MAX_PAGINAS) throw new ConstanciaDemasiadoLargaError()
      pagina = doc.addPage([ANCHO, ALTO])
      y = ALTO - MARGEN
    }
    if (texto !== '') pagina.drawText(texto, { x: MARGEN, y, size: tam, font: fuente, color: rgb(0, 0, 0) })
    y -= tam + 4
  }
  const parrafo = (texto: string, fuente: PDFFont, tam = TAM) => {
    for (const l of partirEnLineas(texto, ancho, s => fuente.widthOfTextAtSize(s, tam))) escribir(l, fuente, tam)
  }

  parrafo(e.membrete, negrita, 14)
  escribir(`Constancia No. ${e.numero}`, normal)
  y -= 24
  parrafo(e.titulo, negrita, 13)
  y -= 12
  parrafo(e.cuerpo, normal)
  y -= 36
  escribir(e.fechaEmision, normal)
  escribir(`Emitida por: ${e.emisor}`, normal)

  return doc.save({ useObjectStreams: false })
}
