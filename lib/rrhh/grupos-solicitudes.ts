import type { EstadoSolicitud } from './estados-solicitud'
import { diasEsperando } from './por-resolver-equipo'

/**
 * Las solicitudes de la bandeja, en los tres grupos que ve quien las administra:
 *
 * - **Para RRHH**: esperan una decisión de RRHH (segunda etapa, el sueldo por confirmar y las de una
 *   sola etapa cuando quien mira es RRHH).
 * - **Con jefatura**: esperan a la jefatura (primera etapa). Aquí es donde una puede quedar atrasada.
 * - **Listas**: ya no esperan a nadie (aprobadas, registradas, rechazadas).
 *
 * Módulo PURO. Solo clasifica para mostrar; no decide quién puede aprobar (eso es de
 * `accionesDeSolicitudes` y de `puedeAccionar`).
 */
export type GrupoSolicitud = 'rrhh' | 'jefatura' | 'listas'

export const GRUPOS_SOLICITUD: { id: GrupoSolicitud; titulo: string }[] = [
  { id: 'rrhh', titulo: 'Para RRHH' },
  { id: 'jefatura', titulo: 'Con jefatura' },
  { id: 'listas', titulo: 'Listas' },
]

/** Una solicitud con la jefatura más de este número de días se marca «Atrasada». */
export const UMBRAL_ATRASO_DIAS = 3

export interface FilaGrupo {
  estado: EstadoSolicitud
  flujo?: number
  created_at: string
}

/**
 * El grupo de una solicitud, o `null` si no va en ninguno (una cancelada solo aparece en «Todas»).
 *
 * - `pendiente` de dos etapas → Con jefatura; salvo que RRHH pueda aprobar la etapa del jefe (no hay
 *   jefe vigente), que entonces es suya.
 * - `pendiente` de una sola etapa no tiene paso por la jefatura: espera a quien la resuelva, y para
 *   RRHH eso es «Para RRHH»; para una jefatura es la suya, «Con jefatura».
 * - `esperaResolucion` es lo que ya calculó `esPorResolver` (p. ej. el sueldo de una aprobada sin
 *   confirmar): sube a «Para RRHH» aunque el estado sea final.
 */
export function grupoDe(
  s: FilaGrupo,
  e: { esRrhh: boolean; esperaResolucion?: boolean; aprobaComoJefe?: boolean },
): GrupoSolicitud | null {
  if (s.estado === 'cancelada' || s.estado === 'borrador') return null
  if (s.estado === 'pendiente_rrhh') return 'rrhh'
  if (s.estado === 'pendiente') {
    // RRHH solo puede aprobar la etapa del jefe cuando no hay jefe vigente: entonces no espera a nadie
    // más, es suya.
    if (s.flujo === 2) return e.esRrhh && e.aprobaComoJefe ? 'rrhh' : 'jefatura'
    return e.esRrhh ? 'rrhh' : 'jefatura'
  }
  return e.esperaResolucion ? 'rrhh' : 'listas'
}

/** `true` si está con la jefatura (dos etapas) hace MÁS de `UMBRAL_ATRASO_DIAS` días. */
export function estaAtrasada(s: FilaGrupo, hoy: string): boolean {
  return s.estado === 'pendiente' && s.flujo === 2 && diasEsperando(s.created_at, hoy) > UMBRAL_ATRASO_DIAS
}

/** Quién tiene la solicitud atrasada, para el recordatorio. */
export interface JefeDeSolicitud { nombre: string; email: string }

export function jefeDe(
  employeeId: string,
  personas: readonly { id: string; first_name: string; last_name: string; email: string; jefe_id: string | null }[],
): JefeDeSolicitud | null {
  const persona = personas.find(p => p.id === employeeId)
  const jefe = persona?.jefe_id ? personas.find(p => p.id === persona.jefe_id) : undefined
  if (!jefe || !jefe.email.trim()) return null
  return { nombre: `${jefe.first_name} ${jefe.last_name}`.trim(), email: jefe.email.trim() }
}

/**
 * El enlace `mailto:` del recordatorio. Lo manda RRHH desde su propio correo, así que no depende del
 * correo del portal. Dice quién, qué y las fechas; NUNCA el motivo, que es de quien lo pidió.
 */
export function recordatorioMailto(e: {
  jefe: JefeDeSolicitud
  colaborador: string
  tipo: string
  rango: string
  dias: number
}): string {
  const asunto = `Solicitud de ${e.colaborador} pendiente de tu respuesta`
  const cuerpo =
    `Hola ${e.jefe.nombre.split(' ')[0]},\n\n` +
    `La solicitud de ${e.colaborador} (${e.tipo}, ${e.rango}) lleva ${e.dias} días esperando tu respuesta. ` +
    'Puedes aprobarla o rechazarla desde el Inicio de Recursos Humanos en el portal.\n\nGracias.'
  return `mailto:${e.jefe.email}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`
}
