import 'server-only'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaAEmpresa, type Ambito } from '@/lib/empresas/ambito'
import { mensajeSinFilas } from '@/lib/empresas/escritura'
import { aplicarAlcance, alcanzaA, cadenaDeMando, type Alcance } from '../alcance'
import type { EstadoSolicitud } from '../estados-solicitud'
import { getAristasMando, miColaboradorId } from '../guard'
import type { AristaMando } from '../types'
import { hayJefeVigente } from './guiadas-server'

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

export class FalloDeLectura extends Error {
  constructor() {
    super('lectura fallida')
    this.name = 'FalloDeLectura'
  }
}

export interface FilaGuiada {
  id: string
  /** La empresa donde ocurrió: las ausencias que genere la solicitud son de ésta. */
  empresa_id: string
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
  'id,empresa_id,employee_id,tipo,estado,flujo,desde,hasta,hora_desde,hora_hasta,solicitante_email,' +
  'sueldo_propuesto,sueldo_confirmado,jefe_aprobo_email'

/**
 * La solicitud, leída con el ámbito Y el alcance del actor: de qué empresas y de qué personas. `null`
 * si no existe o no le alcanza: los filtros van en la consulta y se vuelven a comprobar en memoria con
 * lo que llegó (doble cerrojo).
 */
export async function leerFilaGuiada(ambito: Ambito, alcance: Alcance, id: string): Promise<FilaGuiada | null> {
  let q = clienteConAmbito(ambito).tabla('rrhh_solicitudes', COLUMNAS).eq('id', id)
  q = aplicarAlcance(q, alcance, 'employee_id')
  const { data, error } = await q.maybeSingle()
  if (error) throw new FalloDeLectura()
  const fila = data as unknown as FilaGuiada | null
  if (!fila || fila.id !== id || !alcanzaA(alcance, fila.employee_id) || !alcanzaAEmpresa(ambito, fila.empresa_id)) {
    return null
  }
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
 * El solicitante se lee con el ámbito del actor; sus jefes NO (`hayJefeVigente`, la misma regla que el
 * formulario): un jefe de una empresa que el actor no ve sigue siendo jefe vigente.
 */
export async function leerMando(ambito: Ambito, solicitanteId: string, actorEmail: string): Promise<Mando | null> {
  const aristas = await getAristasMando()
  const actorId = await miColaboradorId(actorEmail)
  return leerMandoCon({ aristas, actorId }, ambito, solicitanteId)
}

/**
 * La misma regla que `leerMando`, con el organigrama y la ficha del actor ya leídos: quien necesita la
 * cadena de muchas personas (la bandeja, la campana) los lee UNA vez. Lanza igual que `leerMando`.
 */
export async function leerMandoCon(
  base: { aristas: readonly AristaMando[]; actorId: string | null },
  ambito: Ambito,
  solicitanteId: string,
): Promise<Mando | null> {
  const { aristas, actorId } = base

  // El solicitante SÍ con el ámbito del actor: si es de otra empresa, la solicitud es ajena.
  const { data, error } = await clienteConAmbito(ambito).tabla('employees', 'id,email').eq('id', solicitanteId)
  if (error) throw new FalloDeLectura()
  const solicitante = ((data ?? []) as { id: string; email: string | null }[]).find(f => f.id === solicitanteId)
  if (!solicitante) return null

  // Sus jefes, sin ámbito y con la regla compartida con el formulario; aquí falla cerrado.
  let jefeVigente: boolean
  try {
    jefeVigente = await hayJefeVigente(aristas, solicitanteId, solicitante.email ?? '')
  } catch {
    throw new FalloDeLectura()
  }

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
  ambito: Ambito
  /** La empresa de la SOLICITUD (`FilaGuiada.empresa_id`), no la activa: las ausencias son de donde ocurrió. */
  empresaId: string
  solicitudId: string
  employeeId: string
  tipo: string
  fechas: readonly string[]
  registradoPorEmail: string
}): Promise<boolean> {
  const error = await clienteConAmbito(a.ambito).upsertarEnEmpresa(
    'rrhh_ausencias',
    a.empresaId,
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
  return error === null
}

/**
 * Borra las ausencias de una solicitud (y solo las suyas, y solo las de la empresa activa: `borrarDonde`
 * rechaza el consolidado). Devuelve si se pudo.
 */
export async function borrarAusencias(ambito: Ambito, solicitudId: string): Promise<boolean> {
  const error = await clienteConAmbito(ambito).borrarDonde('rrhh_ausencias', { solicitud_id: solicitudId })
  return error === null
}

const SUJETO = 'La solicitud'

/**
 * Escribe la solicitud SOLO si sigue en el estado que se leyó. Dos resoluciones simultáneas leen el
 * mismo estado; la primera en escribir lo cambia y la segunda no encuentra la fila: 'perdio'.
 */
export async function escribirSiSigue(
  ambito: Ambito,
  id: string,
  esperado: EstadoSolicitud,
  cambios: Record<string, unknown>,
): Promise<'ok' | 'perdio' | 'error'> {
  // `escribir` cuenta las filas: cero no es éxito. Y como el estado y el flujo van en el WHERE, cero
  // filas es justo «alguien la resolvió antes» (o no es de este ámbito): 'perdio'. Cualquier otro
  // mensaje es un fallo de la base.
  const error = await clienteConAmbito(ambito).escribir('rrhh_solicitudes', id, cambios, SUJETO, {
    estado: esperado,
    flujo: '2',
  })
  if (error === null) return 'ok'
  return error === mensajeSinFilas(SUJETO) ? 'perdio' : 'error'
}

/**
 * La perdedora ya escribió sus ausencias (van antes del estado). Si la ganadora la dejó aprobada, son
 * las mismas filas y se quedan; si la rechazó o la canceló, se borran para no dejar días que nadie
 * aprobó. Nunca lanza: si no se puede, queda anotado sin datos.
 */
export async function revertirSiNoQuedoAprobada(ambito: Ambito, id: string): Promise<void> {
  try {
    const { data, error } = await clienteConAmbito(ambito).tabla('rrhh_solicitudes', 'estado').eq('id', id).maybeSingle()
    if (error) throw new FalloDeLectura()
    if ((data as { estado?: string } | null)?.estado === 'aprobada') return
    if (!(await borrarAusencias(ambito, id))) throw new FalloDeLectura()
  } catch {
    console.error('[permisos-guiados] una resolución perdió la carrera y sus ausencias no se pudieron revisar', id)
  }
}
