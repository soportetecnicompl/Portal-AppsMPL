import 'server-only'
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib'

/**
 * La constancia en PDF (spec §6). Una sola maqueta: membrete, número, título, el cuerpo YA resuelto,
 * fecha de emisión y quién emite. Fuentes estándar (Helvetica): no hay archivos de fuente que subir a
 * Vercel. Sin IO y sin reloj: la fecha de los metadatos entra por `emitidaEl`, así que la misma
 * entrada da siempre los mismos bytes.
 *
 * Helvetica escribe WinAnsi (español completo: tildes, ñ, ¿¡, comillas tipográficas). Un carácter
 * fuera de ese juego (una flecha, un emoji) se rechaza con un mensaje que lo nombra, en vez de
 * reventar a mitad de página: la emisión se niega y el trámite sigue pendiente.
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

/** Parte el texto en líneas que caben en `ancho` según `medir`. Respeta párrafos y líneas en blanco. */
export function partirEnLineas(texto: string, ancho: number, medir: (s: string) => number): string[] {
  const lineas: string[] = []
  for (const parrafo of texto.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    let actual = ''
    for (const palabra of parrafo.split(' ')) {
      for (const trozo of trozosQueCaben(palabra, ancho, medir)) {
        const candidata = actual === '' ? trozo : `${actual} ${trozo}`
        if (actual !== '' && medir(candidata) > ancho) {
          lineas.push(actual)
          actual = trozo
        } else {
          actual = candidata
        }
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

export async function generarConstanciaPdf(e: EntradaConstancia): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.setTitle(`Constancia ${e.numero}`)
  doc.setAuthor(e.emisor)
  doc.setCreator('Portal MPL — Trámites de RRHH')
  doc.setProducer('pdf-lib')
  doc.setCreationDate(e.emitidaEl)
  doc.setModificationDate(e.emitidaEl)
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)

  const malos = noImprimibles([e.membrete, e.titulo, e.cuerpo, e.numero, e.fechaEmision, e.emisor].join(' '), normal)
  if (malos.length > 0) throw new Error(`El texto tiene caracteres que el PDF no puede escribir: ${malos.join(' ')}`)

  const ancho = ANCHO - 2 * MARGEN
  let pagina: PDFPage = doc.addPage([ANCHO, ALTO])
  let y = ALTO - MARGEN
  const escribir = (texto: string, fuente: PDFFont, tam = TAM) => {
    if (y < MARGEN) {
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
