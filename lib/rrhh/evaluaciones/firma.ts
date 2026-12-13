/**
 * Reglas puras de la firma de la evaluación hacia abajo y de la comparación autoevaluación vs líder.
 *
 * Módulo PURO y apto para cliente: sin Supabase, sin `server-only`, sin `new Date()`. Nunca lanza
 * ante entradas de tipo raro: las trata como inválidas.
 */

import {
  COMENTARIO_MAX,
  type PreguntaDelCuestionario,
  type RespuestaDada,
} from './respuestas'
import type { TipoRespuesta } from './dominio'

type EstadoAsignacion = 'pendiente' | 'en_curso' | 'enviada'

/** Texto opcional: `undefined` → ''; recortado; máximo `COMENTARIO_MAX`. */
function textoOpcional(valor: unknown, nombre: string): { ok: true; texto: string } | { ok: false; error: string } {
  if (valor === undefined) return { ok: true, texto: '' }
  if (typeof valor !== 'string') return { ok: false, error: `El texto de ${nombre} no es válido.` }
  const texto = valor.trim()
  if (texto.length > COMENTARIO_MAX) {
    return { ok: false, error: `El ${nombre} no puede pasar de ${COMENTARIO_MAX} caracteres.` }
  }
  return { ok: true, texto }
}

export function validarNotas(
  entrada: unknown,
): { ok: true; notas: { comentario: string; plan: string } } | { ok: false; error: string } {
  if (entrada === undefined) return { ok: true, notas: { comentario: '', plan: '' } }
  if (entrada === null || typeof entrada !== 'object' || Array.isArray(entrada)) {
    return { ok: false, error: 'Las notas no son válidas.' }
  }
  const { comentario, plan } = entrada as { comentario?: unknown; plan?: unknown }
  const c = textoOpcional(comentario, 'comentario')
  if (!c.ok) return c
  const p = textoOpcional(plan, 'plan de acción')
  if (!p.ok) return p
  return { ok: true, notas: { comentario: c.texto, plan: p.texto } }
}

export function validarComentarioFirma(
  entrada: unknown,
): { ok: true; comentario: string } | { ok: false; error: string } {
  const r = textoOpcional(entrada, 'comentario')
  if (!r.ok) return r
  return { ok: true, comentario: r.texto }
}

export type MotivoNoFirmable =
  | 'no_es_el_evaluado'
  | 'no_aplica'
  | 'no_enviada'
  | 'ya_firmada'
  | 'no_es_la_ultima'
  | 'falta_autoevaluacion'
  | 'ciclo_no_abierto'

export const EXPLICACION_NO_FIRMABLE: Record<MotivoNoFirmable, string> = {
  no_es_el_evaluado: 'Solo la persona evaluada puede firmar esta evaluación.',
  no_aplica: 'Esta evaluación no se firma.',
  no_enviada: 'Tu líder aún no ha enviado esta evaluación.',
  ya_firmada: 'Ya firmaste esta evaluación.',
  no_es_la_ultima: 'Esta evaluación ya fue reemplazada por una más reciente; firma la última.',
  falta_autoevaluacion: 'Envía primero tu autoevaluación para poder firmar.',
  ciclo_no_abierto: 'El ciclo todavía no está abierto, así que aún no puedes firmar.',
}

export function puedeFirmarEvaluacion(a: {
  esElEvaluado: boolean
  tipo: 'auto' | 'lider' | 'equipo'
  estado: EstadoAsignacion
  firmadaEl: string | null
  esLaMasReciente: boolean
  autoevaluacionEnviada: boolean
  estadoCiclo: 'borrador' | 'abierto' | 'cerrado'
}): { ok: true } | { ok: false; motivo: MotivoNoFirmable } {
  if (!a.esElEvaluado) return { ok: false, motivo: 'no_es_el_evaluado' }
  if (a.tipo !== 'equipo') return { ok: false, motivo: 'no_aplica' }
  if (a.estado !== 'enviada') return { ok: false, motivo: 'no_enviada' }
  if (a.firmadaEl !== null) return { ok: false, motivo: 'ya_firmada' }
  if (!a.esLaMasReciente) return { ok: false, motivo: 'no_es_la_ultima' }
  if (!a.autoevaluacionEnviada) return { ok: false, motivo: 'falta_autoevaluacion' }
  if (a.estadoCiclo === 'borrador') return { ok: false, motivo: 'ciclo_no_abierto' }
  return { ok: true }
}

