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
// Tamaño mínimo de la hoja: el contenido no se escala, se agranda la hoja.
const MINIMO = 300
const MAX_NOMBRE = 80

function dimension(v: number, defecto: number): number {
  return Number.isFinite(v) && v > 0 ? Math.max(v, MINIMO) : defecto
}

// Texto que se dibuja en la hoja (función pura, comprobable sin leer el PDF).
export function lineasHoja(firma: Pick<FirmaParaSellar, 'nombre' | 'fecha' | 'hashOriginal'>, fuente: PDFFont) {
  let nombre = textoSeguro(firma.nombre.trim(), fuente)
  if (nombre.length > MAX_NOMBRE) nombre = nombre.slice(0, MAX_NOMBRE - 3) + '...'
  return {
    titulo: 'Hoja de firma',
    nombre: nombre || '-',
    fecha: formatearFechaUtc(firma.fecha),
    huella: textoSeguro(`Huella del documento original (SHA-256): ${firma.hashOriginal.slice(0, 16)}`, fuente),
  }
}

// Las fuentes estándar solo codifican WinAnsi: lo que no se pueda codificar se reemplaza por '?'
// (las tildes y la ñ sí se codifican) y los caracteres de control por un espacio.
export function textoSeguro(texto: string, fuente: PDFFont): string {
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
  while (t > 6 && fuente.widthOfTextAtSize(texto, t) > maxAncho) t -= 1
  return t
}

// Recorta con "..." hasta que el texto quepa en el ancho al tamaño dado (nunca se sale de la hoja).
function recortarAncho(texto: string, fuente: PDFFont, tamano: number, maxAncho: number): string {
  let t = texto
  while (t.length > 4 && fuente.widthOfTextAtSize(t, tamano) > maxAncho) t = t.slice(0, -4) + '...'
  return t
}

export async function sellarPdf(original: Uint8Array, firma: FirmaParaSellar): Promise<Uint8Array> {
  if (firma.metodo === 'dibujada' && !firma.imagenPng) {
    throw new Error('La firma dibujada requiere la imagen de la firma.')
  }
  // pdf-lib no modifica el arreglo recibido; el documento trabaja sobre su propia copia en memoria.
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(original)
  } catch {
    throw new Error('El PDF original no se puede abrir (¿está cifrado o dañado?)')
  }
  const primera = doc.getPageCount() > 0 ? doc.getPage(0) : null
  const ancho = primera ? dimension(primera.getWidth(), TAMANO_POR_DEFECTO[0]) : TAMANO_POR_DEFECTO[0]
  const alto = primera ? dimension(primera.getHeight(), TAMANO_POR_DEFECTO[1]) : TAMANO_POR_DEFECTO[1]
  const pagina = doc.addPage([ancho, alto])

  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold)
  const cursiva = await doc.embedFont(StandardFonts.HelveticaOblique)

  const margen = Math.max(36, ancho * 0.1)
  const anchoUtil = ancho - margen * 2
  const lineas = lineasHoja(firma, normal)
  const { titulo, fecha } = lineas
  const tinta = rgb(0.1, 0.1, 0.1)
  const gris = rgb(0.4, 0.4, 0.4)
  let y = alto - margen

  pagina.drawText(titulo, { x: margen, y: y - 22, size: 22, font: negrita, color: tinta })
  y -= 50
  pagina.drawLine({
    start: { x: margen, y }, end: { x: ancho - margen, y }, thickness: 1, color: gris,
  })

  y -= 28
  pagina.drawText('Firmante', { x: margen, y, size: 10, font: normal, color: gris })
  y -= 18
  const tamNombre = ajustarTamano(lineas.nombre, negrita, anchoUtil, 14)
  const nombreNegrita = recortarAncho(lineas.nombre, negrita, tamNombre, anchoUtil)
  pagina.drawText(nombreNegrita, { x: margen, y, size: tamNombre, font: negrita, color: tinta })

  y -= 28
  pagina.drawText('Firma', { x: margen, y, size: 10, font: normal, color: gris })
  const altoCaja = Math.min(100, Math.max(40, alto * 0.15))
  const anchoCaja = Math.min(260, anchoUtil)
  y -= 8 + altoCaja
  if (firma.metodo === 'dibujada' && firma.imagenPng) {
    let imagen
    try {
      imagen = await doc.embedPng(firma.imagenPng)
    } catch {
      throw new Error('La imagen de la firma no es válida')
    }
    // Escala para caber en la caja sin deformar ni ampliar.
    const escala = Math.min(anchoCaja / imagen.width, altoCaja / imagen.height, 1)
    pagina.drawImage(imagen, {
      x: margen, y: y + (altoCaja - imagen.height * escala) / 2,
      width: imagen.width * escala, height: imagen.height * escala,
    })
  } else {
    const tam = ajustarTamano(lineas.nombre, cursiva, anchoUtil, 28)
    pagina.drawText(recortarAncho(lineas.nombre, cursiva, tam, anchoUtil), { x: margen, y: y + altoCaja / 2 - tam / 3, size: tam, font: cursiva, color: tinta })
  }
  pagina.drawLine({
    start: { x: margen, y: y - 2 }, end: { x: margen + anchoCaja, y: y - 2 }, thickness: 0.5, color: gris,
  })

  y -= 28
  pagina.drawText('Fecha', { x: margen, y, size: 10, font: normal, color: gris })
  y -= 16
  pagina.drawText(fecha, { x: margen, y, size: 12, font: normal, color: tinta })

  y -= 36
  const tamHuella = ajustarTamano(lineas.huella, normal, anchoUtil, 10)
  pagina.drawText(lineas.huella, { x: margen, y, size: tamHuella, font: normal, color: gris })

  return doc.save()
}
