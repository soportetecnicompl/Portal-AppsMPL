'use client'

import { useState, useTransition, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { updateTicket, deleteTicket, addComment, createTicket } from '@/lib/it-manager/ticket-actions'
import { empName } from '@/lib/it-manager/types'
import type { Ticket, TicketComment, TicketType, TicketStatus, TicketPriority, Employee, Asset, License } from '@/lib/it-manager/types'
import { getSlaInfo, slaComplianceStats, SLA_HOURS } from '@/lib/it-manager/sla'
import { usePerms } from './permission-context'

// ─── Meta ─────────────────────────────────────────────────────
const STATUS_META: Record<TicketStatus, { label: string; color: string; bg: string; dot: string }> = {
  abierto:     { label: 'Abierto',      color: 'text-blue-700',   bg: 'bg-blue-50 border-blue-200',   dot: 'bg-blue-500'   },
  en_progreso: { label: 'En progreso',  color: 'text-amber-700',  bg: 'bg-amber-50 border-amber-200', dot: 'bg-amber-500'  },
  pendiente:   { label: 'Pendiente',    color: 'text-yellow-700', bg: 'bg-yellow-50 border-yellow-200', dot: 'bg-yellow-500'},
  resuelto:    { label: 'Resuelto',     color: 'text-green-700',  bg: 'bg-green-50 border-green-200', dot: 'bg-green-500'  },
  cancelado:   { label: 'Cancelado',    color: 'text-gray-600',   bg: 'bg-gray-100 border-gray-200',  dot: 'bg-gray-400'   },
  escalado:    { label: 'Escalado',     color: 'text-red-700',    bg: 'bg-red-50 border-red-200',     dot: 'bg-red-500'    },
}

const PRIORITY_META: Record<TicketPriority, { label: string; color: string; bg: string }> = {
  baja:    { label: 'Baja',    color: 'text-gray-600',   bg: 'bg-gray-100'    },
  media:   { label: 'Media',   color: 'text-blue-700',   bg: 'bg-blue-50'     },
  alta:    { label: 'Alta',    color: 'text-orange-700', bg: 'bg-orange-50'   },
  critica: { label: 'Crítica', color: 'text-red-700',    bg: 'bg-red-50'      },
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
  primary: 'bg-blue-600 hover:bg-blue-700 text-white',
  success: 'bg-green-600 hover:bg-green-700 text-white',
  danger:  'bg-red-100 hover:bg-red-200 text-red-700 border border-red-200',
  warn:    'bg-amber-100 hover:bg-amber-200 text-amber-700 border border-amber-200',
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
    if (info.resolvedOnTime === true)  return <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">✓ En SLA</span>
    if (info.resolvedOnTime === false) return <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">✗ Fuera SLA</span>
    return null
  }

  const cls =
    info.status === 'breached' ? 'bg-red-50 text-red-700 border-red-200 animate-pulse' :
    info.status === 'warning'  ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                 'bg-gray-50 text-gray-500 border-gray-200'

  const icon = info.status === 'breached' ? '🚨' : info.status === 'warning' ? '⏳' : '⏱'

  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cls}`}>
      {icon} {info.label}
    </span>
  )
}

function SLADashboard({ tickets }: { tickets: Ticket[] }) {
  const stats = slaComplianceStats(tickets)
  const activeTotal = stats.ok + stats.warning + stats.breached

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
      {/* Vencidos */}
      <div className={`rounded-xl border p-3.5 ${stats.breached > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-gray-200'}`}>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-[#6b7a99] uppercase tracking-wide">Vencidos</span>
          <span className="text-lg">🚨</span>
        </div>
        <p className={`text-2xl font-black ${stats.breached > 0 ? 'text-red-600' : 'text-gray-400'}`}>{stats.breached}</p>
        <p className="text-[10px] text-[#6b7a99] mt-0.5">tickets activos fuera de SLA</p>
      </div>

      {/* En riesgo */}
      <div className={`rounded-xl border p-3.5 ${stats.warning > 0 ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'}`}>
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-[#6b7a99] uppercase tracking-wide">En riesgo</span>
          <span className="text-lg">⏳</span>
        </div>
        <p className={`text-2xl font-black ${stats.warning > 0 ? 'text-amber-600' : 'text-gray-400'}`}>{stats.warning}</p>
        <p className="text-[10px] text-[#6b7a99] mt-0.5">menos del 25% del tiempo</p>
      </div>

      {/* Cumplimiento histórico */}
      <div className="rounded-xl border bg-white border-gray-200 p-3.5">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-[#6b7a99] uppercase tracking-wide">Cumplimiento</span>
          <span className="text-lg">📊</span>
        </div>
        {stats.compliancePct !== null ? (
          <>
            <p className={`text-2xl font-black ${stats.compliancePct >= 80 ? 'text-green-600' : stats.compliancePct >= 60 ? 'text-amber-600' : 'text-red-600'}`}>
              {stats.compliancePct}%
            </p>
            <div className="h-1 bg-gray-100 rounded-full mt-1.5 mb-0.5 overflow-hidden">
              <div className={`h-full rounded-full transition-all ${stats.compliancePct >= 80 ? 'bg-green-500' : stats.compliancePct >= 60 ? 'bg-amber-400' : 'bg-red-500'}`}
                style={{ width: `${stats.compliancePct}%` }} />
            </div>
            <p className="text-[10px] text-[#6b7a99]">{stats.resolvedOnTime} de {stats.resolvedOnTime + stats.resolvedOffTime} resueltos</p>
          </>
        ) : (
          <><p className="text-2xl font-black text-gray-300">—</p><p className="text-[10px] text-[#6b7a99]">Sin tickets resueltos</p></>
        )}
      </div>

      {/* Tiempo promedio resolución */}
      <div className="rounded-xl border bg-white border-gray-200 p-3.5">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-semibold text-[#6b7a99] uppercase tracking-wide">Prom. resolución</span>
          <span className="text-lg">⚡</span>
        </div>
        <p className={`text-2xl font-black ${stats.avgResolutionLabel ? 'text-blue-600' : 'text-gray-300'}`}>
          {stats.avgResolutionLabel ?? '—'}
        </p>
        <p className="text-[10px] text-[#6b7a99] mt-0.5">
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

const INP = 'border border-gray-200 rounded-lg px-3 py-2 text-sm text-[#1a2035] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full bg-white'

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
      <div className="bg-white rounded-2xl shadow-2xl w-[720px] max-w-full max-h-[90vh] flex flex-col">

        {/* Header */}
        <div className="px-6 py-4 border-b border-gray-100 flex-shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-mono text-[#6b7a99] font-semibold">#{ticket.number}</span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${sm.bg} ${sm.color}`}>{sm.label}</span>
                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${pm.bg} ${pm.color}`}>{pm.label}</span>
                <span className="text-xs text-[#6b7a99]">{tm.icon} {tm.label}</span>
              </div>
              <p className="font-bold text-[#1a2035] text-base leading-snug truncate">{ticket.title}</p>
              <p className="text-xs text-[#6b7a99] mt-0.5">{timeAgo(ticket.created_at)} · por {ticket.created_by || 'IT'}</p>
            </div>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none flex-shrink-0">✕</button>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 mt-3 border-b border-gray-100 -mb-4 pb-0">
            {(['detalle','comentarios', ...(canEdit ? ['editar'] : [])] as ('detalle'|'comentarios'|'editar')[]).map(t => (
              <button key={t} onClick={() => setTab(t)}
                className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                  tab === t ? 'border-blue-600 text-blue-600' : 'border-transparent text-[#6b7a99] hover:text-[#1a2035]'
                }`}
              >
                {t === 'detalle' ? '🔎 Detalle' : t === 'comentarios' ? `💬 Comentarios${comments ? ` (${comments.length})` : ''}` : '✏️ Editar'}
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
                      <p className="text-[#6b7a99] text-xs">{ticket.employee.email} · {ticket.employee.sede}</p>
                    </div>
                  ) : <span className="text-[#6b7a99]">—</span>}
                </DetailRow>
                <DetailRow label="Asignado a">
                  <p className="font-medium">{ticket.assigned_to || <span className="text-[#6b7a99] font-normal">Sin asignar</span>}</p>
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
                  <p className="text-xs font-bold uppercase tracking-widest text-[#6b7a99] mb-2">Descripción</p>
                  <p className="text-sm text-[#1a2035] whitespace-pre-wrap bg-gray-50 rounded-lg p-3 border border-gray-100">{ticket.description}</p>
                </div>
              )}

              {/* Notas internas */}
              {ticket.notes && (
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-[#6b7a99] mb-2">Notas internas</p>
                  <p className="text-sm text-amber-800 whitespace-pre-wrap bg-amber-50 rounded-lg p-3 border border-amber-100">{ticket.notes}</p>
                </div>
              )}
            </div>
          )}

          {/* ─── Tab Comentarios ─── */}
          {tab === 'comentarios' && (
            <div className="flex flex-col h-full">
              <div className="flex-1 px-6 py-4 space-y-3 min-h-[200px]">
                {comments === null ? (
                  <p className="text-sm text-center text-[#6b7a99] py-8">Cargando comentarios...</p>
                ) : comments.length === 0 ? (
                  <p className="text-sm text-center text-[#6b7a99] py-8 opacity-60">Sin comentarios todavía</p>
                ) : comments.map(c => (
                  <div key={c.id} className="flex gap-3">
                    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white text-[10px] font-bold flex-shrink-0 mt-0.5">
                      {c.author.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 bg-gray-50 rounded-xl rounded-tl-sm px-3 py-2 border border-gray-100">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xs font-semibold text-[#1a2035]">{c.author}</span>
                        <span className="text-[10px] text-[#6b7a99]">{timeAgo(c.created_at)}</span>
                      </div>
                      <p className="text-sm text-[#1a2035] whitespace-pre-wrap">{c.message}</p>
                    </div>
                  </div>
                ))}
                <div ref={commentsEndRef} />
              </div>
              {/* Form nuevo comentario */}
              <div className="border-t border-gray-100 px-6 py-4 bg-gray-50/50 flex-shrink-0 space-y-2">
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
                    className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 rounded-lg transition-colors disabled:opacity-40 flex-shrink-0"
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
                <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Título</label>
                <input className={INP} value={editForm.title} onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Tipo</label>
                  <select className={INP} value={editForm.type} onChange={e => setEditForm(f => ({ ...f, type: e.target.value as TicketType }))}>
                    {Object.entries(TYPE_META).map(([v, m]) => <option key={v} value={v}>{m.icon} {m.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Prioridad</label>
                  <select className={INP} value={editForm.priority} onChange={e => setEditForm(f => ({ ...f, priority: e.target.value as TicketPriority }))}>
                    {Object.entries(PRIORITY_META).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Empleado afectado</label>
                <select className={INP} value={editForm.employee_id} onChange={e => setEditForm(f => ({ ...f, employee_id: e.target.value }))}>
                  <option value="">— Sin empleado —</option>
                  {activeEmployees.map(e => <option key={e.id} value={e.id}>{empName(e)} ({e.email})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Equipo vinculado</label>
                  <select className={INP} value={editForm.asset_id} onChange={e => setEditForm(f => ({ ...f, asset_id: e.target.value, license_id: '' }))}>
                    <option value="">— Sin equipo —</option>
                    {availableAssets.map(a => <option key={a.id} value={a.id}>{a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Licencia vinculada</label>
                  <select className={INP} value={editForm.license_id} onChange={e => setEditForm(f => ({ ...f, license_id: e.target.value, asset_id: '' }))}>
                    <option value="">— Sin licencia —</option>
                    {allLicenses.map(l => <option key={l.id} value={l.id}>{l.name}{l.plan ? ` · ${l.plan}` : ''}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Asignado a</label>
                <input className={INP} placeholder="Nombre del técnico IT..." value={editForm.assigned_to} onChange={e => handleAssignedChange(e.target.value)} />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Descripción</label>
                <textarea className={`${INP} min-h-[80px] resize-y`} value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Notas internas (IT)</label>
                <textarea className={`${INP} min-h-[60px] resize-y`} value={editForm.notes} onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))} />
              </div>
            </div>
          )}
        </div>

        {/* Footer con acciones */}
        <div className="px-6 py-4 border-t border-gray-100 bg-gray-50/50 flex items-center justify-between gap-3 flex-shrink-0 rounded-b-2xl">
          <div className="flex gap-2 flex-wrap">
            {canEdit && flows.map(f => (
              <button
                key={f.next}
                onClick={() => handleStatusChange(f.next)}
                disabled={isPending}
                className={`text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50 ${VARIANT_CLASS[f.variant]}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2 flex-shrink-0">
            {tab === 'editar' && canEdit && (
              <button onClick={handleSaveEdit} disabled={isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50">
                {isPending ? 'Guardando...' : 'Guardar cambios'}
              </button>
            )}
            <button onClick={onClose} className="border border-gray-200 text-gray-500 hover:text-gray-700 text-sm px-4 py-2 rounded-lg bg-white">
              Cerrar
            </button>
          </div>
        </div>
      </div>

      {/* Toasts locales */}
      <div className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-medium ${t.ok ? 'bg-white border-green-300 text-green-700' : 'bg-white border-red-300 text-red-700'}`}>
            <span>{t.ok ? '✅' : '❌'}</span>{t.msg}
          </div>
        ))}
      </div>
    </div>
  )
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-gray-50 rounded-lg p-3 border border-gray-100">
      <p className="text-[10px] font-bold uppercase tracking-widest text-[#6b7a99] mb-1">{label}</p>
      <div className="text-sm text-[#1a2035]">{children}</div>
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
      <div className="bg-white rounded-2xl shadow-2xl w-[580px] max-w-full max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
          <h3 className="font-bold text-[#1a2035]">Nuevo Ticket</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1 space-y-4">
          {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">❌ {error}</p>}
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Título *</label>
            <input className={INP} placeholder="Describe brevemente el problema..." value={form.title} onChange={e => set('title', e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Tipo</label>
              <select className={INP} value={form.type} onChange={e => set('type', e.target.value as TicketType)}>
                {Object.entries(TYPE_META).map(([v, m]) => <option key={v} value={v}>{m.icon} {m.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Prioridad</label>
              <select className={INP} value={form.priority} onChange={e => set('priority', e.target.value as TicketPriority)}>
                {Object.entries(PRIORITY_META).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Empleado afectado</label>
            <select className={INP} value={form.employee_id} onChange={e => set('employee_id', e.target.value)}>
              <option value="">— Seleccionar empleado —</option>
              {activeEmployees.map(e => <option key={e.id} value={e.id}>{empName(e)} · {e.sede} · {e.dept}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Equipo vinculado</label>
              <select className={INP} value={form.asset_id} onChange={e => set('asset_id', e.target.value)}>
                <option value="">— Sin equipo —</option>
                {assets.map(a => <option key={a.id} value={a.id}>{a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Licencia vinculada</label>
              <select className={INP} value={form.license_id} onChange={e => set('license_id', e.target.value)}>
                <option value="">— Sin licencia —</option>
                {licenses.map(l => <option key={l.id} value={l.id}>{l.name}{l.plan ? ` · ${l.plan}` : ''}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Creado por</label>
              <input className={INP} placeholder="Nombre de quien reporta..." value={form.created_by} onChange={e => set('created_by', e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Asignar a (opcional)</label>
              <input className={INP} placeholder="Técnico IT..." value={form.assigned_to} onChange={e => set('assigned_to', e.target.value)} />
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Descripción</label>
            <textarea className={`${INP} min-h-[80px] resize-y`} placeholder="Detalle del problema..." value={form.description} onChange={e => set('description', e.target.value)} />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] block mb-1.5">Notas internas (IT)</label>
            <textarea className={`${INP} min-h-[50px] resize-y`} value={form.notes} onChange={e => set('notes', e.target.value)} />
          </div>
        </div>
        <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-2 bg-gray-50 rounded-b-2xl flex-shrink-0">
          <button onClick={onClose} className="border border-gray-200 text-gray-500 text-sm px-4 py-2 rounded-lg bg-white">Cancelar</button>
          <button onClick={handleSubmit} disabled={isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2 rounded-lg disabled:opacity-50">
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
          className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-56"
          placeholder="🔍 Buscar tickets..."
          value={q} onChange={e => setQ(e.target.value)}
        />
        <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"
          value={typeFilter} onChange={e => setTypeFilter(e.target.value as TicketType | '')}>
          <option value="">Todos los tipos</option>
          {Object.entries(TYPE_META).map(([v, m]) => <option key={v} value={v}>{m.icon} {m.label}</option>)}
        </select>
        <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"
          value={priorityFilter} onChange={e => setPriorityFilter(e.target.value as TicketPriority | '')}>
          <option value="">Todas las prioridades</option>
          {Object.entries(PRIORITY_META).map(([v, m]) => <option key={v} value={v}>{m.label}</option>)}
        </select>
        <span className="text-sm text-[#6b7a99] font-medium">{filtered.length} ticket{filtered.length !== 1 ? 's' : ''}</span>
        {canTicket && (
          <button
            onClick={() => setShowCreate(true)}
            className="ml-auto bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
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
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
                isActive
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-[#6b7a99] border-gray-200 hover:border-blue-300 hover:text-[#1a2035]'
              }`}
            >
              {sm && <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-white' : sm.dot}`} />}
              {label}
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${isActive ? 'bg-blue-500 text-white' : 'bg-gray-100 text-gray-500'}`}>
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Lista de tickets */}
      {filtered.length === 0 ? (
        <div className="text-center py-20 text-[#6b7a99]">
          <p className="text-4xl mb-3 opacity-30">🎫</p>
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
                className="bg-white rounded-xl border border-gray-200 hover:border-blue-300 hover:shadow-sm transition-all"
              >
                <div className="px-4 py-3 flex items-start gap-4">
                  {/* Indicador de prioridad */}
                  <div className={`w-1 self-stretch rounded-full flex-shrink-0 ${
                    t.priority === 'critica' ? 'bg-red-500' :
                    t.priority === 'alta'    ? 'bg-orange-400' :
                    t.priority === 'media'   ? 'bg-blue-400' : 'bg-gray-300'
                  }`} />

                  {/* Contenido */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-xs font-mono text-[#6b7a99] font-semibold">#{t.number}</span>
                      <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sm.bg} ${sm.color}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${sm.dot}`} />{sm.label}
                      </span>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${pm.bg} ${pm.color}`}>{pm.label}</span>
                      <span className="text-xs text-[#6b7a99]">{tm.icon} {tm.label}</span>
                    </div>

                    <p className="font-semibold text-[#1a2035] text-sm leading-snug truncate">{t.title}</p>

                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-xs text-[#6b7a99]">
                      {t.employee && <span>👤 {empName(t.employee)} · {t.employee.sede}</span>}
                      {t.asset    && <span>💻 {t.asset.brand} {t.asset.model}</span>}
                      {t.license  && <span>🔑 {t.license.name}</span>}
                      {t.assigned_to ? <span>🧑‍💻 {t.assigned_to}</span> : <span className="text-gray-400">Sin asignar</span>}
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
                      className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors font-medium"
                    >
                      Abrir
                    </button>
                    {canDelete && (
                      <button
                        onClick={() => handleDelete(t)}
                        disabled={isPending}
                        className="p-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-500 hover:bg-red-50 transition-colors text-xs"
                      >
                        🗑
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
          <div key={t.id} className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-xl shadow-lg border text-sm font-medium ${t.ok ? 'bg-white border-green-300 text-green-700' : 'bg-white border-red-300 text-red-700'}`}>
            <span>{t.ok ? '✅' : '❌'}</span>{t.msg}
          </div>
        ))}
      </div>
    </div>
  )
}
