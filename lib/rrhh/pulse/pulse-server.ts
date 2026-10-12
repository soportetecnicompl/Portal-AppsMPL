import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import type { Ambito } from '@/lib/empresas/ambito'
import { estaEnDestino, rondaAbiertaHoy, type PersonaParaDestino } from './destino'
import type { FilaRespuesta } from './respuesta'
import {
  COLUMNAS_RONDA, COLUMNAS_RONDA_PREGUNTA,
  type PreguntaDeRonda, type RondaParaResponder, type RondaPulse,
} from './tipos'

/**
 * El lado del colaborador del Pulse: qué encuestas tiene pendientes y la escritura de su respuesta.
 *
 * `employeeId` lo resuelve quien llama contra el correo de la SESIÓN (`miColaboradorId`), nunca un
 * parámetro de la URL o del formulario. Las lecturas llevan el ámbito de empresa y, además, cada
 * ronda pasa por `estaEnDestino` en memoria: una ronda de otra empresa no alcanza a nadie aunque una
 * consulta la trajera.
 *
 * La escritura es UNA llamada a `rrhh_pulse_responder`: participación, respuestas y contacto en la
 * misma transacción. Este módulo no tiene, a propósito, ningún `insert` sobre esas tablas.
 */

/** Las rondas abiertas hoy para el grupo de esta persona que todavía no respondió. */
export async function getRondasPendientes(
  ambito: Ambito, employeeId: string, hoy: string,
): Promise<RondaParaResponder[]> {
  const db = clienteConAmbito(ambito)

  const { data: persona, error: errorPersona } = await db
    .tabla('employees', 'id,empresa_id,departamento_id,sede,status')
    .eq('id', employeeId)
    .maybeSingle()
  if (errorPersona) throw new Error(`No se pudo leer tu ficha para el Pulse: ${errorPersona.message}`)
  // Fuera del ámbito no hay ficha; sin ficha activa o sin empresa no hay a quién preguntarle nada.
  if (!persona || persona.status !== 'active' || !persona.empresa_id) return []

  const { data: rondas, error } = await db
    .tabla('rrhh_pulse_rondas', COLUMNAS_RONDA)
    .eq('estado', 'abierta')
    .order('cierra')
  if (error) throw new Error(`No se pudieron leer las encuestas Pulse: ${error.message}`)

  // `mezclada_el` entra en rondaAbiertaHoy: una ronda ya mezclada es definitiva y no recibe más.
  const candidatas = ((rondas ?? []) as RondaPulse[]).filter(
    r => rondaAbiertaHoy(r, hoy) && estaEnDestino(persona as PersonaParaDestino, r),
  )
  if (candidatas.length === 0) return []

  // Las dos tablas que siguen no tienen `empresa_id`: se acotan por ids de rondas ya leídas con
  // ámbito y se vuelven a filtrar en memoria (doble cerrojo).
  const ids = candidatas.map(r => r.id)
  const idsSet = new Set(ids)
  const sb = getSupabase()
  const [participacion, preguntas] = await Promise.all([
    sb.from('rrhh_pulse_participacion').select('ronda_id').eq('employee_id', employeeId).in('ronda_id', ids),
    sb.from('rrhh_pulse_ronda_preguntas').select(COLUMNAS_RONDA_PREGUNTA).in('ronda_id', ids).order('orden'),
  ])
  if (participacion.error) throw new Error(`No se pudo leer tu participación: ${participacion.error.message}`)
  if (preguntas.error) throw new Error(`No se pudieron leer las preguntas: ${preguntas.error.message}`)

  const respondidas = new Set(
    ((participacion.data ?? []) as { ronda_id: string }[]).filter(p => idsSet.has(p.ronda_id)).map(p => p.ronda_id),
  )
  const todas = ((preguntas.data ?? []) as unknown as PreguntaDeRonda[]).filter(p => idsSet.has(p.ronda_id))

  return candidatas
    .filter(r => !respondidas.has(r.id))
    .map(r => ({
      // Al navegador solo llega lo que la pantalla necesita: ni el corte, ni la mezcla, ni la
      // empresa, ni quién la creó. El tipo declarado es RondaPulse; lo demás se omite a propósito.
      ronda: { id: r.id, nombre: r.nombre, estado: r.estado, abre: r.abre, cierra: r.cierra } as RondaPulse,
      preguntas: todas
        .filter(p => p.ronda_id === r.id)
        .map(p => ({ ronda_id: p.ronda_id, orden: p.orden, texto: p.texto, tipo: p.tipo }))
        .sort((a, b) => a.orden - b.orden),
    }))
}

/** Los únicos errores de la función SQL pensados para mostrarse a la persona. */
const MENSAJES_PARA_LA_PERSONA = new Set([
  'Ya respondiste esta encuesta',
  'La encuesta no está abierta',
  'La encuesta no existe',
  'No estás en el destino de esta encuesta',
  'No hay un colaborador activo con ese id',
  'Las respuestas no tienen la forma esperada',
  'Una pregunta llegó respondida dos veces',
  'Una respuesta no corresponde a ninguna pregunta de la encuesta',
  'Faltan preguntas obligatorias por responder',
  'Esta encuesta no ofrece la opción de contacto',
])

const ERROR_GENERICO = 'No se pudo registrar tu respuesta. Inténtalo de nuevo en un momento.'

/**
 * Escribe una respuesta por la función SQL. Las filas se copian campo por campo: aunque una fila
 * llegara con un dato de más, a la base solo viajan la pregunta, el valor y el texto.
 *
 * SEGURIDAD: `employeeId` NUNCA puede venir de un formulario ni de la URL; la acción lo resuelve de
 * la SESIÓN (Task 9). La función SQL es solo de `service_role` y se fía de él, así que quien llama
 * con un id ajeno responde en nombre de otra persona.
 */
export async function registrarRespuesta(e: {
  rondaId: string
  employeeId: string
  filas: FilaRespuesta[]
  contacto: string | null
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await getSupabase().rpc('rrhh_pulse_responder', {
    p_ronda_id: e.rondaId,
    p_employee_id: e.employeeId,
    p_respuestas: e.filas.map(f => ({ orden: f.orden, valor: f.valor, texto: f.texto })),
    p_contacto: e.contacto,
  })
  if (error) {
    // Los mensajes conocidos ya están escritos para la persona; cualquier otro (un check, una FK,
    // un fallo de red) se reemplaza: no se filtran nombres de tablas ni de restricciones.
    if (MENSAJES_PARA_LA_PERSONA.has(error.message)) return { ok: false, error: error.message }
    console.error('rrhh_pulse_responder falló:', error.message)
    return { ok: false, error: ERROR_GENERICO }
  }
  return { ok: true }
}
