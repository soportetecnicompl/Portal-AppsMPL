'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createAsset, updateAsset, deleteAsset, assignAsset } from '@/lib/it-manager/actions'
import { empName } from '@/lib/it-manager/types'
import type { Asset, Employee, AssetType, AssetStatus } from '@/lib/it-manager/types'
import { AsyncActivityFeed } from './activity-feed'
import { useViewMode, ViewToggle } from './view-toggle'
import { usePerms } from './permission-context'

const INP = 'border border-gray-200 rounded-lg px-3 py-2 text-sm text-[#1a2035] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full bg-white'

const TYPE_ICON: Record<string, string> = {
  laptop: '💻', desktop: '🖥️', monitor: '🖥️', phone: '📱', accessory: '🔌', other: '📦',
}

const STATUS_BADGE: Record<string, string> = {
  available: 'bg-green-50 text-green-700',
  assigned: 'bg-blue-50 text-blue-700',
  maintenance: 'bg-amber-50 text-amber-700',
  retired: 'bg-gray-100 text-gray-500',
}

const STATUS_LABEL: Record<string, string> = {
  available: 'Disponible', assigned: 'Asignado',
  maintenance: 'Mantenimiento', retired: 'Dado de baja',
}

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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">{label}</label>
      {children}
    </div>
  )
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-gray-50 rounded-lg p-3 border border-gray-100">
      <p className="text-[10px] font-bold uppercase tracking-widest text-[#6b7a99] mb-1">{label}</p>
      <div className="text-sm text-[#1a2035]">{children}</div>
    </div>
  )
}

const BLANK_ASSET = {
  type: 'laptop' as AssetType,
  brand: '', model: '', serie: '', it_tag: '', anydesk: '',
  status: 'available' as AssetStatus,
  assigned_to_id: null as string | null,
  assigned_date: null as string | null,
  purchase_price: 0 as number,
  purchase_date: null as string | null,
  notes: '',
}

interface Props { assets: Asset[]; employees: Employee[] }
type ModalMode = 'create' | 'edit' | 'assign' | null
type ViewTab = 'detalle' | 'historial'

