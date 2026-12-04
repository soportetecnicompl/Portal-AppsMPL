// Sellado de un PDF: agrega una hoja final con la firma, el nombre, la fecha y la huella del original.
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib'

export interface FirmaParaSellar {
  nombre: string
  metodo: 'dibujada' | 'escrita'
  imagenPng?: Uint8Array
  fecha: Date
  hashOriginal: string
}

// A4 en puntos, por si el original no tiene páginas.
const TAMANO_POR_DEFECTO: [number, number] = [595.28, 841.89]

// Las fuentes estándar solo codifican WinAnsi: lo que no se pueda codificar se reemplaza por '?'
// (las tildes y la ñ sí se codifican) y los caracteres de control por un espacio.
function textoSeguro(texto: string, fuente: PDFFont): string {
  const codificables = new Set(fuente.getCharacterSet())
  return Array.from(texto)
    .map((c) => {
      const cp = c.codePointAt(0) as number
      if (cp < 0x20 || cp === 0x7f) return ' '
      return codificables.has(cp) ? c : '?'
    })
    .join('')
}

// Fecha determinista (UTC) con formato YYYY-MM-DD HH:mm UTC.
function formatearFechaUtc(fecha: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `${fecha.getUTCFullYear()}-${p(fecha.getUTCMonth() + 1)}-${p(fecha.getUTCDate())} ` +
    `${p(fecha.getUTCHours())}:${p(fecha.getUTCMinutes())} UTC`
  )
}

// Reduce el texto hasta que quepa en el ancho dado.
function ajustarTamano(texto: string, fuente: PDFFont, maxAncho: number, tamano: number): number {
  let t = tamano
  while (t > 8 && fuente.widthOfTextAtSize(texto, t) > maxAncho) t -= 1
  return t
}

export async function sellarPdf(original: Uint8Array, firma: FirmaParaSellar): Promise<Uint8Array> {
  if (firma.metodo === 'dibujada' && !firma.imagenPng) {
    throw new Error('La firma dibujada requiere la imagen de la firma.')
  }
  // pdf-lib no modifica el arreglo recibido; el documento trabaja sobre su propia copia en memoria.
  const doc = await PDFDocument.load(original)
  const [ancho, alto] =
    doc.getPageCount() > 0
      ? [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()]
      : TAMANO_POR_DEFECTO
  const pagina = doc.addPage([ancho, alto])

  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const cursiva = await doc.embedFont(StandardFonts.HelveticaOblique)

  const margen = Math.max(36, ancho * 0.1)
  const anchoUtil = ancho - margen * 2
  const nombre = textoSeguro(firma.nombre.trim(), normal) || '-'
  const tinta = rgb(0.1, 0.1, 0.1)
  const gris = rgb(0.4, 0.4, 0.4)
  let y = alto - margen

  pagina.drawText('Hoja de firma', { x: margen, y: y - 22, size: 22, font: negrita, color: tinta })
  y -= 50
  pagina.drawLine({
    start: { x: margen, y }, end: { x: ancho - margen, y }, thickness: 1, color: gris,
  })

  y -= 28
  pagina.drawText('Firmante', { x: margen, y, size: 10, font: normal, color: gris })
  y -= 18
  const tamNombre = ajustarTamano(nombre, negrita, anchoUtil, 14)
  pagina.drawText(nombre, { x: margen, y, size: tamNombre, font: negrita, color: tinta })

  y -= 28
  pagina.drawText('Firma', { x: margen, y, size: 10, font: normal, color: gris })
  const altoCaja = Math.min(100, Math.max(40, alto * 0.15))
  const anchoCaja = Math.min(260, anchoUtil)
  y -= 8 + altoCaja
  if (firma.metodo === 'dibujada' && firma.imagenPng) {
    const imagen = await doc.embedPng(firma.imagenPng)
    // Escala para caber en la caja sin deformar ni ampliar.
    const escala = Math.min(anchoCaja / imagen.width, altoCaja / imagen.height, 1)
    pagina.drawImage(imagen, {
      x: margen, y: y + (altoCaja - imagen.height * escala) / 2,
      width: imagen.width * escala, height: imagen.height * escala,
    })
  } else {
    const tam = ajustarTamano(nombre, cursiva, anchoUtil, 28)
    pagina.drawText(nombre, { x: margen, y: y + altoCaja / 2 - tam / 3, size: tam, font: cursiva, color: tinta })
  }
  pagina.drawLine({
    start: { x: margen, y: y - 2 }, end: { x: margen + anchoCaja, y: y - 2 }, thickness: 0.5, color: gris,
  })

  y -= 28
  pagina.drawText('Fecha', { x: margen, y, size: 10, font: normal, color: gris })
  y -= 16
  pagina.drawText(formatearFechaUtc(firma.fecha), { x: margen, y, size: 12, font: normal, color: tinta })

  y -= 36
  const huella = textoSeguro(`Huella del documento original (SHA-256): ${firma.hashOriginal.slice(0, 16)}`, normal)
  const tamHuella = ajustarTamano(huella, normal, anchoUtil, 10)
  pagina.drawText(huella, { x: margen, y, size: tamHuella, font: normal, color: gris })

  return doc.save()
}
