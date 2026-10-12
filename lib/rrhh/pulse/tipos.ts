// Tipos y constantes del Pulse (encuestas de clima anónimas, spec 2026-10-11-pulse-design.md).
//
// Módulo PURO: sin IO, sin React, sin 'server-only'. Lo importan los módulos puros, los de
// servidor y —solo con `import type` o constantes— los componentes.

/** Ningún corte se muestra con menos respuestas que esto (spec §4.1). */
export const UMBRAL_PULSE = 5

export const TIPOS_PREGUNTA = ['escala', 'abierta', 'enps', 'contacto'] as const
export type TipoPregunta = (typeof TIPOS_PREGUNTA)[number]

export const ETIQUETA_TIPO: Record<TipoPregunta, string> = {
  escala: 'Escala 1 a 5',
  abierta: 'Comentario abierto',
  enps: 'eNPS 0 a 10',
  contacto: 'Solicitud de contacto',
}

export const ESTADOS_RONDA = ['borrador', 'abierta', 'cerrada'] as const
export type EstadoRonda = (typeof ESTADOS_RONDA)[number]

export const SEDES_PULSE = ['TGU', 'SPS', 'OS', 'CHL'] as const
export type SedePulse = (typeof SEDES_PULSE)[number]

/** Un solo nivel de corte por ronda: dos niveles a la vez permiten despejar grupos por resta. */
export const CORTES_RESULTADO = ['departamento', 'sede'] as const
export type CorteResultados = (typeof CORTES_RESULTADO)[number]

export const MAX_TEXTO_PREGUNTA = 300
export const MAX_TEXTO_RESPUESTA = 2000
export const MAX_MENSAJE_CONTACTO = 1000
export const MAX_NOMBRE_RONDA = 120

/** Una pregunta del catálogo. */
export interface PreguntaPulse {
  id: string
  texto: string
  tipo: TipoPregunta
  categoria: string
  orden: number
  activo: boolean
}

/** Una ronda tal como está en la base. `creada_por` y `empresa_id` no viajan al navegador. */
export interface RondaPulse {
  id: string
  nombre: string
  estado: EstadoRonda
  abre: string | null
  cierra: string | null
  empresa_id: string
  departamento_id: string | null
  sede: SedePulse | null
  /** El único nivel por el que se cortan los resultados de la ronda. */
  corte: CorteResultados
  creada_por: string
  created_at: string
  /** Cuándo se mezclaron sus respuestas (rrhh_pulse_mezclar); null = todavía no. */
  mezclada_el: string | null
}

/** Lo que la pantalla de resultados muestra de una ronda. */
export interface RondaVisible {
  id: string
  nombre: string
  estado: EstadoRonda
  abre: string | null
  cierra: string | null
}

/** Una pregunta de una ronda: COPIA del catálogo, fijada al crear la ronda. */
export interface PreguntaDeRonda {
  ronda_id: string
  orden: number
  texto: string
  tipo: TipoPregunta
}

/** Una ronda que una persona puede responder hoy, con sus preguntas en orden. */
export interface RondaParaResponder {
  ronda: RondaVisible
  preguntas: PreguntaDeRonda[]
}

/** Lo único que la pantalla de respuesta necesita de esa ronda. */
export interface EncuestaParaResponder {
  id: string
  nombre: string
  cierra: string
  preguntas: { orden: number; texto: string; tipo: TipoPregunta }[]
}

/** Una respuesta como se lee de la base: sin persona, sin hora y sin id. */
export interface RespuestaPulse {
  orden_pregunta: number
  tipo: Exclude<TipoPregunta, 'contacto'>
  valor: number | null
  texto: string | null
  departamento_id: string | null
  sede: string | null
  jefe_id: string | null
}

export const COLUMNAS_PREGUNTA = 'id,texto,tipo,categoria,orden,activo'
export const COLUMNAS_RONDA =
  'id,nombre,estado,abre,cierra,empresa_id,departamento_id,sede,corte,creada_por,created_at,mezclada_el'
export const COLUMNAS_RONDA_PREGUNTA = 'ronda_id,orden,texto,tipo'
/**
 * Lo único que se lee de una respuesta. Sin `id` ni `fecha` (la tabla ya no tiene fecha): nada que
 * permita ordenarlas por llegada ni agruparlas por persona.
 */
export const COLUMNAS_RESPUESTA = 'orden_pregunta,tipo,valor,texto,departamento_id,sede,jefe_id'
