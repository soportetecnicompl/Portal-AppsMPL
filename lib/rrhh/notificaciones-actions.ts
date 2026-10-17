'use server'
import { z } from 'zod'
import { fechaEnHonduras } from '@/lib/fechas'
import { miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import {
  listarNotificacionesDe, marcarLeidaDe, marcarTodasLeidasDe, type NotificacionVisible,
} from './notificaciones-server'
import { contarPendientesDe } from './pendientes-server'

/**
 * La campana de RRHH. Una Server Action es un endpoint público: el correo, el ámbito y el alcance
 * salen SIEMPRE de la sesión del guard, nunca de un parámetro (el único que se recibe es el id de una
 * notificación, que se valida antes de tocar la base). Ningún mensaje de la base llega al cliente: se
 * registra y se devuelve uno genérico. Este archivo solo exporta acciones async.
 */

const idSchema = z.uuidv4()
const ID_INVALIDO = 'La notificación no es válida'
const SIN_SESION = 'No se pudo comprobar tu acceso. Inténtalo de nuevo.'
const NO_SE_PUDO = 'No se pudo marcar la notificación. Inténtalo de nuevo en un momento.'

function registrar(que: string, e: unknown) {
  console.error(`[campana] ${que}:`, e instanceof Error ? e.message : 'error desconocido')
}

/**
 * Lo que hay por resolver más el Pulse sin responder. `null` si no hay sesión o algo falla: la
 * campana conserva entonces el último número conocido en vez de bajar a 0.
 */
export async function contarMisPendientes(): Promise<number | null> {
  try {
    const ctx = await requireRrhhPerms()
    // En alcance propio el guard ya resolvió quién es: no se vuelve a pedir.
    const miId = ctx.alcance.tipo === 'propio' ? ctx.alcance.employeeId : await miColaboradorId(ctx.email)
    return await contarPendientesDe(ctx, miId, fechaEnHonduras())
  } catch (e) {
    registrar('no se pudo contar los pendientes', e)
    return null
  }
}

/**
 * Las últimas 20 notificaciones propias. `{ ok: false }` (sin el motivo) si no hay sesión o la base
 * falla: así la campana no confunde "no se pudo leer" con "no tenés avisos".
 */
export async function listarMisNotificaciones(): Promise<{ ok: true; avisos: NotificacionVisible[] } | { ok: false }> {
  try {
    const { ambito, email } = await requireRrhhPerms()
    return { ok: true, avisos: await listarNotificacionesDe(ambito, email, 20) }
  } catch (e) {
    registrar('no se pudo listar las notificaciones', e)
    return { ok: false }
  }
}

export async function marcarNotificacionLeida(
  id: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let ctx
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    registrar('marcar leída sin sesión', e)
    return { ok: false, error: SIN_SESION }
  }
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return { ok: false, error: ID_INVALIDO }
  try {
    const error = await marcarLeidaDe(ctx.ambito, ctx.email, parsed.data)
    if (error) {
      registrar('no se pudo marcar la notificación', new Error(error))
      return { ok: false, error: NO_SE_PUDO }
    }
    return { ok: true }
  } catch (e) {
    registrar('no se pudo marcar la notificación', e)
    return { ok: false, error: NO_SE_PUDO }
  }
}

export async function marcarTodasLeidas(): Promise<{ ok: true; marcadas: number } | { ok: false; error: string }> {
  let ctx
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    registrar('marcar todas sin sesión', e)
    return { ok: false, error: SIN_SESION }
  }
  try {
    return { ok: true, marcadas: await marcarTodasLeidasDe(ctx.ambito, ctx.email) }
  } catch (e) {
    registrar('no se pudieron marcar las notificaciones', e)
    return { ok: false, error: 'No se pudieron marcar las notificaciones. Inténtalo de nuevo en un momento.' }
  }
}
