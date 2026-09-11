'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Ticket as TicketIcon, User, Laptop, KeyRound, UserCog, Trash2 } from 'lucide-react'
import { deleteTicket } from '@/lib/it-manager/ticket-actions'
import { empName } from '@/lib/it-manager/types'
import type { Ticket, TicketType, TicketStatus, TicketPriority } from '@/lib/it-manager/types'
import { getSlaInfo } from '@/lib/it-manager/sla'
import { generarCsv } from '@/lib/csv'
import { usePerms } from './permission-context'
import { BotonCrear, BotonExportar, Toasts, useConfirm, useToast } from './ui'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { STATUS_META, PRIORITY_META, TYPE_META, timeAgo } from './tickets/meta'
import { SlaBadge, SLADashboard } from './tickets/sla'
import { TicketDetailModal } from './tickets/detalle-modal'
import { CreateTicketModal } from './tickets/crear-modal'
import { fechaHora } from '@/lib/formato'

// ─── Vista principal ───────────────────────────────────────────
interface Props {
  tickets: Ticket[]
  /** Feriados como fechas ISO. El SLA corre en horario laboral y se detiene en ellos (issue #13). */
  feriados: string[]
  /** Los años con los feriados MÓVILES cargados, para que el panel avise si falta alguno. */
  aniosConMoviles: number[]
  /** Para resolver el nombre de la empresa de cada ticket en el consolidado (§7). */
  empresas: Empresa[]
  /** `esConsolidado(ambito)`, resuelto en el servidor. Apaga el alta y enciende la empresa por fila. */
  consolidado: boolean
}

type StatusFilter = TicketStatus | 'todos' | 'activos'

