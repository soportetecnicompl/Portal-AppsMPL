/**
 * Dominio puro de las respuestas de una evaluación 360: validar lo que alguien contesta, medir el
 * avance y decidir si todavía se puede responder.
 *
 * Módulo PURO y apto para cliente: sin Supabase, sin `server-only`, sin `new Date()` (la fecha de
 * hoy llega como argumento). Nunca lanza ante entradas de tipo raro: las trata como inválidas.
 */

import { cicloAbierto, type TipoEvaluacion, type TipoRespuesta } from './dominio'

export interface PreguntaDelCuestionario {
  /** Id de la copia de la pregunta en el ciclo. */
  id: string
  seccion: string
  seccionOrden: number
  orden: number
  /** Ya resuelto según el tipo de evaluación (ver `textoDePregunta`). */
  texto: string
  tipo: TipoRespuesta
  niveles: string[]
  obligatoria: boolean
  permiteSinInfo: boolean
}

export interface RespuestaDada {
  preguntaId: string
  valor: number | null
  sinInfo: boolean
  comentario: string
}

export type ResultadoRespuesta =
  | { ok: true; respuesta: { valor: number | null; sinInfo: boolean; comentario: string } }
  | { ok: false; error: string }

export const COMENTARIO_MAX = 2000

export function valorMaximo(p: Pick<PreguntaDelCuestionario, 'tipo' | 'niveles'>): number {
  if (p.tipo === 'niveles') return p.niveles.length
  if (p.tipo === 'escala5') return 5
  return 0
}

export function validarRespuesta(
  p: PreguntaDelCuestionario,
  r: { valor?: unknown; sinInfo?: unknown; comentario?: unknown },
): ResultadoRespuesta {
  const entrada = r !== null && typeof r === 'object' ? r : {}
  const { valor, sinInfo, comentario } = entrada as {
    valor?: unknown
    sinInfo?: unknown
    comentario?: unknown
  }

  if (p.tipo === 'texto') {
    if (sinInfo === true) {
      return { ok: false, error: 'La opción «sin información» no aplica a preguntas de texto.' }
    }
    const texto = typeof comentario === 'string' ? comentario.trim() : ''
    if (texto.length > COMENTARIO_MAX) {
      return { ok: false, error: `La respuesta no puede pasar de ${COMENTARIO_MAX} caracteres.` }
    }
    return { ok: true, respuesta: { valor: null, sinInfo: false, comentario: texto } }
  }

  if (sinInfo === true) {
    if (!p.permiteSinInfo) {
      return { ok: false, error: 'Esta pregunta no admite «sin información».' }
    }
    if (valor !== null && valor !== undefined) {
      return { ok: false, error: 'No puedes elegir un nivel y a la vez «sin información».' }
    }
    return { ok: true, respuesta: { valor: null, sinInfo: true, comentario: '' } }
  }

  const max = valorMaximo(p)
  if (typeof valor !== 'number' || !Number.isInteger(valor) || valor < 1 || valor > max) {
    return { ok: false, error: `Elige una opción válida, de 1 a ${max}.` }
  }
  return { ok: true, respuesta: { valor, sinInfo: false, comentario: '' } }
}

export function estaRespondida(p: PreguntaDelCuestionario, r: RespuestaDada | undefined): boolean {
  if (!r) return false
  if (p.tipo === 'texto') return typeof r.comentario === 'string' && r.comentario.trim().length > 0
  return r.sinInfo === true || (r.valor !== null && r.valor !== undefined)
}

export function progreso(
  preguntas: readonly PreguntaDelCuestionario[],
  dadas: readonly RespuestaDada[],
): { respondidas: number; total: number; faltanObligatorias: number; porcentaje: number } {
  const porPregunta = new Map<string, RespuestaDada>()
  for (const d of dadas) porPregunta.set(d.preguntaId, d)

  let total = 0
  let respondidas = 0
  for (const p of preguntas) {
    if (!p.obligatoria) continue
    total += 1
    if (estaRespondida(p, porPregunta.get(p.id))) respondidas += 1
  }
  const porcentaje = total === 0 ? 100 : Math.round((respondidas / total) * 100)
  return { respondidas, total, faltanObligatorias: total - respondidas, porcentaje }
}

export function mensajeDeAnimo(p: { respondidas: number; total: number }): string {
  const faltan = p.total - p.respondidas
  if (faltan <= 0) return '¡Todo respondido! Ya puedes enviar tu evaluación'
  if (p.respondidas <= 0) return 'Empecemos: elige una opción en cada pregunta'
  const razon = p.respondidas / p.total
  if (razon <= 0.25) return '¡Buen comienzo! Cada respuesta cuenta'
  if (razon <= 0.5) return 'Vas por buen camino'
  if (faltan <= 2) return `¡Casi listo! Te faltan solo ${faltan}`
  return '¡Ya vas por la mitad!'
}

const HITOS = [25, 50, 75, 100] as const

/** El mayor hito (25/50/75/100) que se cruzó hacia arriba entre dos porcentajes enteros. */
export function hitoAlcanzado(antes: number, despues: number): 25 | 50 | 75 | 100 | null {
  let hito: 25 | 50 | 75 | 100 | null = null
  for (const h of HITOS) {
    if (antes < h && despues >= h) hito = h
  }
  return hito
}

export function puedeResponder(
  a: { estado: 'pendiente' | 'en_curso' | 'enviada' },
  c: { estado: 'borrador' | 'abierto' | 'cerrado'; cierre: string },
  hoy: string,
  firmada?: boolean,
): { ok: true } | { ok: false; motivo: 'ciclo_cerrado' | 'firmada' } {
  void a
  if (!cicloAbierto(c, hoy)) return { ok: false, motivo: 'ciclo_cerrado' }
  if (firmada === true) return { ok: false, motivo: 'firmada' }
  return { ok: true }
}

export function textoDePregunta(p: { texto: string; textoOtro: string }, tipo: TipoEvaluacion): string {
  if (tipo === 'auto') return p.texto
  return p.textoOtro.trim().length > 0 ? p.textoOtro : p.texto
}
