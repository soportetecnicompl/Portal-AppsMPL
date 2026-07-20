'use client'
import { useState, useTransition, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import type { License, Employee } from '@/lib/it-manager/types'
import { licAnnualCost, empName } from '@/lib/it-manager/types'
import { createLicense, updateLicense, deleteLicense, assignLicense, revokeLicense } from '@/lib/it-manager/actions'
import { AsyncActivityFeed } from './activity-feed'
import { useViewMode, ViewToggle } from './view-toggle'
import { usePerms } from './permission-context'

interface Props { licenses: License[]; employees: Employee[] }

const COMPANIES = ['MPL Asesores', 'Aisa Asistencias', 'Marcelo Pedemonte']

function daysUntilRenewal(renewal_date: string): number | null {
  if (!renewal_date) return null
  const d = new Date(renewal_date + '-01')
  const now = new Date(); now.setHours(0, 0, 0, 0)
  return Math.floor((d.getTime() - now.getTime()) / 86_400_000)
}

function savingsPerYear(l: License): number {
  const unused = l.total_units - (l.assigned_count ?? 0)
  if (unused <= 0) return 0
  return unused * licAnnualCost(l)
}

function RenewalAlert({ days, name }: { days: number; name: string }) {
  const isOverdue = days < 0
  const isUrgent  = days >= 0 && days <= 7
  const isWarning = days > 7 && days <= 30
  if (!isOverdue && !isUrgent && !isWarning) return null
  const cls = isOverdue ? 'bg-red-50 border-red-300 text-red-700' :
              isUrgent  ? 'bg-orange-50 border-orange-300 text-orange-700' :
                          'bg-amber-50 border-amber-200 text-amber-700'
  const icon = isOverdue ? '🔴' : isUrgent ? '🟠' : '🟡'
  const label = isOverdue ? `Venció hace ${Math.abs(days)}d` : days === 0 ? 'Hoy' : `${days}d`
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border ${cls}`}>
      {icon} {name} · <span className="font-bold">{label}</span>
    </span>
  )
}

function SavingsBadge({ savings }: { savings: number }) {
  if (savings <= 0) return null
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">
      💰 Ahorro: ${Math.round(savings).toLocaleString()}/año
    </span>
  )
}

function Toast({ msg, type }: { msg: string; type: 'ok' | 'err' }) {
  return (
    <div className={`fixed bottom-5 right-5 z-[200] flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg text-sm font-medium border ${type === 'ok' ? 'bg-white border-green-300 text-green-700' : 'bg-white border-red-300 text-red-700'}`}>
      {type === 'ok' ? '✅' : '❌'} {msg}
    </div>
  )
}

function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0
  const color = pct > 90 ? 'bg-red-500' : pct > 70 ? 'bg-amber-400' : 'bg-blue-500'
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 bg-gray-100 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-[#6b7a99]">{value}/{max}</span>
    </div>
  )
}

function RenewalBadge({ date }: { date: string }) {
  if (!date) return <span className="text-xs text-gray-400">—</span>
  const past = new Date(date + '-01') < new Date()
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${past ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'}`}>
      {date}
    </span>
  )
}

interface FormState {
  name: string; provider: string; plan: string; company: string
  billing_cycle: 'annual' | 'monthly'; cost_per_unit: string; total_units: string
  renewal_date: string; payment_method: string; notes: string
}

const emptyForm: FormState = {
  name: '', provider: '', plan: '', company: 'MPL Asesores',
  billing_cycle: 'annual', cost_per_unit: '', total_units: '1',
  renewal_date: '', payment_method: '', notes: '',
}

function licenseToForm(l: License): FormState {
  return {
    name: l.name, provider: l.provider, plan: l.plan, company: l.company,
    billing_cycle: l.billing_cycle, cost_per_unit: String(l.cost_per_unit),
    total_units: String(l.total_units), renewal_date: l.renewal_date,
    payment_method: l.payment_method, notes: l.notes,
  }
}