export function TicketsView({ tickets, feriados, aniosConMoviles, empresas, consolidado }: Props) {
  const router = useRouter()
  const { canDelete, canTicket } = usePerms()
  const nombresEmpresa = useMemo(() => nombresDeEmpresa(empresas), [empresas])
  const empresaNombre = (t: Ticket) => nombresEmpresa.get(t.empresa_id) ?? 'Empresa desconocida'
  const [isPending, startTransition] = useTransition()
  const { toasts, show } = useToast()
  const { pedir, dialogo } = useConfirm()

  const feriadosSet = useMemo(() => new Set(feriados), [feriados])

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('activos')
  const [typeFilter, setTypeFilter] = useState<TicketType | ''>('')
  const [priorityFilter, setPriorityFilter] = useState<TicketPriority | ''>('')
  const [q, setQ] = useState('')

  const [detailTicket, setDetailTicket] = useState<Ticket | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const activeStatuses: TicketStatus[] = ['abierto', 'en_progreso', 'pendiente', 'escalado']

  const qNorm = q.trim().toLowerCase()

  const filtered = tickets.filter(t => {
    const matchStatus =
      statusFilter === 'todos' ? true :
      statusFilter === 'activos' ? activeStatuses.includes(t.status) :
      t.status === statusFilter
    const matchType = !typeFilter || t.type === typeFilter
    const matchPri  = !priorityFilter || t.priority === priorityFilter
    const matchQ    = !qNorm || [t.title, t.created_by, t.assigned_to, t.employee ? `${t.employee.first_name} ${t.employee.last_name}` : '']
      .some(v => v.toLowerCase().includes(qNorm))
    return matchStatus && matchType && matchPri && matchQ
  })

  function countFor(f: StatusFilter) {
    if (f === 'todos') return tickets.length
    if (f === 'activos') return tickets.filter(t => activeStatuses.includes(t.status)).length
    return tickets.filter(t => t.status === f).length
  }

  function handleDelete(t: Ticket) {
    pedir({
      titulo: `Eliminar ticket #${t.number}`,
      mensaje: `"${t.title}" se eliminará de forma permanente.`,
      consecuencias: ['Se eliminan también todos sus comentarios'],
      onConfirm: () => startTransition(async () => {
        const res = await deleteTicket(t.id)
        if (res.error) { show(res.error, false); return }
        show('Ticket eliminado')
        router.refresh()
      }),
    })
  }

  const statusTabs: { key: StatusFilter; label: string }[] = [
    { key: 'activos',     label: 'Activos'      },
    { key: 'todos',       label: 'Todos'        },
    { key: 'abierto',     label: 'Abierto'      },
    { key: 'en_progreso', label: 'En progreso'  },
    { key: 'pendiente',   label: 'Pendiente'    },
    { key: 'escalado',    label: 'Escalado'     },
    { key: 'resuelto',    label: 'Resuelto'     },
    { key: 'cancelado',   label: 'Cancelado'    },
  ]

  return (
    <div>
      {/* Toolbar */}
      <div className="flex gap-3 mb-4 items-center flex-wrap">
        <input
          className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-56"
          placeholder="Buscar tickets..."
          value={q} onChange={e => setQ(e.target.value)}
        />
        <select className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand bg-ink-0"
          value={typeFilter} onChange={e => setTypeFilter(e.target.value as TicketType | '')}>
          <option value="">Todos los tipos</option>
          {Object.entries(TYPE_META).map(([v, m]) => <option key={v} value={v}>{m.icon} {m.label}</option>)}
        </select>
        <select className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand bg-ink-0"
          value={priorityFilter} onChange={e => setPriorityFilter(e.target.value as TicketPriority | '')}>
          <option value="">Todas las prioridades</option>
          {Object.entries(PRIORITY_META).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
        </select>
        <span className="text-sm text-ink-60 font-medium">{filtered.length} ticket{filtered.length !== 1 ? 's' : ''}</span>
        <div className="ml-auto flex gap-2">
          <BotonExportar
            nombreArchivo="tickets-it"
            deshabilitado={filtered.length === 0}
            onGenerar={() => generarCsv(filtered, [
              { encabezado: 'Número',     valor: t => t.number },
              { encabezado: 'Empresa',    valor: t => empresaNombre(t) },
              { encabezado: 'Título',     valor: t => t.title },
              { encabezado: 'Tipo',       valor: t => TYPE_META[t.type].label },
              { encabezado: 'Estado',     valor: t => STATUS_META[t.status].label },
              { encabezado: 'Prioridad',  valor: t => PRIORITY_META[t.priority].label },
              { encabezado: 'Empleado',   valor: t => (t.employee ? empName(t.employee) : '') },
              { encabezado: 'Sede',       valor: t => t.employee?.sede ?? '' },
              { encabezado: 'Asignado a', valor: t => t.assigned_to },
              { encabezado: 'Reportó',    valor: t => t.created_by },
              { encabezado: 'Correo',     valor: t => t.created_by_email },
              { encabezado: 'Creado',     valor: t => fechaHora(t.created_at) },
              { encabezado: 'Resuelto',   valor: t => (t.resolved_at ? fechaHora(t.resolved_at) : '') },
              { encabezado: 'SLA',        valor: t => getSlaInfo(t, feriadosSet).label },
            ])}
          />
          {canTicket && (
            <BotonCrear etiqueta="+ Nuevo Ticket" consolidado={consolidado} onClick={() => setShowCreate(true)} />
          )}
        </div>
      </div>

      {/* Dashboard SLA */}
      <SLADashboard tickets={tickets} feriados={feriadosSet} aniosConMoviles={aniosConMoviles} />

      {/* Tabs de estado */}
      <div className="flex gap-1 mb-4 flex-wrap">
        {statusTabs.map(({ key, label }) => {
          const count = countFor(key)
          const isActive = statusFilter === key
          const sm = key !== 'todos' && key !== 'activos' ? STATUS_META[key as TicketStatus] : null
          return (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors border ${
                isActive
                  ? 'bg-brand text-ink-0 border-brand'
                  : 'bg-ink-0 text-ink-60 border-brand-10 hover:border-brand-30 hover:text-brand-100'
              }`}
            >
              {sm && <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-ink-0' : sm.dot}`} />}
              {label}
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${isActive ? 'bg-brand-hover text-ink-0' : 'bg-ink-10 text-ink-60'}`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Lista de tickets */}
      {filtered.length === 0 ? (
        <div className="text-center py-20 text-ink-60">
          <TicketIcon className="w-10 h-10 mx-auto mb-3 opacity-30" strokeWidth={1.75} aria-hidden />
          <p className="text-sm">Sin tickets {statusFilter !== 'todos' ? 'en este estado' : ''}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(t => {
            const sm = STATUS_META[t.status]
            const pm = PRIORITY_META[t.priority]
            const tm = TYPE_META[t.type]
            return (
              <div
                key={t.id}
                className="bg-ink-0 rounded-md border border-brand-10 hover:border-brand-30 hover:shadow-2 transition-all"
              >
                <div className="px-4 py-3 flex items-start gap-4">
                  {/* Indicador de prioridad */}
                  <div className={`w-1 self-stretch rounded-full flex-shrink-0 ${
                    t.priority === 'critica' ? 'bg-error-100' :
                    t.priority === 'alta'    ? 'bg-warning-100' :
                    t.priority === 'media'   ? 'bg-info-100' : 'bg-ink-40'
                  }`} />

                  {/* Contenido */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-xs font-mono text-ink-60 font-semibold">#{t.number}</span>
                      <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sm.bg} ${sm.color}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${sm.dot}`} />{sm.label}
                      </span>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${pm.bg} ${pm.color}`}>{pm.label}</span>
                      <span className="text-xs text-ink-60">{tm.icon} {tm.label}</span>
                      {consolidado && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-10 text-brand">{empresaNombre(t)}</span>
                      )}
                    </div>

                    <p className="font-semibold text-brand-100 text-sm leading-snug truncate">{t.title}</p>

                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-xs text-ink-60">
                      {t.employee && <span className="inline-flex items-center gap-1"><User className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {empName(t.employee)} · {t.employee.sede}</span>}
                      {t.asset    && <span className="inline-flex items-center gap-1"><Laptop className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {t.asset.brand} {t.asset.model}</span>}
                      {t.license  && <span className="inline-flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {t.license.name}</span>}
                      {t.assigned_to ? <span className="inline-flex items-center gap-1"><UserCog className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {t.assigned_to}</span> : <span className="text-ink-40">Sin asignar</span>}
                      <span>{timeAgo(t.created_at)}</span>
                    </div>
                    <div className="mt-1.5">
                      <SlaBadge ticket={t} feriados={feriadosSet} />
                    </div>
                  </div>

                  {/* Acciones */}
                  <div className="flex gap-1 flex-shrink-0">
                    <button
                      onClick={() => setDetailTicket(t)}
                      className="text-xs px-3 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors font-medium"
                    >
                      Abrir
                    </button>
                    {canDelete && (
                      <button
                        onClick={() => handleDelete(t)}
                        disabled={isPending}
                        className="p-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-error-100/20 hover:text-error-150 hover:bg-error-10 transition-colors text-xs"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Modal detalle */}
      {detailTicket && (
        <TicketDetailModal
          ticket={detailTicket}
          canEdit={canTicket}
          onClose={() => setDetailTicket(null)}
          onUpdated={() => { setDetailTicket(null); router.refresh() }}
        />
      )}

      {/* Modal crear */}
      {showCreate && (
        <CreateTicketModal
          onClose={() => setShowCreate(false)}
          onCreated={() => { show('Ticket creado'); router.refresh() }}
        />
      )}

      {dialogo}
      <Toasts toasts={toasts} />
    </div>
  )
}

