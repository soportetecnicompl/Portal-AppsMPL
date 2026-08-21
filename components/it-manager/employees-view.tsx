'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { updateEmployee, deleteEmployee, assignAsset, assignLicense, revokeLicense } from '@/lib/it-manager/actions'
import { empName, licAnnualCost } from '@/lib/it-manager/types'
import type { Employee, Asset, License, Sede } from '@/lib/it-manager/types'
import type { Departamento } from '@/lib/rrhh/types'
import { AsyncActivityFeed } from './activity-feed'
import { useViewMode, ViewToggle } from './view-toggle'
import { usePerms } from './permission-context'
import { Cable, CircleCheck, CircleX, ClipboardList, Eye, KeyRound, Laptop, Monitor, Package, Pencil, Smartphone, Trash2, User, UserPlus, X } from 'lucide-react'

const SEDE_BADGE: Record<string, string> = {
  TGU: 'bg-info-10 text-info-150',
  SPS: 'bg-brand-10 text-brand',
  OS:  'bg-success-10 text-success-150',
  CHL: 'bg-warning-10 text-warning-150',
  '':  'bg-ink-10 text-ink-40',
}

const ASSET_ICON: Record<string, string> = {
  laptop: '💻', desktop: '🖥️', monitor: '🖥️', phone: '📱', accessory: '🔌', other: '📦',
}

// Iconos lucide para renderizado standalone (los <option> no pueden contener SVG)
const ASSET_TYPE_ICON: Record<string, typeof Laptop> = {
  laptop: Laptop, desktop: Monitor, monitor: Monitor, phone: Smartphone, accessory: Cable, other: Package,
}
function AssetTypeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = ASSET_TYPE_ICON[type] ?? Package
  return <Icon className={className} strokeWidth={2} aria-hidden />
}

const INP = 'border border-brand-10 rounded-sm px-3 py-2 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full bg-ink-0'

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
      <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">{label}</label>
      {children}
    </div>
  )
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-page rounded-sm p-3 border border-brand-10">
      <p className="text-[10px] font-bold uppercase tracking-widest text-ink-60 mb-1">{label}</p>
      <div className="text-sm text-brand-100">{children}</div>
    </div>
  )
}

const BLANK_EMP = {
  first_name: '', last_name: '', email: '', sede: 'TGU' as Sede, dept: '',
  id_usuario: '', start_date: '' as string | null, end_date: null as string | null,
  status: 'active' as 'active' | 'inactive', notes: '',
  // Capa organizacional de RRHH. Van aquí aunque este formulario todavía no las edite, porque
  // `form` viaja completo al update: si faltaran, cada edición de un empleado las borraría.
  // empresa_id en null lo resuelve el trigger de la migración, que pone la empresa principal.
  empresa_id: null as string | null,
  departamento_id: null as string | null,
  puesto_id: null as string | null,
  jefe_id: null as string | null,
  tipo_contrato: '', estado_laboral: 'activo',
}

interface Assignment { license_id: string; employee_id: string }

interface Props {
  employees: Employee[]
  assets: Asset[]
  licenses: License[]
  allAssignments: Assignment[]
  /** Catálogo de RRHH. El departamento dejó de ser texto libre: ver el select de abajo. */
  departamentos: Departamento[]
}

/**
 * Sin 'create': el alta del padrón se hace en RRHH desde el Incremento 3.
 *
 * Se saca del TIPO y no solo del formulario, para que el compilador cace cualquier camino que
 * vuelva a intentar crear un empleado desde este portal.
 */
