import { velarAjenas } from '../calendario'

/**
 * Vela los tipos sensibles de las ausencias según el alcance de quien mira, y FALLA CERRADO.
 *
 * - 'todos' (roles de RRHH): ven los tipos reales; se devuelve una copia sin velar.
 * - 'equipo' y 'propio': SIEMPRE se vela. Si falta el id propio se pasa una cadena vacía: ninguna
 *   fila coincide, así que todo lo sensible queda velado. Un id nulo con alcance de equipo solo
 *   puede ser un error de quien llama, y el error no debe publicar tipos reales.
 */
export function velarSegunAlcance<T extends { employee_id: string; tipo: string }>(
  ausencias: readonly T[],
  alcanceTipo: 'todos' | 'equipo' | 'propio',
  miEmployeeId: string | null,
): T[] {
  if (alcanceTipo === 'todos') return [...ausencias]
  return velarAjenas(ausencias, miEmployeeId ?? '')
}
