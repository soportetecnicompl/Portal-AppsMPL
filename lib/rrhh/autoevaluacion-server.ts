import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { normalizarEmail } from './alcance'
import { aplicablesA, type Competencia } from './desempeno'
import { getTodasLasCompetencias } from './desempeno-server'
import { getPoliticaAutoevaluacion } from './politicas'
import { progresoAutoevaluacion, type PoliticaAutoevaluacion } from './autoevaluacion'

/**
 * Lo que el colaborador ve de una evaluación que TODAVÍA ESTÁ EN BORRADOR.
 *
 * ── Por qué es una lectura aparte y no un `getEvaluacion` con filtros ──
 * `getEvaluaciones` esconde los borradores al alcance 'propio' —`neq('estado','borrador')`— y esa
 * regla es correcta: un borrador es la jefatura pensando en voz alta, y el colaborador no lo ve.
 *
 * La autoevaluación necesita justo lo contrario: escribir DENTRO de un borrador. La tentación es
 * levantar aquel filtro y compensar escondiendo campos después; sería debilitar una barrera que
 * hoy protege bien, para reconstruirla en otro lado. Acá se abre una puerta nueva y estrecha, con
 * su propia lista de columnas:
 *
 *   id, periodo, y las respuestas CON origen 'colaborador'.
 *
 * No se pide `plan_accion`, ni `comentario_evaluador`, ni las respuestas del evaluador. Lo que no
 * se pide, no viaja — ni al servidor de render ni al navegador. Es el mismo criterio del
 * cortafuegos de compensación y de `getDirectorio`: lo que acota una lectura fuera del camino
 * normal es una lista explícita y corta, escrita en un solo lugar.
 */

export interface MiAutoevaluacion {
  evaluacionId: string
  periodo: string
  /** Las competencias que le tocan a su puesto. Es lo que tiene que calificar. */
  catalogo: Competencia[]
  misRespuestas: { competencia_id: string | null; competencia_nombre: string; calificacion: number; comentario: string }[]
  enviada: boolean
  progreso: { respondidas: number; total: number; faltan: string[] }
}

const COLUMNAS =
  'id,periodo,employee_id,autoevaluacion_enviada_el,' +
  'colaborador:employees(puesto_id),' +
  'respuestas:rrhh_evaluacion_respuestas(competencia_id,competencia_nombre,peso,calificacion,comentario,origen)'

interface Fila {
  id: string
  periodo: string
  employee_id: string
  autoevaluacion_enviada_el: string | null
  colaborador: { puesto_id: string | null } | null
  respuestas: {
    competencia_id: string | null
    competencia_nombre: string
    peso: number | string
    calificacion: number
    comentario: string
    origen: string | null
  }[] | null
}

/**
 * Las autoevaluaciones abiertas de una persona.
 *
 * `employeeId` lo resuelve quien llama contra el correo de la sesión, nunca desde la URL. Acá se
 * vuelve a filtrar por ese id igual: la consulta no tiene otro alcance que ése.
 *
 * El ÁMBITO recorta de qué EMPRESAS son las filas, igual que en las otras listas «lo mío» de la
 * persona (solicitudes, incapacidades): una persona con otra empresa activa no ve acá las de la
 * primera. Las respuestas embebidas quedan acotadas por su evaluación.
 */
export async function getMisAutoevaluaciones(
  ambito: Ambito,
  employeeId: string,
): Promise<{ politica: PoliticaAutoevaluacion; abiertas: MiAutoevaluacion[] }> {
  const politica = await getPoliticaAutoevaluacion()
  // Con la política apagada no se consulta nada: no hay pregunta que hacer.
  if (!politica.activa) return { politica, abiertas: [] }

  const [{ data, error }, todas] = await Promise.all([
    clienteConAmbito(ambito)
      .tabla('rrhh_evaluaciones', COLUMNAS)
      .eq('employee_id', employeeId)
      .eq('estado', 'borrador')
      .order('periodo', { ascending: false }),
    getTodasLasCompetencias(),
  ])

  if (error) throw new Error(`No se pudieron leer tus autoevaluaciones: ${error.message}`)

  const abiertas = ((data ?? []) as unknown as Fila[]).map(f => {
    const catalogo = aplicablesA(f.colaborador?.puesto_id ?? null, todas)
    const mias = (f.respuestas ?? [])
      .filter(r => r.origen === 'colaborador')
      .map(r => ({
        competencia_id: r.competencia_id,
        competencia_nombre: r.competencia_nombre,
        calificacion: r.calificacion,
        comentario: r.comentario,
      }))

    return {
      evaluacionId: f.id,
      periodo: f.periodo,
      catalogo,
      misRespuestas: mias,
      enviada: f.autoevaluacion_enviada_el !== null,
      progreso: progresoAutoevaluacion(
        mias.map(m => ({ ...m, peso: 1, origen: 'colaborador' })),
        catalogo,
      ),
    }
  })

  return { politica, abiertas }
}

/**
 * El employee_id del dueño de una evaluación, y si quien consulta es esa persona. `null` si no
 * existe o es de una empresa fuera del ámbito.
 */
export async function esElEvaluado(
  ambito: Ambito,
  evaluacionId: string,
  email: string,
): Promise<{ employeeId: string; esElEvaluado: boolean } | null> {
  const { data } = await clienteConAmbito(ambito)
    .tabla('rrhh_evaluaciones', 'employee_id,colaborador:employees(email)')
    .eq('id', evaluacionId)
    .maybeSingle()

  const fila = data as { employee_id: string; colaborador: { email: string | null } | null } | null
  if (!fila) return null

  return {
    employeeId: fila.employee_id,
    esElEvaluado: normalizarEmail(fila.colaborador?.email ?? '') === normalizarEmail(email),
  }
}
