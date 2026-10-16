import 'server-only'
import { ErrorRrhh } from '@/lib/rrhh/guard'

/**
 * Lo que comparten las dos fachadas de acciones de Trámites y que NO puede vivir en un archivo
 * 'use server' (allí todo export es un endpoint público): traducir el guard, validar un uuid y elegir
 * el primer mensaje de zod que esté escrito para personas.
 */

export type Fallo = { ok: false; error: string }

/** El mismo mensaje para un trámite inexistente, de otra empresa o de otra persona. */
export const NO_EXISTE: Fallo = { ok: false, error: 'Ese trámite no existe' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function esUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v)
}

/**
 * El motivo del guard, en limpio. Un error que no es del guard (base en pausa, red) se relanza: no se
 * disfraza de falta de permiso. Cada motivo tiene su `case`: uno nuevo en `MotivoRrhh` no compila
 * hasta que se lo traduce acá.
 */
export function falloDelGuard(e: unknown, sinPermiso: string): Fallo {
  if (!(e instanceof ErrorRrhh)) throw e
  switch (e.motivo) {
    case 'no_autenticado':
      return { ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' }
    case 'sin_acceso':
      return { ok: false, error: sinPermiso }
    case 'sin_vinculo':
      return { ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' }
    case 'padron_excedido':
    case 'sin_empresas':
      return { ok: false, error: 'No se pudo comprobar tu acceso, inténtalo de nuevo' }
    default: {
      const _exhaustivo: never = e.motivo
      return _exhaustivo
    }
  }
}

const ZOD_EN_INGLES = /^(Invalid|Expected|Too (big|small)|Unrecognized|Required)/

/** Solo se muestran los mensajes escritos en los esquemas; los de zod por defecto (en inglés), no. */
export function primerError(e: { issues: readonly { message: string }[] }): string {
  const msg = e.issues[0]?.message ?? ''
  return !msg || ZOD_EN_INGLES.test(msg) ? 'Los datos no son válidos' : msg
}