// ─── Panel de asignaciones compartido ─────────────────────────
function AssignmentsPanel({
  license, employees, onToggle, pending,
}: {
  license: License
  employees: Employee[]
  onToggle: (licId: string, empId: string, currently: boolean) => void
  pending: string | null
}) {
  const [assignedIds, setAssignedIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'asignaciones' | 'historial'>('asignaciones')

  useEffect(() => {
    setLoading(true)
    fetch(`/api/it-manager/license-assignments?licenseId=${license.id}`)
      .then(r => r.json())
      .then((data: { employee_id: string }[]) => { setAssignedIds(new Set(data.map(d => d.employee_id))); setLoading(false) })
      .catch(() => setLoading(false))
  }, [license.id])

  const activeEmployees = employees.filter(e => e.status === 'active')
  const filtered = activeEmployees.filter(e => {
    if (!q) return true
    return `${e.first_name} ${e.last_name} ${e.email}`.toLowerCase().includes(q.toLowerCase())
  })
  const available = license.total_units - assignedIds.size

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Tabs */}
      <div className="flex border-b border-gray-100 flex-shrink-0">
        {(['asignaciones','historial'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex-1 py-2.5 text-xs font-medium transition-colors border-b-2 ${
              tab === t ? 'border-blue-600 text-blue-600' : 'border-transparent text-[#6b7a99] hover:text-[#1a2035]'
            }`}
          >
            {t === 'asignaciones' ? '👥 Asignaciones' : '📋 Historial'}
          </button>
        ))}
      </div>

      {tab === 'asignaciones' && (
        <>
          <div className="px-4 pt-3 pb-2 flex-shrink-0">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-[#6b7a99]">
                {assignedIds.size}/{license.total_units} asignados ·{' '}
                <span className={available <= 0 ? 'text-red-600 font-semibold' : 'text-green-600 font-semibold'}>
                  {available} disponibles
                </span>
              </span>
            </div>
            <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-full"
              placeholder="🔍 Buscar empleado..."
              value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <div className="overflow-y-auto flex-1 px-4 pb-4">
            {loading ? (
              <div className="text-center py-8 text-[#6b7a99] text-sm">Cargando...</div>
            ) : (
              <div className="flex flex-col gap-1">
                {filtered.map(e => {
                  const isAssigned = assignedIds.has(e.id)
                  const isFull = !isAssigned && available <= 0
                  return (
                    <button key={e.id}
                      disabled={isFull || pending === e.id}
                      onClick={() => {
                        if (isFull) return
                        const now = isAssigned
                        setAssignedIds(prev => {
                          const next = new Set(prev)
                          if (now) next.delete(e.id); else next.add(e.id)
                          return next
                        })
                        onToggle(license.id, e.id, now)
                      }}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left transition-colors ${
                        isAssigned ? 'border-blue-300 bg-blue-50'
                          : isFull ? 'border-gray-100 bg-gray-50 opacity-50 cursor-not-allowed'
                          : 'border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50/40'
                      }`}
                    >
                      <div className={`w-4 h-4 rounded flex items-center justify-center flex-shrink-0 border-2 text-[10px] ${isAssigned ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300'}`}>
                        {isAssigned ? '✓' : ''}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-[#1a2035] truncate">{empName(e)}</div>
                        <div className="text-xs text-[#6b7a99] truncate">{e.email}</div>
                      </div>
                      <span className={`text-xs px-2 py-0.5 rounded font-semibold ${
                        e.sede === 'TGU' ? 'bg-blue-50 text-blue-700' :
                        e.sede === 'SPS' ? 'bg-purple-50 text-purple-700' :
                        e.sede === 'OS'  ? 'bg-green-50 text-green-700' :
                        'bg-amber-50 text-amber-700'
                      }`}>{e.sede}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'historial' && (
        <div className="overflow-y-auto flex-1 px-4 py-4">
          <AsyncActivityFeed url={`/api/it-manager/activity?licenseId=${license.id}`} compact />
        </div>
      )}
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────
export function LicensesView({ licenses, employees }: Props) {
  const router = useRouter()
  const { canCreate, canEdit, canDelete } = usePerms()
  const [isPending, startTransition] = useTransition()
  const [q, setQ] = useState('')
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)
  const [viewMode, setViewMode] = useViewMode('licenses')

  const [licModal, setLicModal] = useState<{ open: boolean; editing: License | null }>({ open: false, editing: null })
  const [form, setForm] = useState<FormState>(emptyForm)

  const [assignModal, setAssignModal] = useState<{ open: boolean; license: License | null }>({ open: false, license: null })
  const [assignPending, setAssignPending] = useState<string | null>(null)

  const [selectedLic, setSelectedLic] = useState<License | null>(null)

  function showToast(msg: string, type: 'ok' | 'err' = 'ok') {
    setToast({ msg, type })
    setTimeout(() => setToast(null), 3000)
  }

  function openNew() { setForm(emptyForm); setLicModal({ open: true, editing: null }) }
  function openEdit(l: License) { setForm(licenseToForm(l)); setLicModal({ open: true, editing: l }) }
  function closeModal() { setLicModal({ open: false, editing: null }) }

  function setField<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm(prev => ({ ...prev, [k]: v }))
  }

  function handleSave() {
    if (!form.name.trim()) { showToast('Nombre requerido', 'err'); return }
    const data = {
      name: form.name.trim(), provider: form.provider.trim(), plan: form.plan.trim(),
      company: form.company, billing_cycle: form.billing_cycle,
      cost_per_unit: parseFloat(form.cost_per_unit) || 0,
      total_units: parseInt(form.total_units) || 1,
      renewal_date: form.renewal_date, payment_method: form.payment_method.trim(), notes: form.notes.trim(),
    }
    startTransition(async () => {
      const res = licModal.editing ? await updateLicense(licModal.editing.id, data) : await createLicense(data)
      if ('error' in res && res.error) { showToast(res.error, 'err'); return }
      showToast(licModal.editing ? 'Licencia actualizada' : 'Licencia creada')
      closeModal(); router.refresh()
    })
  }

  function handleDelete(l: License) {
    if (!confirm(`¿Eliminar "${l.name}"?`)) return
    startTransition(async () => {
      const res = await deleteLicense(l.id)
      if ('error' in res && res.error) { showToast(res.error, 'err'); return }
      showToast('Licencia eliminada')
      if (selectedLic?.id === l.id) setSelectedLic(null)
      router.refresh()
    })
  }

  async function handleToggleAssign(licenseId: string, empId: string, currently: boolean) {
    setAssignPending(empId)
    const res = currently ? await revokeLicense(licenseId, empId) : await assignLicense(licenseId, empId)
    setAssignPending(null)
    if ('error' in res && res.error) { showToast(res.error, 'err'); return }
    showToast(currently ? 'Licencia revocada' : 'Licencia asignada')
    router.refresh()
  }

  function openAssignments(l: License) {
    if (viewMode === 'lateral') { setSelectedLic(l); return }
    setAssignModal({ open: true, license: l })
  }

  const filtered = licenses.filter(l => {
    if (!q) return true
    return [l.name, l.provider, l.plan, l.company].some(v => v.toLowerCase().includes(q.toLowerCase()))
  })
  const totalAnual = filtered.reduce((s, l) => s + licAnnualCost(l) * l.total_units, 0)

  // Alertas de renovación
  const renewalAlerts = licenses
    .map(l => ({ l, days: daysUntilRenewal(l.renewal_date) }))
    .filter(({ days }) => days !== null && days <= 30)
    .sort((a, b) => (a.days ?? 999) - (b.days ?? 999))

  // Ahorro total potencial
  const totalSavings = licenses.reduce((s, l) => s + savingsPerYear(l), 0)

  return (
    <div>
      {toast && <Toast msg={toast.msg} type={toast.type} />}

      {/* Banner renovaciones próximas */}
      {renewalAlerts.length > 0 && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-sm font-bold text-amber-800">⚠️ Renovaciones próximas</span>
            <span className="text-xs text-amber-600">{renewalAlerts.length} licencia{renewalAlerts.length !== 1 ? 's' : ''} en los próximos 30 días</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {renewalAlerts.map(({ l, days }) => (
              <RenewalAlert key={l.id} days={days!} name={l.name} />
            ))}
          </div>
        </div>
      )}

      {/* Banner ahorro potencial */}
      {totalSavings > 0 && (
        <div className="mb-4 bg-green-50 border border-green-200 rounded-xl px-4 py-3 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-green-800">💰 Ahorro potencial al renovar</p>
            <p className="text-xs text-green-700 mt-0.5">
              Existen unidades sin asignar. Reducir las licencias al uso actual ahorraría:
            </p>
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-xl font-black text-green-700">${Math.round(totalSavings).toLocaleString()}</p>
            <p className="text-[10px] text-green-600 font-semibold">por año</p>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex gap-3 mb-4 items-center flex-wrap">
        <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-64"
          placeholder="🔍 Buscar servicio, proveedor..."
          value={q} onChange={e => setQ(e.target.value)} />
        <span className="text-sm text-[#6b7a99]">
          Total anual: <strong className="text-blue-600">${Math.round(totalAnual).toLocaleString()}</strong>
        </span>
        <div className="ml-auto flex gap-2">
          <ViewToggle mode={viewMode} onChange={setViewMode} />
          {canCreate && (
            <button onClick={openNew} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors">
              + Nueva Licencia
            </button>
          )}
        </div>
      </div>

      {/* ─── Vista Listado ─── */}
      {viewMode === 'list' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                {['Servicio','Plan','Empresa','Proveedor','Costo/unidad','Ciclo','Uso','Total anual','Renovación','Método pago',''].map(h => (
                  <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-[#6b7a99] whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={11} className="text-center py-12 text-[#6b7a99]"><div className="text-3xl mb-2 opacity-40">🔑</div>Sin licencias</td></tr>
              ) : filtered.map(l => (
                <tr key={l.id} className="border-t border-gray-100 hover:bg-blue-50/30">
                  <td className="px-4 py-3 font-semibold text-[#1a2035]">
                    <button className="hover:text-blue-600 text-left" onClick={() => openAssignments(l)}>{l.name}</button>
                  </td>
                  <td className="px-4 py-3 text-[#6b7a99] text-xs">{l.plan}</td>
                  <td className="px-4 py-3"><span className="inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-blue-50 text-blue-700">{l.company}</span></td>
                  <td className="px-4 py-3 text-[#6b7a99] text-xs">{l.provider}</td>
                  <td className="px-4 py-3 font-mono font-semibold text-blue-600 text-xs">${l.cost_per_unit}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${l.billing_cycle === 'monthly' ? 'bg-amber-50 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
                      {l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <ProgressBar value={l.assigned_count ?? 0} max={l.total_units} />
                    <SavingsBadge savings={savingsPerYear(l)} />
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-blue-600 text-xs">${(licAnnualCost(l) * l.total_units).toFixed(0)}</td>
                  <td className="px-4 py-3"><RenewalBadge date={l.renewal_date} /></td>
                  <td className="px-4 py-3 text-xs text-[#6b7a99]">{l.payment_method || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      {canEdit && <button onClick={() => openEdit(l)} className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-gray-700 hover:bg-gray-100 text-sm">✏️</button>}
                      {canDelete && <button onClick={() => handleDelete(l)} className="p-1.5 rounded-md bg-gray-50 border border-gray-200 text-gray-400 hover:text-red-600 hover:bg-red-50 text-sm">🗑</button>}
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
            <div className="col-span-full text-center py-12 text-[#6b7a99]">Sin licencias</div>
          )}
          {filtered.map(l => {
            const annual = licAnnualCost(l) * l.total_units
            const used = l.assigned_count ?? 0
            const pct = l.total_units > 0 ? Math.round((used / l.total_units) * 100) : 0
            const barColor = pct > 90 ? 'bg-red-500' : pct > 70 ? 'bg-amber-400' : 'bg-blue-500'
            return (
              <div key={l.id} className="bg-white rounded-xl border border-gray-200 p-4 hover:border-blue-300 hover:shadow-md transition-all flex flex-col gap-3">
                <div>
                  <p className="font-semibold text-[#1a2035] text-sm truncate">{l.name}</p>
                  {l.plan && <p className="text-xs text-[#6b7a99] truncate">{l.plan}</p>}
                </div>
                <div className="flex gap-1.5 flex-wrap text-[10px]">
                  <span className="px-2 py-0.5 rounded font-semibold bg-blue-50 text-blue-700">{l.company}</span>
                  <span className={`px-2 py-0.5 rounded font-semibold ${l.billing_cycle === 'monthly' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
                    {l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
                  </span>
                </div>
                {/* Barra de uso */}
                <div>
                  <div className="flex justify-between text-[10px] text-[#6b7a99] mb-1">
                    <span>Uso: {used}/{l.total_units}</span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-[#6b7a99]">Renueva: <span className={`font-medium ${(() => { const d = daysUntilRenewal(l.renewal_date); return d !== null && d <= 7 ? 'text-red-600' : d !== null && d <= 30 ? 'text-amber-600' : 'text-[#1a2035]' })()}`}>{l.renewal_date || '—'}</span></span>
                  <span className="font-semibold text-blue-600">${Math.round(annual).toLocaleString()}/año</span>
                </div>
                {savingsPerYear(l) > 0 && (
                  <SavingsBadge savings={savingsPerYear(l)} />
                )}
                <div className="flex gap-1.5 pt-1 border-t border-gray-100">
                  <button onClick={() => openAssignments(l)} className="flex-1 text-xs py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors text-center">
                    {canEdit ? '👥 Asignar' : '👥 Ver'}
                  </button>
                  {canEdit && <button onClick={() => openEdit(l)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-gray-300 hover:text-gray-700 hover:bg-gray-50 transition-colors text-xs">✏️</button>}
                  {canDelete && <button onClick={() => handleDelete(l)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-500 hover:bg-red-50 transition-colors text-xs">🗑</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ─── Vista Lateral ─── */}
      {viewMode === 'lateral' && (
        <div className="flex rounded-xl border border-gray-200 shadow-sm overflow-hidden bg-white" style={{ maxHeight: 'calc(100vh - 240px)', minHeight: '500px' }}>
          {/* Panel izquierdo */}
          <div className="w-72 flex-shrink-0 border-r border-gray-200 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-sm text-[#6b7a99]">Sin licencias</div>
            ) : filtered.map(l => {
              const used = l.assigned_count ?? 0
              return (
                <button key={l.id} onClick={() => setSelectedLic(l)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 border-b border-gray-50 transition-colors text-left ${
                    selectedLic?.id === l.id
                      ? 'bg-blue-50 border-l-[3px] border-l-blue-600 pl-[9px]'
                      : 'hover:bg-gray-50 border-l-[3px] border-l-transparent'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-purple-100 flex items-center justify-center flex-shrink-0 text-sm">🔑</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-[#1a2035] truncate">{l.name}</p>
                    <p className="text-xs text-[#6b7a99] truncate">{used}/{l.total_units} · {l.company}</p>
                  </div>
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${used >= l.total_units ? 'bg-red-500' : used > l.total_units * 0.7 ? 'bg-amber-400' : 'bg-green-500'}`} />
                </button>
              )
            })}
          </div>

          {/* Panel derecho */}
          <div className="flex-1 overflow-hidden flex flex-col">
            {!selectedLic ? (
              <div className="flex flex-col items-center justify-center h-full text-[#6b7a99] gap-3 select-none">
                <span className="text-5xl opacity-20">🔑</span>
                <p className="text-sm">Selecciona una licencia para gestionar sus asignaciones</p>
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-3 flex-shrink-0">
                  <div className="w-10 h-10 rounded-xl bg-purple-100 flex items-center justify-center text-xl flex-shrink-0">🔑</div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-[#1a2035] leading-tight truncate">{selectedLic.name}</p>
                    <p className="text-xs text-[#6b7a99]">{selectedLic.provider}{selectedLic.plan ? ` · ${selectedLic.plan}` : ''} · ${licAnnualCost(selectedLic).toFixed(0)}/año</p>
                    {savingsPerYear(selectedLic) > 0 && <div className="mt-1"><SavingsBadge savings={savingsPerYear(selectedLic)} /></div>}
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    {canEdit && <button onClick={() => openEdit(selectedLic)} className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-500 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50 transition-colors">✏️</button>}
                    {canDelete && <button onClick={() => handleDelete(selectedLic)} className="text-xs px-2 py-1.5 rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:text-red-500 hover:bg-red-50 transition-colors">🗑</button>}
                  </div>
                </div>
                <AssignmentsPanel
                  license={selectedLic}
                  employees={employees}
                  onToggle={handleToggleAssign}
                  pending={assignPending}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── Modal Formulario Licencia ─── */}
      {licModal.open && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl w-[560px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1a2035]">{licModal.editing ? 'Editar Licencia' : 'Nueva Licencia'}</h3>
              <button onClick={closeModal} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <div className="px-6 py-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Nombre del Servicio</label>
                  <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full" value={form.name} onChange={e => setField('name', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Proveedor</label>
                  <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full" value={form.provider} onChange={e => setField('provider', e.target.value)} />
                </div>
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Plan / Tipo</label>
                  <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full" value={form.plan} onChange={e => setField('plan', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Empresa</label>
                  <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 w-full bg-white" value={form.company} onChange={e => setField('company', e.target.value)}>
                    {COMPANIES.map(c => <option key={c}>{c}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Ciclo de Pago</label>
                  <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 w-full bg-white" value={form.billing_cycle} onChange={e => setField('billing_cycle', e.target.value as 'annual' | 'monthly')}>
                    <option value="annual">Anual</option>
                    <option value="monthly">Mensual</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Costo por Unidad (USD)</label>
                  <input type="number" step="0.01" className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full" value={form.cost_per_unit} onChange={e => setField('cost_per_unit', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Total Unidades</label>
                  <input type="number" className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full" value={form.total_units} onChange={e => setField('total_units', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Fecha Renovación</label>
                  <input type="month" className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full" value={form.renewal_date} onChange={e => setField('renewal_date', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Método de Pago</label>
                  <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full" value={form.payment_method} onChange={e => setField('payment_method', e.target.value)} />
                </div>
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99]">Notas</label>
                  <textarea rows={2} className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full resize-none" value={form.notes} onChange={e => setField('notes', e.target.value)} />
                </div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-2 bg-gray-50 rounded-b-2xl">
              <button onClick={closeModal} className="border border-gray-200 text-gray-500 text-sm px-4 py-2 rounded-lg bg-white hover:bg-gray-50">Cancelar</button>
              <button onClick={handleSave} disabled={isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50">
                {isPending ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Modal Asignaciones (modo listado / cuadrícula) ─── */}
      {assignModal.open && assignModal.license && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl w-[540px] max-w-[95vw] max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between flex-shrink-0">
              <div>
                <h3 className="text-base font-bold text-[#1a2035]">{assignModal.license.name}</h3>
                <p className="text-xs text-[#6b7a99] mt-0.5">{assignModal.license.provider}{assignModal.license.plan ? ` · ${assignModal.license.plan}` : ''}</p>
              </div>
              <button onClick={() => { setAssignModal({ open: false, license: null }); router.refresh() }} className="text-gray-400 hover:text-gray-600 text-xl leading-none">✕</button>
            </div>
            <AssignmentsPanel
              license={assignModal.license}
              employees={employees}
              onToggle={handleToggleAssign}
              pending={assignPending}
            />
            <div className="px-6 py-4 border-t border-gray-100 bg-gray-50 rounded-b-2xl flex justify-end flex-shrink-0">
              <button onClick={() => { setAssignModal({ open: false, license: null }); router.refresh() }} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2 rounded-lg">
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
