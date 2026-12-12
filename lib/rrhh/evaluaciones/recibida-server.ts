import 'server-only'
import { getFilasCiclos } from './ciclos-server'
import {
  UUID, leerAutoDe, leerPersonas, leerPreguntasDelCiclo, leerRecibidasEnviadas,
  leerRespuestasPropias, preguntasDelTipo, quienConsulta,
} from './mis-evaluaciones-server'
import { compararLados, laMasReciente, promedioPorSeccion, puedeFirmarEvaluacion, type FilaComparada } from './firma'

/**
 * La lectura de «Tu evaluación»: lo que el líder envió sobre la persona de la sesión, comparado con
 * su propia autoevaluación.
 *
 * ── Titularidad ──
 * La da SER el evaluado de la asignación `equipo`: la persona y el ámbito salen del correo de la
 * sesión (`quienConsulta`), nunca de una entrada. Una asignación ajena, de otra empresa, de otro tipo,
 * no enviada o inexistente es `null` (no se distingue, para no revelar qué ids existen), y en esos
 * casos no se lee ninguna respuesta.
 *
 * ── Anonimato ──
 * Este archivo no lee asignaciones por su cuenta: usa `leerRecibidasEnviadas` (solo `equipo` con
 * `evaluado_id` = la persona) y `leerAutoDe` (solo la autoevaluación de la persona). Nunca toca una
 * asignación `lider`. Las respuestas se leen únicamente de esas dos asignaciones ya verificadas.
 */

export interface RecibidaDe {
  asignacionId: string
  ciclo: { id: string; nombre: string; cierre: string; estado: 'abierto' | 'cerrado' }
  lider: { nombre: string; puesto: string | null }
  filas: FilaComparada[]
  promedios: { seccion: string; auto: number | null; lider: number | null }[]
  comentarioJefatura: string
  planAccion: string
  enviadaEl: string
  firmadaEl: string | null
  comentarioColaborador: string
  esLaMasReciente: boolean
  autoevaluacionEnviada: boolean
  puedeFirmar: boolean
}

export async function getRecibida(email: string, asignacionId: string): Promise<RecibidaDe | null> {
  if (typeof asignacionId !== 'string' || !UUID.test(asignacionId)) return null
  const quien = await quienConsulta(email)
  if (!quien) return null
  const { yoId, empresaId, ambito } = quien

  const enviadas = await leerRecibidasEnviadas(ambito, empresaId, yoId)
  const fila = enviadas.find(a => a.id === asignacionId)
  if (!fila || fila.enviada_el === null) return null

  const ciclo = (await getFilasCiclos(ambito)).find(c => c.id === fila.ciclo_id && c.empresa_id === empresaId)
  if (!ciclo) return null

  const delCiclo = enviadas.filter(a => a.ciclo_id === fila.ciclo_id)
  const masReciente = laMasReciente(delCiclo.map(a => ({ id: a.id, estado: a.estado, enviadaEl: a.enviada_el })))
  const auto = await leerAutoDe(ambito, empresaId, yoId, fila.ciclo_id)

  const [personas, todas, respuestas] = await Promise.all([
    leerPersonas(ambito, empresaId, [fila.evaluador_id]),
    leerPreguntasDelCiclo(ambito, empresaId, fila.ciclo_id),
    leerRespuestasPropias(ambito, empresaId, auto ? [fila.id, auto.id] : [fila.id]),
  ])

  // Las preguntas comparables: las que aplican a la autoevaluación y a la evaluación hacia abajo,
  // con el texto en primera persona (el de la columna de la persona) en ambas columnas.
  const aplicanAlLider = new Set(todas.filter(x => x.copia.aplica_equipo).map(x => x.copia.id))
  const preguntas = preguntasDelTipo(todas, 'auto').filter(p => aplicanAlLider.has(p.id))
  const filas = compararLados(preguntas, auto ? respuestas.get(auto.id) ?? [] : [], respuestas.get(fila.id) ?? [])

  const firmadaEl = fila.firmada_el ?? null
  const esLaMasReciente = fila.id === masReciente
  const autoevaluacionEnviada = auto?.estado === 'enviada'
  const lider = personas.get(fila.evaluador_id)

  return {
    asignacionId: fila.id,
    ciclo: {
      id: ciclo.id, nombre: ciclo.nombre, cierre: ciclo.cierre,
      estado: ciclo.estado === 'cerrado' ? 'cerrado' : 'abierto',
    },
    lider: { nombre: lider?.nombre ?? '', puesto: lider?.puesto ?? null },
    filas,
    promedios: promedioPorSeccion(filas),
    comentarioJefatura: fila.comentario_jefatura ?? '',
    planAccion: fila.plan_accion ?? '',
    enviadaEl: fila.enviada_el,
    firmadaEl,
    comentarioColaborador: fila.comentario_colaborador ?? '',
    esLaMasReciente,
    autoevaluacionEnviada,
    puedeFirmar: puedeFirmarEvaluacion({
      esElEvaluado: true, tipo: 'equipo', estado: fila.estado, firmadaEl, esLaMasReciente,
      autoevaluacionEnviada, estadoCiclo: ciclo.estado,
    }).ok,
  }
}
