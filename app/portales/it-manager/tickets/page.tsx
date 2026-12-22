import { getTickets } from '@/lib/it-manager/ticket-queries'
import { getFeriados } from '@/lib/rrhh/solicitudes'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { TicketsView } from '@/components/it-manager/tickets-view'
import { esConsolidado } from '@/lib/empresas/ambito'

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ nuevo?: string }> }) {
  const { nuevo } = await searchParams
  const { ambito, empresas } = await requireITManagerPerms()

  // Los catálogos de empleados, equipos y licencias ya no se precargan aquí:
  // solo servían para los `<select>` de los modales, y ahora se piden a
  // /api/it-manager/catalogos cuando se abre uno.
  //
  // Los feriados sí: el SLA corre en horario laboral y se detiene en ellos
  // (issue #13). Se leen de `rrhh_feriados` —los feriados son datos, no un
  // algoritmo— y bajan como props porque la vista es un componente cliente.
  // Un fallo acá NO se traga: sin feriados los plazos salen cortos, y es mejor
  // que la pantalla lo diga que calcular mal en silencio.
  const [tickets, feriados] = await Promise.all([getTickets(ambito), getFeriados()])

  const open      = tickets.filter(t => t.status === 'abierto').length
  const progress  = tickets.filter(t => t.status === 'en_progreso').length
  const pending   = tickets.filter(t => t.status === 'pendiente').length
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
        feriados={[...feriados.fechas]}
        aniosConMoviles={[...feriados.aniosConMoviles]}
        empresas={empresas}
        consolidado={esConsolidado(ambito)}
        abrirCrear={nuevo === '1'}
      />
    </div>
  )
}
