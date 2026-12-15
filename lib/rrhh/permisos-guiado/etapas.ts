/**
 * Quién aprueba qué en los permisos guiados (spec 2026-10-22, §2, §6 y §10b).
 *
 * Módulo PURO: las reglas son tablas y las funciones no tienen IO. Las acciones (Tasks 4 y 5)
 * leen la solicitud con el alcance del actor y después preguntan acá. Lo que no se sabe sin IO
 * —si hay jefe vigente, si el actor está en la cadena de mando— lo calcula el llamador y entra
 * como argumento; la regla la decide este módulo. Lo único que queda del todo al llamador (que una
 * salida no se cancele después de su día) está anotado en su función.
 *
 * Dos flujos conviven en `rrhh_solicitudes.flujo`: `1` es la etapa única de siempre (se delega en
 * `puedeAccionar` sin tocarlo) y `2` son los permisos guiados, con etapa de jefe y, según el tipo,
 * etapa de RRHH.
 */

import {
  puedeAccionar, type EstadoSolicitud, type TipoAusencia,
} from '../estados-solicitud'
import type { RrhhRole } from '../permissions'

/** Los cuatro casos de la pantalla guiada, en su orden. */
export const TIPOS_GUIADOS = [
  'vacaciones', 'home_office', 'diligencia_personal', 'salida_trabajo',
] as const satisfies readonly TipoAusencia[]

export type TipoGuiado = (typeof TIPOS_GUIADOS)[number]

export function esTipoGuiado(tipo: string): tipo is TipoGuiado {
  return (TIPOS_GUIADOS as readonly string[]).includes(tipo)
}

export type Aprueba = 'jefe_y_rrhh' | 'solo_jefe' | 'ninguno'

export interface ReglasTipo {
  aprueba: Aprueba
  /** Un solo día con hora de inicio y fin. */
  porHoras: boolean
  /** Lleva con/sin sueldo: lo propone el jefe y lo confirma admin_rrhh, nunca el colaborador. */
  usaSueldo: boolean
  consumeSaldo: boolean
  exigeAnticipacion: boolean
}

/**
 * La tabla del spec §2 y §10b.8. Vacaciones va siempre con sueldo y por eso no "usa" sueldo: no
 * hay nada que proponer ni confirmar.
 */
const REGLAS: Record<TipoGuiado, ReglasTipo> = {
  vacaciones:          { aprueba: 'jefe_y_rrhh', porHoras: false, usaSueldo: false, consumeSaldo: true,  exigeAnticipacion: true  },
  home_office:         { aprueba: 'jefe_y_rrhh', porHoras: false, usaSueldo: true,  consumeSaldo: false, exigeAnticipacion: false },
  diligencia_personal: { aprueba: 'solo_jefe',   porHoras: true,  usaSueldo: true,  consumeSaldo: false, exigeAnticipacion: false },
  salida_trabajo:      { aprueba: 'ninguno',     porHoras: true,  usaSueldo: false, consumeSaldo: false, exigeAnticipacion: false },
}

export function reglasDe(tipo: TipoGuiado): ReglasTipo {
  return { ...REGLAS[tipo] }
}

/**
 * ¿Se puede capturar este tipo por la vía de una etapa (`crearSolicitud`, flujo 1)? La usan la acción
 * y el formulario de la bandeja.
 *  - Vacaciones y Home Office (llevan etapa de RRHH): solo RRHH (`canEdit`) y para OTRA persona. Para
 *    uno mismo, aun con `canEdit`, van por "Nueva solicitud": si no, otro admin la aprobaría en una
 *    sola etapa, sin jefe.
 *  - Los permisos de siempre: solo RRHH (`canEdit`). La jefatura y el colaborador piden el suyo por
 *    "Nueva solicitud"; subir el de OTRA persona es de RRHH.
 * `propia`: la persona de la solicitud es la ficha de quien tiene la sesión.
 */
export function capturaPorUnaEtapa(a: {
  tipo: string
  canEdit: boolean
  canApprove: boolean
  propia: boolean
}): boolean {
  if (esTipoGuiado(a.tipo) && REGLAS[a.tipo].aprueba === 'jefe_y_rrhh') return a.canEdit && !a.propia
  // Cargar el permiso de OTRA persona es de RRHH. Antes la jefatura también podía hacerlo por su
  // equipo; ahora cada quien registra el suyo (por «Nueva solicitud») y solo RRHH sube los ajenos.
  return a.canEdit
}

