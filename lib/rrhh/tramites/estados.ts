import { puedeResolverTramites, type RrhhRole } from '../permissions'
import type { EstadoTramite, TipoTramite } from './tipos'

/**
 * La máquina de estados de un trámite y quién puede qué (spec §5 y §7).
 *
 * Módulo PURO, modelado sobre `estados-solicitud.ts` pero sin borrador: `pendiente` va a los tres
 * finales y ninguno vuelve. La regla que ningún permiso salta —nadie resuelve el propio— va antes del
 * rol, para que el mensaje diga el motivo real.
 */

const TRANSICIONES: Record<EstadoTramite, readonly EstadoTramite[]> = {
  pendiente: ['aprobada', 'rechazada', 'cancelada'],
  aprobada: [],
  rechazada: [],
  cancelada: [],
}

const PARTICIPIO: Record<EstadoTramite, string> = {
  pendiente: 'pendiente', aprobada: 'aprobado', rechazada: 'rechazado', cancelada: 'cancelado',
}

export const MENSAJE_PROPIO = 'No puedes resolver tu propio trámite: tiene que hacerlo otra persona de RRHH.'
export const MENSAJE_SOLO_RRHH = 'Solo RRHH resuelve trámites.'
export const MENSAJE_SUELDO = 'Esta constancia lleva el sueldo: la aprueba alguien de RRHH con acceso a compensación.'

/**
 * Lo que este portal ya sabe aprobar. UNA sola fuente: la usan la acción, la bandeja del servidor y
 * la pantalla (por eso vive en este módulo puro). Las constancias se aprueban emitiéndolas
 * (constancia-server.ts) y el permiso especial creando sus días en el calendario (permiso-server.ts).
 * Hoy son los cuatro tipos; `TODAVIA_NO` queda como el motivo para un tipo nuevo que se sume a
 * `TIPOS_TRAMITE` antes de que el portal sepa aprobarlo.
 */
export const TIPOS_APROBABLES: ReadonlySet<TipoTramite> = new Set<TipoTramite>([
  'libre', 'constancia_sin_sueldo', 'constancia_con_sueldo', 'permiso_especial',
])
export const TODAVIA_NO = 'Este tipo de trámite todavía no se aprueba desde el portal: puedes rechazarlo o dejarlo pendiente.'

export function transicionValida(de: EstadoTramite, a: EstadoTramite): boolean {
  return TRANSICIONES[de].includes(a)
}

export function esFinal(estado: EstadoTramite): boolean {
  return TRANSICIONES[estado].length === 0
}

export type Decision = { ok: true } | { ok: false; error: string }

export interface ActorTramite {
  email: string
  /** La persona de la sesión (`miColaboradorId`); null si quien actúa no está en el padrón. */
  employeeId: string | null
  role: RrhhRole
  canSeeCompensation: boolean
}

export interface TramiteParaDecidir {
  estado: EstadoTramite
  tipo: TipoTramite
  employee_id: string
  solicitante_email: string
}

const norm = (email: string) => email.trim().toLowerCase()

/** ¿Es de quien actúa? Por la persona de la sesión o por el correo con que se pidió. */
export function esPropio(
  t: Pick<TramiteParaDecidir, 'employee_id' | 'solicitante_email'>,
  actor: Pick<ActorTramite, 'email' | 'employeeId'>,
): boolean {
  return (actor.employeeId !== null && actor.employeeId === t.employee_id)
    || norm(actor.email) === norm(t.solicitante_email)
}

function noTransita(t: TramiteParaDecidir): Decision {
  return { ok: false, error: `Este trámite ya está ${PARTICIPIO[t.estado]}: no cambia de estado.` }
}

export function puedeResolver(t: TramiteParaDecidir, siguiente: 'aprobada' | 'rechazada', actor: ActorTramite): Decision {
  if (!transicionValida(t.estado, siguiente)) return noTransita(t)
  if (esPropio(t, actor)) return { ok: false, error: MENSAJE_PROPIO }
  if (!puedeResolverTramites(actor.role)) return { ok: false, error: MENSAJE_SOLO_RRHH }
  // Rechazar no revela el sueldo; aprobar lo imprime.
  if (siguiente === 'aprobada' && t.tipo === 'constancia_con_sueldo' && !actor.canSeeCompensation) {
    return { ok: false, error: MENSAJE_SUELDO }
  }
  return { ok: true }
}

/** Solo quien lo pidió (la persona de la sesión, no el correo), y solo mientras está pendiente. */
export function puedeCancelar(t: TramiteParaDecidir, actor: ActorTramite): Decision {
  if (actor.employeeId === null || actor.employeeId !== t.employee_id) {
    return { ok: false, error: 'Solo quien pidió el trámite puede cancelarlo.' }
  }
  if (!transicionValida(t.estado, 'cancelada')) return noTransita(t)
  return { ok: true }
}

/** Lo ve la persona dueña y RRHH (el ámbito ya lo filtró la lectura). La jefatura, no. */
export function puedeVerTramite(t: { employee_id: string }, actor: Pick<ActorTramite, 'employeeId' | 'role'>): boolean {
  return (actor.employeeId !== null && actor.employeeId === t.employee_id) || puedeResolverTramites(actor.role)
}
