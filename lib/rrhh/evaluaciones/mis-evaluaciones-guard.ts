import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getFilasCiclos } from './ciclos-server'
import { laMasReciente, validarNotas } from './firma'
import {
  UUID, cargarAsignacionPropia, leerAutoDe, leerRecibidasEnviadas, quienConsulta,
  type AsignacionPropia, type FilaAsignacionMia,
} from './mis-evaluaciones-server'
import { puedeResponder } from './respuestas'

/**
 * Los guards de titularidad de las acciones de «Mis evaluaciones». Viven acá y no en los archivos
 * `'use server'` porque un archivo así solo exporta funciones `async` de acción.
 *
 * ── Ningún permiso habilita esto ──
 * `exigirMiAsignacion` lo habilita SER el evaluador de la asignación, resuelto contra el padrón por el
 * correo de la sesión (la misma resolución que `getCuestionario`: `cargarAsignacionPropia`).
 * `exigirMiRecibida` lo habilita SER el evaluado de una evaluación hacia abajo (`equipo`) enviada. El
 * ámbito sale de la empresa de la PERSONA, nunca de una entrada, y la asignación se pide a la base
 * acotada a la persona y se vuelve a comprobar en memoria. Una asignación ajena, de otra empresa o
 * inexistente es el mismo «no existe»: no se distingue para no revelar qué ids existen. Un
 * administrador no responde ni firma por nadie.
 *
 * `exigirMiAsignacion` además exige el ciclo abierto y que la firma no la haya dejado fija
 * (`puedeResponder`, con la fecha de hoy en Honduras). El estado de la asignación (`enviada`) lo
 * decide cada acción: guardar lo rechaza, editar lo exige.
 */

export type Fallo = { ok: false; error: string }

export const NO_ES_TUYA: Fallo = { ok: false, error: 'No encontramos esa evaluación entre las tuyas' }
export const CICLO_CERRADO: Fallo = {
  ok: false,
  error: 'El ciclo de evaluación ya no está abierto: solo puedes consultar tus respuestas',
}
export const FIRMADA: Fallo = { ok: false, error: 'Esta evaluación ya se firmó y no se puede cambiar' }
export const NOTAS_NO_APLICAN: Fallo = {
  ok: false,
  error: 'El comentario y el plan de acción solo van en la evaluación que haces a alguien de tu equipo',
}

export async function exigirMiAsignacion(
  asignacionId: unknown,
  opciones: { conRespuestas: boolean },
): Promise<({ ok: true } & AsignacionPropia) | Fallo> {
  const { email } = await requireRrhhPerms()
  if (typeof asignacionId !== 'string') return NO_ES_TUYA

  const propia = await cargarAsignacionPropia(email, asignacionId, { ...opciones, conBloqueoPorFirma: true })
  if (!propia) return NO_ES_TUYA

  const decision = puedeResponder(
    { estado: propia.asignacion.estado },
    { estado: propia.estadoCiclo, cierre: propia.ciclo.cierre },
    fechaEnHonduras(),
    propia.bloqueadaPorFirma,
  )
  if (!decision.ok) return decision.motivo === 'firmada' ? FIRMADA : CICLO_CERRADO

  return { ok: true, ...propia }
}

/**
 * Las columnas de las notas de la jefatura a escribir, validadas con `validarNotas` (recortadas,
 * máximo 2000). Solo va la clave que vino en la entrada: guardar el comentario al salir de su campo
 * no borra el plan de acción. Nunca lanza ante tipos raros.
 */
export function columnasDeNotas(
  entrada: unknown,
): { ok: true; cambios: { comentario_jefatura?: string; plan_accion?: string } } | Fallo {
  const v = validarNotas(entrada)
  if (!v.ok) return { ok: false, error: v.error }
  const vino = (clave: string) =>
    entrada !== null && typeof entrada === 'object' && (entrada as Record<string, unknown>)[clave] !== undefined
  const cambios: { comentario_jefatura?: string; plan_accion?: string } = {}
  if (vino('comentario')) cambios.comentario_jefatura = v.notas.comentario
  if (vino('plan')) cambios.plan_accion = v.notas.plan
  return { ok: true, cambios }
}

export interface MiRecibida {
  email: string
  yoId: string
  empresaId: string
  ambito: Ambito
  fila: FilaAsignacionMia
  estadoCiclo: 'borrador' | 'abierto' | 'cerrado'
  esLaMasReciente: boolean
  autoevaluacionEnviada: boolean
}

/**
 * La evaluación hacia abajo ENVIADA donde la persona de la sesión es la evaluada, con lo que hace falta
 * para decidir si puede firmarla, todo leído en el servidor. Solo usa `leerRecibidasEnviadas` (`equipo`
 * con `evaluado_id` = la persona) y `leerAutoDe` (su autoevaluación): nunca toca una asignación `lider`
 * ni lee respuestas. Ajena, de otra empresa, de otro tipo, no enviada o inexistente → `NO_ES_TUYA`.
 */
export async function exigirMiRecibida(asignacionId: unknown): Promise<({ ok: true } & MiRecibida) | Fallo> {
  const { email } = await requireRrhhPerms()
  if (typeof asignacionId !== 'string' || !UUID.test(asignacionId)) return NO_ES_TUYA
  const quien = await quienConsulta(email)
  if (!quien) return NO_ES_TUYA
  const { yoId, empresaId, ambito } = quien

  const enviadas = await leerRecibidasEnviadas(ambito, empresaId, yoId)
  const fila = enviadas.find(a => a.id === asignacionId)
  if (!fila) return NO_ES_TUYA

  const ciclo = (await getFilasCiclos(ambito)).find(c => c.id === fila.ciclo_id && c.empresa_id === empresaId)
  if (!ciclo) return NO_ES_TUYA

  const masReciente = laMasReciente(enviadas.filter(a => a.ciclo_id === fila.ciclo_id)
    .map(a => ({ id: a.id, estado: a.estado, enviadaEl: a.enviada_el })))
  const auto = await leerAutoDe(ambito, empresaId, yoId, fila.ciclo_id)

  return {
    ok: true, email, yoId, empresaId, ambito, fila,
    estadoCiclo: ciclo.estado,
    esLaMasReciente: fila.id === masReciente,
    autoevaluacionEnviada: auto?.estado === 'enviada',
  }
}
