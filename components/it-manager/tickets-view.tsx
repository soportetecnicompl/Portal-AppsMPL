'use client'

import { useState, useTransition, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle, XCircle, AlertTriangle, Clock, Timer, BarChart3, Zap, X, Search, MessageCircle, Pencil, Ticket as TicketIcon, User, Laptop, KeyRound, UserCog, Trash2 } from 'lucide-react'
import { updateTicket, deleteTicket, addComment, createTicket } from '@/lib/it-manager/ticket-actions'
import { empName } from '@/lib/it-manager/types'
import type { Ticket, TicketComment, TicketType, TicketStatus, TicketPriority, Employee, Asset, License } from '@/lib/it-manager/types'
import { getSlaInfo, slaComplianceStats, SLA_HOURS } from '@/lib/it-manager/sla'
import { usePerms } from './permission-context'

// ─── Meta ─────────────────────────────────────────────────────
const STATUS_META: Record<TicketStatus, { label: string; color: string; bg: string; dot: string }> = {
  abierto:     { label: 'Abierto',      color: 'text-info-150',    bg: 'bg-info-10 border-info-150/20',       dot: 'bg-info-100'    },
  en_progreso: { label: 'En progreso',  color: 'text-warning-150', bg: 'bg-warning-10 border-warning-150/20', dot: 'bg-warning-100' },
  pendiente:   { label: 'Pendiente',    color: 'text-warning-150', bg: 'bg-warning-10 border-warning-150/20', dot: 'bg-warning-100' },
  resuelto:    { label: 'Resuelto',     color: 'text-success-150', bg: 'bg-success-10 border-success-150/20', dot: 'bg-success-100' },
  cancelado:   { label: 'Cancelado',    color: 'text-ink-60',      bg: 'bg-ink-10 border-brand-10',           dot: 'bg-ink-40'      },
  escalado:    { label: 'Escalado',     color: 'text-error-150',   bg: 'bg-error-10 border-error-100/20',     dot: 'bg-error-100'   },
}

const PRIORITY_META: Record<TicketPriority, { label: string; color: string; bg: string }> = {
  baja:    { label: 'Baja',    color: 'text-ink-60',      bg: 'bg-ink-10'      },
  media:   { label: 'Media',   color: 'text-info-150',    bg: 'bg-info-10'     },
  alta:    { label: 'Alta',    color: 'text-warning-150', bg: 'bg-warning-10'  },
  critica: { label: 'Crítica', color: 'text-error-150',   bg: 'bg-error-10'    },
}

const TYPE_META: Record<TicketType, { label: string; icon: string }> = {
  soporte:   { label: 'Soporte técnico',    icon: '🔧' },
  acceso:    { label: 'Solicitud de acceso', icon: '🔑' },
  equipo:    { label: 'Solicitud de equipo', icon: '💻' },
  incidente: { label: 'Incidente',           icon: '⚠️' },
}

const STATUS_FLOW: Record<TicketStatus, { label: string; next: TicketStatus; variant: 'primary' | 'success' | 'danger' | 'warn' }[]> = {
  abierto:     [
    { label: 'Asumir',    next: 'en_progreso', variant: 'primary'  },
    { label: 'Escalar',   next: 'escalado',    variant: 'warn'     },
    { label: 'Cancelar',  next: 'cancelado',   variant: 'danger'   },
  ],
  en_progreso: [
    { label: 'Resolver',  next: 'resuelto',    variant: 'success'  },
    { label: 'Pendiente', next: 'pendiente',   variant: 'warn'     },
    { label: 'Escalar',   next: 'escalado',    variant: 'danger'   },
  ],
  pendiente:   [
    { label: 'Reanudar',  next: 'en_progreso', variant: 'primary'  },
    { label: 'Resolver',  next: 'resuelto',    variant: 'success'  },
    { label: 'Cancelar',  next: 'cancelado',   variant: 'danger'   },
  ],
  escalado:    [
    { label: 'Asumir',    next: 'en_progreso', variant: 'primary'  },
    { label: 'Resolver',  next: 'resuelto',    variant: 'success'  },
  ],
  resuelto:    [
    { label: 'Reabrir',   next: 'abierto',     variant: 'warn'     },
  ],
  cancelado:   [
    { label: 'Reabrir',   next: 'abierto',     variant: 'warn'     },
  ],
}