const ESTADO_INICIAL: Record<Aprueba, 'pendiente' | 'registrada'> = {
  jefe_y_rrhh: 'pendiente',
  solo_jefe: 'pendiente',
  ninguno: 'registrada',
}

export function estadoInicial(tipo: TipoGuiado): 'pendiente' | 'registrada' {
  return ESTADO_INICIAL[REGLAS[tipo].aprueba]
}

const TRAS_JEFE: Record<Aprueba, 'pendiente_rrhh' | 'aprobada' | null> = {
  jefe_y_rrhh: 'pendiente_rrhh',
  solo_jefe: 'aprobada',
  ninguno: null,
}

/**
 * A dónde pasa la solicitud cuando el jefe la aprueba. Lanza con `salida_trabajo`, que no tiene
 * etapa de jefe: llamarla así es un error de programación, no una respuesta para el usuario
 * (`puedeResolverEtapa` ya la rechaza antes).
 */
export function siguienteTrasJefe(tipo: TipoGuiado): 'pendiente_rrhh' | 'aprobada' {
  const siguiente = TRAS_JEFE[REGLAS[tipo].aprueba]
  if (siguiente === null) throw new Error(`El tipo ${tipo} no tiene etapa de jefe.`)
  return siguiente
}

/** Los estados por los que puede pasar cada tipo. Un estado fuera de su tipo no se acciona. */
const ESTADOS_POSIBLES: Record<Aprueba, readonly EstadoSolicitud[]> = {
  jefe_y_rrhh: ['pendiente', 'pendiente_rrhh', 'aprobada', 'rechazada', 'cancelada'],
  solo_jefe: ['pendiente', 'aprobada', 'rechazada', 'cancelada'],
  ninguno: ['registrada', 'cancelada'],
}

function estadoPosible(tipo: TipoGuiado, estado: EstadoSolicitud): boolean {
  return ESTADOS_POSIBLES[REGLAS[tipo].aprueba].includes(estado)
}

type Etapa = 'jefe' | 'rrhh'

/** Qué etapa espera una solicitud en cada estado. Los demás estados no esperan resolución. */
const ETAPA_DE_ESTADO: Partial<Record<EstadoSolicitud, Etapa>> = {
  pendiente: 'jefe',
  pendiente_rrhh: 'rrhh',
}

/**
 * Qué roles resuelven cada etapa (además de `canApprove`, que se exige siempre). Es por ROL a
 * propósito: un `canApprove` otorgado en la base a un analista o a un colaborador no lo convierte
 * en jefe ni en RRHH en el flujo 2. Sin jefe vigente, la etapa de jefe queda solo para admin_rrhh.
 */
const ROLES_DE_ETAPA: Record<'jefe' | 'jefe_sin_jefe_vigente' | 'rrhh', readonly RrhhRole[]> = {
  jefe: ['jefatura', 'admin_rrhh'],
  jefe_sin_jefe_vigente: ['admin_rrhh'],
  rrhh: ['admin_rrhh'],
}

const norm = (email: string) => email.trim().toLowerCase()

type DecisionEtapa = { ok: true; etapa: Etapa } | { ok: false; error: string }

const ERROR_NO_ESPERA = 'Esta solicitud no está esperando una aprobación.'

/**
 * ¿Puede este actor aprobar o rechazar la etapa en la que está la solicitud?
 *
 * Flujo 1: la etapa única de siempre (`puedeAccionar`), reportada como etapa `jefe`.
 *
 * Flujo 2:
 *  - `pendiente` → etapa `jefe`. Con jefe vigente: jefatura o admin_rrhh con `canApprove` Y en la
 *    cadena de mando del solicitante (`enCadenaDeMando`); un admin_rrhh fuera de la cadena no la
 *    resuelve. Sin jefe vigente (`jefeVigente = false`: sin jefe, jefe inactivo o sin cuenta) solo
 *    admin_rrhh, esté o no en la cadena.
 *  - `pendiente_rrhh` → etapa `rrhh`: solo admin_rrhh con `canApprove` y distinto de quien resolvió
 *    la etapa de jefe (`jefeAproboEmail`): nadie aprueba las dos etapas de la misma solicitud.
 *  - Nadie resuelve la propia, en ninguna etapa (la de un admin_rrhh la resuelve otro).
 *
 * El llamador (Task 5) calcula `jefeVigente` y `enCadenaDeMando` con `cadenaDeMando` /
 * `getAristasMando`, y pasa `jefe_aprobo_email` de la fila.
 */
