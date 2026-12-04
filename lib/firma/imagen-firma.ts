// Validación de la imagen de firma dibujada (data URL PNG) antes de sellarla en el PDF.
import { inflateSync } from 'node:zlib'

export type ResultadoImagenFirma =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; error: string }

const PREFIJO = 'data:image/png;base64,'
const MAX_BYTES = 200 * 1024
const MAX_ANCHO = 2000
const MAX_ALTO = 1000
const FIRMA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
// Base64 estricto: bloques de 4, con relleno solo al final.
const BASE64_ESTRICTO = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

// Canales por tipo de color PNG (0 gris, 2 RGB, 3 paleta, 4 gris+alfa, 6 RGBA).
const CANALES: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
const INVALIDO = 'La imagen de la firma no es un PNG válido.'

const fallo = (error: string): ResultadoImagenFirma => ({ ok: false, error })

export function validarImagenFirma(dataUrl: string): ResultadoImagenFirma {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PREFIJO)) {
    return fallo('La firma debe ser una imagen PNG.')
  }
  const base64 = dataUrl.slice(PREFIJO.length)
  // Cota previa a decodificar: evita reservar memoria para entradas enormes.
  if (base64.length > Math.ceil((MAX_BYTES * 4) / 3) + 4) {
    return fallo('La imagen de la firma es demasiado grande (máximo 200 KB).')
  }
  if (base64.length === 0 || !BASE64_ESTRICTO.test(base64)) {
    return fallo('La imagen de la firma no es válida.')
  }
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'))
  if (bytes.length > MAX_BYTES) {
    return fallo('La imagen de la firma es demasiado grande (máximo 200 KB).')
  }
  // Firma PNG (8 bytes) + longitud (4) + tipo (4) + ancho (4) + alto (4) = 24 bytes mínimo.
  if (bytes.length < 24 || FIRMA_PNG.some((b, i) => bytes[i] !== b)) {
    return fallo('La imagen de la firma no es un PNG válido.')
  }
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tipoDe = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3])
  // IHDR debe ser el primer chunk y medir 13 bytes.
  if (vista.getUint32(8) !== 13 || tipoDe(12) !== 'IHDR' || bytes.length < 33) return fallo(INVALIDO)
  const ancho = vista.getUint32(16)
  const alto = vista.getUint32(20)
  if (ancho === 0 || alto === 0 || ancho > MAX_ANCHO || alto > MAX_ALTO) {
    return fallo('Las dimensiones de la imagen de la firma no son válidas.')
  }
  const profundidad = bytes[24]
  const tipoColor = bytes[25]
  const canales = CANALES[tipoColor]
  if (profundidad !== 8 || canales === undefined || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0) {
    return fallo('El formato de la imagen de la firma no es compatible.')
  }
  // Recorre los chunks con límites comprobados (el CRC no se exige).
  const idat: Uint8Array[] = []
  let hayIend = false
  let o = 8
  while (o + 12 <= bytes.length) {
    const largo = vista.getUint32(o)
    if (largo > bytes.length - o - 12) return fallo(INVALIDO)
    const tipo = tipoDe(o + 4)
    if (tipo === 'IDAT') idat.push(bytes.subarray(o + 8, o + 8 + largo))
    o += 12 + largo
    if (tipo === 'IEND') { hayIend = true; break }
  }
  if (!hayIend || idat.length === 0) return fallo(INVALIDO)
  // Tamaño inflado esperado: se acota para evitar bombas de descompresión.
  const esperado = alto * (1 + Math.ceil((ancho * canales * profundidad) / 8))
  try {
    const inflado = inflateSync(Buffer.concat(idat), { maxOutputLength: esperado + 16 })
    if (inflado.length !== esperado) return fallo(INVALIDO)
  } catch {
    return fallo(INVALIDO)
  }
  return { ok: true, bytes }
}
