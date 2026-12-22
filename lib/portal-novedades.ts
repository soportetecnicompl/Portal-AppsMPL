import 'server-only'
import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms, miColaboradorId } from '@/lib/rrhh/guard'
import { contarPendientesDe } from '@/lib/rrhh/pendientes-server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { clienteConAmbito } from '@/lib/empresas/cliente'

/**
 * Las novedades de cada módulo, para el punto de la tarjeta del catálogo de portales.
 *
 * El punto avisa de que hay algo que atender: SOLO se pinta con novedades, no es decoración. Un
 * módulo sin una señal propia no aparece en este mapa y su tarjeta no lleva punto, que es lo
 * correcto: un punto sin significado se aprende a ignorar y entonces tampoco avisa cuando importa.
 *
 * Qué cuenta como novedad en cada uno:
 *  - `rrhh`: lo mismo que el número de la campana (lo que hay por resolver más las encuestas Pulse
 *    sin responder), para que la tarjeta y la campana no se contradigan.
 *  - `it-manager`: los tickets ESCALADOS. Los abiertos siempre hay, y un punto siempre encendido no
 *    avisa de nada; escalado es lo que alguien decidió que no podía esperar.
 *
 * NUNCA lanza ni tumba el catálogo: es un adorno de la pantalla de entrada, y cada señal que falla
 * cuenta 0 y se registra. Solo se calcula para los módulos a los que la persona tiene acceso
 * (`ids`); las guardas de cada módulo vuelven a comprobarlo de todos modos.
 */
export async function novedadesPorPortal(ids: ReadonlySet<string>): Promise<Record<string, number>> {
  const [rrhh, it] = await Promise.all([
    ids.has('rrhh') ? novedadesDeRrhh() : Promise.resolve(0),
    ids.has('it-manager') ? novedadesDeIT() : Promise.resolve(0),
  ])
  const mapa: Record<string, number> = {}
  if (rrhh > 0) mapa.rrhh = rrhh
  if (it > 0) mapa['it-manager'] = it
  return mapa
}

async function novedadesDeRrhh(): Promise<number> {
  try {
    const contexto = await requireRrhhPerms()
    const miId = await miColaboradorId(contexto.email)
    return await contarPendientesDe(contexto, miId, fechaEnHonduras())
  } catch (e) {
    console.error('[novedades] RRHH:', e instanceof Error ? e.message : 'error desconocido')
    return 0
  }
}

async function novedadesDeIT(): Promise<number> {
  try {
    const { ambito } = await requireITManagerPerms()
    // Conteo sin traer filas: es la pantalla de entrada y no debe leer la tabla de tickets entera.
    const { count } = await clienteConAmbito(ambito)
      .tabla('tickets', '*', { count: 'exact', head: true })
      .eq('status', 'escalado')
    return count ?? 0
  } catch (e) {
    console.error('[novedades] IT Manager:', e instanceof Error ? e.message : 'error desconocido')
    return 0
  }
}
