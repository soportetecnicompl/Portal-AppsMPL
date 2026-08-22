'use client'

import { useState, useEffect, useTransition, useRef } from 'react'
import { Search, MessageCircle, Pencil } from 'lucide-react'
import { updateTicket, addComment } from '@/lib/it-manager/ticket-actions'
import { empName } from '@/lib/it-manager/types'
import type { Ticket, TicketComment, TicketStatus, TicketType, TicketPriority } from '@/lib/it-manager/types'
import { INP, Modal, Toasts, usePestanas, useToast } from '../ui'
import { STATUS_META, PRIORITY_META, TYPE_META, STATUS_FLOW, VARIANT_CLASS, timeAgo } from './meta'
import { useCatalogos } from './use-catalogos'
import { fechaCorta, fechaHora } from '@/lib/formato'

export function TicketDetailModal({
  ticket, canEdit, onClose, onUpdated,
}: {
  ticket: Ticket
  canEdit: boolean
  onClose: () => void
  onUpdated: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [comments, setComments] = useState<TicketComment[] | null>(null)
  const [commentText, setCommentText] = useState('')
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
    const controlador = new AbortController()
    fetch(`/api/it-manager/ticket-comments?ticketId=${ticket.id}`, { signal: controlador.signal })
      .then(r => r.json())
      .then(setComments)
      .catch((e: Error) => { if (e.name !== 'AbortError') setComments([]) })
    return () => controlador.abort()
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
    if (!commentText.trim()) return
    startTransition(async () => {
      // El autor lo pone el servidor desde la sesión: antes se escribía a mano.
      const res = await addComment({ ticket_id: ticket.id, message: commentText.trim() })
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
        type: editForm.type,
        priority: editForm.priority,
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

  // Los catálogos solo se piden cuando se abre la pestaña de edición.
  const { catalogos } = useCatalogos(tab === 'editar')

  // La pestaña de edición solo existe si el usuario puede editar, así que las
  // flechas deben recorrer dos o tres según el permiso.
  const idsPestanas: ('detalle' | 'comentarios' | 'editar')[] = canEdit
    ? ['detalle', 'comentarios', 'editar']
    : ['detalle', 'comentarios']
  const aria = usePestanas(idsPestanas, tab, setTab)
  const activeEmployees = catalogos.employees.filter(e => e.status === 'active')

  const titulo = (
    <>
      <div className="flex items-center gap-2 mb-1 flex-wrap">
        <span className="text-xs font-mono text-ink-60 font-semibold">#{ticket.number}</span>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${sm.bg} ${sm.color}`}>{sm.label}</span>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${pm.bg} ${pm.color}`}>{pm.label}</span>
        <span className="text-xs text-ink-60">{tm.icon} {tm.label}</span>
      </div>
      <p className="font-bold text-brand-100 text-base leading-snug truncate">{ticket.title}</p>
      <p className="text-xs text-ink-60 mt-0.5 font-normal">{timeAgo(ticket.created_at)} · por {ticket.created_by || 'IT'}</p>
    </>
  )

  const pestanas = (
    <div className="flex gap-1 mt-3 border-b border-brand-10 -mb-4 pb-0" {...aria.tablist}>
            {idsPestanas.map(t => (
              <button key={t} {...aria.tab(t)}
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
  )

  const pie = (
    <div className="flex items-center justify-between gap-3 w-full">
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
  )

  return (
    <Modal titulo={titulo} encabezado={pestanas} pie={pie} ancho="w-[720px]" onClose={onClose}>
      <div {...aria.panel}>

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
                  {fechaHora(ticket.created_at)}
                </DetailRow>
                {ticket.resolved_at && (
                  <DetailRow label="Fecha resolución">
                    {fechaCorta(ticket.resolved_at)}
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
                    disabled={!commentText.trim() || isPending}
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
                    {catalogos.assets.map(a => <option key={a.id} value={a.id}>{a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Licencia vinculada</label>
                  <select className={INP} value={editForm.license_id} onChange={e => setEditForm(f => ({ ...f, license_id: e.target.value, asset_id: '' }))}>
                    <option value="">— Sin licencia —</option>
                    {catalogos.licenses.map(l => <option key={l.id} value={l.id}>{l.name}{l.plan ? ` · ${l.plan}` : ''}</option>)}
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
      <Toasts toasts={toasts} />
    </Modal>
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
