import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { aplicarAlcance, type Alcance } from './alcance'
import {
  aplicablesA, calificacionGlobal, historialDisciplinario, progresoEvaluacion,
  type Amonestacion as AmonestacionPura, type Competencia, type Conteo, type EstadoEvaluacion,
  type Global, type Respuesta, type TipoAmonestacion,
} from './desempeno'

/**
 * Lecturas de evaluaciones y disciplina.
 *
 * El cálculo NO vive acá: vive en `lib/rrhh/desempeno.ts`, que es puro y está probado.
 *
 * ── Un borrador no se le muestra al evaluado ──
 * Es la única regla de visibilidad que el alcance no expresa por sí solo. `borrador` significa "el
 * evaluador la está escribiendo"; que el colaborador la vea a medias sería mostrarle notas que
 * todavía pueden cambiar, y peor, invitarlo a discutirlas antes de que estén. Se filtra en la
 * CONSULTA cuando el alcance es propio, no en la pantalla.
 */

/** La ventana por defecto del historial disciplinario. Cuánto "cuenta" un antecedente es de MPL. */
export const VENTANA_MESES = 12

export interface Evaluacion {
  id: string
  employee_id: string
  periodo: string
  evaluador_email: string
  estado: EstadoEvaluacion
  plan_accion: string
  comentario_evaluador: string
  comentario_colaborador: string
  enviada_el: string | null
  firmada_el: string | null
  documento_id: string | null
  created_at: string
}

export interface EvaluacionResuelta extends Evaluacion {
  colaborador: string
  colaborador_email: string
  /** El promedio ponderado, o por qué no hay. Derivado; ver `calificacionGlobal`. */
  global: Global
  progreso: { respondidas: number; total: number; faltan: string[] }
  respuestas: RespuestaFila[]
  /**
   * El catálogo contra el que se midió el progreso. Viaja con la evaluación para que las acciones no
   * tengan que volver a resolver el puesto de la persona — y para que midan contra EL MISMO catálogo
   * que la pantalla mostró, en vez de contra uno reconstruido de otra forma.
   */
  catalogo: Competencia[]
}

export interface RespuestaFila extends Respuesta {
  id: string
  competencia_id: string | null
  comentario: string
}

export interface AmonestacionFila {
  id: string
  employee_id: string
  tipo: TipoAmonestacion
  fecha: string
  motivo: string
  descargo: string
  descargo_el: string | null
  dias_suspension: number
  documento_id: string | null
  registrado_por_email: string
  notas: string
  created_at: string
}

export interface AmonestacionResuelta extends AmonestacionFila {
  colaborador: string
}

const COL_EVAL =
  'id,employee_id,periodo,evaluador_email,estado,plan_accion,comentario_evaluador,' +
  'comentario_colaborador,enviada_el,firmada_el,documento_id,created_at'

const COL_RESP = 'id,competencia_id,competencia_nombre,peso,calificacion,comentario'

const COL_AMON =
  'id,employee_id,tipo,fecha,motivo,descargo,descargo_el,dias_suspension,documento_id,' +
  'registrado_por_email,notas,created_at'

/** Un techo, por el mismo motivo que en las otras listas: recortar en silencio miente. */
const LIMITE = 2000

/**
 * El catálogo activo COMPLETO, en orden. Una sola consulta.
 *
 * Quién filtra por puesto es `aplicablesA`, que es puro. Así una lista de cuarenta evaluaciones de
 * personas con puestos distintos mide cada una contra su propio catálogo sin una consulta por fila —
 * y mide con la misma función que el detalle, que es lo que evita que la lista y el detalle discrepen.
 */
export async function getTodasLasCompetencias(): Promise<Competencia[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_competencias')
    .select('id,nombre,descripcion,categoria,peso,puesto_id,orden,activo')
    .eq('activo', true)
    .order('orden')

  if (error) throw new Error(`No se pudo leer el catálogo de competencias: ${error.message}`)

  const todas = (data ?? []) as unknown as (Competencia & { descripcion: string; categoria: string; orden: number })[]
  return todas.map(c => ({ ...c, peso: Number(c.peso) }))
}

/** Las que aplican a un puesto. Azúcar sobre `getTodasLasCompetencias` + `aplicablesA`. */
export async function getCompetencias(puestoId?: string | null): Promise<Competencia[]> {
  return aplicablesA(puestoId ?? null, await getTodasLasCompetencias())
}

type FilaEval = Evaluacion & {
  colaborador: { first_name: string; last_name: string; email: string; puesto_id: string | null } | null
  respuestas: (RespuestaFila & { peso: number | string })[] | null
}

/**
 * Le pone a cada evaluación su catálogo —el del puesto de esa persona— y con él el progreso.
 *
 * `todas` llega ya leída: una sola consulta para toda la lista. El filtro por puesto es en memoria.
 */