/** Id de la evaluación enviada con `enviadaEl` mayor; empate → id mayor; `null` si no hay ninguna. */
export function laMasReciente(
  evaluaciones: readonly { id: string; estado: string; enviadaEl: string | null }[],
): string | null {
  let mejor: { id: string; t: number } | null = null
  for (const e of evaluaciones) {
    if (e.estado !== 'enviada' || e.enviadaEl === null) continue
    const t = Date.parse(e.enviadaEl)
    if (Number.isNaN(t)) continue
    if (mejor === null || t > mejor.t || (t === mejor.t && e.id > mejor.id)) {
      mejor = { id: e.id, t }
    }
  }
  return mejor ? mejor.id : null
}

export function jefaturaVeAutoevaluacion(
  politica: { activa: boolean; visibleAntes: boolean },
  autoEstado: EstadoAsignacion | 'ausente',
): boolean {
  if (!politica.activa) return false
  if (autoEstado === 'ausente') return false
  return politica.visibleAntes || autoEstado === 'enviada'
}

export interface CeldaLado {
  valor: number | null
  sinInfo: boolean
  comentario: string
}

export interface FilaComparada {
  preguntaId: string
  seccion: string
  texto: string
  tipo: TipoRespuesta
  niveles: string[]
  auto: CeldaLado | null
  lider: CeldaLado | null
}

function celda(r: RespuestaDada | undefined): CeldaLado | null {
  if (!r) return null
  return { valor: r.valor, sinInfo: r.sinInfo, comentario: r.comentario }
}

export function compararLados(
  preguntas: readonly PreguntaDelCuestionario[],
  auto: readonly RespuestaDada[],
  lider: readonly RespuestaDada[],
): FilaComparada[] {
  const deAuto = new Map<string, RespuestaDada>()
  for (const r of auto) deAuto.set(r.preguntaId, r)
  const deLider = new Map<string, RespuestaDada>()
  for (const r of lider) deLider.set(r.preguntaId, r)
  return preguntas.map((p) => ({
    preguntaId: p.id,
    seccion: p.seccion,
    texto: p.texto,
    tipo: p.tipo,
    niveles: p.niveles,
    auto: celda(deAuto.get(p.id)),
    lider: celda(deLider.get(p.id)),
  }))
}

function promedio(valores: number[]): number | null {
  if (valores.length === 0) return null
  const suma = valores.reduce((s, v) => s + v, 0)
  return Math.round((suma / valores.length) * 10) / 10
}

export function promedioPorSeccion(
  filas: readonly FilaComparada[],
): { seccion: string; auto: number | null; lider: number | null }[] {
  const secciones = new Map<string, { auto: number[]; lider: number[] }>()
  for (const f of filas) {
    let acc = secciones.get(f.seccion)
    if (!acc) {
      acc = { auto: [], lider: [] }
      secciones.set(f.seccion, acc)
    }
    if (f.tipo === 'texto') continue
    if (f.auto && !f.auto.sinInfo && typeof f.auto.valor === 'number') acc.auto.push(f.auto.valor)
    if (f.lider && !f.lider.sinInfo && typeof f.lider.valor === 'number') acc.lider.push(f.lider.valor)
  }
  return [...secciones].map(([seccion, v]) => ({
    seccion,
    auto: promedio(v.auto),
    lider: promedio(v.lider),
  }))
}