const VARIANT_CLASS = {
  primary: 'bg-brand-hover hover:bg-brand text-ink-0',
  success: 'bg-success-150 hover:bg-success-200 text-ink-0',
  danger:  'bg-error-10 hover:bg-error-100/10 text-error-150 border border-error-100/20',
  warn:    'bg-warning-10 hover:bg-warning-100/10 text-warning-150 border border-warning-150/20',
}

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1)  return 'ahora mismo'
  if (m < 60) return `hace ${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `hace ${h}h`
  const d = Math.floor(h / 24)
  return `hace ${d}d`
}

// ─── SLA ──────────────────────────────────────────────────────
function SlaBadge({ ticket }: { ticket: Ticket }) {
  const info = getSlaInfo(ticket)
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

function SLADashboard({ tickets }: { tickets: Ticket[] }) {
  const stats = slaComplianceStats(tickets)
  const activeTotal = stats.ok + stats.warning + stats.breached

  return (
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
        <p className="text-[10px] text-ink-60 mt-0.5">
          {activeTotal > 0 ? `${activeTotal} activos` : 'Sin activos'}
          {' · '}
          <span className="font-medium">critica≤2h alta≤8h media≤24h</span>
        </p>
      </div>
    </div>
  )
}

// ─── Tipos ────────────────────────────────────────────────────
interface ToastItem { id: number; msg: string; ok: boolean }
function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const show = (msg: string, ok = true) => {
    const id = Date.now()
    setToasts(t => [...t, { id, msg, ok }])
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 3000)
  }
  return { toasts, show }
}

const INP = 'border border-brand-10 rounded-sm px-3 py-2 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full bg-ink-0'

// ─── Modal de comentarios + detalle ───────────────────────────
function TicketDetailModal({
  ticket, employees, assets, licenses,
  canEdit, onClose, onUpdated,
}: {
  ticket: Ticket
  employees: Employee[]
  assets: Asset[]
  licenses: License[]
  canEdit: boolean
  onClose: () => void
  onUpdated: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [comments, setComments] = useState<TicketComment[] | null>(null)
  const [commentText, setCommentText] = useState('')
  const [commentAuthor, setCommentAuthor] = useState('')
  const [tab, setTab] = useState<'detalle' | 'comentarios' | 'editar'>('detalle')
  const [editForm, setEditForm] = useState({
    title: ticket.title,
    description: ticket.description,
    type: ticket.type,
    priority: ticket.priority,
    employee_id: ticket.employee_id ?? '',
    asset_id: ticket.asset_id ?? '',
    license_id: ticket.license_id ?? '',
    assigned_to: ticket.assigned_to,
    notes: ticket.notes,
  })
  const commentsEndRef = useRef<HTMLDivElement>(null)
  const { toasts, show } = useToast()

  useEffect(() => {
    fetch(`/api/it-manager/ticket-comments?ticketId=${ticket.id}`)
      .then(r => r.json())
      .then(setComments)
      .catch(() => setComments([]))
  }, [ticket.id])

  useEffect(() => {
    if (tab === 'comentarios') commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [comments, tab])

  function handleStatusChange(next: TicketStatus) {
    startTransition(async () => {
      const res = await updateTicket(ticket.id, { status: next })
      if (res.error) { show(res.error, false); return }
      show(`Estado cambiado a "${STATUS_META[next].label}"`)
      onUpdated()
    })
  }

  function handleAssignedChange(value: string) {
    setEditForm(f => ({ ...f, assigned_to: value }))
  }

  function handleSendComment() {
    if (!commentText.trim() || !commentAuthor.trim()) return
    startTransition(async () => {
      const res = await addComment(ticket.id, commentAuthor.trim(), commentText.trim())
      if (res.error) { show(res.error, false); return }
      setCommentText('')
      // Re-fetch comments
      const updated = await fetch(`/api/it-manager/ticket-comments?ticketId=${ticket.id}`).then(r => r.json())
      setComments(updated)
      show('Comentario agregado')
    })
  }

  function handleSaveEdit() {
    startTransition(async () => {
      const res = await updateTicket(ticket.id, {
        title: editForm.title,
        description: editForm.description,
        type: editForm.type as TicketType,
        priority: editForm.priority as TicketPriority,
        employee_id: editForm.employee_id || null,
        asset_id: editForm.asset_id || null,
        license_id: editForm.license_id || null,
        assigned_to: editForm.assigned_to,
        notes: editForm.notes,
      })
      if (res.error) { show(res.error, false); return }
      show('Ticket actualizado')
      onUpdated()
    })
  }

  const sm = STATUS_META[ticket.status]
  const pm = PRIORITY_META[ticket.priority]
  const tm = TYPE_META[ticket.type]
  const flows = STATUS_FLOW[ticket.status] ?? []

  const activeEmployees = employees.filter(e => e.status === 'active')
  const availableAssets = assets
  const allLicenses = licenses

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-ink-0 rounded-md shadow-12 w-[720px] max-w-full max-h-[90vh] flex flex-col">

        {/* Header */}
        <div className="px-6 py-4 border-b border-brand-10 flex-shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-mono text-ink-60 font-semibold">#{ticket.number}</span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${sm.bg} ${sm.color}`}>{sm.label}</span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${pm.bg} ${pm.color}`}>{pm.label}</span>
                <span className="text-xs text-ink-60">{tm.icon} {tm.label}</span>
              </div>
              <p className="font-bold text-brand-100 text-base leading-snug truncate">{ticket.title}</p>
              <p className="text-xs text-ink-60 mt-0.5">{timeAgo(ticket.created_at)} · por {ticket.created_by || 'IT'}</p>
            </div>
            <button onClick={onClose} className="text-ink-40 hover:text-ink-60 text-xl leading-none flex-shrink-0"><X className="w-5 h-5" strokeWidth={2} aria-hidden /></button>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 mt-3 border-b border-brand-10 -mb-4 pb-0">
            {(['detalle','comentarios', ...(canEdit ? ['editar'] : [])] as ('detalle'|'comentarios'|'editar')[]).map(t => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                  tab === t ? 'border-brand text-brand' : 'border-transparent text-ink-60 hover:text-brand-100'
                }`}
              >
                {t === 'detalle'
                  ? <span className="inline-flex items-center gap-1.5"><Search className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Detalle</span>
                  : t === 'comentarios'
                  ? <span className="inline-flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Comentarios{comments ? ` (${comments.length})` : ''}</span>
                  : <span className="inline-flex items-center gap-1.5"><Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Editar</span>}
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">

          {/* ─── Tab Detalle ─── */}
          {tab === 'detalle' && (
            <div className="px-6 py-5 space-y-5">
              {/* Info grid */}
              <div className="grid grid-cols-2 gap-3">
                <DetailRow label="Empleado afectado">
                  {ticket.employee ? (
                    <div>
                      <p className="font-medium">{empName(ticket.employee)}</p>
                      <p className="text-ink-60 text-xs">{ticket.employee.email} · {ticket.employee.sede}</p>
                    </div>
                  ) : <span className="text-ink-60">—</span>}
                </DetailRow>
                <DetailRow label="Asignado a">
                  <p className="font-medium">{ticket.assigned_to || <span className="text-ink-60 font-normal">Sin asignar</span>}</p>
                </DetailRow>
                {ticket.asset && (
                  <DetailRow label="Equipo vinculado">
                    <p className="font-medium">{ticket.asset.brand} {ticket.asset.model}</p>
                  </DetailRow>
                )}
                {ticket.license && (
                  <DetailRow label="Licencia vinculada">
                    <p className="font-medium">{ticket.license.name}{ticket.license.plan ? ` · ${ticket.license.plan}` : ''}</p>
                  </DetailRow>
                )}
                <DetailRow label="Fecha creación">
                  {new Date(ticket.created_at).toLocaleDateString('es-HN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </DetailRow>
                {ticket.resolved_at && (
                  <DetailRow label="Fecha resolución">
                    {new Date(ticket.resolved_at).toLocaleDateString('es-HN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </DetailRow>
                )}
              </div>

              {/* Descripción */}
              {ticket.description && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-ink-60 mb-2">Descripción</p>
                  <p className="text-sm text-brand-100 whitespace-pre-wrap bg-page rounded-sm p-3 border border-brand-10">{ticket.description}</p>
                </div>
              )}

              {/* Notas internas */}
              {ticket.notes && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-ink-60 mb-2">Notas internas</p>
                  <p className="text-sm text-warning-200 whitespace-pre-wrap bg-warning-10 rounded-sm p-3 border border-warning-150/20">{ticket.notes}</p>
                </div>
              )}
            </div>
          )}

          {/* ─── Tab Comentarios ─── */}
          {tab === 'comentarios' && (
            <div className="flex flex-col h-full">
              <div className="flex-1 px-6 py-4 space-y-3 min-h-[200px]">
                {comments === null ? (
                  <p className="text-sm text-center text-ink-60 py-8">Cargando comentarios...</p>
                ) : comments.length === 0 ? (
                  <p className="text-sm text-center text-ink-60 py-8 opacity-60">Sin comentarios todavía</p>
                ) : comments.map(c => (
                  <div key={c.id} className="flex gap-3">
                    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-brand to-brand-hover flex items-center justify-center text-ink-0 text-[10px] font-bold flex-shrink-0 mt-0.5">
                      {c.author.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 bg-page rounded-md rounded-tl-sm px-3 py-2 border border-brand-10">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-semibold text-brand-100">{c.author}</span>
                        <span className="text-[10px] text-ink-60">{timeAgo(c.created_at)}</span>
                      </div>
                      <p className="text-sm text-brand-100 whitespace-pre-wrap">{c.message}</p>
                    </div>
                  </div>
                ))}
                <div ref={commentsEndRef} />
              </div>
              {/* Form nuevo comentario */}
              <div className="border-t border-brand-10 px-6 py-4 bg-page flex-shrink-0 space-y-2">
                <input
                  className={INP}
                  placeholder="Tu nombre o iniciales..."
                  value={commentAuthor}
                  onChange={e => setCommentAuthor(e.target.value)}
                />
                <div className="flex gap-2">
                  <textarea
                    className={`${INP} resize-none`}
                    rows={2}
                    placeholder="Escribe un comentario..."
                    value={commentText}
                    onChange={e => setCommentText(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSendComment() }}
                  />
                  <button
                    onClick={handleSendComment}
                    disabled={!commentText.trim() || !commentAuthor.trim() || isPending}
                    className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 rounded-sm transition-colors disabled:opacity-40 flex-shrink-0"
                  >
                    Enviar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ─── Tab Editar ─── */}
          {tab === 'editar' && (
            <div className="px-6 py-5 space-y-4">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Título</label>
                <input className={INP} value={editForm.title} onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Tipo</label>
                  <select className={INP} value={editForm.type} onChange={e => setEditForm(f => ({ ...f, type: e.target.value as TicketType }))}>
                    {Object.entries(TYPE_META).map(([v, m]) => <option key={v} value={v}>{m.icon} {m.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Prioridad</label>
                  <select className={INP} value={editForm.priority} onChange={e => setEditForm(f => ({ ...f, priority: e.target.value as TicketPriority }))}>
                    {Object.entries(PRIORITY_META).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Empleado afectado</label>
                <select className={INP} value={editForm.employee_id} onChange={e => setEditForm(f => ({ ...f, employee_id: e.target.value }))}>
                  <option value="">— Sin empleado —</option>
                  {activeEmployees.map(e => <option key={e.id} value={e.id}>{empName(e)} ({e.email})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Equipo vinculado</label>
                  <select className={INP} value={editForm.asset_id} onChange={e => setEditForm(f => ({ ...f, asset_id: e.target.value, license_id: '' }))}>
                    <option value="">— Sin equipo —</option>
                    {availableAssets.map(a => <option key={a.id} value={a.id}>{a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Licencia vinculada</label>
                  <select className={INP} value={editForm.license_id} onChange={e => setEditForm(f => ({ ...f, license_id: e.target.value, asset_id: '' }))}>
                    <option value="">— Sin licencia —</option>
                    {allLicenses.map(l => <option key={l.id} value={l.id}>{l.name}{l.plan ? ` · ${l.plan}` : ''}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Asignado a</label>
                <input className={INP} placeholder="Nombre del técnico IT..." value={editForm.assigned_to} onChange={e => handleAssignedChange(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Descripción</label>
                <textarea className={`${INP} min-h-[80px] resize-y`} value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Notas internas (IT)</label>
                <textarea className={`${INP} min-h-[60px] resize-y`} value={editForm.notes} onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))} />
              </div>
            </div>
          )}
        </div>

        {/* Footer con acciones */}
        <div className="px-6 py-4 border-t border-brand-10 bg-page flex items-center justify-between gap-3 flex-shrink-0 rounded-b-md">
          <div className="flex gap-2 flex-wrap">
            {canEdit && flows.map(f => (
              <button
                key={f.next}
                onClick={() => handleStatusChange(f.next)}
                disabled={isPending}
                className={`text-xs font-semibold px-3 py-1.5 rounded-sm transition-colors disabled:opacity-50 ${VARIANT_CLASS[f.variant]}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2 flex-shrink-0">
            {tab === 'editar' && canEdit && (
              <button onClick={handleSaveEdit} disabled={isPending} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm disabled:opacity-50">
                {isPending ? 'Guardando...' : 'Guardar cambios'}
              </button>
            )}
            <button onClick={onClose} className="border border-brand-10 text-ink-60 hover:text-ink-100 text-sm px-4 py-2 rounded-sm bg-ink-0">
              Cerrar
            </button>
          </div>
        </div>
      </div>

      {/* Toasts locales */}
      <div className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-md shadow-8 border text-sm font-medium ${t.ok ? 'bg-ink-0 border-success-150/20 text-success-150' : 'bg-ink-0 border-error-100/20 text-error-150'}`}>
            <span>{t.ok ? <CheckCircle className="w-4 h-4" strokeWidth={2} aria-hidden /> : <XCircle className="w-4 h-4" strokeWidth={2} aria-hidden />}</span>{t.msg}
          </div>
        ))}
      </div>
    </div>
  )
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-page rounded-sm p-3 border border-brand-10">
      <p className="text-[10px] font-bold uppercase tracking-widest text-ink-60 mb-1">{label}</p>
      <div className="text-sm text-brand-100">{children}</div>
    </div>
  )
}

// ─── Modal Crear Ticket ────────────────────────────────────────
function CreateTicketModal({
  employees, assets, licenses,
  onClose, onCreated,
}: {
  employees: Employee[]
  assets: Asset[]
  licenses: License[]
  onClose: () => void
  onCreated: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    title: '', description: '', type: 'soporte' as TicketType,
    priority: 'media' as TicketPriority, employee_id: '',
    asset_id: '', license_id: '', created_by: '', assigned_to: '', notes: '',
  })

  const activeEmployees = employees.filter(e => e.status === 'active')

  function set<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm(f => ({ ...f, [k]: v }))
  }

  function handleSubmit() {
    if (!form.title.trim()) { setError('El título es requerido'); return }
    setError('')
    startTransition(async () => {
      const res = await createTicket({
        title: form.title.trim(),
        description: form.description.trim(),
        type: form.type,
        priority: form.priority,
        employee_id: form.employee_id || null,
        asset_id: form.asset_id || null,
        license_id: form.license_id || null,
        created_by: form.created_by.trim(),
        assigned_to: form.assigned_to.trim(),
        notes: form.notes.trim(),
      })
      if (res.error) { setError(res.error); return }
      onCreated()
      onClose()
    })
  }

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-ink-0 rounded-md shadow-12 w-[580px] max-w-full max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-brand-10 flex items-center justify-between flex-shrink-0">
          <h3 className="font-bold text-brand-100">Nuevo Ticket</h3>
          <button onClick={onClose} className="text-ink-40 hover:text-ink-60 text-xl leading-none"><X className="w-5 h-5" strokeWidth={2} aria-hidden /></button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1 space-y-4">
          {error && <p className="inline-flex items-center gap-1.5 text-xs text-error-150 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2"><XCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {error}</p>}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Título *</label>
            <input className={INP} placeholder="Describe brevemente el problema..." value={form.title} onChange={e => set('title', e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Tipo</label>
              <select className={INP} value={form.type} onChange={e => set('type', e.target.value as TicketType)}>
                {Object.entries(TYPE_META).map(([v, m]) => <option key={v} value={v}>{m.icon} {m.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Prioridad</label>
              <select className={INP} value={form.priority} onChange={e => set('priority', e.target.value as TicketPriority)}>
                {Object.entries(PRIORITY_META).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Empleado afectado</label>
            <select className={INP} value={form.employee_id} onChange={e => set('employee_id', e.target.value)}>
              <option value="">— Seleccionar empleado —</option>
              {activeEmployees.map(e => <option key={e.id} value={e.id}>{empName(e)} · {e.sede} · {e.dept}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Equipo vinculado</label>
              <select className={INP} value={form.asset_id} onChange={e => set('asset_id', e.target.value)}>
                <option value="">— Sin equipo —</option>
                {assets.map(a => <option key={a.id} value={a.id}>{a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Licencia vinculada</label>
              <select className={INP} value={form.license_id} onChange={e => set('license_id', e.target.value)}>
                <option value="">— Sin licencia —</option>
                {licenses.map(l => <option key={l.id} value={l.id}>{l.name}{l.plan ? ` · ${l.plan}` : ''}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Creado por</label>
              <input className={INP} placeholder="Nombre de quien reporta..." value={form.created_by} onChange={e => set('created_by', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Asignar a (opcional)</label>
              <input className={INP} placeholder="Técnico IT..." value={form.assigned_to} onChange={e => set('assigned_to', e.target.value)} />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Descripción</label>
            <textarea className={`${INP} min-h-[80px] resize-y`} placeholder="Detalle del problema..." value={form.description} onChange={e => set('description', e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Notas internas (IT)</label>
            <textarea className={`${INP} min-h-[50px] resize-y`} value={form.notes} onChange={e => set('notes', e.target.value)} />
          </div>
        </div>
        <div className="px-6 py-4 border-t border-brand-10 flex justify-end gap-2 bg-page rounded-b-md flex-shrink-0">
          <button onClick={onClose} className="border border-brand-10 text-ink-60 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
          <button onClick={handleSubmit} disabled={isPending} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-5 py-2 rounded-sm disabled:opacity-50">
            {isPending ? 'Creando...' : 'Crear Ticket'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Vista principal ───────────────────────────────────────────
interface Props {
  tickets: Ticket[]
  employees: Employee[]
  assets: Asset[]
  licenses: License[]
}

type StatusFilter = TicketStatus | 'todos' | 'activos'

export function TicketsView({ tickets, employees, assets, licenses }: Props) {
  const router = useRouter()
  const { canCreate, canEdit, canDelete, canTicket } = usePerms()
  const [isPending, startTransition] = useTransition()
  const { toasts, show } = useToast()

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('activos')
  const [typeFilter, setTypeFilter] = useState<TicketType | ''>('')
  const [priorityFilter, setPriorityFilter] = useState<TicketPriority | ''>('')
  const [q, setQ] = useState('')

  const [detailTicket, setDetailTicket] = useState<Ticket | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const activeStatuses: TicketStatus[] = ['abierto', 'en_progreso', 'pendiente', 'escalado']

  const filtered = tickets.filter(t => {
    const matchStatus =
      statusFilter === 'todos' ? true :
      statusFilter === 'activos' ? activeStatuses.includes(t.status) :
      t.status === statusFilter
    const matchType = !typeFilter || t.type === typeFilter
    const matchPri  = !priorityFilter || t.priority === priorityFilter
    const matchQ    = !q || [t.title, t.created_by, t.assigned_to, t.employee ? `${t.employee.first_name} ${t.employee.last_name}` : '']
      .some(v => v.toLowerCase().includes(q.toLowerCase()))
    return matchStatus && matchType && matchPri && matchQ
  })

  function countFor(f: StatusFilter) {
    if (f === 'todos') return tickets.length
    if (f === 'activos') return tickets.filter(t => activeStatuses.includes(t.status)).length
    return tickets.filter(t => t.status === f).length
  }

  async function handleDelete(t: Ticket) {
    if (!window.confirm(`¿Eliminar ticket #${t.number} "${t.title}"?`)) return
    startTransition(async () => {
      const res = await deleteTicket(t.id)
      if (res.error) { show(res.error, false); return }
      show('Ticket eliminado')
      router.refresh()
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
        {canTicket && (
          <button
            onClick={() => setShowCreate(true)}
            className="ml-auto bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm transition-colors"
          >
            + Nuevo Ticket
          </button>
        )}
      </div>

      {/* Dashboard SLA */}
      <SLADashboard tickets={tickets} />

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
                      <SlaBadge ticket={t} />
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
          employees={employees}
          assets={assets}
          licenses={licenses}
          canEdit={canTicket}
          onClose={() => setDetailTicket(null)}
          onUpdated={() => { setDetailTicket(null); router.refresh() }}
        />
      )}

      {/* Modal crear */}
      {showCreate && (
        <CreateTicketModal
          employees={employees}
          assets={assets}
          licenses={licenses}
          onClose={() => setShowCreate(false)}
          onCreated={() => { show('Ticket creado'); router.refresh() }}
        />
      )}

      {/* Toasts globales */}
      <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-md shadow-8 border text-sm font-medium ${t.ok ? 'bg-ink-0 border-success-150/20 text-success-150' : 'bg-ink-0 border-error-100/20 text-error-150'}`}>
            <span>{t.ok ? <CheckCircle className="w-4 h-4" strokeWidth={2} aria-hidden /> : <XCircle className="w-4 h-4" strokeWidth={2} aria-hidden />}</span>{t.msg}
          </div>
        ))}
      </div>
    </div>
  )
}
