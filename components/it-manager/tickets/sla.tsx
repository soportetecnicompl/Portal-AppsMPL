'use client'

import { useMemo } from 'react'
import { CalendarX, CheckCircle, XCircle, AlertTriangle, Clock, Timer, BarChart3, Zap } from 'lucide-react'
import { getSlaInfo, slaComplianceStats } from '@/lib/it-manager/sla'
import { fechaEnHonduras } from '@/lib/it-manager/fechas'
import { aniosIncompletos } from '@/lib/rrhh/habiles'
import type { Ticket } from '@/lib/it-manager/types'

/**
 * Los feriados bajan como props desde la página: el SLA corre en horario laboral (L-V 8:30-17:30) y
 * se detiene en ellos, y estos componentes son de cliente, así que no pueden leerlos de la base.
 */
export function SlaBadge({ ticket, feriados }: { ticket: Ticket; feriados: ReadonlySet<string> }) {
  const info = getSlaInfo(ticket, feriados)
  const isFinished = ticket.status === 'resuelto' || ticket.status === 'cancelado'

  if (isFinished) {
    if (info.resolvedOnTime === true)  return <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-success-10 text-success-150 border border-success-150/20"><CheckCircle className="w-3 h-3" strokeWidth={2} aria-hidden /> En SLA</span>
    if (info.resolvedOnTime === false) return <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-error-10 text-error-150 border border-error-100/20"><XCircle className="w-3 h-3" strokeWidth={2} aria-hidden /> Fuera SLA</span>
    return null
  }

  const cls =
    info.status === 'breached' ? 'bg-error-10 text-error-150 border-error-100/20 animate-pulse' :
    info.status === 'warning'  ? 'bg-warning-10 text-warning-150 border-warning-150/20' :
                                 'bg-page text-ink-60 border-brand-10'

  const Icon = info.status === 'breached' ? AlertTriangle : info.status === 'warning' ? Clock : Timer

  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cls}`}>
      <Icon className="w-3 h-3" strokeWidth={2} aria-hidden /> {info.label}
    </span>
  )
}

interface DashboardProps {
  tickets: Ticket[]
  feriados: ReadonlySet<string>
  /** Los años que tienen cargados los feriados MÓVILES. Ver resumirFeriados. */
  aniosConMoviles: number[]
}

export function SLADashboard({ tickets, feriados, aniosConMoviles }: DashboardProps) {
  const stats = slaComplianceStats(tickets, feriados)
  const activeTotal = stats.ok + stats.warning + stats.breached

  /**
   * Los años sin feriados cargados, desde el ticket más viejo hasta hoy.
   *
   * Mismo criterio que RRHH: avisar en vez de calcular en silencio con datos incompletos. Un año sin
   * feriados acorta el plazo de todos los tickets de esa semana y el número sale plausible.
   *
   * Lo que esto NO detecta: un año a medias. La semilla carga sólo los feriados FIJOS, así que 2026
   * figura cargado aunque le falte la Semana Santa.
   */
  const faltantes = useMemo(() => {
    if (tickets.length === 0) return []
    const masViejo = tickets.reduce((a, t) => (t.created_at < a ? t.created_at : a), tickets[0].created_at)
    return aniosIncompletos(masViejo.slice(0, 10), fechaEnHonduras(), new Set(aniosConMoviles))
  }, [tickets, aniosConMoviles])

  return (
    <>
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
      {/* Vencidos */}
      <div className={`rounded-md border p-3.5 ${stats.breached > 0 ? 'bg-error-10 border-error-100/20' : 'bg-ink-0 border-brand-10'}`}>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-ink-60 uppercase tracking-wide">Vencidos</span>
          <AlertTriangle className="w-5 h-5 text-ink-60" strokeWidth={2} aria-hidden />
        </div>
        <p className={`text-2xl font-black ${stats.breached > 0 ? 'text-error-150' : 'text-ink-40'}`}>{stats.breached}</p>
        <p className="text-[10px] text-ink-60 mt-0.5">tickets activos fuera de SLA</p>
      </div>

      {/* En riesgo */}
      <div className={`rounded-md border p-3.5 ${stats.warning > 0 ? 'bg-warning-10 border-warning-150/20' : 'bg-ink-0 border-brand-10'}`}>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-ink-60 uppercase tracking-wide">En riesgo</span>
          <Clock className="w-5 h-5 text-ink-60" strokeWidth={2} aria-hidden />
        </div>
        <p className={`text-2xl font-black ${stats.warning > 0 ? 'text-warning-150' : 'text-ink-40'}`}>{stats.warning}</p>
        <p className="text-[10px] text-ink-60 mt-0.5">menos del 25% del tiempo</p>
      </div>

      {/* Cumplimiento histórico */}
      <div className="rounded-md border bg-ink-0 border-brand-10 p-3.5">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-ink-60 uppercase tracking-wide">Cumplimiento</span>
          <BarChart3 className="w-5 h-5 text-ink-60" strokeWidth={2} aria-hidden />
        </div>
        {stats.compliancePct !== null ? (
          <>
            <p className={`text-2xl font-black ${stats.compliancePct >= 80 ? 'text-success-150' : stats.compliancePct >= 60 ? 'text-warning-150' : 'text-error-150'}`}>
              {stats.compliancePct}%
            </p>
            <div className="h-1 bg-ink-10 rounded-full mt-1.5 mb-0.5 overflow-hidden">
              <div className={`h-full rounded-full transition-all ${stats.compliancePct >= 80 ? 'bg-success-100' : stats.compliancePct >= 60 ? 'bg-warning-100' : 'bg-error-100'}`}
                style={{ width: `${stats.compliancePct}%` }} />
            </div>
            <p className="text-[10px] text-ink-60">{stats.resolvedOnTime} de {stats.resolvedOnTime + stats.resolvedOffTime} resueltos</p>
          </>
        ) : (
          <><p className="text-2xl font-black text-ink-40">—</p><p className="text-[10px] text-ink-60">Sin tickets resueltos</p></>
        )}
      </div>

      {/* Tiempo promedio resolución */}
      <div className="rounded-md border bg-ink-0 border-brand-10 p-3.5">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-ink-60 uppercase tracking-wide">Prom. resolución</span>
          <Zap className="w-5 h-5 text-ink-60" strokeWidth={2} aria-hidden />
        </div>
        <p className={`text-2xl font-black ${stats.avgResolutionLabel ? 'text-brand' : 'text-ink-40'}`}>
          {stats.avgResolutionLabel ?? '—'}
        </p>
        {stats.resueltosSinFecha > 0 && (
          <p className="text-[10px] text-warning-150 mt-0.5">
            {stats.resueltosSinFecha} resuelto(s) sin fecha registrada
          </p>
        )}
        <p className="text-[10px] text-ink-60 mt-0.5">
          {activeTotal > 0 ? `${activeTotal} activos` : 'Sin activos'}
          {' · '}
          <span className="font-medium">critica≤2h alta≤8h media≤24h</span>
          {' laborales'}
        </p>
      </div>
    </div>

    <p className="text-[11px] text-ink-60 -mt-3 mb-5">
      El SLA corre en horario laboral: lunes a viernes de 8:30 a 17:30, sin feriados.
      {faltantes.length > 0 && (
        <span className="text-warning-150 font-medium">
          {' · '}
          <CalendarX className="w-3 h-3 inline-block mr-0.5 -mt-0.5" strokeWidth={2} aria-hidden />
          Sin feriados cargados de {faltantes.join(', ')}: esos plazos pueden salir cortos
        </span>
      )}
    </p>
    </>
  )
}