// ─── Panel de detalle compartido ─────────────────────────────
function AssetDetailPanel({ asset, viewTab, setViewTab }: { asset: Asset; viewTab: ViewTab; setViewTab: (t: ViewTab) => void }) {
  return (
    <>
      <div className="flex border-b border-gray-100 flex-shrink-0">
        {(['detalle','historial'] as ViewTab[]).map(tab => (
          <button key={tab} onClick={() => setViewTab(tab)}
            className={`flex-1 py-2.5 text-xs font-medium transition-colors border-b-2 ${
              viewTab === tab ? 'border-blue-600 text-blue-600' : 'border-transparent text-[#6b7a99] hover:text-[#1a2035]'
            }`}
          >
            {tab === 'detalle' ? '🔎 Detalle' : '📋 Historial'}
          </button>
        ))}
      </div>
      <div className="px-5 py-4 overflow-y-auto flex-1">
        {viewTab === 'detalle' && (
          <div className="grid grid-cols-2 gap-2.5">
            <InfoRow label="Estado">
              <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[asset.status] ?? 'bg-gray-100 text-gray-500'}`}>
                {STATUS_LABEL[asset.status] ?? asset.status}
              </span>
            </InfoRow>
            <InfoRow label="Asignado a">
              {asset.employee ? `${empName(asset.employee)} — ${asset.employee.email}` : '—'}
            </InfoRow>
            <InfoRow label="Número de Serie">
              <span className="font-mono text-xs">{asset.serie || '—'}</span>
            </InfoRow>
            <InfoRow label="AnyDesk">
              <span className="font-mono text-xs">{asset.anydesk || '—'}</span>
            </InfoRow>
            <InfoRow label="Tag IT">{asset.it_tag || '—'}</InfoRow>
            <InfoRow label="Precio de Compra">
              {asset.purchase_price > 0 ? `$${asset.purchase_price.toLocaleString()}` : '—'}
            </InfoRow>
            <InfoRow label="Fecha de Compra">{asset.purchase_date || '—'}</InfoRow>
            <InfoRow label="Fecha de Asignación">{asset.assigned_date || '—'}</InfoRow>
            {asset.notes && (
              <div className="col-span-2 p-3 bg-amber-50 border border-amber-100 rounded-lg">
                <p className="text-xs text-amber-700"><span className="font-semibold">Notas: </span>{asset.notes}</p>
              </div>
            )}
          </div>
        )}
        {viewTab === 'historial' && (
          <AsyncActivityFeed url={`/api/it-manager/activity?assetId=${asset.id}`} compact />
        )}
      </div>
    </>
  )
}

// ─── Main component ───────────────────────────────────────────
export function AssetsView({ assets, employees }: Props) {
  const router = useRouter()
  const { canCreate, canEdit, canDelete } = usePerms()
  const [isPending, startTransition] = useTransition()
  const { toasts, show } = useToast()
  const [viewMode, setViewMode] = useViewMode('assets')

  const [q, setQ] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [modalMode, setModalMode] = useState<ModalMode>(null)
  const [selected, setSelected] = useState<Asset | null>(null)
  const [form, setForm] = useState<typeof BLANK_ASSET>(BLANK_ASSET)
  const [assignTarget, setAssignTarget] = useState<string>('')
  const [viewTab, setViewTab] = useState<ViewTab>('detalle')

  const activeEmployees = employees.filter(e => e.status === 'active')

  const filtered = assets
    .filter(a => {
      const matchQ = !q || [a.brand, a.model, a.serie, a.it_tag, a.anydesk, a.employee?.email ?? ''].some(v => v.toLowerCase().includes(q.toLowerCase()))
      const matchType = !typeFilter || a.type === typeFilter
      const matchStatus = !statusFilter || a.status === statusFilter
      return matchQ && matchType && matchStatus
    })
    .sort((a, b) => `${a.brand} ${a.model}`.localeCompare(`${b.brand} ${b.model}`))

  function openCreate() { setForm({ ...BLANK_ASSET }); setSelected(null); setModalMode('create') }
  function openEdit(a: Asset) {
    setForm({
      type: a.type, brand: a.brand, model: a.model, serie: a.serie, it_tag: a.it_tag,
      anydesk: a.anydesk, status: a.status, assigned_to_id: a.assigned_to_id,
      assigned_date: a.assigned_date, purchase_price: a.purchase_price,
      purchase_date: a.purchase_date, notes: a.notes,
    })
    setSelected(a); setModalMode('edit')
  }
  function openAssign(a: Asset) { setSelected(a); setAssignTarget(a.assigned_to_id ?? ''); setModalMode('assign') }
  function openView(a: Asset) {
    setSelected(a); setViewTab('detalle')
    if (viewMode !== 'lateral') setModalMode(null)
  }
  function closeModal() { setModalMode(null) }

  function setField<K extends keyof typeof BLANK_ASSET>(k: K, v: (typeof BLANK_ASSET)[K]) {
    setForm(f => ({ ...f, [k]: v }))
  }

  async function handleSave() {
    if (!form.brand.trim() || !form.model.trim()) { show('Marca y modelo son requeridos', false); return }
    startTransition(async () => {
      if (modalMode === 'create') {
        const res = await createAsset(form as Omit<Asset, 'id' | 'created_at' | 'updated_at' | 'employee'>)
        if (res.error) { show(res.error, false); return }
        show('Equipo creado')
      } else if (modalMode === 'edit' && selected) {
        const res = await updateAsset(selected.id, form)
        if (res.error) { show(res.error, false); return }
        show('Equipo actualizado')
      }
      closeModal(); router.refresh()
    })
  }

  async function handleAssign() {
    if (!selected) return
    startTransition(async () => {
      const res = await assignAsset(selected.id, assignTarget || null)
      if (res.error) { show(res.error, false); return }
      show(assignTarget ? 'Equipo asignado' : 'Equipo liberado')
      closeModal(); router.refresh()
    })
  }

  async function handleDelete(a: Asset) {
    if (!window.confirm(`¿Eliminar ${a.brand} ${a.model}?`)) return
    startTransition(async () => {
      const res = await deleteAsset(a.id)
      if (res.error) { show(res.error, false); return }
      show('Equipo eliminado')
      if (selected?.id === a.id) setSelected(null)
      router.refresh()
    })
  }

  return (
    <div>
      {/* Resumen */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        {(['available','assigned','maintenance','retired'] as AssetStatus[]).map(s => {
          const count = assets.filter(a => a.status === s).length
          return (
            <button key={s} onClick={() => setStatusFilter(statusFilter === s ? '' : s)}
              className={`rounded-xl border p-3 text-left transition-all ${statusFilter === s ? 'border-blue-400 ring-2 ring-blue-100 bg-blue-50' : 'bg-white border-gray-200 hover:border-blue-300'}`}>
              <p className="text-2xl font-bold text-[#1a2035]">{count}</p>
              <p className="text-xs text-[#6b7a99] mt-0.5">{STATUS_LABEL[s]}</p>
            </button>
          )
        })}
      </div>

      {/* Toolbar */}
      <div className="flex gap-3 mb-4 items-center flex-wrap">
        <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-56"
          placeholder="🔍 Buscar marca, serie, AnyDesk..."
          value={q} onChange={e => setQ(e.target.value)} />
        <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"
          value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
          <option value="">Todos los tipos</option>
          {Object.keys(TYPE_ICON).map(t => (
            <option key={t} value={t}>{TYPE_ICON[t]} {t.charAt(0).toUpperCase() + t.slice(1)}</option>
          ))}
        </select>
        <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"
          value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">Todos los estados</option>
          {Object.keys(STATUS_LABEL).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <span className="text-sm text-[#6b7a99] font-medium">{filtered.length} equipos</span>
        <div className="ml-auto flex gap-2">
          <ViewToggle mode={viewMode} onChange={setViewMode} />
          {canCreate && (
            <button onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors">
              + Nuevo Equipo
            </button>
          )}
        </div>
      </div>

      {/* ─── Vista Listado ─── */}
      {viewMode === 'list' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                {['Tipo','Marca / Modelo','Serie','AnyDesk','Tag','Estado','Asignado a','Precio',''].map((h, i) => (
                  <th key={i} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={9} className="text-center py-12 text-[#6b7a99]">Sin resultados</td></tr>
              ) : filtered.map(a => (
                <tr key={a.id} className="border-t border-gray-100 hover:bg-blue-50/30">
                  <td className="px-4 py-3 text-base text-center">{TYPE_ICON[a.type] ?? '📦'}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#1a2035] text-sm">{a.brand}</p>
                    <p className="text-xs text-[#6b7a99]">{a.model}</p>
                  </td>
                  <td className="px-4 py-3">
                    {a.serie ? <span className="font-mono text-xs bg-gray-100 border border-gray-200 rounded px-1.5 py-0.5 text-blue-700">{a.serie}</span>
                      : <span className="text-[#6b7a99] text-xs">—</span>}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#6b7a99] font-mono">{a.anydesk || '—'}</td>
                  <td className="px-4 py-3 text-xs text-[#6b7a99]">{a.it_tag || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[a.status] ?? 'bg-gray-100 text-gray-500'}`}>
                      {STATUS_LABEL[a.status] ?? a.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#6b7a99]">
                    {a.employee ? <div><p className="font-medium text-[#1a2035]">{empName(a.employee)}</p><p>{a.employee.email}</p></div> : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#6b7a99] font-medium">
                    {a.purchase_price > 0 ? `$${a.purchase_price.toLocaleString()}` : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <button onClick={() => openView(a)} title="Ver detalle" className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-sm">👁</button>
                      {canEdit && <button onClick={() => openAssign(a)} title="Asignar" className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-blue-600 hover:bg-blue-50 text-sm">🔗</button>}
                      {canEdit && <button onClick={() => openEdit(a)} title="Editar" className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-sm">✏️</button>}
                      {canDelete && <button onClick={() => handleDelete(a)} title="Eliminar" className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-red-600 hover:bg-red-50 text-sm">🗑</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ─── Vista Cuadrícula ─── */}
      {viewMode === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.length === 0 && (
            <div className="col-span-full text-center py-12 text-[#6b7a99]">Sin resultados</div>
          )}
          {filtered.map(a => (
            <div key={a.id} className="bg-white rounded-xl border border-gray-200 p-4 hover:border-blue-300 hover:shadow-md transition-all flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-xl flex-shrink-0">
                  {TYPE_ICON[a.type] ?? '📦'}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-[#1a2035] text-sm truncate">{a.brand} {a.model}</p>
                  {a.serie && <p className="text-xs font-mono text-[#6b7a99] truncate">{a.serie}</p>}
                </div>
                <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold flex-shrink-0 ${STATUS_BADGE[a.status] ?? 'bg-gray-100 text-gray-500'}`}>
                  {STATUS_LABEL[a.status]}
                </span>
              </div>
              {a.employee && (
                <div className="flex items-center gap-2 text-xs text-[#6b7a99] bg-blue-50 rounded-lg px-3 py-2">
                  <span>👤</span>
                  <span className="truncate font-medium text-blue-700">{empName(a.employee)}</span>
                </div>
              )}
              <div className="flex gap-3 text-xs text-[#6b7a99]">
                {a.anydesk && <span>AnyDesk: {a.anydesk}</span>}
                {a.it_tag && <span>Tag: {a.it_tag}</span>}
                {a.purchase_price > 0 && <span className="ml-auto font-medium text-[#1a2035]">${a.purchase_price.toLocaleString()}</span>}
              </div>
              <div className="flex gap-1.5 pt-1 border-t border-gray-100">
                <button onClick={() => openView(a)} className="flex-1 text-xs py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors text-center">
                  👁 Ver
                </button>
                {canEdit && <button onClick={() => openAssign(a)} className="flex-1 text-xs py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors text-center">🔗 Asignar</button>}
                {canEdit && <button onClick={() => openEdit(a)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-gray-300 hover:text-gray-700 hover:bg-gray-50 transition-colors text-xs">✏️</button>}
                {canDelete && <button onClick={() => handleDelete(a)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-500 hover:bg-red-50 transition-colors text-xs">🗑</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ─── Vista Lateral ─── */}
      {viewMode === 'lateral' && (
        <div className="flex rounded-xl border border-gray-200 shadow-sm overflow-hidden bg-white" style={{ maxHeight: 'calc(100vh - 280px)', minHeight: '500px' }}>
          {/* Panel izquierdo */}
          <div className="w-72 flex-shrink-0 border-r border-gray-200 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-sm text-[#6b7a99]">Sin resultados</div>
            ) : filtered.map(a => (
              <button key={a.id} onClick={() => { setSelected(a); setViewTab('detalle') }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 border-b border-gray-50 transition-colors text-left ${
                  selected?.id === a.id
                    ? 'bg-blue-50 border-l-[3px] border-l-blue-600 pl-[9px]'
                    : 'hover:bg-gray-50 border-l-[3px] border-l-transparent'
                }`}
              >
                <div className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center flex-shrink-0 text-base">
                  {TYPE_ICON[a.type] ?? '📦'}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#1a2035] truncate">{a.brand} {a.model}</p>
                  <p className="text-xs text-[#6b7a99] truncate">{a.serie || STATUS_LABEL[a.status]}</p>
                </div>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${a.status === 'available' ? 'bg-green-500' : a.status === 'assigned' ? 'bg-blue-500' : a.status === 'maintenance' ? 'bg-amber-500' : 'bg-gray-300'}`} />
              </button>
            ))}
          </div>

          {/* Panel derecho */}
          <div className="flex-1 overflow-y-auto flex flex-col">
            {!selected ? (
              <div className="flex flex-col items-center justify-center h-full text-[#6b7a99] gap-3 select-none">
                <span className="text-5xl opacity-20">💻</span>
                <p className="text-sm">Selecciona un equipo para ver su detalle</p>
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3 flex-shrink-0">
                  <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-xl flex-shrink-0">
                    {TYPE_ICON[selected.type] ?? '📦'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-[#1a2035] leading-tight truncate">{selected.brand} {selected.model}</p>
                    <p className="text-xs text-[#6b7a99]">{selected.serie || 'Sin serie'}</p>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    {canEdit && <button onClick={() => openAssign(selected)} className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors">🔗</button>}
                    {canEdit && <button onClick={() => openEdit(selected)} className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors">✏️</button>}
                    {canDelete && <button onClick={() => handleDelete(selected)} className="text-xs px-2 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-500 hover:bg-red-50 transition-colors">🗑</button>}
                  </div>
                </div>
                <AssetDetailPanel asset={selected} viewTab={viewTab} setViewTab={setViewTab} />
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── Modal Ver Detalle (modo listado / cuadrícula) ─── */}
      {selected && viewMode !== 'lateral' && modalMode === null && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl w-[600px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-xl">{TYPE_ICON[selected.type] ?? '📦'}</div>
                <div>
                  <p className="font-bold text-[#1a2035]">{selected.brand} {selected.model}</p>
                  <p className="text-xs text-[#6b7a99]">{selected.serie || 'Sin serie'}</p>
                </div>
              </div>
              <button onClick={() => setSelected(null)} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <AssetDetailPanel asset={selected} viewTab={viewTab} setViewTab={setViewTab} />
            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-2 bg-gray-50 rounded-b-2xl flex-shrink-0">
              <button onClick={() => setSelected(null)} className="border border-gray-200 text-gray-500 text-sm px-4 py-2 rounded-lg bg-white">Cerrar</button>
              {canEdit && (
                <button onClick={() => { setSelected(null); setTimeout(() => openEdit(selected!), 50) }} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg">
                  ✏️ Editar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ─── Modal Crear / Editar ─── */}
      {(modalMode === 'create' || modalMode === 'edit') && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl w-[560px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="font-bold text-[#1a2035]">{modalMode === 'create' ? 'Nuevo Equipo' : 'Editar Equipo'}</h3>
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <div className="px-6 py-4 overflow-y-auto flex-1 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Tipo">
                  <select className={INP} value={form.type} onChange={e => setField('type', e.target.value as AssetType)}>
                    {Object.entries(TYPE_ICON).map(([t, icon]) => (
                      <option key={t} value={t}>{icon} {t.charAt(0).toUpperCase() + t.slice(1)}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Estado">
                  <select className={INP} value={form.status} onChange={e => setField('status', e.target.value as AssetStatus)}>
                    {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Marca"><input className={INP} value={form.brand} onChange={e => setField('brand', e.target.value)} /></Field>
                <Field label="Modelo"><input className={INP} value={form.model} onChange={e => setField('model', e.target.value)} /></Field>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Número de Serie"><input className={INP} value={form.serie} onChange={e => setField('serie', e.target.value)} /></Field>
                <Field label="AnyDesk ID"><input className={INP} value={form.anydesk} onChange={e => setField('anydesk', e.target.value)} /></Field>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Tag IT"><input className={INP} value={form.it_tag} onChange={e => setField('it_tag', e.target.value)} /></Field>
                <Field label="Precio de Compra">
                  <input className={INP} type="number" min="0" step="0.01" value={form.purchase_price || ''} onChange={e => setField('purchase_price', parseFloat(e.target.value) || 0)} />
                </Field>
              </div>
              <Field label="Fecha de Compra">
                <input className={INP} type="date" value={form.purchase_date ?? ''} onChange={e => setField('purchase_date', e.target.value || null)} />
              </Field>
              <Field label="Notas">
                <textarea className={`${INP} min-h-[60px] resize-y`} value={form.notes} onChange={e => setField('notes', e.target.value)} />
              </Field>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-2 bg-gray-50 rounded-b-2xl">
              <button onClick={closeModal} className="border border-gray-200 text-gray-500 hover:text-gray-700 hover:border-gray-300 text-sm px-4 py-2 rounded-lg bg-white">Cancelar</button>
              <button onClick={handleSave} disabled={isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50">
                {isPending ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Modal Asignar ─── */}
      {modalMode === 'assign' && selected && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl w-[420px] max-w-[95vw] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="font-bold text-[#1a2035]">Asignar Equipo</h3>
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                <span className="text-xl">{TYPE_ICON[selected.type] ?? '📦'}</span>
                <div>
                  <p className="font-semibold text-[#1a2035] text-sm">{selected.brand} {selected.model}</p>
                  {selected.serie && <p className="text-xs font-mono text-[#6b7a99]">{selected.serie}</p>}
                </div>
              </div>
              <Field label="Asignar a">
                <select className={INP} value={assignTarget} onChange={e => setAssignTarget(e.target.value)}>
                  <option value="">— Sin asignar (liberar) —</option>
                  {activeEmployees.sort((a, b) => empName(a).localeCompare(empName(b))).map(e => (
                    <option key={e.id} value={e.id}>{empName(e)} ({e.email})</option>
                  ))}
                </select>
              </Field>
              {!assignTarget && selected.assigned_to_id && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                  ⚠️ Esto liberará el equipo y lo marcará como disponible.
                </p>
              )}
            </div>
            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-2 bg-gray-50 rounded-b-2xl">
              <button onClick={closeModal} className="border border-gray-200 text-gray-500 hover:text-gray-700 text-sm px-4 py-2 rounded-lg bg-white">Cancelar</button>
              <button onClick={handleAssign} disabled={isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50">
                {isPending ? 'Guardando...' : assignTarget ? 'Asignar' : 'Liberar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toasts */}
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
