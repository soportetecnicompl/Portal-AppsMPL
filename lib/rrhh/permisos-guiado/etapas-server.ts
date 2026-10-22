import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { Ambito } from '@/lib/empresas/ambito'
import { aplicarAlcance, alcanzaA, cadenaDeMando, normalizarEmail, type Alcance } from '../alcance'
import type { EstadoSolicitud } from '../estados-solicitud'
import { getAristasMando, miColaboradorId } from '../guard'
import { jefesDe } from './guiadas-server'

/**
 * Lo que las acciones de resolver por etapas necesitan leer y escribir. Fuera del archivo
 * 'use server' porque allí todo export es un endpoint público.
 *
 * Ninguna función devuelve ni registra el mensaje de la base: una lectura que falla LANZA
 * `FalloDeLectura` (sin texto de la base) y la acción responde `NO_SE_PUDO` (falla cerrado).
 */

/** El mismo texto para una solicitud inexistente, de otra persona o de otra empresa. */
export const NO_EXISTE = 'La solicitud no existe o no está a tu alcance.'
export const NO_SE_PUDO = 'No se pudo completar la acción. Inténtalo de nuevo.'
/** La perdedora de dos resoluciones simultáneas. */
export const YA_CAMBIO = 'Alguien resolvió esta solicitud al mismo tiempo: recarga para ver cómo quedó.'
/** Una solicitud de `flujo = 1` se resuelve con las acciones de siempre, en una etapa. */
export const POR_UNA_ETAPA = 'Esta solicitud se resuelve en una sola etapa, con los botones de siempre.'

/** El `max_rows` de PostgREST: una lectura que llega a este número puede venir recortada. */
const TOPE_FILAS = 1000

export class FalloDeLectura extends Error {
  constructor() {
    super('lectura fallida')
    this.name = 'FalloDeLectura'
  }
}

export interface FilaGuiada {
  id: string
  employee_id: string
  tipo: string
  estado: EstadoSolicitud
  flujo: 1 | 2
  desde: string
  hasta: string
  hora_desde: string | null
  hora_hasta: string | null
  solicitante_email: string
  sueldo_propuesto: 'con_sueldo' | 'sin_sueldo' | null
  sueldo_confirmado: 'con_sueldo' | 'sin_sueldo' | null
  jefe_aprobo_email: string | null
}

const COLUMNAS =
  'id,employee_id,tipo,estado,flujo,desde,hasta,hora_desde,hora_hasta,solicitante_email,' +
  'sueldo_propuesto,sueldo_confirmado,jefe_aprobo_email'

/**
 * La solicitud, leída con el alcance del actor. `null` si no existe o no le alcanza: el filtro va en
 * la consulta y se vuelve a comprobar en memoria con lo que llegó (doble cerrojo).
 */
export async function leerFilaGuiada(alcance: Alcance, id: string): Promise<FilaGuiada | null> {
  let q = getSupabase().from('rrhh_solicitudes').select(COLUMNAS).eq('id', id)
  q = aplicarAlcance(q, alcance, 'employee_id')
  const { data, error } = await q.maybeSingle()
  if (error) throw new FalloDeLectura()
  const fila = data as unknown as FilaGuiada | null
  if (!fila || fila.id !== id || !alcanzaA(alcance, fila.employee_id)) return null
  return fila
}

export interface Mando {
  /** El solicitante tiene arriba un jefe activo en el padrón, con cuenta activa del portal, que no es él. */
  jefeVigente: boolean
  /** El actor está en la cadena de mando del solicitante (es uno de sus jefes, directo o no). */
  enCadenaDeMando: boolean
}

/**
 * La cadena de mando del solicitante vista por el actor (spec §10b.1).
 *
 * `null` si el solicitante no está en el ámbito del actor (otra empresa): para la acción es una
 * solicitud ajena. LANZA si algo no se puede comprobar: un organigrama recortado al `max_rows` o vacío
 * (la persona tendría que estar), o una lectura que falla. Sin ese cierre, un jefe que no llegó en la
 * lectura daría `jefeVigente = false` y admin_rrhh resolvería una etapa que no le toca.
 *
 * El padrón se lee con el ámbito del actor: un jefe de una empresa que el actor no ve no cuenta.
 */