export function puedeResolverEtapa(args: {
  tipo: string
  flujo: 1 | 2
  estado: EstadoSolicitud
  actor: { email: string; role: RrhhRole; canApprove: boolean }
  solicitanteEmail: string
  jefeVigente: boolean
  /** El actor está en la cadena de mando del solicitante. */
  enCadenaDeMando: boolean
  /** Quien resolvió la etapa de jefe (`rrhh_solicitudes.jefe_aprobo_email`). */
  jefeAproboEmail?: string | null
}): DecisionEtapa {
  const { tipo, flujo, estado, actor, solicitanteEmail, jefeVigente, enCadenaDeMando, jefeAproboEmail } = args

  if (flujo === 1) {
    // Un flujo 1 solo espera resolución en `pendiente`; `pendiente_rrhh` no es suyo.
    if (estado !== 'pendiente') return { ok: false, error: ERROR_NO_ESPERA }
    const r = puedeAccionar(
      { estado, solicitante_email: solicitanteEmail },
      'aprobada',
      { email: actor.email, canApprove: actor.canApprove, canEdit: false },
    )
    return r.ok ? { ok: true, etapa: 'jefe' } : r
  }

  if (!esTipoGuiado(tipo)) {
    return { ok: false, error: 'Este tipo de solicitud no se aprueba por etapas.' }
  }
  const etapa = ETAPA_DE_ESTADO[estado]
  if (!etapa || !estadoPosible(tipo, estado)) return { ok: false, error: ERROR_NO_ESPERA }

  // Antes que cualquier permiso, como en `puedeAccionar`: el motivo real es este.
  if (norm(solicitanteEmail) === norm(actor.email)) {
    return {
      ok: false,
      error: 'No puedes resolver tu propia solicitud. Tiene que aprobarla o rechazarla otra ' +
        'persona, incluso si tienes permiso para aprobar.',
    }
  }

  if (etapa === 'rrhh') {
    if (!ROLES_DE_ETAPA.rrhh.includes(actor.role) || !actor.canApprove) {
      return { ok: false, error: 'Esta etapa la resuelve la administración de RRHH.' }
    }
    if (jefeAproboEmail && norm(jefeAproboEmail) === norm(actor.email)) {
      return {
        ok: false,
        error: 'Ya aprobaste esta solicitud como jefe: la etapa de RRHH la resuelve otra persona.',
      }
    }
    return { ok: true, etapa }
  }

  if (!jefeVigente) {
    return ROLES_DE_ETAPA.jefe_sin_jefe_vigente.includes(actor.role) && actor.canApprove
      ? { ok: true, etapa }
      : { ok: false, error: 'Esta persona no tiene un jefe vigente: la resuelve la administración de RRHH.' }
  }

  if (!ROLES_DE_ETAPA.jefe.includes(actor.role) || !actor.canApprove) {
    return { ok: false, error: 'No tienes permiso para aprobar ni rechazar solicitudes.' }
  }
  return enCadenaDeMando
    ? { ok: true, etapa }
    : { ok: false, error: 'Esta solicitud la aprueba un jefe de la cadena de mando de la persona.' }
}

/**
 * ¿Puede este actor cancelar la solicitud guiada? (spec §2 y §10b.3)
 *
 *  - `pendiente` y `pendiente_rrhh`: solo el solicitante. El jefe no retira su aprobación (si se
 *    equivocó, RRHH rechaza en la segunda etapa) y RRHH, para lo pendiente, rechaza.
 *  - `aprobada`: admin_rrhh con `canApprove`; en una diligencia, también el jefe que la aprobó, con `canApprove`
 *    (`jefeAproboEmail`, la columna `jefe_aprobo_email`). Sin ese correo, el jefe no cancela.
 *  - `registrada` (salida por trabajo): solo quien la registró. QUEDA AL LLAMADOR que su día
 *    sea hoy o después, en Honduras: este módulo no tiene la fecha.
 *  - Flujo 1 no se cancela por esta vía: sigue con `puedeAccionar` y sus acciones de siempre.
 */
