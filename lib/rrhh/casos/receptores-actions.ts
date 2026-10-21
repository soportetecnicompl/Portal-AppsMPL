'use server'
import { revalidatePath } from 'next/cache'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { requireSuperAdmin } from '@/lib/portal-admin/guard'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import type { Fallo } from '@/lib/rrhh/tramites/guard-tramites'
import { primerError } from './esquemas'
import { falloCasos, requireCasos, type ContextoCasos } from './guard-casos'
import { registrarFallo } from './registro'
import { fichaReceptora, MENSAJE_NO_CANDIDATA, MENSAJE_NO_EXISTE, personaReceptoraSchema, receptorIdSchema, receptorPorId } from './receptores-server'

/**
 * La lista de receptores de casos: solo el super admin la edita (Ruling 5).
 *
 * ── Quién ──
 * `requireSuperAdmin()` primero, con su propio guard: el rol de RRHH no alcanza (un admin_rrhh que no
 * es super admin no agrega ni quita). Editar la lista NO da visibilidad de casos.
 *
 * ── Nadie se agrega a sí mismo ──
 * Tampoco el super admin: la ficha cuyo correo es el de la sesión se rechaza.
 *
 * ── El registro ──
 * Cada alta y baja deja su fila en `rrhh_caso_receptores_cambios` (empresa, persona, acción y quién),
 * sin un solo dato de casos. Un cambio sin registro no se acepta: si el registro falla, el alta se
 * deshace borrando la fila y la baja se deshace volviendo a insertarla, y la acción falla. Si
 * tampoco el deshacer funciona, queda la etapa `receptores-sin-registro` para revisarlo a mano.
 *
 * Nada de `logActivity`, `activity_log`, `rrhh_movimientos` ni `console`: las fallas dejan solo la
 * etapa (`registrarFallo`) y salen con un único mensaje genérico, nunca el de la base.
 *
 * Este archivo solo exporta acciones async: los helpers viven en receptores-server.ts.
 */

const SOLO_SUPER: Fallo = { ok: false, error: 'Solo el administrador del portal edita los receptores' }
const A_SI_MISMO: Fallo = { ok: false, error: 'No puedes agregarte a ti mismo como receptor' }
const REPETIDO: Fallo = { ok: false, error: 'Esa persona ya es receptora en su empresa' }
const NO_CANDIDATA: Fallo = { ok: false, error: MENSAJE_NO_CANDIDATA }
const NO_EXISTE: Fallo = { ok: false, error: MENSAJE_NO_EXISTE }
const ERROR_RECEPTORES = 'No se pudo cambiar la lista de receptores, inténtalo de nuevo'
const RUTA_CATALOGOS = '/portales/rrhh/catalogos'

/** El 23505 del índice único (empresa, persona): `clienteConAmbito` solo deja el mensaje. */
const ES_REPETIDO = /duplicate key|rrhh_caso_receptores_unico/i

/**
 * El super admin y su contexto. Un super admin que no pasa la puerta de Casos (sin empresas) se
 * traduce como cualquier fallo del guard; cualquier otra excepción sale genérica con la etapa.
 */
async function comoSuperAdmin<T>(cuerpo: (ctx: ContextoCasos, email: string) => Promise<T | Fallo>): Promise<T | Fallo> {
  try {
    let email: string
    try {
      email = normalizarEmail(await requireSuperAdmin())
    } catch {
      return SOLO_SUPER
    }
    let ctx: ContextoCasos
    try {
      ctx = await requireCasos()
    } catch (e) {
      return falloCasos(e)
    }
    return await cuerpo(ctx, email)
  } catch {
    registrarFallo('receptores')
    return { ok: false, error: ERROR_RECEPTORES }
  }
}

/** La fila del registro de cambios; si no se guarda, lanza. */
async function registrarCambio(ctx: ContextoCasos, empresaId: string, employeeId: string, accion: 'agregar' | 'quitar', email: string) {
  const r = await clienteConAmbito(ctx.ambito).insertarEnEmpresa('rrhh_caso_receptores_cambios', empresaId, {
    employee_id: employeeId, accion, por_email: email,
  })
  return r.error === null
}

export async function agregarReceptorCasos(employeeId: string): Promise<{ ok: true } | Fallo> {
  return comoSuperAdmin(async (ctx, email) => {
    const p = personaReceptoraSchema.safeParse(employeeId)
    if (!p.success) return { ok: false, error: primerError(p) }
    const ficha = await fichaReceptora(ctx.ambito, p.data)
    if (!ficha) return NO_CANDIDATA
    // Nadie se agrega a sí mismo: la ficha con el correo de la sesión (también la del super admin).
    if (ficha.email === email) return A_SI_MISMO
    if (!ficha.habilitada) return NO_CANDIDATA

    const db = clienteConAmbito(ctx.ambito)
    // La empresa es la de la ficha (ya leída con ámbito), no la franja de quien edita.
    const alta = await db.insertarEnEmpresa('rrhh_caso_receptores', ficha.empresaId, { employee_id: ficha.employeeId })
    if (alta.error !== null) {
      if (ES_REPETIDO.test(alta.error)) return REPETIDO
      throw new Error('No se pudo agregar el receptor')
    }
    const nuevoId = (alta.data[0] as { id?: unknown } | undefined)?.id
    if (typeof nuevoId !== 'string') throw new Error('El alta no devolvió su fila')
    if (!(await registrarCambio(ctx, ficha.empresaId, ficha.employeeId, 'agregar', email))) {
      if ((await db.borrar('rrhh_caso_receptores', nuevoId, 'El receptor')) !== null) registrarFallo('receptores-sin-registro')
      throw new Error('El alta no quedó registrada')
    }
    revalidatePath(RUTA_CATALOGOS)
    return { ok: true as const }
  })
}

export async function quitarReceptorCasos(receptorId: string): Promise<{ ok: true } | Fallo> {
  return comoSuperAdmin(async (ctx, email) => {
    const p = receptorIdSchema.safeParse(receptorId)
    if (!p.success) return { ok: false, error: primerError(p) }
    const fila = await receptorPorId(ctx.ambito, p.data)
    if (!fila) return NO_EXISTE

    const db = clienteConAmbito(ctx.ambito)
    const error = await db.borrar('rrhh_caso_receptores', fila.id, 'El receptor')
    if (error !== null) throw new Error('No se pudo quitar el receptor')
    if (!(await registrarCambio(ctx, fila.empresaId, fila.employeeId, 'quitar', email))) {
      const vuelta = await db.insertarEnEmpresa('rrhh_caso_receptores', fila.empresaId, { employee_id: fila.employeeId })
      if (vuelta.error !== null) registrarFallo('receptores-sin-registro')
      throw new Error('La baja no quedó registrada')
    }
    revalidatePath(RUTA_CATALOGOS)
    return { ok: true as const }
  })
}
