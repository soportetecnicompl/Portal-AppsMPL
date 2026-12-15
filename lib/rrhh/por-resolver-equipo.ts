import { esTipoGuiado, siguienteTrasJefe } from './permisos-guiado/etapas'
import type { AccionesSolicitud } from './permisos-guiado/acciones'
import type { EstadoSolicitud } from './estados-solicitud'

/**
 * La franja «Por resolver de tu equipo» del Inicio de la jefatura.
 *
 * Módulo PURO. Elige, de las solicitudes pendientes del equipo, las que ESTA persona puede aprobar
 * ahora como jefe, y las ordena con la más vieja primero. No decide permisos: usa lo que ya
 * calculó `accionesDeSolicitudes` (las mismas reglas que validan las acciones), así que la franja
 * no ofrece nada que la acción después niegue.
 */
export interface FilaEquipo {
  id: string
  tipo: string
  estado: EstadoSolicitud
  flujo?: number
  desde: string
  hasta: string
  dias_habiles: number | null
  created_at: string
  colaborador: string
}

export interface ItemPorResolver<T extends FilaEquipo> {
  solicitud: T
  /** `true` si al aprobar pasa a RRHH; `false` si con la jefatura queda resuelta (la diligencia). */
  pasaARrhh: boolean
  /** Días que lleva esperando a la jefatura. */
  diasEsperando: number
}

export interface PorResolverEquipo<T extends FilaEquipo> {
  /** Las guiadas que esta persona puede aprobar como jefe, con sus botones en la misma fila. */
  items: ItemPorResolver<T>[]
  /** Las pendientes de una sola etapa: no llevan botones aquí, se resuelven en la bandeja. */
  enBandeja: number
}

/** Días enteros entre la fecha de creación (ISO) y hoy ('AAAA-MM-DD'), sin pasar por zona horaria. */
export function diasEsperando(creada: string, hoy: string): number {
  const [ya, ma, da] = creada.slice(0, 10).split('-').map(Number)
  const [yb, mb, db] = hoy.split('-').map(Number)
  if (!ya || !ma || !da || !yb || !mb || !db) return 0
  const dias = Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000)
  return Math.max(0, dias)
}

export function porResolverDelEquipo<T extends FilaEquipo>(
  solicitudes: readonly T[],
  acciones: Record<string, AccionesSolicitud>,
  hoy: string,
): PorResolverEquipo<T> {
  const items: ItemPorResolver<T>[] = []
  let enBandeja = 0
  for (const s of solicitudes) {
    if (s.estado !== 'pendiente') continue
    if (s.flujo === 2 && esTipoGuiado(s.tipo)) {
      if (!acciones[s.id]?.acciones.includes('aprobar_jefe')) continue
      items.push({
        solicitud: s,
        pasaARrhh: siguienteTrasJefe(s.tipo) === 'pendiente_rrhh',
        diasEsperando: diasEsperando(s.created_at, hoy),
      })
    } else {
      enBandeja += 1
    }
  }
  items.sort((a, b) => a.solicitud.created_at.localeCompare(b.solicitud.created_at))
  return { items, enBandeja }
}
