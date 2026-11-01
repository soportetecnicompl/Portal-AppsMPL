import { randomInt } from 'node:crypto'

/**
 * El alfabeto, sin caracteres ambiguos.
 *
 * Faltan a propósito `l`, `I`, `1`, `O` y `0`: esta contraseña se dicta por teléfono o se copia a
 * mano, y esos cinco son de donde salen todos los "no me funciona".
 */
export const ALFABETO = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789-_@#%+='

const LARGO = 16

/**
 * Una contraseña temporal. `randomInt` de node:crypto, no `Math.random`.
 *
 * No se prueba la aleatoriedad —no se puede—, se prueba la FORMA: largo y alfabeto.
 */
export function generarContrasena(): string {
  let salida = ''
  for (let i = 0; i < LARGO; i++) salida += ALFABETO[randomInt(ALFABETO.length)]
  return salida
}
