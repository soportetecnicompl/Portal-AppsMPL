// Validación de la imagen de firma dibujada (data URL PNG) antes de sellarla en el PDF.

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
  if (String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) !== 'IHDR') {
    return fallo('La imagen de la firma no es un PNG válido.')
  }
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ancho = vista.getUint32(16)
  const alto = vista.getUint32(20)
  if (ancho === 0 || alto === 0 || ancho > MAX_ANCHO || alto > MAX_ALTO) {
    return fallo('Las dimensiones de la imagen de la firma no son válidas.')
  }
  return { ok: true, bytes }
}
