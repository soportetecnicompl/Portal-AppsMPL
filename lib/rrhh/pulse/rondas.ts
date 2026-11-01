import { z } from 'zod'
import {
  CORTES_RESULTADO, MAX_NOMBRE_RONDA, MAX_TEXTO_PREGUNTA, SEDES_PULSE, TIPOS_PREGUNTA,
  type CorteResultados, type EstadoRonda, type PreguntaPulse, type RondaPulse, type SedePulse, type TipoPregunta,
} from './tipos'

/**
 * Las reglas de administración del Pulse: qué se valida al crear una pregunta o una ronda, qué
 * acciones admite cada estado y cómo se copian las preguntas (spec §3 y §6).
 *
 * Módulo PURO. Ningún esquema tiene `.default()`: la edición usa su propio esquema completo
 * (`rondaEdicionSchema`) y no un `.partial()`, que en zod 4 rellenaría con defaults los campos que
 * el formulario no mandó.
 */

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

/** ¿Existe ese día? Aritmética de calendario, sin `Date`: 2026-02-31 y 2026-13-01 no existen. */
function existeEnElCalendario(f: string): boolean {
  const [a, m, d] = f.split('-').map(Number) as [number, number, number]
  if (m < 1 || m > 12 || d < 1) return false
  const bisiesto = (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0
  const dias = [31, bisiesto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!
  return d <= dias
}

/** Fecha 'AAAA-MM-DD' o vacía; la vacía se guarda como null (un borrador puede no tener fechas). */
const fechaOpcional = z
  .union([
    z.literal(''),
    z.null(),
    z.string().regex(FECHA_ISO, 'La fecha debe tener el formato AAAA-MM-DD').refine(existeEnElCalendario, 'La fecha no existe en el calendario'),
  ])
  .transform(v => (v === '' ? null : v))

/** Nulo = todos los departamentos. */
const departamentoOpcional = z
  .union([z.literal(''), z.null(), z.string().uuid('El departamento no es válido')])
  .transform(v => (v === '' ? null : v))

/** Nula = todas las sedes. */
const sedeOpcional = z
  .union([z.literal(''), z.null(), z.enum(SEDES_PULSE, { error: 'La sede no es válida' })])
  .transform(v => (v === '' ? null : v))

const camposRonda = {
  nombre: z
    .string()
    .trim()
    .min(1, 'La ronda necesita un nombre')
    .max(MAX_NOMBRE_RONDA, `El nombre no puede pasar de ${MAX_NOMBRE_RONDA} caracteres`),
  abre: fechaOpcional,
  cierra: fechaOpcional,
  departamentoId: departamentoOpcional,
  sede: sedeOpcional,
  /** Sin `.default()`: lo elige el formulario (por defecto 'departamento'). Fijo al salir de borrador. */
  corte: z.enum(CORTES_RESULTADO, { error: 'El corte de resultados no es válido' }),
}

const fechasEnOrden = (d: { abre: string | null; cierra: string | null }) =>
  !d.abre || !d.cierra || d.abre <= d.cierra
const ERROR_FECHAS = { error: 'La fecha de cierre no puede ser anterior a la de apertura', path: ['cierra'] }

/** Editar una ronda en borrador: nombre, fechas, destino y corte. Sus preguntas se fijaron al crearla. */
export const rondaEdicionSchema = z.object(camposRonda).refine(fechasEnOrden, ERROR_FECHAS)
export type DatosEdicionRonda = z.infer<typeof rondaEdicionSchema>

/** Crear una ronda: lo mismo y las preguntas del catálogo, en el orden en que se muestran. */
export const rondaSchema = z
  .object({
    ...camposRonda,
    preguntaIds: z
      .array(z.string().uuid('Una de las preguntas no es válida'))
      .min(1, 'Elige al menos una pregunta')
      .max(30, 'Una ronda no puede tener más de 30 preguntas'),
  })
  .refine(fechasEnOrden, ERROR_FECHAS)
export type DatosRonda = z.infer<typeof rondaSchema>

/** Una pregunta del catálogo. El formulario manda siempre los cuatro campos, también al editar. */
export const preguntaSchema = z.object({
  texto: z
    .string()
    .trim()
    .min(1, 'La pregunta necesita un texto')
    .max(MAX_TEXTO_PREGUNTA, `La pregunta no puede pasar de ${MAX_TEXTO_PREGUNTA} caracteres`),
  tipo: z.enum(TIPOS_PREGUNTA, { error: 'El tipo de pregunta no es válido' }),
  categoria: z.string().trim().max(60, 'La categoría no puede pasar de 60 caracteres'),
  orden: z.number().int('El orden tiene que ser un número entero').min(0, 'El orden no puede ser negativo').max(999, 'El orden va hasta 999'),
})
export type DatosPregunta = z.infer<typeof preguntaSchema>

export const ETIQUETA_ESTADO: Record<EstadoRonda, string> = {
  borrador: 'Borrador',
  abierta: 'Abierta',
  cerrada: 'Cerrada',
}

export type AccionRonda = 'editar' | 'abrir' | 'cerrar' | 'eliminar'

/**
 * Qué se puede hacer con una ronda según su estado. Duplicar se puede siempre y no está acá.
 * Una cerrada no se reabre: sus resultados ya se pudieron ver, y reabrirla permitiría comparar
 * cifras antes y después de cada respuesta nueva.
 */
export function accionesPermitidas(estado: EstadoRonda): AccionRonda[] {
  switch (estado) {
    case 'borrador':
      return ['editar', 'abrir', 'eliminar']
    case 'abierta':
      return ['cerrar']
    case 'cerrada':
      return []
  }
}

/** Las únicas aristas del ciclo de vida. Nunca vuelve a borrador ni se reabre una cerrada (el trigger SQL solo impide volver a borrador;
 * cerrada→abierta lo impide únicamente la app: toda acción que cambie `estado` debe consultar esto). */
export function transicionPermitida(de: EstadoRonda, a: EstadoRonda): boolean {
  return (de === 'borrador' && a === 'abierta') || (de === 'abierta' && a === 'cerrada')
}

/** El corte solo se elige o cambia mientras la ronda es borrador (trigger rrhh_pulse_rondas_corte_fijo). */
export function puedeCambiarCorte(estado: EstadoRonda): boolean {
  return estado === 'borrador'
}

/** Los datos de una copia: mismo destino y corte, nombre de copia y sin fechas (se ponen de nuevo). */
export function datosParaDuplicar(
  r: { nombre: string; departamento_id: string | null; sede: SedePulse | null; corte: CorteResultados },
): DatosEdicionRonda {
  return {
    nombre: nombreDeCopia(r.nombre), abre: null, cierra: null,
    departamentoId: r.departamento_id, sede: r.sede, corte: r.corte,
  }
}

export function puede(estado: EstadoRonda, accion: AccionRonda): boolean {
  return accionesPermitidas(estado).includes(accion)
}

/** Lo que una ronda necesita para abrirse (spec §3: una ronda abierta sin preguntas no es válida). */
export function validarParaAbrir(
  r: { abre: string | null; cierra: string | null },
  preguntas: readonly { tipo: TipoPregunta }[],
  hoy: string,
): { ok: true } | { ok: false; error: string } {
  if (!r.abre || !r.cierra) {
    return { ok: false, error: 'Pon las fechas de apertura y de cierre antes de abrir la ronda' }
  }
  if (r.abre > r.cierra) return { ok: false, error: 'La fecha de cierre no puede ser anterior a la de apertura' }
  if (r.cierra < hoy) return { ok: false, error: 'La fecha de cierre ya pasó' }
  if (preguntas.length === 0) return { ok: false, error: 'Una ronda sin preguntas no se puede abrir' }
  if (!preguntas.some(p => p.tipo === 'escala' || p.tipo === 'enps')) {
    return { ok: false, error: 'La ronda necesita al menos una pregunta de escala o de eNPS' }
  }
  return { ok: true }
}

const SUFIJO_COPIA = ' (copia)'

/** Siempre termina en " (copia)": se recorta la BASE (por puntos de código, sin partir un emoji). */
export function nombreDeCopia(nombre: string): string {
  const base = Array.from(nombre).slice(0, MAX_NOMBRE_RONDA - SUFIJO_COPIA.length).join('')
  return `${base}${SUFIJO_COPIA}`
}

export interface FilaPreguntaDeRonda {
  orden: number
  texto: string
  tipo: TipoPregunta
}

/**
 * Las preguntas elegidas, COPIADAS del catálogo (texto y tipo) y numeradas en el orden pedido.
 * Editar el catálogo después no cambia la ronda.
 */
export function copiarPreguntas(
  catalogo: readonly PreguntaPulse[], ids: readonly string[],
): { ok: true; filas: FilaPreguntaDeRonda[] } | { ok: false; error: string } {
  if (new Set(ids).size !== ids.length) return { ok: false, error: 'Una pregunta está elegida dos veces' }
  const porId = new Map(catalogo.map(p => [p.id, p]))
  const filas: FilaPreguntaDeRonda[] = []
  for (let i = 0; i < ids.length; i++) {
    const p = porId.get(ids[i]!)
    if (!p || !p.activo) return { ok: false, error: 'Una de las preguntas elegidas no existe o está desactivada' }
    filas.push({ orden: i + 1, texto: p.texto, tipo: p.tipo })
  }
  return { ok: true, filas }
}

/**
 * Duplicar: las preguntas CONGELADAS de la ronda de origen (rrhh_pulse_ronda_preguntas), tal cual:
 * orden y texto exactos, sin pasar por el catálogo (pudo editarse o desactivarse después).
 */
export function copiarPreguntasDeRonda(
  filas: readonly FilaPreguntaDeRonda[],
): { ok: true; filas: FilaPreguntaDeRonda[] } | { ok: false; error: string } {
  if (filas.length === 0) return { ok: false, error: 'La ronda de origen no tiene preguntas que copiar' }
  return { ok: true, filas: filas.map(f => ({ orden: f.orden, texto: f.texto, tipo: f.tipo })) }
}

/** Lo que la lista de rondas muestra. Ni la empresa ni quién la creó. */
export interface RondaParaLista {
  id: string
  nombre: string
  estado: EstadoRonda
  abre: string | null
  cierra: string | null
  destino: string
  departamentoId: string | null
  sede: SedePulse | null
  corte: CorteResultados
  preguntas: number
  /** Null para la jefatura: cuánta gente respondió en toda la empresa no es de su equipo. */
  participaciones: number | null
  /** ¿Ya se mezclaron sus respuestas? Solo el sí/no: la hora de la mezcla no viaja al navegador. */
  mezclada: boolean
}

export function describirDestino(
  r: { departamento_id: string | null; sede: SedePulse | null },
  nombresDepartamento: ReadonlyMap<string, string>,
): string {
  const partes: string[] = []
  if (r.departamento_id) partes.push(nombresDepartamento.get(r.departamento_id) ?? 'Departamento sin nombre')
  if (r.sede) partes.push(`Sede ${r.sede}`)
  return partes.length === 0 ? 'Toda la empresa' : partes.join(' · ')
}

export function paraLista(
  r: RondaPulse & { preguntas: number; participaciones: number },
  nombresDepartamento: ReadonlyMap<string, string>,
  conParticipacion: boolean,
): RondaParaLista {
  return {
    id: r.id,
    nombre: r.nombre,
    estado: r.estado,
    abre: r.abre,
    cierra: r.cierra,
    destino: describirDestino(r, nombresDepartamento),
    departamentoId: r.departamento_id,
    sede: r.sede,
    corte: r.corte,
    preguntas: r.preguntas,
    participaciones: conParticipacion ? r.participaciones : null,
    mezclada: r.mezclada_el !== null,
  }
}