export async function leerMando(ambito: Ambito, solicitanteId: string, actorEmail: string): Promise<Mando | null> {
  const aristas = await getAristasMando()
  if (aristas.length >= TOPE_FILAS || !aristas.some(a => a.id === solicitanteId)) throw new FalloDeLectura()
  const jefes = jefesDe(aristas, solicitanteId)

  const ids = [solicitanteId, ...jefes]
  const { data, error } = await clienteConAmbito(ambito).tabla('employees', 'id,email,status').in('id', ids)
  if (error) throw new FalloDeLectura()
  const filas = ((data ?? []) as { id: string; email: string | null; status: string }[])
    .filter(f => ids.includes(f.id))
  const solicitante = filas.find(f => f.id === solicitanteId)
  if (!solicitante) return null

  const propio = normalizarEmail(solicitante.email ?? '')
  const correos = filas
    .filter(f => f.id !== solicitanteId && jefes.includes(f.id) && f.status === 'active' && !!f.email)
    .map(f => normalizarEmail(f.email as string))
    .filter(c => c !== '' && c !== propio)

  let jefeVigente = false
  if (correos.length > 0) {
    const { data: usuarios, error: errorUsuarios } = await getSupabase()
      .from('portal_users')
      .select('email,active')
      .in('email', correos)
    if (errorUsuarios) throw new FalloDeLectura()
    const deJefes = new Set(correos)
    jefeVigente = ((usuarios ?? []) as { email: string | null; active: boolean }[])
      .some(u => u.active === true && deJefes.has(normalizarEmail(u.email ?? '')))
  }

  const actorId = await miColaboradorId(actorEmail)
  const enCadenaDeMando = !!actorId && actorId !== solicitanteId
    && cadenaDeMando(aristas, actorId).includes(solicitanteId)

  return { jefeVigente, enCadenaDeMando }
}

/**
 * Las ausencias de un permiso de día completo (vacaciones, home office): una fila por día hábil, sin
 * horas. `upsert` con `ignoreDuplicates` sobre el índice de 4 columnas: un reintento no falla ni
 * duplica. `periodo_id` nulo: el motor de saldo lo atribuye FIFO al leer, como en la vía de siempre.
 * Devuelve si se escribió.
 */
export async function materializarDias(a: {
  solicitudId: string
  employeeId: string
  tipo: string
  fechas: readonly string[]
  registradoPorEmail: string
}): Promise<boolean> {
  const { error } = await getSupabase()
    .from('rrhh_ausencias')
    .upsert(
      a.fechas.map(fecha => ({
        employee_id: a.employeeId,
        fecha,
        tipo: a.tipo,
        hora_desde: null,
        hora_hasta: null,
        origen: 'solicitud',
        solicitud_id: a.solicitudId,
        periodo_id: null,
        registrado_por_email: a.registradoPorEmail,
      })),
      { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true },
    )
  return !error
}

/** Borra las ausencias de una solicitud (y solo las suyas). Devuelve si se pudo. */
export async function borrarAusencias(solicitudId: string): Promise<boolean> {
  const { error } = await getSupabase().from('rrhh_ausencias').delete().eq('solicitud_id', solicitudId)
  return !error
}

/**
 * Escribe la solicitud SOLO si sigue en el estado que se leyó. Dos resoluciones simultáneas leen el
 * mismo estado; la primera en escribir lo cambia y la segunda no encuentra la fila: 'perdio'.
 */
export async function escribirSiSigue(
  id: string,
  esperado: EstadoSolicitud,
  cambios: Record<string, unknown>,
): Promise<'ok' | 'perdio' | 'error'> {
  const { data, error } = await getSupabase()
    .from('rrhh_solicitudes')
    .update(cambios)
    .eq('id', id)
    .eq('estado', esperado)
    .eq('flujo', 2)
    .select('id')
  if (error) return 'error'
  return (data ?? []).length > 0 ? 'ok' : 'perdio'
}

/**
 * La perdedora ya escribió sus ausencias (van antes del estado). Si la ganadora la dejó aprobada, son
 * las mismas filas y se quedan; si la rechazó o la canceló, se borran para no dejar días que nadie
 * aprobó. Nunca lanza: si no se puede, queda anotado sin datos.
 */
export async function revertirSiNoQuedoAprobada(id: string): Promise<void> {
  try {
    const { data, error } = await getSupabase().from('rrhh_solicitudes').select('estado').eq('id', id).maybeSingle()
    if (error) throw new FalloDeLectura()
    if ((data as { estado?: string } | null)?.estado === 'aprobada') return
    if (!(await borrarAusencias(id))) throw new FalloDeLectura()
  } catch {
    console.error('[permisos-guiados] una resolución perdió la carrera y sus ausencias no se pudieron revisar', id)
  }
}
