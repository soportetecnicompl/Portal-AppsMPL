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
  /** Opcionales: sin ellos la fila se pinta igual, solo que sin motivo ni contexto. */
  employee_id?: string
  motivo?: string
}

/**
 * Lo que ayuda a decidir una solicitud y no está en la solicitud: cuánto saldo de vacaciones le
 * quedaría a la persona y quién más de su equipo falta en esas fechas. Lo arma el servidor; acá solo
 * se describe y se redacta.
 */
export interface ContextoSolicitud {
  /** Días disponibles ANTES de aprobar. `null` si no aplica (no es vacaciones) o no se pudo calcular. */
  saldoDisponible: number | null
  /** Nombres de las otras personas del equipo con ausencia en el rango, sin repetir y ordenados. */
  coinciden: string[]
}

/** Quiénes más del equipo faltan entre `desde` y `hasta`, sin contar a la propia persona. */
export function coincidenciasDe(
  s: { employee_id?: string; desde: string; hasta: string },
  ausencias: readonly { employee_id: string; fecha: string; colaborador: string }[],
): string[] {
  const nombres = new Set<string>()
  for (const a of ausencias) {
    if (a.employee_id === s.employee_id) continue
    if (a.fecha < s.desde || a.fecha > s.hasta) continue
    nombres.add(a.colaborador)
  }
  return [...nombres].sort((x, y) => x.localeCompare(y, 'es'))
}

/** «Coincide con Ana», «Coincide con Ana y Luis», «Coincide con Ana, Luis y 2 más». */
export function textoCoincidencias(nombres: readonly string[]): string {
  if (nombres.length === 0) return ''
  if (nombres.length === 1) return `Coincide con ${nombres[0]}`
  if (nombres.length === 2) return `Coincide con ${nombres[0]} y ${nombres[1]}`
  return `Coincide con ${nombres[0]}, ${nombres[1]} y ${nombres.length - 2} más`
}

/**
 * Lo que le quedaría de saldo si se aprueba, o `null` si no hay con qué decirlo (sin saldo calculado
 * o sin días contados). Negativo = la solicitud excede lo que tiene.
 */
export function saldoTrasAprobar(saldoDisponible: number | null, dias: number | null): number | null {
  if (saldoDisponible === null || dias === null) return null
  return saldoDisponible - dias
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
