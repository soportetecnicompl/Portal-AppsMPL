'use server'
import { revalidatePath } from 'next/cache'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { mensajeSinFilas } from '@/lib/empresas/escritura'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { EXPLICACION_NO_FIRMABLE, puedeFirmarEvaluacion, validarComentarioFirma } from './firma'
import {
  FIRMADA, NOTAS_NO_APLICAN, columnasDeNotas, exigirMiAsignacion, exigirMiRecibida, type Fallo,
} from './mis-evaluaciones-guard'

/**
 * Las acciones de la evaluación hacia abajo: las notas fijas de la jefatura y la firma de la persona.
 *
 * ── Quién ──
 * `guardarNotasJefatura` la hace el LÍDER sobre una asignación `equipo` donde él es el evaluador
 * (`exigirMiAsignacion`: ciclo abierto y no vencido, y no firmada). `firmarEvaluacionRecibida` la hace
 * la PERSONA EVALUADA (`exigirMiRecibida`: `equipo` enviada con `evaluado_id` = ella). La empresa, la
 * persona y el correo salen SIEMPRE de la sesión: del payload solo se toman los textos (`comentario`,
 * `plan`); cualquier otra clave (`empresa_id`, `evaluado_id`, `firmada_por_email`) se ignora.
 *
 * ── Condiciones en el UPDATE ──
 * Las lecturas previas deciden el mensaje, pero lo que impide escribir sobre una evaluación firmada
 * es la condición del propio UPDATE (`firmada_el is null`, y para firmar también `estado = 'enviada'`):
 * dos pestañas que firman a la vez dejan UNA sola firma y la otra recibe «ya se firmó».
 *
 * Este archivo solo exporta acciones async y nunca lee ni escribe asignaciones de evaluación al líder.
 */

const TABLA = 'rrhh_eval_asignaciones'
const SUJETO = 'La evaluación'

type Resultado<T = object> = ({ ok: true } & T) | Fallo

const YA_SE_FIRMO: Fallo = { ok: false, error: 'Esta evaluación ya se firmó' }
const ENTRADA_INVALIDA: Fallo = { ok: false, error: 'Los datos de la firma no son válidos' }

/**
 * Guarda el comentario y/o el plan de acción de la jefatura (al salir del campo). Solo la clave que
 * viene se escribe. Un solo UPDATE condicionado a que la persona no haya firmado.
 */
export async function guardarNotasJefatura(asignacionId: string, entrada: unknown): Promise<Resultado> {
  const propia = await exigirMiAsignacion(asignacionId, { conRespuestas: false })
  if (!propia.ok) return propia
  if (propia.asignacion.tipo !== 'equipo') return NOTAS_NO_APLICAN

  const notas = columnasDeNotas(entrada)
  if (!notas.ok) return notas
  if (Object.keys(notas.cambios).length === 0) return { ok: true }

  const error = await clienteConAmbito(propia.ambito).escribir(
    TABLA, propia.asignacion.id, notas.cambios, SUJETO,
    { tipo: 'equipo', evaluador_id: propia.yoId, firmada_el: null },
  )
  // Cero filas: la persona firmó entre la lectura y la escritura.
  if (error === mensajeSinFilas(SUJETO)) return FIRMADA
  if (error) return { ok: false, error: `No se pudieron guardar el comentario y el plan de acción: ${error}` }

  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true }
}

/**
 * La persona evaluada firma la evaluación que su líder le envió, con un comentario opcional. Solo la
 * más reciente del ciclo, solo con su autoevaluación enviada y nunca con el ciclo en borrador (con el
 * ciclo abierto o cerrado sí). Un solo UPDATE con `estado = 'enviada'` y `firmada_el is null`.
 */
export async function firmarEvaluacionRecibida(
  asignacionId: string,
  entrada: unknown,
): Promise<Resultado<{ firmadaEl: string }>> {
  const mia = await exigirMiRecibida(asignacionId)
  if (!mia.ok) return mia

  const decision = puedeFirmarEvaluacion({
    esElEvaluado: mia.fila.evaluado_id === mia.yoId,
    tipo: mia.fila.tipo,
    estado: mia.fila.estado,
    firmadaEl: mia.fila.firmada_el ?? null,
    esLaMasReciente: mia.esLaMasReciente,
    autoevaluacionEnviada: mia.autoevaluacionEnviada,
    estadoCiclo: mia.estadoCiclo,
  })
  if (!decision.ok) {
    return decision.motivo === 'ya_firmada' ? YA_SE_FIRMO : { ok: false, error: EXPLICACION_NO_FIRMABLE[decision.motivo] }
  }

  if (entrada !== undefined && (entrada === null || typeof entrada !== 'object' || Array.isArray(entrada))) {
    return ENTRADA_INVALIDA
  }
  const comentario = validarComentarioFirma((entrada as { comentario?: unknown } | undefined)?.comentario)
  if (!comentario.ok) return { ok: false, error: comentario.error }

  const firmadaEl = new Date().toISOString()
  const error = await clienteConAmbito(mia.ambito).escribir(
    TABLA,
    mia.fila.id,
    { firmada_el: firmadaEl, firmada_por_email: normalizarEmail(mia.email), comentario_colaborador: comentario.comentario },
    SUJETO,
    { tipo: 'equipo', evaluado_id: mia.yoId, estado: 'enviada', firmada_el: null },
  )
  // Cero filas: otra pestaña ya firmó (o la evaluación dejó de estar enviada).
  if (error === mensajeSinFilas(SUJETO)) return YA_SE_FIRMO
  if (error) return { ok: false, error: `No se pudo firmar: ${error}` }

  revalidatePath('/portales/rrhh/mis-evaluaciones', 'layout')
  return { ok: true, firmadaEl }
}
