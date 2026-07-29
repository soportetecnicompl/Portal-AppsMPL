import { getTickets } from '@/lib/it-manager/ticket-queries'
import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { TicketsView } from '@/components/it-manager/tickets-view'

export default async function TicketsPage() {
  const [tickets, employees, assets, licenses] = await Promise.all([
    getTickets(),
    getEmployees(),
    getAssets(),
    getLicenses(),
  ])

  const open     = tickets.filter(t => t.status === 'abierto').length
  const progress = tickets.filter(t => t.status === 'en_progreso').length
  const pending  = tickets.filter(t => t.status === 'pendiente').length
  const escalated = tickets.filter(t => t.status === 'escalado').length

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Tickets de Soporte</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          {tickets.length} total ·{' '}
          {open > 0 && <span className="text-info-150 font-medium">{open} abiertos</span>}
          {open > 0 && (progress > 0 || pending > 0 || escalated > 0) && ' · '}
          {progress > 0 && <span className="text-warning-150 font-medium">{progress} en progreso</span>}
          {progress > 0 && (pending > 0 || escalated > 0) && ' · '}
          {pending > 0 && <span className="text-warning-150 font-medium">{pending} pendientes</span>}
          {pending > 0 && escalated > 0 && ' · '}
          {escalated > 0 && <span className="text-error-150 font-medium">{escalated} escalados</span>}
        </p>
      </div>
      <TicketsView
        tickets={tickets}
        employees={employees}
        assets={assets}
        licenses={licenses}
      />
    </div>
  )
}
