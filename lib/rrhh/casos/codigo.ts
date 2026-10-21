// Código de seguimiento de un reporte anónimo. Solo el hash llega a la base; el código en claro
// se muestra una vez a quien reporta y nunca se registra ni viaja en una URL.
import { createHash, randomBytes } from 'node:crypto'

export const ALFABETO_CODIGO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LARGO = 20

/** 20 símbolos Crockford (100 bits) en cuatro grupos de cinco. `& 31` no sesga: 256 es múltiplo de 32. */
export function generarCodigo(): string {
  const simbolos = Array.from(randomBytes(LARGO), (b) => ALFABETO_CODIGO[b & 31])
  return [0, 5, 10, 15].map((i) => simbolos.slice(i, i + 5).join('')).join('-')
}

/** Mayúsculas, sin espacios ni guiones, O→0, I→1, L→1; null si no son 20 símbolos del alfabeto. */
export function normalizarCodigo(crudo: string): string | null {
  if (typeof crudo !== 'string') return null
  // Primero los separadores, también los Unicode que pegan WhatsApp, Word o el iPhone (NBSP, guion largo...).
  const sinSeparadores = crudo.replace(/[\s\-‐-―−]/g, '')
  // Antes de subir a mayúsculas: 'ı' o 'ß' se volverían 'I' o 'SS' y colarían símbolos que el usuario no escribió.
  if (/[^\x00-\x7f]/.test(sinSeparadores)) return null
  const n = sinSeparadores
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (n.length !== LARGO) return null
  for (const c of n) if (!ALFABETO_CODIGO.includes(c)) return null
  return n
}

export function hashCodigo(normalizado: string): string {
  return createHash('sha256').update(normalizado).digest('hex')
}
