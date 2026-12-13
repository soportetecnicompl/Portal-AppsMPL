/**
 * Dominio puro de las evaluaciones 360: validar una pregunta del banco, generar quién evalúa a
 * quién en un ciclo y saber si un ciclo está abierto.
 *
 * Módulo PURO: sin Supabase, sin `server-only` y sin `new Date()` (la fecha de hoy llega como
 * argumento), para poder usarlo igual en server actions y en componentes cliente.
 */

export type TipoEvaluacion = 'auto' | 'lider' | 'equipo'
export type TipoRespuesta = 'niveles' | 'escala5' | 'texto'

export interface EntradaPregunta {
  seccionId: string
  texto: string
  /** Redacción alternativa de la pregunta para el otro sentido (p. ej. cuando evalúa el líder). */
  textoOtro: string
  tipo: TipoRespuesta
  niveles: string[]
  obligatoria: boolean
  permiteSinInfo: boolean
  aplicaAuto: boolean
  aplicaLider: boolean
  aplicaEquipo: boolean
}

export type ResultadoPregunta = { ok: true; valor: EntradaPregunta } | { ok: false; error: string }

const TEXTO_MAX = 600
const NIVEL_MAX = 60
const NIVELES_MIN = 2
const NIVELES_MAX = 6

export function validarPregunta(e: EntradaPregunta): ResultadoPregunta {
  const texto = e.texto.trim()
  const textoOtro = e.textoOtro.trim()
  const niveles = e.niveles.map((n) => n.trim())

  if (texto.length === 0) return { ok: false, error: 'Escribe el texto de la pregunta.' }
  if (texto.length > TEXTO_MAX) {
    return { ok: false, error: `El texto de la pregunta no puede pasar de ${TEXTO_MAX} caracteres.` }
  }
  if (textoOtro.length > TEXTO_MAX) {
    return { ok: false, error: `La redacción alternativa no puede pasar de ${TEXTO_MAX} caracteres.` }
  }

  if (e.tipo === 'niveles') {
    if (niveles.length < NIVELES_MIN || niveles.length > NIVELES_MAX) {
      return { ok: false, error: `Define entre ${NIVELES_MIN} y ${NIVELES_MAX} niveles de respuesta.` }
    }
    if (niveles.some((n) => n.length === 0)) {
      return { ok: false, error: 'Ningún nivel puede quedar vacío.' }
    }
    if (niveles.some((n) => n.length > NIVEL_MAX)) {
      return { ok: false, error: `Cada nivel puede tener hasta ${NIVEL_MAX} caracteres.` }
    }
    const vistos = new Set(niveles.map((n) => n.toLowerCase()))
    if (vistos.size !== niveles.length) {
      return { ok: false, error: 'Los niveles no pueden repetirse, ni cambiando mayúsculas.' }
    }
  } else if (niveles.length > 0) {
    return { ok: false, error: 'Solo las preguntas de niveles llevan etiquetas de nivel.' }
  }

  if (e.tipo === 'texto') {
    if (e.obligatoria && e.permiteSinInfo) {
      return {
        ok: false,
        error: 'Una pregunta de texto no puede ser obligatoria y a la vez permitir «sin información».',
      }
    }
    if (e.permiteSinInfo) {
      return { ok: false, error: 'La opción «sin información» no aplica a preguntas de texto.' }
    }
  }

  if (!e.aplicaAuto && !e.aplicaLider && !e.aplicaEquipo) {
    return { ok: false, error: 'Elige al menos un tipo de evaluación al que aplique la pregunta.' }
  }

  return { ok: true, valor: { ...e, texto, textoOtro, niveles } }
}

export interface Persona {
  id: string
  jefeId: string | null
}

export interface Asignacion {
  tipo: TipoEvaluacion
  evaluadorId: string
  evaluadoId: string
}

/**
 * `personas` ya es el conjunto participante. Todas se autoevalúan; si su jefe también participa,
 * ella lo evalúa a él (líder) y él a ella (equipo). Sin duplicados y en orden estable por id.
 */
export function generarAsignaciones(personas: readonly Persona[]): Asignacion[] {
  const porId = new Map<string, Persona>()
  for (const p of personas) if (!porId.has(p.id)) porId.set(p.id, p)

  const ordenadas = [...porId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const resultado: Asignacion[] = []

  for (const p of ordenadas) {
    resultado.push({ tipo: 'auto', evaluadorId: p.id, evaluadoId: p.id })
    if (p.jefeId && p.jefeId !== p.id && porId.has(p.jefeId)) {
      resultado.push({ tipo: 'lider', evaluadorId: p.id, evaluadoId: p.jefeId })
      resultado.push({ tipo: 'equipo', evaluadorId: p.jefeId, evaluadoId: p.id })
    }
  }
  return resultado
}

/** Tipos que sí aparecen en las asignaciones pero a los que no aplica ninguna pregunta. */
export function tiposSinPreguntas(
  preguntas: readonly { aplicaAuto: boolean; aplicaLider: boolean; aplicaEquipo: boolean }[],
  asignaciones: readonly Asignacion[],
): TipoEvaluacion[] {
  const presentes = new Set(asignaciones.map((a) => a.tipo))
  const aplica: Record<TipoEvaluacion, boolean> = {
    auto: preguntas.some((p) => p.aplicaAuto),
    lider: preguntas.some((p) => p.aplicaLider),
    equipo: preguntas.some((p) => p.aplicaEquipo),
  }
  return (['auto', 'lider', 'equipo'] as const).filter((t) => presentes.has(t) && !aplica[t])
}

/** Abierto = estado `abierto` y todavía no pasó la fecha de cierre (fechas `YYYY-MM-DD`). */
export function cicloAbierto(
  c: { estado: 'borrador' | 'abierto' | 'cerrado'; cierre: string },
  hoy: string,
): boolean {
  return c.estado === 'abierto' && hoy <= c.cierre
}
