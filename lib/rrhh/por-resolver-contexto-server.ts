import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import type { Alcance } from '@/lib/rrhh/alcance'
import { getSaldoParaPantalla } from '@/lib/rrhh/saldo-pantalla'
import { getAusenciasDelRango } from '@/lib/rrhh/solicitudes'
import { coincidenciasDe, type ContextoSolicitud, type FilaEquipo, type ItemPorResolver } from '@/lib/rrhh/por-resolver-equipo'

/** Techo de saldos que se calculan para la franja: cada uno es una lectura. */
const MAXIMO_SALDOS = 12

/**
 * Lo que ayuda a decidir cada solicitud de «Por resolver de tu equipo»: el saldo de la persona y
 * quién más de su equipo falta en esas fechas. Es contexto, no una regla: si algo no se puede leer
 * esa pista simplemente no sale, y la franja y sus botones siguen igual. Nunca lanza.
 */
export async function contextoDeItems(
  ctx: { ambito: Ambito; alcance: Alcance },
  items: readonly ItemPorResolver<FilaEquipo>[],
  hoy: string,
): Promise<Record<string, ContextoSolicitud>> {
  if (items.length === 0) return {}
  const { ambito, alcance } = ctx

  const desde = items.reduce((m, i) => (i.solicitud.desde < m ? i.solicitud.desde : m), items[0]!.solicitud.desde)
  const hasta = items.reduce((m, i) => (i.solicitud.hasta > m ? i.solicitud.hasta : m), items[0]!.solicitud.hasta)

  const idsConSaldo = [...new Set(
    items.filter(i => i.solicitud.tipo === 'vacaciones' && i.solicitud.employee_id).map(i => i.solicitud.employee_id!),
  )].slice(0, MAXIMO_SALDOS)

  const [ausencias, saldos] = await Promise.all([
    getAusenciasDelRango(ambito, alcance, desde, hasta).catch((e: unknown) => {
      console.error('[por-resolver] no se pudieron leer las ausencias para las coincidencias:', e instanceof Error ? e.message : 'error desconocido')
      return []
    }),
    Promise.all(idsConSaldo.map(async id => [id, (await getSaldoParaPantalla(ambito, alcance, id, hoy))?.saldo.disponible ?? null] as const)),
  ])
  const saldoDe = new Map(saldos)

  const salida: Record<string, ContextoSolicitud> = {}
  for (const { solicitud: s } of items) {
    salida[s.id] = {
      saldoDisponible: s.tipo === 'vacaciones' && s.employee_id ? saldoDe.get(s.employee_id) ?? null : null,
      coinciden: coincidenciasDe(s, ausencias),
    }
  }
  return salida
}
