import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { TipoPorHoras } from './horas'

/**
 * La ausencia de un permiso por horas: una fila de `rrhh_ausencias` para el día, con su franja.
 * La escriben la salida por trabajo al registrarse (Task 4) y la diligencia al aprobarla el jefe
 * (Task 5).
 *
 * `upsert` con `ignoreDuplicates` sobre el índice de 4 columnas: un reintento no falla ni duplica, y
 * dos franjas distintas del mismo día conviven. `periodo_id` nulo: no consume saldo.
 *
 * Devuelve si se escribió. Nunca el mensaje de la base: el llamador responde con un texto fijo.
 */
export async function escribirAusenciasPorHoras(a: {
  solicitudId: string
  employeeId: string
  tipo: TipoPorHoras
  fecha: string
  horaDesde: string
  horaHasta: string
  registradoPorEmail: string
}): Promise<boolean> {
  const { error } = await getSupabase()
    .from('rrhh_ausencias')
    .upsert(
      [{
        employee_id: a.employeeId,
        fecha: a.fecha,
        tipo: a.tipo,
        hora_desde: a.horaDesde,
        hora_hasta: a.horaHasta,
        origen: 'solicitud',
        solicitud_id: a.solicitudId,
        periodo_id: null,
        registrado_por_email: a.registradoPorEmail,
      }],
      { onConflict: 'employee_id,fecha,tipo,hora_desde', ignoreDuplicates: true },
    )
  return !error
}
