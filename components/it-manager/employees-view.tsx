'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createEmployee, updateEmployee, deleteEmployee, assignAsset, assignLicense, revokeLicense } from '@/lib/it-manager/actions'
import { empName, licAnnualCost } from '@/lib/it-manager/types'
import type { Employee, Asset, License, Sede } from '@/lib/it-manager/types'
import { AsyncActivityFeed } from './activity-feed'
import { useViewMode, ViewToggle } from './view-toggle'
import { usePerms } from './permission-context'

const SEDE_BADGE: Record<string, string> = {
  TGU: 'bg-blue-50 text-blue-700',
  SPS: 'bg-purple-50 text-purple-700',
  OS:  'bg-green-50 text-green-700',
  CHL: 'bg-amber-50 text-amber-700',
  '':  'bg-gray-100 text-gray-500',
}

const ASSET_ICON: Record<string, string> = {
  laptop: '💻', desktop: '🖥️', monitor: '🖥️', phone: '📱', accessory: '🔌', other: '📦',
}

const INP = 'border border-gray-200 rounded-lg px-3 py-2 text-sm text-[#1a2035] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full bg-white'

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

const BLANK_EMP = {
  first_name: '', last_name: '', email: '', sede: 'TGU' as Sede, dept: '',
  id_usuario: '', start_date: '' as string | null, end_date: null as string | null,
  status: 'active' as 'active' | 'inactive', notes: '',
}

interface Assignment { license_id: string; employee_id: string }

interface Props {
  employees: Employee[]
  assets: Asset[]
  licenses: License[]
  allAssignments: Assignment[]
}

type ModalMode = 'create' | 'edit' | 'view' | null
type ViewTab = 'perfil' | 'equipos' | 'licencias' | 'historial'

// ─── Shared detail panel content ─────────────────────────────
interface PanelProps {
  selected: Employee
  viewTab: ViewTab
  setViewTab: (t: ViewTab) => void
  empAssets: Asset[]
  empLicenses: License[]
  availableAssets: Asset[]
  assignableLicenses: License[]
  quickAsset: string
  setQuickAsset: (v: string) => void
  quickLicense: string
  setQuickLicense: (v: string) => void
  onUnassignAsset: (id: string) => void
  onAssignAsset: () => void
  onRevokeLicense: (id: string) => void
  onAssignLicense: () => void
  isPending: boolean
  compact?: boolean
}

