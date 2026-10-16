'use server'
import { revalidatePath } from 'next/cache'
import { miColaboradorId, requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { puedeResolverTramites } from '@/lib/rrhh/permissions'
import { aprobarLibreEn, rechazarTramiteEn, TIPOS_APROBABLES, TODAVIA_NO } from './admin-server'
import { puedeResolver, type ActorTramite } from './estados'
import { motivoRechazoSchema, resolucionSchema } from './esquemas'
import { esUuid, falloDelGuard, NO_EXISTE, primerError, type Fallo } from './guard-tramites'
import { getTramite } from './tramites-server'

/**
 * La bandeja de RRHH: aprobar y rechazar (el PR 3 suma emitir constancias, crear la ausencia del
 * permiso especial y las plantillas).
 *
 * ── Quién ──
 * Solo `puedeResolverTramites` (admin_rrhh y analista_rrhh), nunca `canApprove`. Cada acción empieza
 * por `exigirResolutor()` —lo fija un test que lee este archivo—: una Server Action es un endpoint
 * público, la llame o no la pantalla. Quien actúa (correo, persona, rol, compensación) sale SIEMPRE de
 * la sesión, nunca de un parámetro.
 *
 * ── Antes de escribir ──
 * `puedeResolver` vuelve a decidir con la fila leída CON ÁMBITO: el propio (por persona o por correo),
 * un final, o la constancia con sueldo sin compensación se niegan sin tocar nada. En este PR solo se
 * aprueba lo que está en `TIPOS_APROBABLES` (la solicitud libre); rechazar vale para todo tipo.
 *
 * ── La escritura ──
 * Un solo update con `estado = 'pendiente'` en el WHERE y todos los campos de la resolución: si otra
 * persona de RRHH lo resolvió entre la lectura y la escritura, se tocan cero filas y se dice
 * "cambió mientras tanto".
 *
 * Este archivo solo exporta acciones async.
 */

const RUTA = '/portales/rrhh'
type Resultado = { ok: true } | Fallo
const SIN_PERMISO: Fallo = { ok: false, error: 'Solo RRHH resuelve trámites' }

async function exigirResolutor(): Promise<{ ok: true; ctx: ContextoRrhh; actor: ActorTramite } | Fallo> {
  let ctx: ContextoRrhh
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    return falloDelGuard(e, SIN_PERMISO.error)
  }
  // El rol antes que el padrón: a quien no resuelve no se le lee nada.
  if (!puedeResolverTramites(ctx.perms.role)) return SIN_PERMISO
  const employeeId = await miColaboradorId(ctx.email)
  return {
    ok: true,
    ctx,
    actor: { email: ctx.email, employeeId, role: ctx.perms.role, canSeeCompensation: ctx.perms.canSeeCompensation },
  }
}

export async function aprobarTramite(id: string, resolucion: unknown): Promise<Resultado> {
  const g = await exigirResolutor()
  if (!g.ok) return g
  if (!esUuid(id)) return NO_EXISTE
  const r = resolucionSchema.safeParse(resolucion ?? '')
  if (!r.success) return { ok: false, error: primerError(r.error) }
  const t = await getTramite(g.ctx.ambito, id)
  if (!t) return NO_EXISTE
  const d = puedeResolver(t, 'aprobada', g.actor)
  if (!d.ok) return d
  if (!TIPOS_APROBABLES.has(t.tipo)) return { ok: false, error: TODAVIA_NO }
  const error = await aprobarLibreEn(g.ctx.ambito, t.id, g.actor.email, r.data)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function rechazarTramite(id: string, motivo: unknown): Promise<Resultado> {
  const g = await exigirResolutor()
  if (!g.ok) return g
  if (!esUuid(id)) return NO_EXISTE
  const r = motivoRechazoSchema.safeParse(motivo ?? '')
  if (!r.success) return { ok: false, error: primerError(r.error) }
  const t = await getTramite(g.ctx.ambito, id)
  if (!t) return NO_EXISTE
  const d = puedeResolver(t, 'rechazada', g.actor)
  if (!d.ok) return d
  const error = await rechazarTramiteEn(g.ctx.ambito, t.id, g.actor.email, r.data)
  if (error) return { ok: false, error }
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}