type ModalMode = 'edit' | 'view' | null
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
      <div className={`flex border-b border-brand-10 flex-shrink-0 ${compact ? '' : ''}`}>
        {(['perfil','equipos','licencias','historial'] as ViewTab[]).map(tab => (
          <button
            key={tab}
            onClick={() => setViewTab(tab)}
            className={`flex-1 py-2.5 text-xs font-medium transition-colors border-b-2 ${
              viewTab === tab ? 'border-brand text-brand' : 'border-transparent text-ink-60 hover:text-brand-100'
            }`}
          >
            {tab === 'perfil'    && <span className="inline-flex items-center gap-1.5"><User className="w-4 h-4" strokeWidth={2} aria-hidden /> Perfil</span>}
            {tab === 'equipos'   && <span className="inline-flex items-center gap-1.5"><Laptop className="w-4 h-4" strokeWidth={2} aria-hidden /> Equipos ({empAssets.length})</span>}
            {tab === 'licencias' && <span className="inline-flex items-center gap-1.5"><KeyRound className="w-4 h-4" strokeWidth={2} aria-hidden /> Lic. ({empLicenses.length})</span>}
            {tab === 'historial' && <span className="inline-flex items-center gap-1.5"><ClipboardList className="w-4 h-4" strokeWidth={2} aria-hidden /> Historial</span>}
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
                  <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${SEDE_BADGE[selected.sede] ?? 'bg-ink-10 text-ink-40'}`}>
                    {selected.sede}
                  </span>
                ) : '—'}
              </InfoRow>
              <InfoRow label="Departamento">{selected.dept || '—'}</InfoRow>
              <InfoRow label="ID Usuario">
                <span className="font-mono text-sm">{selected.id_usuario || '—'}</span>
              </InfoRow>
              <InfoRow label="Estado">
                <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${selected.status === 'active' ? 'bg-success-10 text-success-150' : 'bg-ink-10 text-ink-40'}`}>
                  {selected.status === 'active' ? '● Activo' : '○ Inactivo'}
                </span>
              </InfoRow>
              <InfoRow label="Fecha Inicio">{selected.start_date || '—'}</InfoRow>
              <InfoRow label="Fecha Baja">{selected.end_date || '—'}</InfoRow>
            </div>
            {selected.notes && (
              <div className="p-3 bg-warning-10 border border-warning-150/20 rounded-sm">
                <p className="text-xs text-warning-150"><span className="font-semibold">Notas: </span>{selected.notes}</p>
              </div>
            )}
          </div>
        )}

        {viewTab === 'equipos' && (
          <div className="space-y-4">
            {empAssets.length === 0 ? (
              <div className="text-center py-8 text-ink-60">
                <Laptop className="w-12 h-12 mx-auto mb-2 text-ink-40 opacity-40" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">Sin equipos asignados</p>
              </div>
            ) : (
              <div className="space-y-2">
                {empAssets.map(a => (
                  <div key={a.id} className="flex items-center gap-3 p-3 bg-page rounded-sm border border-brand-10">
                    <AssetTypeIcon type={a.type} className="w-5 h-5 flex-shrink-0 text-ink-60" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-brand-100">{a.brand} {a.model}</p>
                      <p className="text-xs text-ink-60 flex flex-wrap gap-x-3 mt-0.5">
                        {a.serie && <span className="font-mono bg-ink-0 border border-brand-10 rounded px-1">{a.serie}</span>}
                        {a.anydesk && <span>AnyDesk: {a.anydesk}</span>}
                        {a.it_tag && <span>Tag: {a.it_tag}</span>}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        onClick={() => p.onUnassignAsset(a.id)}
                        disabled={p.isPending}
                        className="text-xs px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-error-100 hover:text-error-100 hover:bg-error-10 transition-colors disabled:opacity-50 flex-shrink-0"
                      >
                        Liberar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {canEdit && availableAssets.length > 0 && (
              <div className="border-t border-brand-10 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2">Asignar equipo disponible</p>
                <div className="flex gap-2">
                  <select className={`${INP} flex-1`} value={p.quickAsset} onChange={e => p.setQuickAsset(e.target.value)}>
                    <option value="">— Seleccionar equipo —</option>
                    {availableAssets.map(a => (
                      <option key={a.id} value={a.id}>{ASSET_ICON[a.type]} {a.brand} {a.model}{a.serie ? ` · ${a.serie}` : ''}</option>
                    ))}
                  </select>
                  <button onClick={p.onAssignAsset} disabled={!p.quickAsset || p.isPending}
                    className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm transition-colors disabled:opacity-40 flex-shrink-0">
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
              <div className="text-center py-8 text-ink-60">
                <KeyRound className="w-12 h-12 mx-auto mb-2 text-ink-40 opacity-40" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">Sin licencias asignadas</p>
              </div>
            ) : (
              <div className="space-y-2">
                {empLicenses.map(l => (
                  <div key={l.id} className="flex items-center gap-3 p-3 bg-page rounded-sm border border-brand-10">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-brand-100">
                        {l.name}{l.plan && <span className="font-normal text-ink-60"> · {l.plan}</span>}
                      </p>
                      <p className="text-xs text-ink-60 mt-0.5">
                        {l.provider} · <span className="font-medium text-brand">${licAnnualCost(l).toFixed(0)}/año</span>
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        onClick={() => p.onRevokeLicense(l.id)}
                        disabled={p.isPending}
                        className="text-xs px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-error-100 hover:text-error-100 hover:bg-error-10 transition-colors disabled:opacity-50 flex-shrink-0"
                      >
                        Revocar
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {canEdit && assignableLicenses.length > 0 && (
              <div className="border-t border-brand-10 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2">Asignar licencia</p>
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
                    className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm transition-colors disabled:opacity-40 flex-shrink-0">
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
export function EmployeesView({ employees, assets, licenses, allAssignments, departamentos }: Props) {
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

  function openEdit(e: Employee) {
    setForm({
      first_name: e.first_name, last_name: e.last_name, email: e.email,
      sede: e.sede || 'TGU', dept: e.dept, id_usuario: e.id_usuario,
      start_date: e.start_date, end_date: e.end_date, status: e.status, notes: e.notes,
      // Sin estas seis, cada edición desde IT Manager borraría el departamento, el puesto y la
      // jefatura del empleado, porque `form` se manda completo al update.
      empresa_id: e.empresa_id, departamento_id: e.departamento_id, puesto_id: e.puesto_id,
      jefe_id: e.jefe_id, tipo_contrato: e.tipo_contrato, estado_laboral: e.estado_laboral,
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
      if (modalMode === 'edit' && selected) {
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
          className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-56"
          placeholder="Buscar nombre, correo..."
          value={q} onChange={e => setQ(e.target.value)}
        />
        <select className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand bg-ink-0"
          value={sedeFilter} onChange={e => setSedeFilter(e.target.value)}>
          <option value="">Todas las sedes</option>
          {(['TGU','SPS','OS','CHL'] as Sede[]).map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand bg-ink-0"
          value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">Todos</option>
          <option value="active">Activos</option>
          <option value="inactive">Inactivos</option>
        </select>
        <span className="text-sm text-ink-60 font-medium">{filtered.length} usuarios</span>
        <div className="ml-auto flex gap-2">
          <ViewToggle mode={viewMode} onChange={setViewMode} />
          {/*
            El alta ya no se hace acá: el padrón se escribe en RRHH, que es donde está la fecha de
            ingreso, la empresa, el puesto y la jefatura. Este portal consume ese padrón. El enlace
            queda porque quitar el botón sin decir dónde quedó el alta sería peor que dejarlo.
          */}
          {canCreate && (
            <a
              href="/portales/rrhh/colaboradores"
              className="border border-brand-20 text-brand-100 hover:bg-brand-10 text-sm font-semibold px-4 py-2 rounded-sm transition-colors flex items-center gap-1.5"
              title="El alta de colaboradores se hace en Recursos Humanos"
            >
              <UserPlus className="w-4 h-4" strokeWidth={2.5} aria-hidden />
              Dar de alta en RRHH
            </a>
          )}
        </div>
      </div>

      {/* ─── Vista Listado ─── */}
      {viewMode === 'list' && (
        <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 overflow-hidden">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-page border-b border-brand-10">
                {['Nombre','Correo','Sede','Depto','ID Usuario','Estado','Equipos',''].map((h, i) => (
                  <th key={i} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-60">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-12 text-ink-60">Sin resultados</td></tr>
              ) : filtered.map(e => {
                const ea = assets.filter(a => a.assigned_to_id === e.id).length
                return (
                  <tr key={e.id} className="border-t border-brand-10 hover:bg-brand-10/30">
                    <td className="px-4 py-3 font-semibold text-brand-100 text-sm">{empName(e)}</td>
                    <td className="px-4 py-3 text-xs text-ink-60">{e.email}</td>
                    <td className="px-4 py-3">
                      {e.sede && (
                        <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${SEDE_BADGE[e.sede] ?? 'bg-ink-10 text-ink-40'}`}>{e.sede}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-60">{e.dept || '—'}</td>
                    <td className="px-4 py-3 text-xs text-ink-60 font-mono">{e.id_usuario || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${e.status === 'active' ? 'bg-success-10 text-success-150' : 'bg-ink-10 text-ink-40'}`}>
                        {e.status === 'active' ? '● Activo' : '○ Inactivo'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-semibold bg-ink-10 text-ink-60"><Laptop className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {ea}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1">
                        <button onClick={() => openView(e)} title="Ver perfil" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-ink-100 hover:bg-ink-10"><Eye className="w-4 h-4" strokeWidth={2} aria-hidden /></button>
                        {canEdit && <button onClick={() => openEdit(e)} title="Editar" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-ink-100 hover:bg-ink-10"><Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                        {canDelete && <button onClick={() => handleDelete(e)} title="Eliminar" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-error-100 hover:bg-error-10"><Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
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
            <div className="col-span-full text-center py-12 text-ink-60">Sin resultados</div>
          )}
          {filtered.map(e => {
            const ea = assets.filter(a => a.assigned_to_id === e.id).length
            const el = allAssignments.filter(a => a.employee_id === e.id).length
            return (
              <div key={e.id} className="bg-ink-0 rounded-md border border-brand-10 p-4 hover:border-brand-30 hover:shadow-4 transition-all flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-sm flex-shrink-0">
                    {e.first_name[0]}{e.last_name[0]}
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-brand-100 text-sm truncate">{empName(e)}</p>
                    <p className="text-xs text-ink-60 truncate">{e.email}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 items-center text-xs">
                  {e.sede && <span className={`px-2 py-0.5 rounded font-semibold ${SEDE_BADGE[e.sede] ?? 'bg-ink-10 text-ink-40'}`}>{e.sede}</span>}
                  {e.dept && <span className="text-ink-60">{e.dept}</span>}
                  <span className={`ml-auto px-2 py-0.5 rounded font-semibold ${e.status === 'active' ? 'bg-success-10 text-success-150' : 'bg-ink-10 text-ink-40'}`}>
                    {e.status === 'active' ? '● Activo' : '○ Inactivo'}
                  </span>
                </div>
                <div className="flex gap-4 text-xs text-ink-60">
                  <span className="inline-flex items-center gap-1"><Laptop className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {ea} equipo{ea !== 1 ? 's' : ''}</span>
                  <span className="inline-flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {el} licencia{el !== 1 ? 's' : ''}</span>
                </div>
                <div className="flex gap-1.5 pt-1 border-t border-brand-10">
                  <button onClick={() => openView(e)} className="flex-1 inline-flex items-center justify-center gap-1 text-xs py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors text-center">
                    <Eye className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Ver
                  </button>
                  {canEdit && (
                    <button onClick={() => openEdit(e)} className="flex-1 inline-flex items-center justify-center gap-1 text-xs py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-ink-100 hover:bg-page transition-colors text-center">
                      <Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Editar
                    </button>
                  )}
                  {canDelete && (
                    <button onClick={() => handleDelete(e)} className="px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-error-100/20 hover:text-error-100 hover:bg-error-10 transition-colors text-xs">
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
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
        <div className="flex rounded-md border border-brand-10 shadow-2 overflow-hidden bg-ink-0" style={{ maxHeight: 'calc(100vh - 220px)', minHeight: '500px' }}>
          {/* Panel izquierdo */}
          <div className="w-72 flex-shrink-0 border-r border-brand-10 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-sm text-ink-60">Sin resultados</div>
            ) : filtered.map(e => (
              <button
                key={e.id}
                onClick={() => { setSelected(e); setViewTab('perfil'); setQuickAsset(''); setQuickLicense('') }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 border-b border-brand-10 transition-colors text-left ${
                  selected?.id === e.id
                    ? 'bg-brand-10 border-l-[3px] border-l-brand pl-[9px]'
                    : 'hover:bg-page border-l-[3px] border-l-transparent'
                }`}
              >
                <div className="w-8 h-8 rounded-sm bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-xs flex-shrink-0">
                  {e.first_name[0]}{e.last_name[0]}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-brand-100 truncate">{empName(e)}</p>
                  <p className="text-xs text-ink-60 truncate">{e.dept || e.sede || '—'}</p>
                </div>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${e.status === 'active' ? 'bg-success-150' : 'bg-ink-40'}`} />
              </button>
            ))}
          </div>

          {/* Panel derecho */}
          <div className="flex-1 overflow-y-auto flex flex-col">
            {!selected ? (
              <div className="flex flex-col items-center justify-center h-full text-ink-60 gap-3 select-none">
                <User className="w-16 h-16 text-ink-40 opacity-20" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">Selecciona un usuario para ver su detalle</p>
              </div>
            ) : (
              <>
                {/* Header panel */}
                <div className="px-5 py-4 border-b border-brand-10 flex items-center gap-3 flex-shrink-0">
                  <div className="w-10 h-10 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-sm flex-shrink-0">
                    {selected.first_name[0]}{selected.last_name[0]}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-brand-100 leading-tight truncate">{empName(selected)}</p>
                    <p className="text-xs text-ink-60 truncate">{selected.email}</p>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    {canEdit && (
                      <button onClick={() => openEdit(selected)} className="text-xs inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors">
                        <Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Editar
                      </button>
                    )}
                    {canDelete && (
                      <button onClick={() => handleDelete(selected)} className="text-xs px-2 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-error-100/20 hover:text-error-100 hover:bg-error-10 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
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
      {modalMode === 'edit' && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-ink-0 rounded-md shadow-12 w-[520px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-brand-10 flex items-center justify-between">
              <h3 className="font-bold text-brand-100">Editar Usuario</h3>
              <button onClick={closeModal} className="text-ink-40 hover:text-ink-100 leading-none"><X className="w-5 h-5" strokeWidth={2} aria-hidden /></button>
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
                  {/*
                    Era un <input> de texto libre, y es lo que llenó el padrón de 'Producción',
                    'Produccion ' y 'Prod'. Ahora escribe departamento_id y un trigger de la base
                    desnormaliza el nombre del catálogo a `dept`, así que teclear a mano aquí no
                    tendría efecto: el guardado lo sobrescribiría en el mismo statement.
                    Los departamentos se administran en /portales/rrhh.
                  */}
                  <select
                    className={INP}
                    value={form.departamento_id ?? ''}
                    onChange={e => setField('departamento_id', e.target.value || null)}
                  >
                    <option value="">Sin departamento</option>
                    {departamentos.map(d => (
                      <option key={d.id} value={d.id}>{d.nombre}</option>
                    ))}
                  </select>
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
            <div className="px-6 py-4 border-t border-brand-10 flex justify-end gap-2 bg-page rounded-b-md">
              <button onClick={closeModal} className="border border-brand-10 text-ink-60 hover:text-ink-100 hover:border-brand-30 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
              <button onClick={handleSave} disabled={isPending} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm transition-colors disabled:opacity-50">
                {isPending ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Modal Ver Perfil (modo listado / cuadrícula) ─── */}
      {modalMode === 'view' && selected && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-ink-0 rounded-md shadow-12 w-[660px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-brand-10 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-base flex-shrink-0">
                  {selected.first_name[0]}{selected.last_name[0]}
                </div>
                <div>
                  <p className="font-bold text-brand-100 leading-tight">{empName(selected)}</p>
                  <p className="text-xs text-ink-60">{selected.email}</p>
                </div>
              </div>
              <button onClick={closeModal} className="text-ink-40 hover:text-ink-100 leading-none"><X className="w-5 h-5" strokeWidth={2} aria-hidden /></button>
            </div>
            <EmployeeDetailPanel {...panelProps} />
            <div className="px-6 py-4 border-t border-brand-10 flex justify-end gap-2 bg-page rounded-b-md flex-shrink-0">
              <button onClick={closeModal} className="border border-brand-10 text-ink-60 hover:text-ink-100 text-sm px-4 py-2 rounded-sm bg-ink-0">Cerrar</button>
              {canEdit && (
                <button onClick={() => { closeModal(); setTimeout(() => openEdit(selected), 50) }} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm inline-flex items-center gap-1">
                  <Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /> Editar datos
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toasts */}
      <div className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-md shadow-8 border text-sm font-medium ${t.ok ? 'bg-ink-0 border-success-150 text-success-150' : 'bg-ink-0 border-error-100 text-error-100'}`}>
            {t.ok ? <CircleCheck className="w-4 h-4" strokeWidth={2} aria-hidden /> : <CircleX className="w-4 h-4" strokeWidth={2} aria-hidden />}{t.msg}
          </div>
        ))}
      </div>
    </div>
  )
}
