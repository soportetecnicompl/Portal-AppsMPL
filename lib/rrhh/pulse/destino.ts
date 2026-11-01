import type { EstadoRonda, SedePulse } from './tipos'

/**
 * Quién puede responder qué ronda, y cuándo una ronda ya no recibe respuestas (spec §5).
 *
 * Módulo PURO, con `hoy` por parámetro (en el servidor es `fechaEnHonduras()`). La función SQL
 * `rrhh_pulse_responder` repite estas mismas reglas: si el código se equivocara, la base no deja
 * escribir.
 */

export interface PersonaParaDestino {
  empresa_id: string | null
  departamento_id: string | null
  sede: string
  status: string
}

export interface DestinoRonda {
  empresa_id: string
  /** Nulo = todos los departamentos. */
  departamento_id: string | null
  /** Nula = todas las sedes. */
  sede: SedePulse | null
}

export interface RondaConFechas {
  estado: EstadoRonda
  abre: string | null
  cierra: string | null
  /** Cuándo se mezclaron sus respuestas; una ronda ya mezclada no recibe más (rrhh_pulse_responder). */
  mezclada_el?: string | null
}

export function estaEnDestino(p: PersonaParaDestino, d: DestinoRonda): boolean {
  if (p.status !== 'active') return false
  if (p.empresa_id !== d.empresa_id) return false
  if (d.departamento_id !== null && p.departamento_id !== d.departamento_id) return false
  if (d.sede !== null && p.sede !== d.sede) return false
  return true
}

/** Abierta, sin mezclar y con hoy entre sus fechas, las dos incluidas. */
export function rondaAbiertaHoy(r: RondaConFechas, hoy: string): boolean {
  return (
    r.estado === 'abierta' &&
    (r.mezclada_el ?? null) === null &&
    r.abre !== null && r.cierra !== null &&
    hoy >= r.abre && hoy <= r.cierra
  )
}

/**
 * Ya no recibe respuestas: se cerró, o pasó su fecha de cierre. Recién ahí se muestran cifras: con
 * la ronda abierta, comparar los resultados de un día con los del siguiente diría qué respondió
 * quien llegó último. Un borrador nunca terminó (igual que rrhh_pulse_mezclar).
 */
export function rondaTerminada(r: RondaConFechas, hoy: string): boolean {
  return r.estado === 'cerrada' || (r.estado === 'abierta' && r.cierra !== null && hoy > r.cierra)
}

export type DecisionRespuesta =
  | { ok: true }
  | { ok: false; motivo: 'no_abierta' | 'fuera_de_destino' | 'ya_respondio'; mensaje: string }

export function puedeResponder(e: {
  ronda: RondaConFechas & DestinoRonda
  persona: PersonaParaDestino
  yaRespondio: boolean
  hoy: string
}): DecisionRespuesta {
  if (!rondaAbiertaHoy(e.ronda, e.hoy)) {
    return { ok: false, motivo: 'no_abierta', mensaje: 'Esta encuesta no está abierta' }
  }
  if (!estaEnDestino(e.persona, e.ronda)) {
    return { ok: false, motivo: 'fuera_de_destino', mensaje: 'Esta encuesta no es para tu grupo' }
  }
  if (e.yaRespondio) {
    return { ok: false, motivo: 'ya_respondio', mensaje: 'Ya respondiste esta encuesta' }
  }
  return { ok: true }
}
