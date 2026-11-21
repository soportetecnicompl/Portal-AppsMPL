'use server'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { miColaboradorId, requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { puedeResolverTramites } from '@/lib/rrhh/permissions'
import { fechaEnHonduras } from '@/lib/fechas'
import { notificar } from '@/lib/rrhh/notificaciones-server'
import { aprobarLibreEn, rechazarTramiteEn, TIPOS_APROBABLES, TODAVIA_NO } from './admin-server'
import { emitirConstanciaEn, getVistaPreviaConstancia, type VistaPrevia } from './constancia-server'
import { puedeResolver, type ActorTramite } from './estados'
import { aprobarPermisoEn, borrarDiasDePermiso } from './permiso-server'
import { motivoRechazoSchema, plantillaSchema, resolucionSchema } from './esquemas'
import { esUuid, falloDelGuard, NO_EXISTE, primerError, type Fallo } from './guard-tramites'
import { activarPlantillaEn, crearPlantillaEn, PLANTILLA_NO_EXISTE, validarPlantilla } from './plantillas-server'
import { getTramite } from './tramites-server'
import { esConstancia, type FilaTramite } from './tipos'

/**
 * La bandeja de RRHH: aprobar y rechazar, emitir constancias, crear los días del permiso especial y
 * las plantillas.
 *
 * ── Quién ──
 * Solo `puedeResolverTramites` (admin_rrhh y analista_rrhh), nunca `canApprove`. Cada acción empieza
 * por `exigirResolutor()` —lo fija un test que lee este archivo—: una Server Action es un endpoint
 * público, la llame o no la pantalla. Quien actúa (correo, persona, rol, compensación) sale SIEMPRE de
 * la sesión, nunca de un parámetro.
 *
 * ── Antes de escribir ──
 * `puedeResolver` vuelve a decidir con la fila leída CON ÁMBITO: el propio (por persona o por correo),
 * un final, o la constancia con sueldo sin compensación se niegan sin tocar nada. Solo se aprueba lo
 * que está en `TIPOS_APROBABLES` (la solicitud libre; las constancias, que se aprueban emitiéndolas:
 * número, PDF y documento antes del update; y el permiso especial, con sus días en `rrhh_ausencias`
 * antes del update); rechazar vale para todo tipo.
 *
 * ── La escritura ──
 * Un solo update con `estado = 'pendiente'` en el WHERE y todos los campos de la resolución: si otra
 * persona de RRHH lo resolvió entre la lectura y la escritura, se tocan cero filas y se dice
 * "cambió mientras tanto".
 *
 * ── En consolidado no se resuelve ──
 * `aprobarTramite` y `rechazarTramite` llaman a `motivoSinEmpresaActiva` después del guard y del
 * parseo, y ANTES de leer el trámite: la franja del consolidado dice «solo lectura» y aprobar es lo
 * más irreversible del módulo. El cerrojo va en la ACCIÓN y no en la capa server a propósito:
 * `aprobarPermisoEn` y `emitirConstanciaEn` siguen siendo correctas con un ámbito consolidado
 * —sacan la empresa de la fila ya leída con ámbito— y ponerlo abajo las dejaría lanzando a mitad de
 * camino sobre un trámite ya tocado. Sus tests de consolidado siguen en pie por eso.
 *
 * Dos cosas de este archivo NO llevan cerrojo, y ninguna es un olvido:
 *
 *  - `vistaPreviaConstancia` es una LECTURA (no gasta número ni escribe), y el consolidado es de
 *    lectura.
 *  - `crearPlantillaConstancia` y `activarPlantillaConstancia` escriben en `rrhh_tramite_plantillas`,
 *    que es GLOBAL por diseño: no tiene `empresa_id` (como las políticas), y el membrete de cada
 *    empresa sale de `rrhh_empresas` al emitir. La franja promete «solo lectura» sobre los datos de
 *    una empresa; una tabla que no es de ninguna no entra en esa promesa. Su puerta es quién llama.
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

/**
 * Avisa a quien pidió el trámite, después de responder y solo con el resultado: ni la resolución, ni el
 * motivo del rechazo, ni el texto de la constancia ni el sueldo. Se llama únicamente cuando la
 * escritura ya salió bien. `notificar` nunca lanza. No exportada: este archivo solo exporta acciones.
 */
function avisarResolucion(g: { ctx: ContextoRrhh; actor: ActorTramite }, t: FilaTramite, resultado: 'aprobada' | 'rechazada') {
  after(() => notificar({
    aviso: { tipo: 'tramite_resuelto', tipoTramite: t.tipo, resultado },
    referenciaId: t.id,
    sujetoEmployeeId: t.employee_id,
    actorEmail: g.actor.email,
    ambito: g.ctx.ambito,
    empresaId: t.empresa_id,
    solicitanteEmail: t.solicitante_email,
  }))
}

export async function aprobarTramite(id: string, resolucion: unknown): Promise<{ ok: true; aviso?: string } | Fallo> {
  const g = await exigirResolutor()
  if (!g.ok) return g
  if (!esUuid(id)) return NO_EXISTE
  const r = resolucionSchema.safeParse(resolucion ?? '')
  if (!r.success) return { ok: false, error: primerError(r.error) }
  // En consolidado no se aprueba (ver la cabecera). Aprobar es lo MÁS irreversible del módulo
  // —materializa días en el calendario, gasta un número de constancia, emite un PDF— así que es
  // justo lo que la franja no puede estar prometiendo en falso. Antes de leer nada.
  const sinEmpresa = motivoSinEmpresaActiva(g.ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const t = await getTramite(g.ctx.ambito, id)
  if (!t) return NO_EXISTE
  const d = puedeResolver(t, 'aprobada', g.actor)
  if (!d.ok) return d
  if (!TIPOS_APROBABLES.has(t.tipo)) return { ok: false, error: TODAVIA_NO }
  if (t.tipo === 'permiso_especial') {
    // Aprobar un permiso ES crear sus días en el calendario: sin ellos no hay aprobación (permiso-server.ts).
    const e = await aprobarPermisoEn({ ambito: g.ctx.ambito, tramite: t, email: g.actor.email, resolucion: r.data, ahora: new Date() })
    if (!e.ok) return e
    avisarResolucion(g, t, 'aprobada')
    revalidatePath(RUTA, 'layout')
    // El aviso (fechas corridas por feriados) llega a quien aprueba.
    return e.aviso ? { ok: true, aviso: e.aviso } : { ok: true }
  }
  if (esConstancia(t.tipo)) {
    // Aprobar una constancia ES emitirla: sin documento no hay aprobación (constancia-server.ts).
    // Un solo instante: la fecha de Honduras del PDF y `resuelto_el` no pueden caer en días distintos.
    const ahora = new Date()
    const e = await emitirConstanciaEn({
      ambito: g.ctx.ambito, tramite: t, email: g.actor.email, hoy: fechaEnHonduras(ahora), resolucion: r.data, ahora,
    })
    if (!e.ok) return e
    avisarResolucion(g, t, 'aprobada')
    revalidatePath(RUTA, 'layout')
    return { ok: true }
  }
  const error = await aprobarLibreEn(g.ctx.ambito, t.id, g.actor.email, r.data)
  if (error) return { ok: false, error }
  avisarResolucion(g, t, 'aprobada')
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

export async function rechazarTramite(id: string, motivo: unknown): Promise<Resultado> {
  const g = await exigirResolutor()
  if (!g.ok) return g
  if (!esUuid(id)) return NO_EXISTE
  const r = motivoRechazoSchema.safeParse(motivo ?? '')
  if (!r.success) return { ok: false, error: primerError(r.error) }
  // Rechazar también escribe: un update y, en un permiso especial, el borrado de los días sobrantes.
  const sinEmpresa = motivoSinEmpresaActiva(g.ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const t = await getTramite(g.ctx.ambito, id)
  if (!t) return NO_EXISTE
  const d = puedeResolver(t, 'rechazada', g.actor)
  if (!d.ok) return d
  const error = await rechazarTramiteEn(g.ctx.ambito, t.id, g.actor.email, r.data)
  if (error) return { ok: false, error }
  // Ya rechazado: un permiso que nunca se aprobó no conserva días (sobrantes de una aprobación que no
  // llegó). Best-effort: nunca hace fallar el rechazo.
  if (t.tipo === 'permiso_especial') await borrarDiasDePermiso(g.ctx.ambito, t)
  avisarResolucion(g, t, 'rechazada')
  revalidatePath(RUTA, 'layout')
  return { ok: true }
}

/**
 * El texto que se va a emitir, con el sueldo y el número enmascarados; no gasta número ni escribe.
 * Solo para quien podría aprobarla (`puedeResolver` con 'aprobada': ni la propia, ni la con sueldo
 * sin compensación).
 */
export async function vistaPreviaConstancia(id: string): Promise<VistaPrevia> {
  const g = await exigirResolutor()
  if (!g.ok) return g
  if (!esUuid(id)) return NO_EXISTE
  const t = await getTramite(g.ctx.ambito, id)
  if (!t) return NO_EXISTE
  if (!esConstancia(t.tipo)) return { ok: false, error: 'Ese trámite no es una constancia' }
  const d = puedeResolver(t, 'aprobada', g.actor)
  if (!d.ok) return d
  return getVistaPreviaConstancia(g.ctx.ambito, t, fechaEnHonduras())
}

/**
 * Una versión nueva de una plantilla de constancia, inactiva. Se valida al GUARDAR con la misma
 * resolución que la emisión: un marcador que su modelo no conoce (`{{sueldo}}` en la sin sueldo, un
 * error de tecleo, un `{{...}}` mal formado) la rechaza, y también una llave suelta, la falta de
 * `{{nombre}}` o un carácter que el PDF no escribe (`validarPlantilla`): así no se guarda una
 * plantilla que después no se podría emitir. Editar es esto mismo: una versión nueva, que se activa aparte.
 */
export async function crearPlantillaConstancia(entrada: unknown): Promise<{ ok: true; id: string } | Fallo> {
  const g = await exigirResolutor()
  if (!g.ok) return g
  const p = plantillaSchema.safeParse(entrada)
  if (!p.success) return { ok: false, error: primerError(p.error) }
  const invalida = await validarPlantilla(p.data)
  if (invalida) return { ok: false, error: invalida }
  const r = await crearPlantillaEn(p.data, g.ctx.email)
  if (!r.ok) return r
  revalidatePath(RUTA, 'layout')
  return { ok: true, id: r.id }
}

/** Activa una versión con la función SQL (apaga la anterior del mismo modelo en la misma transacción). */
export async function activarPlantillaConstancia(id: string): Promise<{ ok: true; yaEstabaActiva: boolean } | Fallo> {
  const g = await exigirResolutor()
  if (!g.ok) return g
  if (!esUuid(id)) return { ok: false, error: PLANTILLA_NO_EXISTE }
  const r = await activarPlantillaEn(id)
  if (!r.ok) return r
  if (!r.yaEstabaActiva) revalidatePath(RUTA, 'layout')
  return r
}