export function puedeCancelar(args: {
  estado: EstadoSolicitud
  tipo: string
  flujo: 1 | 2
  actor: { email: string; role: RrhhRole; canApprove: boolean }
  solicitanteEmail: string
  jefeAproboEmail?: string | null
}): boolean {
  const { estado, tipo, flujo, actor, solicitanteEmail, jefeAproboEmail } = args
  if (flujo !== 2 || !esTipoGuiado(tipo) || !estadoPosible(tipo, estado)) return false

  const esSolicitante = norm(solicitanteEmail) === norm(actor.email)

  switch (estado) {
    case 'pendiente':
    case 'pendiente_rrhh':
    case 'registrada':
      return esSolicitante
    case 'aprobada': {
      // Revertir lo aprobado es de quien aprueba: sin canApprove (apagado en la base), nadie.
      if (!actor.canApprove) return false
      if (actor.role === 'admin_rrhh') return true
      const esJefeResolutor = !!jefeAproboEmail && norm(jefeAproboEmail) === norm(actor.email)
      return tipo === 'diligencia_personal' && esJefeResolutor
    }
    default:
      return false
  }
}

type ReglaSueldo = { roles: readonly RrhhRole[]; estados: Record<TipoGuiado, readonly EstadoSolicitud[]> }

/**
 * Tabla exhaustiva por fase y tipo. Vacaciones (siempre con sueldo) y salida por trabajo no llevan
 * sueldo: su lista vacía lo dice explícitamente.
 */
const SUELDO: Record<'proponer' | 'confirmar', ReglaSueldo> = {
  proponer: {
    roles: ['jefatura'],
    estados: { vacaciones: [], home_office: ['pendiente'], diligencia_personal: ['pendiente'], salida_trabajo: [] },
  },
  confirmar: {
    roles: ['admin_rrhh'],
    estados: { vacaciones: [], home_office: ['pendiente_rrhh'], diligencia_personal: ['aprobada'], salida_trabajo: [] },
  },
}

/**
 * Quién fija con/sin sueldo, en qué tipo y en qué estado (spec §2, §6 y §10b.4). El colaborador
 * nunca.
 *
 *  - `proponer`: la jefatura, al aprobar la etapa de jefe (`pendiente`) de home office o
 *    diligencia. admin_rrhh no propone: confirma, aunque haya resuelto la primera etapa por falta
 *    de jefe vigente.
 *  - `confirmar`: admin_rrhh, en la etapa de RRHH de home office (`pendiente_rrhh`) o sobre una
 *    diligencia ya aprobada, sin cambiar su estado.
 *  - Un tipo que no es guiado: nunca.
 */
export function sueldoEditable(args: {
  tipo: string
  estado: EstadoSolicitud
  role: RrhhRole
  fase: 'proponer' | 'confirmar'
}): boolean {
  if (!esTipoGuiado(args.tipo)) return false
  const regla = SUELDO[args.fase]
  return regla.roles.includes(args.role) && regla.estados[args.tipo].includes(args.estado)
}

/**
 * ¿Puede este actor confirmar (o cambiar) el sueldo de una diligencia ya aprobada? Una sola regla
 * para la acción (`confirmarSueldo`) y para la bandeja de pendientes, que no debe prometer lo que la
 * acción después niega: admin_rrhh con `canApprove`, nunca sobre su propia solicitud ni sobre la que
 * aprobó como jefe (control de dos personas sobre el dinero).
 */
export function puedeConfirmarSueldo(args: {
  tipo: string
  estado: EstadoSolicitud
  actor: { email: string; role: RrhhRole; canApprove: boolean }
  solicitanteEmail: string
  jefeAproboEmail?: string | null
}): { ok: true } | { ok: false; error: string } {
  const { tipo, estado, actor, solicitanteEmail, jefeAproboEmail } = args
  if (tipo !== 'diligencia_personal' || estado !== 'aprobada') {
    return { ok: false, error: 'Solo se confirma el sueldo de una diligencia aprobada.' }
  }
  if (!actor.canApprove || !sueldoEditable({ tipo, estado, role: actor.role, fase: 'confirmar' })) {
    return { ok: false, error: 'El sueldo lo confirma la administración de RRHH.' }
  }
  if (norm(solicitanteEmail) === norm(actor.email)) {
    return { ok: false, error: 'No puedes confirmar el sueldo de tu propia solicitud.' }
  }
  if (jefeAproboEmail && norm(jefeAproboEmail) === norm(actor.email)) {
    return { ok: false, error: 'Aprobaste esta diligencia como jefe: el sueldo lo confirma otra persona de RRHH.' }
  }
  return { ok: true }
}
