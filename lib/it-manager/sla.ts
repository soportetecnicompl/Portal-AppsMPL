import type { Ticket, TicketPriority } from './types'

export const SLA_HOURS: Record<TicketPriority, number> = {
  critica: 2,
  alta:    8,
  media:   24,
  baja:    72,
}

export type SlaStatus = 'ok' | 'warning' | 'breached'

export interface SlaInfo {
  status: SlaStatus
  remainingMs: number
  label: string
  resolvedOnTime?: boolean
}

export function getSlaInfo(ticket: Ticket): SlaInfo {
  const created    = new Date(ticket.created_at).getTime()
  const totalMs    = SLA_HOURS[ticket.priority] * 3_600_000
  const deadlineMs = created + totalMs

  if (ticket.status === 'resuelto' || ticket.status === 'cancelado') {
    const resolvedAt     = ticket.resolved_at ? new Date(ticket.resolved_at).getTime() : Date.now()
    const resolvedOnTime = resolvedAt <= deadlineMs
    return {
      status: resolvedOnTime ? 'ok' : 'breached',
      remainingMs: deadlineMs - resolvedAt,
      label: resolvedOnTime ? 'Resuelto en SLA' : 'Resuelto fuera de SLA',
      resolvedOnTime,
    }
  }

  const now         = Date.now()
  const remainingMs = deadlineMs - now
  const pct         = remainingMs / totalMs

  const status: SlaStatus = remainingMs <= 0 ? 'breached' : pct < 0.25 ? 'warning' : 'ok'

  const absMs = Math.abs(remainingMs)
  const h     = Math.floor(absMs / 3_600_000)
  const m     = Math.floor((absMs % 3_600_000) / 60_000)

  const label =
    remainingMs <= 0
      ? h > 0 ? `Vencido hace ${h}h` : `Vencido hace ${m}m`
      : h > 0 ? `${h}h restantes`    : `${m}m restantes`

  return { status, remainingMs, label }
}

export function slaComplianceStats(tickets: Ticket[]) {
  const active = tickets.filter(t => t.status !== 'resuelto' && t.status !== 'cancelado')

  // Solo los resueltos CON fecha entran en las métricas de tiempo: un
  // 'resuelto' sin `resolved_at` (dato heredado o editado a mano en la BD)
  // producía NaN en el promedio.
  const resolved          = tickets.filter(t => t.status === 'resuelto')
  const resolvedConFecha  = resolved.filter(t => !!t.resolved_at)
  const resueltosSinFecha = resolved.length - resolvedConFecha.length

  const breached = active.filter(t => getSlaInfo(t).status === 'breached').length
  const warning  = active.filter(t => getSlaInfo(t).status === 'warning').length
  const ok       = active.filter(t => getSlaInfo(t).status === 'ok').length

  const resolvedOnTime  = resolvedConFecha.filter(t => getSlaInfo(t).resolvedOnTime === true).length
  const resolvedOffTime = resolvedConFecha.filter(t => getSlaInfo(t).resolvedOnTime === false).length

  const compliancePct = resolvedConFecha.length > 0
    ? Math.round((resolvedOnTime / resolvedConFecha.length) * 100)
    : null

  const avgResolutionMs = resolvedConFecha.length > 0
    ? resolvedConFecha.reduce((sum, t) => {
        return sum + (new Date(t.resolved_at as string).getTime() - new Date(t.created_at).getTime())
      }, 0) / resolvedConFecha.length
    : null

  const avgResolutionLabel = avgResolutionMs !== null
    ? avgResolutionMs > 3_600_000
      ? `${(avgResolutionMs / 3_600_000).toFixed(1)}h`
      : `${Math.round(avgResolutionMs / 60_000)}m`
    : null

  return {
    breached, warning, ok,
    resolvedOnTime, resolvedOffTime,
    resueltosSinFecha,
    compliancePct, avgResolutionLabel,
  }
}