function resolverEval(
  filas: readonly FilaEval[],
  todas: readonly Competencia[],
): EvaluacionResuelta[] {
  return filas.map(f => {
    const { colaborador, respuestas, ...cab } = f
    const rs: RespuestaFila[] = (respuestas ?? []).map(r => ({ ...r, peso: Number(r.peso) }))
    const catalogo = aplicablesA(colaborador?.puesto_id ?? null, todas)

    return {
      ...cab,
      colaborador: colaborador
        ? `${colaborador.first_name} ${colaborador.last_name}`.trim()
        : 'Sin nombre',
      colaborador_email: colaborador?.email ?? '',
      global: calificacionGlobal(rs),
      progreso: progresoEvaluacion(rs, catalogo),
      respuestas: rs,
      catalogo,
    }
  })
}

/**
 * Las evaluaciones del alcance de quien consulta.
 *
 * Cada una se mide contra el catálogo de SU puesto, igual que el detalle: una consulta para el
 * catálogo completo y `aplicablesA` por fila. La versión anterior medía todo contra el catálogo
 * general, y eso hacía que una competencia de puesto no se pudiera calificar desde la lista.
 */
export async function getEvaluaciones(
  alcance: Alcance,
  opciones?: { employeeId?: string },
): Promise<EvaluacionResuelta[]> {
  let q = getSupabase().from('rrhh_evaluaciones')
    .select(`${COL_EVAL},colaborador:employees(first_name,last_name,email,puesto_id),respuestas:rrhh_evaluacion_respuestas(${COL_RESP})`)

  // Ver el bloque de cabecera: un borrador no se le muestra al evaluado.
  if (alcance.tipo === 'propio') q = q.neq('estado', 'borrador')
  if (opciones?.employeeId) q = q.eq('employee_id', opciones.employeeId)

  const { data, error } = await aplicarAlcance(q, alcance, 'employee_id')
    .order('periodo', { ascending: false })
    .limit(LIMITE)

  if (error) throw new Error(`No se pudieron leer las evaluaciones: ${error.message}`)

  return resolverEval((data ?? []) as unknown as FilaEval[], await getTodasLasCompetencias())
}

/**
 * Una evaluación con sus respuestas, medida contra el catálogo del PUESTO de la persona.
 *
 * Devuelve `null` si no existe. El alcance lo comprueba quien llama — las acciones lo hacen sobre
 * `employee_id` después de leer.
 */
export async function getEvaluacion(id: string): Promise<EvaluacionResuelta | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_evaluaciones')
    .select(`${COL_EVAL},colaborador:employees(first_name,last_name,email,puesto_id),respuestas:rrhh_evaluacion_respuestas(${COL_RESP})`)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer la evaluación: ${error.message}`)
  if (!data) return null

  // La misma función que la lista, con el mismo catálogo completo: el filtro por puesto lo hace
  // `aplicablesA` dentro de `resolverEval`, así que el detalle y la lista no pueden discrepar.
  return resolverEval([data as unknown as FilaEval], await getTodasLasCompetencias())[0]
}

/** Las amonestaciones del alcance de quien consulta. */
export async function getAmonestaciones(
  alcance: Alcance,
  opciones?: { employeeId?: string },
): Promise<AmonestacionResuelta[]> {
  let q = getSupabase().from('rrhh_amonestaciones')
    .select(`${COL_AMON},colaborador:employees(first_name,last_name)`)
  if (opciones?.employeeId) q = q.eq('employee_id', opciones.employeeId)

  const { data, error } = await aplicarAlcance(q, alcance, 'employee_id')
    .order('fecha', { ascending: false })
    .limit(LIMITE)

  if (error) throw new Error(`No se pudieron leer las amonestaciones: ${error.message}`)

  type Fila = AmonestacionFila & { colaborador: { first_name: string; last_name: string } | null }
  return ((data ?? []) as unknown as Fila[]).map(f => {
    const { colaborador, ...caso } = f
    return {
      ...caso,
      dias_suspension: Number(caso.dias_suspension),
      colaborador: colaborador
        ? `${colaborador.first_name} ${colaborador.last_name}`.trim()
        : 'Sin nombre',
    }
  })
}

/** Una amonestación sola, para releerla desde la base antes de escribir. */
export async function getAmonestacion(id: string): Promise<AmonestacionFila | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_amonestaciones')
    .select(COL_AMON)
    .eq('id', id)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer la amonestación: ${error.message}`)
  if (!data) return null
  return data as unknown as AmonestacionFila
}

/** El historial de una persona, con la ventana y lo histórico. Ver `historialDisciplinario`. */
export function resumirDisciplina(
  amonestaciones: readonly AmonestacionResuelta[],
  hoy: string,
): { ventanaMeses: number; desde: string; enVentana: Conteo; historico: Conteo } {
  const puras: AmonestacionPura[] = amonestaciones.map(a => ({
    tipo: a.tipo,
    fecha: a.fecha,
    dias_suspension: a.dias_suspension,
  }))
  return historialDisciplinario(puras, hoy, VENTANA_MESES)
}
