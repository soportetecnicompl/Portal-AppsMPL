'use client'

import { useState, useTransition } from 'react'
import { XCircle } from 'lucide-react'
import { createTicket } from '@/lib/it-manager/ticket-actions'
import { empName } from '@/lib/it-manager/types'
import type { TicketType, TicketPriority } from '@/lib/it-manager/types'
import { INP, Modal } from '../ui'
import { TYPE_META, PRIORITY_META } from './meta'
import { useCatalogos } from './use-catalogos'

export function CreateTicketModal({ onClose, onCreated }: {
  onClose: () => void
  onCreated: () => void
}) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    title: '', description: '', type: 'soporte' as TicketType,
    priority: 'media' as TicketPriority, employee_id: '',
    asset_id: '', license_id: '', assigned_to: '', notes: '',
  })

  const { catalogos } = useCatalogos(true)
  const activeEmployees = catalogos.employees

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
        assigned_to: form.assigned_to.trim(),
        notes: form.notes.trim(),
      })
      if (res.error) { setError(res.error); return }
      onCreated()
      onClose()
    })
  }

  const pie = (
    <>
      <button onClick={onClose} className="border border-brand-10 text-ink-60 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
      <button onClick={handleSubmit} disabled={isPending} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-5 py-2 rounded-sm disabled:opacity-50">
        {isPending ? 'Creando...' : 'Crear Ticket'}
      </button>
    </>
  )

  return (
    <Modal titulo="Nuevo Ticket" pie={pie} onClose={onClose}>
      <div className="px-6 py-5 space-y-4">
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
                {catalogos.assets.map(a => <option key={a.id} value={a.id}>{a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Licencia vinculada</label>
              <select className={INP} value={form.license_id} onChange={e => set('license_id', e.target.value)}>
                <option value="">— Sin licencia —</option>
                {catalogos.licenses.map(l => <option key={l.id} value={l.id}>{l.name}{l.plan ? ` · ${l.plan}` : ''}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Asignar a (opcional)</label>
            <input className={INP} placeholder="Técnico IT..." value={form.assigned_to} onChange={e => set('assigned_to', e.target.value)} />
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
    </Modal>
  )
}
