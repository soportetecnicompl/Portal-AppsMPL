import 'server-only'
import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { cargarAsignacionPropia, type AsignacionPropia } from './mis-evaluaciones-server'
import { puedeResponder } from './respuestas'

/**
 * El guard de titularidad de las acciones de quien responde («Mis evaluaciones»). Vive acá y no en el
 * archivo `'use server'` porque un archivo así solo exporta funciones `async` de acción.
 *
 * ── Ningún permiso habilita esto ──
 * Lo habilita SER el evaluador de la asignación, resuelto contra el padrón por el correo de la sesión
 * (la misma resolución que `getCuestionario`: `cargarAsignacionPropia`). El ámbito sale de la empresa
 * de la PERSONA, nunca de una entrada, y la asignación se pide a la base con `evaluador_id = la
 * persona` y se vuelve a comprobar en memoria. Una asignación ajena, de otra empresa o inexistente es
 * el mismo «no existe»: no se distingue para no revelar qué ids existen. Un administrador no responde
 * por nadie.
 *
 * Además exige el ciclo abierto (`puedeResponder`, con la fecha de hoy en Honduras). El estado de la
 * asignación (`enviada`) lo decide cada acción: guardar lo rechaza, editar lo exige.
 */

export type Fallo = { ok: false; error: string }

export const NO_ES_TUYA: Fallo = { ok: false, error: 'No encontramos esa evaluación entre las tuyas' }
export const CICLO_CERRADO: Fallo = {
  ok: false,
  error: 'El ciclo de evaluación ya no está abierto: solo puedes consultar tus respuestas',
}
export const FIRMADA: Fallo = { ok: false, error: 'Esta evaluación ya se firmó y no se puede cambiar' }

export async function exigirMiAsignacion(
  asignacionId: unknown,
  opciones: { conRespuestas: boolean },
): Promise<({ ok: true } & AsignacionPropia) | Fallo> {
  const { email } = await requireRrhhPerms()
  if (typeof asignacionId !== 'string') return NO_ES_TUYA

  const propia = await cargarAsignacionPropia(email, asignacionId, opciones)
  if (!propia) return NO_ES_TUYA

  // `firmada` lo activa la parte 3 (cierre por firma); hoy nada se firma.
  const decision = puedeResponder(
    { estado: propia.asignacion.estado },
    { estado: propia.estadoCiclo, cierre: propia.ciclo.cierre },
    fechaEnHonduras(),
    false,
  )
  if (!decision.ok) return decision.motivo === 'firmada' ? FIRMADA : CICLO_CERRADO

  return { ok: true, ...propia }
}
