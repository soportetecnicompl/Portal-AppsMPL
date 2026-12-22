import 'server-only'
import type { ContextoRrhh } from '@/lib/rrhh/guard'
import { accionesDeSolicitudes } from '@/lib/rrhh/permisos-guiado/acciones-server'
import { estaAtrasada } from '@/lib/rrhh/grupos-solicitudes'
import { getSolicitudes } from '@/lib/rrhh/solicitudes'

/**
 * Cuántas solicitudes llevan más de 3 días con una jefatura, para el aviso de «Por atender».
 *
 * Solo las que de verdad esperan a una jefatura: si RRHH puede aprobar la etapa del jefe (no hay
 * jefe vigente) la solicitud no espera a nadie más y no cuenta. NUNCA lanza: es un aviso, y que
 * falle una lectura no debe tumbar la pantalla; devuelve `null` si no se pudo contar.
 */
export async function contarAtrasadas(ctx: ContextoRrhh, hoy: string): Promise<number | null> {
  try {
    const pendientes = await getSolicitudes(ctx.ambito, ctx.alcance, { estado: 'pendiente' })
    const candidatas = pendientes.filter(s => estaAtrasada(s, hoy))
    if (candidatas.length === 0) return 0
    const { porId, incompleto } = await accionesDeSolicitudes(ctx, candidatas, hoy)
    // Sin poder comprobar la cadena de mando no se afirma nada.
    if (incompleto) return null
    return candidatas.filter(s => !porId[s.id]?.acciones.includes('aprobar_jefe')).length
  } catch (e) {
    console.error(`[pendientes] no se pudo contar las atrasadas: ${e instanceof Error ? e.message : 'error desconocido'}`)
    return null
  }
}