function EmployeeDetailPanel(p: PanelProps) {
  const { selected, viewTab, setViewTab, empAssets, empLicenses, availableAssets, assignableLicenses, compact } = p
  const { canEdit } = usePerms()
  return (
    <>
      {/* Tabs */}
      <div className={`flex border-b border-gray-100 flex-shrink-0 ${compact ? '' : ''}`}>
        {(['perfil','equipos','licencias','historial'] as ViewTab[]).map(tab => (
          <button
            key={tab}
            onClick={() => setViewTab(tab)}
            className={`flex-1 py-2.5 text-xs font-medium transition-colors border-b-2 ${
              viewTab === tab ? 'border-blue-600 text-blue-600' : 'border-transparent text-[#6b7a99] hover:text-[#1a2035]'
            }`}
          >
            {tab === 'perfil'    && '👤 Perfil'}
            {tab === 'equipos'   && `💻 Equipos (${empAssets.length})`}
            {tab === 'licencias' && `🔑 Lic. (${empLicenses.length})`}
            {tab === 'historial' && '📋 Historial'}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="px-5 py-4 overflow-y-auto flex-1">

        {viewTab === 'perfil' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <InfoRow label="Sede">
                {selected.sede ? (
                  <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${SEDE_BADGE[selected.sede] ?? 'bg-gray-100 text-gray-500'}`}>
                    {selected.sede}
                  </span>
                ) : '—'}
              </InfoRow>
              <InfoRow label="Departamento">{selected.dept || '—'}</InfoRow>
              <InfoRow label="ID Usuario">
                <span className="font-mono text-sm">{selected.id_usuario || '—'}</span>
              </InfoRow>
              <InfoRow label="Estado">
                <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${selected.status === 'active' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {selected.status === 'active' ? '● Activo' : '○ Inactivo'}
                </span>
              </InfoRow>
              <InfoRow label="Fecha Inicio">{selected.start_date || '—'}</InfoRow>
              <InfoRow label="Fecha Baja">{selected.end_date || '—'}</InfoRow>
            </div>
            {selected.notes && (
              <div className="p-3 bg-amber-50 border border-amber-100 rounded-lg">
                <p className="text-xs text-amber-700"><span className="font-semibold">Notas: </span>{selected.notes}</p>
              </div>
            )}
          </div>
        )}

        {viewTab === 'equipos' && (
          <div className="space-y-4">
            {empAssets.length === 0 ? (
              <div className="text-center py-8 text-[#6b7a99]">
                <p className="text-3xl mb-2 opacity-40">💻</p>
                <p className="text-sm">Sin equipos asignados</p>
              </div>
            ) : (
              <div className="space-y-2">
                {empAssets.map(a => (
                  <div key={a.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
                    <span className="text-lg flex-shrink-0">{ASSET_ICON[a.type] ?? '📦'}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[#1a2035]">{a.brand} {a.model}</p>
                      <p className="text-xs text-[#6b7a99] flex flex-wrap gap-x-3 mt-0.5">
                        {a.serie && <span className="font-mono bg-white border border-gray-200 rounded px-1">{a.serie}</span>}
                        {a.anydesk && <span>AnyDesk: {a.anydesk}</span>}
                        {a.it_tag && <span>Tag: {a.it_tag}</span>}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        onClick={() => p.onUnassignAsset(a.id)}
                        disabled={p.isPending}
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-red-300 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50 flex-shrink-0"
                      >
                        Liberar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {canEdit && availableAssets.length > 0 && (
              <div className="border-t border-gray-100 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] mb-2">Asignar equipo disponible</p>
                <div className="flex gap-2">
                  <select className={`${INP} flex-1`} value={p.quickAsset} onChange={e => p.setQuickAsset(e.target.value)}>
                    <option value="">— Seleccionar equipo —</option>
                    {availableAssets.map(a => (
                      <option key={a.id} value={a.id}>{ASSET_ICON[a.type]} {a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>
                    ))}
                  </select>
                  <button onClick={p.onAssignAsset} disabled={!p.quickAsset || p.isPending}
                    className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-40 flex-shrink-0">
                    Asignar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {viewTab === 'licencias' && (
          <div className="space-y-4">
            {empLicenses.length === 0 ? (
              <div className="text-center py-8 text-[#6b7a99]">
                <p className="text-3xl mb-2 opacity-40">🔑</p>
                <p className="text-sm">Sin licencias asignadas</p>
              </div>
            ) : (
              <div className="space-y-2">
                {empLicenses.map(l => (
                  <div key={l.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[#1a2035]">
                        {l.name}{l.plan && <span className="font-normal text-[#6b7a99]"> · {l.plan}</span>}
                      </p>
                      <p className="text-xs text-[#6b7a99] mt-0.5">
                        {l.provider} · <span className="font-medium text-blue-600">${licAnnualCost(l).toFixed(0)}/año</span>
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        onClick={() => p.onRevokeLicense(l.id)}
                        disabled={p.isPending}
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-red-300 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50 flex-shrink-0"
                      >
                        Revocar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {canEdit && assignableLicenses.length > 0 && (
              <div className="border-t border-gray-100 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] mb-2">Asignar licencia</p>
                <div className="flex gap-2">
                  <select className={`${INP} flex-1`} value={p.quickLicense} onChange={e => p.setQuickLicense(e.target.value)}>
                    <option value="">— Seleccionar licencia —</option>
                    {assignableLicenses.map(l => {
                      const slots = l.total_units - (l.assigned_count ?? 0)
                      return (
                        <option key={l.id} value={l.id}>
                          {l.name}{l.plan ? ` · ${l.plan}` : ''} ({slots} disponible{slots !== 1 ? 's' : ''})
                        </option>
                      )
                    })}
                  </select>
                  <button onClick={p.onAssignLicense} disabled={!p.quickLicense || p.isPending}
                    className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-40 flex-shrink-0">
                    Asignar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {viewTab === 'historial' && (
          <AsyncActivityFeed url={`/api/it-manager/activity?employeeId=${selected.id}`} compact />
        )}
      </div>
    </>
  )
}

// ─── Main component ───────────────────────────────────────────
export function EmployeesView({ employees, assets, licenses, allAssignments }: Props) {
  const router = useRouter()
  const { canCreate, canEdit, canDelete } = usePerms()
  const [isPending, startTransition] = useTransition()
  const { toasts, show } = useToast()
  const [viewMode, setViewMode] = useViewMode('employees')

  const [q, setQ] = useState('')
  const [sedeFilter, setSedeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [modalMode, setModalMode] = useState<ModalMode>(null)
  const [selected, setSelected] = useState<Employee | null>(null)
  const [form, setForm] = useState<typeof BLANK_EMP>(BLANK_EMP)
  const [viewTab, setViewTab] = useState<ViewTab>('perfil')
  const [quickAsset, setQuickAsset] = useState('')
  const [quickLicense, setQuickLicense] = useState('')

  const filtered = employees
    .filter(e => {
      const matchQ = !q || [empName(e), e.email, e.id_usuario].some(v => v.toLowerCase().includes(q.toLowerCase()))
      const matchSede = !sedeFilter || e.sede === sedeFilter
      const matchStatus = !statusFilter || e.status === statusFilter
      return matchQ && matchSede && matchStatus
    })
    .sort((a, b) => empName(a).localeCompare(empName(b)))

  const empAssets = selected ? assets.filter(a => a.assigned_to_id === selected.id) : []
  const empLicenseIds = selected ? allAssignments.filter(a => a.employee_id === selected.id).map(a => a.license_id) : []
  const empLicenses = licenses.filter(l => empLicenseIds.includes(l.id))
  const availableAssets = assets.filter(a => a.status === 'available')
  const assignableLicenses = licenses.filter(l => !empLicenseIds.includes(l.id) && (l.assigned_count ?? 0) < l.total_units)

  function openCreate() { setForm({ ...BLANK_EMP }); setSelected(null); setModalMode('create') }
  function openEdit(e: Employee) {
    setForm({
      first_name: e.first_name, last_name: e.last_name, email: e.email,
      sede: e.sede || 'TGU', dept: e.dept, id_usuario: e.id_usuario,
      start_date: e.start_date, end_date: e.end_date, status: e.status, notes: e.notes,
    })
    setSelected(e); setModalMode('edit')
  }
  function openView(e: Employee) {
    setSelected(e); setViewTab('perfil'); setQuickAsset(''); setQuickLicense('')
    if (viewMode !== 'lateral') setModalMode('view')
  }
  function closeModal() { setModalMode(null) }

  function setField<K extends keyof typeof BLANK_EMP>(k: K, v: (typeof BLANK_EMP)[K]) {
    setForm(f => ({ ...f, [k]: v }))
  }

  async function handleSave() {
    if (!form.first_name.trim() || !form.last_name.trim() || !form.email.trim()) {
      show('Nombre, apellido y correo son requeridos', false); return
    }
    startTransition(async () => {
      if (modalMode === 'create') {
        const res = await createEmployee(form as Omit<Employee, 'id' | 'created_at' | 'updated_at'>)
        if (res.error) { show(res.error, false); return }
        show('Usuario creado')
      } else if (modalMode === 'edit' && selected) {
        const res = await updateEmployee(selected.id, form)
        if (res.error) { show(res.error, false); return }
        show('Usuario actualizado')
      }
      closeModal(); router.refresh()
    })
  }

  async function handleDelete(e: Employee) {
    if (!window.confirm(`¿Eliminar a ${empName(e)}?`)) return
    startTransition(async () => {
      const res = await deleteEmployee(e.id)
      if (res.error) { show(res.error, false); return }
      show('Usuario eliminado')
      if (selected?.id === e.id) setSelected(null)
      router.refresh()
    })
  }

  async function handleUnassignAsset(assetId: string) {
    startTransition(async () => {
      const res = await assignAsset(assetId, null)
      if (res.error) { show(res.error, false); return }
      show('Equipo liberado'); router.refresh()
    })
  }

  async function handleQuickAssignAsset() {
    if (!selected || !quickAsset) return
    startTransition(async () => {
      const res = await assignAsset(quickAsset, selected.id)
      if (res.error) { show(res.error, false); return }
      show('Equipo asignado'); setQuickAsset(''); router.refresh()
    })
  }

  async function handleRevokeLicense(licenseId: string) {
    if (!selected) return
    startTransition(async () => {
      const res = await revokeLicense(licenseId, selected.id)
      if (res.error) { show(res.error, false); return }
      show('Licencia revocada'); router.refresh()
    })
  }

  async function handleQuickAssignLicense() {
    if (!selected || !quickLicense) return
    startTransition(async () => {
      const res = await assignLicense(quickLicense, selected.id)
      if (res.error) { show(res.error, false); return }
      show('Licencia asignada'); setQuickLicense(''); router.refresh()
    })
  }

  const panelProps: PanelProps = {
    selected: selected!,
    viewTab, setViewTab,
    empAssets, empLicenses,
    availableAssets, assignableLicenses,
    quickAsset, setQuickAsset,
    quickLicense, setQuickLicense,
    onUnassignAsset: handleUnassignAsset,
    onAssignAsset: handleQuickAssignAsset,
    onRevokeLicense: handleRevokeLicense,
    onAssignLicense: handleQuickAssignLicense,
    isPending,
  }

  return (
    <div>
      {/* Toolbar */}
      <div className="flex gap-3 mb-4 items-center flex-wrap">
        <input
          className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-56"
          placeholder="🔍 Buscar nombre, correo..."
          value={q} onChange={e => setQ(e.target.value)}
        />
        <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"
          value={sedeFilter} onChange={e => setSedeFilter(e.target.value)}>
          <option value="">Todas las sedes</option>
          {(['TGU','SPS','OS','CHL'] as Sede[]).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"
          value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">Todos</option>
          <option value="active">Activos</option>
          <option value="inactive">Inactivos</option>
        </select>
        <span className="text-sm text-[#6b7a99] font-medium">{filtered.length} usuarios</span>
        <div className="ml-auto flex gap-2">
          <ViewToggle mode={viewMode} onChange={setViewMode} />
          {canCreate && (
            <button onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors">
              + Nuevo Usuario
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
                {['Nombre','Correo','Sede','Depto','ID Usuario','Estado','Equipos',''].map((h, i) => (
                  <th key={i} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-12 text-[#6b7a99]">Sin resultados</td></tr>
              ) : filtered.map(e => {
                const ea = assets.filter(a => a.assigned_to_id === e.id).length
                return (
                  <tr key={e.id} className="border-t border-gray-100 hover:bg-blue-50/30">
                    <td className="px-4 py-3 font-semibold text-[#1a2035] text-sm">{empName(e)}</td>
                    <td className="px-4 py-3 text-xs text-[#6b7a99]">{e.email}</td>
                    <td className="px-4 py-3">
                      {e.sede && (
                        <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${SEDE_BADGE[e.sede] ?? 'bg-gray-100 text-gray-500'}`}>{e.sede}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#6b7a99]">{e.dept || '—'}</td>
                    <td className="px-4 py-3 text-xs text-[#6b7a99] font-mono">{e.id_usuario || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${e.status === 'active' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {e.status === 'active' ? '● Activo' : '○ Inactivo'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold bg-gray-100 text-gray-600">💻 {ea}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <button onClick={() => openView(e)} title="Ver perfil" className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-sm">👁</button>
                        {canEdit && <button onClick={() => openEdit(e)} title="Editar" className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-sm">✏️</button>}
                        {canDelete && <button onClick={() => handleDelete(e)} title="Eliminar" className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-red-600 hover:bg-red-50 text-sm">🗑</button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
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
          {filtered.map(e => {
            const ea = assets.filter(a => a.assigned_to_id === e.id).length
            const el = allAssignments.filter(a => a.employee_id === e.id).length
            return (
              <div key={e.id} className="bg-white rounded-xl border border-gray-200 p-4 hover:border-blue-300 hover:shadow-md transition-all flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                    {e.first_name[0]}{e.last_name[0]}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1a2035] text-sm truncate">{empName(e)}</p>
                    <p className="text-xs text-[#6b7a99] truncate">{e.email}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 items-center text-xs">
                  {e.sede && <span className={`px-2 py-0.5 rounded font-semibold ${SEDE_BADGE[e.sede] ?? 'bg-gray-100 text-gray-500'}`}>{e.sede}</span>}
                  {e.dept && <span className="text-[#6b7a99]">{e.dept}</span>}
                  <span className={`ml-auto px-2 py-0.5 rounded font-semibold ${e.status === 'active' ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {e.status === 'active' ? '● Activo' : '○ Inactivo'}
                  </span>
                </div>
                <div className="flex gap-4 text-xs text-[#6b7a99]">
                  <span>💻 {ea} equipo{ea !== 1 ? 's' : ''}</span>
                  <span>🔑 {el} licencia{el !== 1 ? 's' : ''}</span>
                </div>
                <div className="flex gap-1.5 pt-1 border-t border-gray-100">
                  <button onClick={() => openView(e)} className="flex-1 text-xs py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors text-center">
                    👁 Ver
                  </button>
                  {canEdit && (
                    <button onClick={() => openEdit(e)} className="flex-1 text-xs py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-700 hover:bg-gray-50 transition-colors text-center">
                      ✏️ Editar
                    </button>
                  )}
                  {canDelete && (
                    <button onClick={() => handleDelete(e)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-500 hover:bg-red-50 transition-colors text-xs">
                      🗑
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ─── Vista Lateral ─── */}
      {viewMode === 'lateral' && (
        <div className="flex rounded-xl border border-gray-200 shadow-sm overflow-hidden bg-white" style={{ maxHeight: 'calc(100vh - 220px)', minHeight: '500px' }}>
          {/* Panel izquierdo */}
          <div className="w-72 flex-shrink-0 border-r border-gray-200 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-sm text-[#6b7a99]">Sin resultados</div>
            ) : filtered.map(e => (
              <button
                key={e.id}
                onClick={() => { setSelected(e); setViewTab('perfil'); setQuickAsset(''); setQuickLicense('') }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 border-b border-gray-50 transition-colors text-left ${
                  selected?.id === e.id
                    ? 'bg-blue-50 border-l-[3px] border-l-blue-600 pl-[9px]'
                    : 'hover:bg-gray-50 border-l-[3px] border-l-transparent'
                }`}
              >
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white font-bold text-xs flex-shrink-0">
                  {e.first_name[0]}{e.last_name[0]}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#1a2035] truncate">{empName(e)}</p>
                  <p className="text-xs text-[#6b7a99] truncate">{e.dept || e.sede || '—'}</p>
                </div>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${e.status === 'active' ? 'bg-green-500' : 'bg-gray-300'}`} />
              </button>
            ))}
          </div>

          {/* Panel derecho */}
          <div className="flex-1 overflow-y-auto flex flex-col">
            {!selected ? (
              <div className="flex flex-col items-center justify-center h-full text-[#6b7a99] gap-3 select-none">
                <span className="text-5xl opacity-20">👤</span>
                <p className="text-sm">Selecciona un usuario para ver su detalle</p>
              </div>
            ) : (
              <>
                {/* Header panel */}
                <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3 flex-shrink-0">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                    {selected.first_name[0]}{selected.last_name[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-[#1a2035] leading-tight truncate">{empName(selected)}</p>
                    <p className="text-xs text-[#6b7a99] truncate">{selected.email}</p>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    {canEdit && (
                      <button onClick={() => openEdit(selected)} className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors">
                        ✏️ Editar
                      </button>
                    )}
                    {canDelete && (
                      <button onClick={() => handleDelete(selected)} className="text-xs px-2 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-500 hover:bg-red-50 transition-colors">
                        🗑
                      </button>
                    )}
                  </div>
                </div>
                <EmployeeDetailPanel {...panelProps} compact />
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── Modal Crear / Editar ─── */}
      {(modalMode === 'create' || modalMode === 'edit') && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl w-[520px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="font-bold text-[#1a2035]">{modalMode === 'create' ? 'Nuevo Usuario' : 'Editar Usuario'}</h3>
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <div className="px-6 py-4 overflow-y-auto flex-1 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Field label="Nombre">
                  <input className={INP} value={form.first_name} onChange={e => setField('first_name', e.target.value)} />
                </Field>
                <Field label="Apellido">
                  <input className={INP} value={form.last_name} onChange={e => setField('last_name', e.target.value)} />
                </Field>
              </div>
              <Field label="Correo">
                <input className={INP} type="email" value={form.email} onChange={e => setField('email', e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Sede">
                  <select className={INP} value={form.sede} onChange={e => setField('sede', e.target.value as Sede)}>
                    {(['TGU','SPS','OS','CHL'] as Sede[]).map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="Departamento">
                  <input className={INP} value={form.dept} onChange={e => setField('dept', e.target.value)} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <Field label="ID Usuario">
                  <input className={INP} value={form.id_usuario} onChange={e => setField('id_usuario', e.target.value)} />
                </Field>
                <Field label="Fecha Inicio">
                  <input className={INP} type="date" value={form.start_date ?? ''} onChange={e => setField('start_date', e.target.value || null)} />
                </Field>
              </div>
              <Field label="Estado">
                <select className={INP} value={form.status} onChange={e => setField('status', e.target.value as 'active' | 'inactive')}>
                  <option value="active">Activo</option>
                  <option value="inactive">Inactivo</option>
                </select>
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

      {/* ─── Modal Ver Perfil (modo listado / cuadrícula) ─── */}
      {modalMode === 'view' && selected && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl w-[660px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-purple-600 flex items-center justify-center text-white font-bold text-base flex-shrink-0">
                  {selected.first_name[0]}{selected.last_name[0]}
                </div>
                <div>
                  <p className="font-bold text-[#1a2035] leading-tight">{empName(selected)}</p>
                  <p className="text-xs text-[#6b7a99]">{selected.email}</p>
                </div>
              </div>
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <EmployeeDetailPanel {...panelProps} />
            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-2 bg-gray-50 rounded-b-2xl flex-shrink-0">
              <button onClick={closeModal} className="border border-gray-200 text-gray-500 hover:text-gray-700 text-sm px-4 py-2 rounded-lg bg-white">Cerrar</button>
              {canEdit && (
                <button onClick={() => { closeModal(); setTimeout(() => openEdit(selected), 50) }} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg">
                  ✏️ Editar datos
                </button>
              )}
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
