// El tope de códigos fallidos del seguimiento por código (Ruling 11). Puro: sin I/O ni reloj.
//
// La clave de `rrhh_caso_intentos` es un HMAC del correo y el día con AUTH_SECRET: la fila cuenta los
// fallidos de una persona en un día sin guardar quién es (ni el correo ni un hash sin secreto, que se
// podría recalcular con la lista de correos). Los aciertos no se cuentan: consultar tu propio caso no
// deja rastro.
import { createHmac } from 'node:crypto'
import { normalizarEmail } from '@/lib/rrhh/alcance'

export const MAX_FALLIDOS_POR_DIA = 10

/** HMAC-SHA256(secreto, `correo|día`) en hex. Sin secreto lanza: una clave sin secreto se adivina. */
export function claveDeIntentos(email: string, dia: string, secreto: string): string {
  if (!secreto) throw new Error('Falta el secreto para contar los intentos')
  return createHmac('sha256', secreto).update(`${normalizarEmail(email)}|${dia}`).digest('hex')
}
