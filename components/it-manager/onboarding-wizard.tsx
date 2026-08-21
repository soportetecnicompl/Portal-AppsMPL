'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Laptop, Monitor, Smartphone, Plug, Package, Check, KeyRound, DollarSign, Info, CircleCheck, ArrowLeft, ArrowRight } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { createEmployee, confirmOnboarding } from '@/lib/it-manager/actions'
import { empName, licAnnualCost } from '@/lib/it-manager/types'
import type { Employee, Asset, License } from '@/lib/it-manager/types'
import type { Departamento } from '@/lib/rrhh/types'

const ASSET_ICONS: Record<string, LucideIcon> = {
  laptop: Laptop, desktop: Monitor, monitor: Monitor, phone: Smartphone, accessory: Plug, other: Package,
}

const SEDE_LABELS = ['TGU', 'SPS', 'OS', 'CHL']

interface Props {
  employees: Employee[]
  availableAssets: Asset[]
  licenses: License[]
  /** Catálogo de RRHH. El departamento dejó de ser texto libre. */
  departamentos: Departamento[]
}

interface NewEmpData {
  first_name: string
  last_name: string
  email: string
  sede: string
  /** Se conserva para el paso de resumen. Lo que se persiste es departamento_id. */
  dept: string
  departamento_id: string | null
}

const STEPS = ['Empleado', 'Equipos', 'Licencias', 'Resumen']

export function OnboardingWizard({ employees, availableAssets, licenses, departamentos }: Props) {
  const router = useRouter()
  const [step, setStep] = useState(1)
  const [empId, setEmpId] = useState('')
  const [newEmpData, setNewEmpData] = useState<NewEmpData>({
    first_name: '', last_name: '', email: '', sede: 'TGU', dept: '', departamento_id: null,
  })
  const [selectedAssets, setSelectedAssets] = useState<string[]>([])
  const [selectedLicenses, setSelectedLicenses] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const isExisting = empId !== ''
  const selectedEmp = employees.find(e => e.id === empId)

  function toggleAsset(id: string) {
    setSelectedAssets(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  function toggleLicense(id: string) {
    setSelectedLicenses(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  function validateStep1(): string {
    if (isExisting) return ''
    if (!newEmpData.first_name.trim()) return 'Nombre requerido'
    if (!newEmpData.last_name.trim()) return 'Apellido requerido'
    if (!newEmpData.email.trim() || !newEmpData.email.includes('@')) return 'Correo válido requerido'
    return ''
  }

  function handleNext() {
    setError('')
    if (step === 1) {
      if (!isExisting) {
        const err = validateStep1()
        if (err) { setError(err); return }
      } else if (!empId) {
        setError('Selecciona un empleado o crea uno nuevo')
        return
      }
    }
    setStep(s => s + 1)
  }

  async function handleConfirm() {
    setLoading(true)
    setError('')
    try {
      let finalEmpId = empId
      if (!isExisting) {
        const res = await createEmployee({
          ...newEmpData,
          sede: newEmpData.sede as Employee['sede'],
          status: 'active',
          start_date: new Date().toISOString().slice(0, 10),
          end_date: null,
          id_usuario: '',
          notes: 'Creado via Onboarding',
          // Capa organizacional de RRHH: el alta desde IT no la decide. empresa_id en null lo
          // resuelve el trigger de la migración, que asigna la empresa principal.
          empresa_id: null,
          departamento_id: newEmpData.departamento_id,
          puesto_id: null,
          jefe_id: null,
          tipo_contrato: '',
          estado_laboral: 'activo',
        })
        if (res.error || !res.data) { setError(res.error ?? 'Error al crear usuario'); return }
        finalEmpId = res.data.id
      }
      const res = await confirmOnboarding(finalEmpId, selectedAssets, selectedLicenses)
      if (res.error) { setError(res.error); return }
      router.push('/portales/it-manager')
    } finally {
      setLoading(false)
    }
  }

  const selectedAssetObjs = availableAssets.filter(a => selectedAssets.includes(a.id))
  const selectedLicenseObjs = licenses.filter(l => selectedLicenses.includes(l.id))
  const hwCost = selectedAssetObjs.reduce((s, a) => s + (a.purchase_price ?? 0), 0)
  const licCost = selectedLicenseObjs.reduce((s, l) => s + licAnnualCost(l), 0)

  const displayName = isExisting && selectedEmp
    ? empName(selectedEmp)
    : (newEmpData.first_name || newEmpData.last_name)
      ? `${newEmpData.first_name} ${newEmpData.last_name}`.trim()
      : 'Nuevo usuario'

  const initials = isExisting && selectedEmp
    ? (selectedEmp.first_name[0] ?? '') + (selectedEmp.last_name[0] ?? '')
    : (newEmpData.first_name[0] ?? '') + (newEmpData.last_name[0] ?? '')

  return (
    <div className="max-w-2xl mx-auto">
      {/* Steps */}
      <div className="flex border border-brand-10 rounded-md overflow-hidden bg-ink-0 mb-6">
        {STEPS.map((label, i) => {
          const n = i + 1
          const done = step > n
          const active = step === n
          return (
            <div
              key={label}
              className={`flex-1 flex items-center justify-center py-3 px-2 text-sm border-r last:border-r-0 border-brand-10 transition-colors ${
                done ? 'bg-success-10 text-success-150 font-semibold' :
                active ? 'bg-brand-10 text-brand font-semibold' :
                'bg-page text-ink-60'
              }`}
            >
              <span className={`w-6 h-6 rounded-full text-xs flex items-center justify-center mr-2 flex-shrink-0 ${
                done ? 'bg-success-150 text-ink-0' :
                active ? 'bg-brand text-ink-0' :
                'bg-ink-10 text-ink-60'
              }`}>
                {done ? <Check className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden /> : n}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </div>
          )
        })}
      </div>

      {/* Panel */}
      <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 p-6">

        {/* Step 1: Empleado */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">
                Seleccionar usuario existente
              </label>
              <select
                className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                value={empId}
                onChange={e => setEmpId(e.target.value)}
              >
                <option value="">— Nuevo usuario —</option>
                {employees.map(e => (
                  <option key={e.id} value={e.id}>{empName(e)} ({e.email})</option>
                ))}
              </select>
            </div>

            {!isExisting && (
              <>
                <div className="flex items-center gap-3 my-2">
                  <div className="flex-1 h-px bg-brand-10" />
                  <span className="text-xs text-ink-60 font-medium">O CREAR NUEVO USUARIO</span>
                  <div className="flex-1 h-px bg-brand-10" />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">Nombre</label>
                    <input
                      className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                      value={newEmpData.first_name}
                      onChange={e => setNewEmpData(d => ({ ...d, first_name: e.target.value }))}
                      placeholder="Nombre"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">Apellido</label>
                    <input
                      className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                      value={newEmpData.last_name}
                      onChange={e => setNewEmpData(d => ({ ...d, last_name: e.target.value }))}
                      placeholder="Apellido"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">Correo</label>
                    <input
                      type="email"
                      className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                      value={newEmpData.email}
                      onChange={e => setNewEmpData(d => ({ ...d, email: e.target.value }))}
                      placeholder="correo@mpl.hn"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">Sede</label>
                    <select
                      className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                      value={newEmpData.sede}
                      onChange={e => setNewEmpData(d => ({ ...d, sede: e.target.value }))}
                    >
                      {SEDE_LABELS.map(s => <option key={s}>{s}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">Departamento</label>
                    {/*
                      Segundo formulario que escribía dept como texto libre. Convertirlo también
                      es obligatorio: si solo se cambiara el de Usuarios, el onboarding seguiría
                      creando departamentos fantasma. Guarda el id y el nombre — el nombre solo
                      para el paso de Resumen, que se renderiza en el cliente.
                    */}
                    <select
                      className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                      value={newEmpData.departamento_id ?? ''}
                      onChange={e => {
                        const id = e.target.value || null
                        setNewEmpData(d => ({
                          ...d,
                          departamento_id: id,
                          dept: departamentos.find(x => x.id === id)?.nombre ?? '',
                        }))
                      }}
                    >
                      <option value="">Sin departamento</option>
                      {departamentos.map(d => <option key={d.id} value={d.id}>{d.nombre}</option>)}
                    </select>
                  </div>
                </div>
              </>
            )}

            {isExisting && selectedEmp && (
              <div className="flex items-center gap-4 p-4 bg-page border border-brand-10 rounded-md">
                <div className="w-12 h-12 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-lg flex-shrink-0">
                  {(selectedEmp.first_name[0] ?? '') + (selectedEmp.last_name[0] ?? '')}
                </div>
                <div>
                  <div className="font-semibold text-brand-100">{empName(selectedEmp)}</div>
                  <div className="text-sm text-ink-60">{selectedEmp.email}</div>
                  <div className="text-xs text-ink-60 mt-0.5">{selectedEmp.sede} {selectedEmp.dept ? `· ${selectedEmp.dept}` : ''}</div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 2: Equipos */}
        {step === 2 && (
          <div>
            <p className="text-sm text-ink-60 mb-4">
              Equipos disponibles: {availableAssets.length}
              {selectedAssets.length > 0 && <span className="ml-2 text-brand font-medium">· {selectedAssets.length} seleccionado(s)</span>}
            </p>
            {availableAssets.length === 0 ? (
              <div className="text-center py-10 text-ink-60">
                <Laptop className="w-8 h-8 mx-auto mb-2 opacity-50" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">No hay equipos disponibles en este momento</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {availableAssets.map(a => {
                  const Icon = ASSET_ICONS[a.type] ?? Package
                  return (
                    <div
                      key={a.id}
                      onClick={() => toggleAsset(a.id)}
                      className={`border rounded-sm p-3 cursor-pointer transition-colors ${
                        selectedAssets.includes(a.id)
                          ? 'border-brand bg-brand-10'
                          : 'border-brand-10 bg-page hover:border-brand-30'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Icon className="w-4 h-4 text-ink-60" strokeWidth={2} aria-hidden />
                        <span className="font-medium text-sm text-brand-100">{a.brand} {a.model}</span>
                      </div>
                      <div className="font-mono text-xs text-brand bg-ink-0 border border-brand-10 rounded px-1.5 py-0.5 inline-block">
                        {a.serie || '—'}
                      </div>
                      {a.purchase_price > 0 && (
                        <div className="text-xs text-ink-60 mt-1">${a.purchase_price}</div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Step 3: Licencias */}
        {step === 3 && (
          <div>
            <p className="text-sm text-ink-60 mb-4">
              Selecciona las licencias a asignar
              {selectedLicenses.length > 0 && <span className="ml-2 text-brand font-medium">· {selectedLicenses.length} seleccionada(s)</span>}
            </p>
            <div className="flex flex-col gap-2">
              {licenses.map(l => {
                const avail = l.total_units - (l.assigned_count ?? 0)
                const isFull = avail <= 0
                const sel = selectedLicenses.includes(l.id)
                return (
                  <div
                    key={l.id}
                    onClick={() => !isFull && toggleLicense(l.id)}
                    className={`flex items-center border rounded-sm p-3 gap-3 transition-colors ${
                      isFull && !sel ? 'opacity-50 cursor-not-allowed border-brand-10 bg-ink-0' :
                      sel ? 'border-brand bg-brand-10 cursor-pointer' :
                      'border-brand-10 bg-ink-0 cursor-pointer hover:border-brand-30'
                    }`}
                  >
                    <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 text-ink-0 text-xs ${
                      sel ? 'bg-brand border-brand' : 'border-brand-30'
                    }`}>
                      {sel && <Check className="w-3 h-3" strokeWidth={3} aria-hidden />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-brand-100">{l.name} <span className="text-ink-60 font-normal">{l.plan}</span></div>
                      <div className="text-xs text-ink-60">
                        {l.provider} · {l.company} · {isFull
                          ? <span className="text-error-100">Sin cupo</span>
                          : `${avail}/${l.total_units} disponibles`}
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-brand flex-shrink-0">
                      ${licAnnualCost(l).toFixed(0)}/año
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Step 4: Resumen */}
        {step === 4 && (
          <div>
            {/* Perfil */}
            <div className="flex items-center gap-4 p-4 bg-page border border-brand-10 rounded-md mb-4">
              <div className="w-12 h-12 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-lg flex-shrink-0">
                {initials.toUpperCase() || '?'}
              </div>
              <div>
                <div className="font-semibold text-brand-100">{displayName}</div>
                <div className="text-sm text-ink-60">
                  {isExisting ? selectedEmp?.email : newEmpData.email}
                </div>
                <div className="text-xs text-ink-60">
                  {isExisting ? selectedEmp?.sede : newEmpData.sede}
                  {(isExisting ? selectedEmp?.dept : newEmpData.dept) ? ` · ${isExisting ? selectedEmp?.dept : newEmpData.dept}` : ''}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2 flex items-center gap-1.5"><Laptop className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Equipos ({selectedAssetObjs.length})</p>
                {selectedAssetObjs.length === 0 ? (
                  <p className="text-sm text-ink-60">Ninguno</p>
                ) : selectedAssetObjs.map(a => {
                  const Icon = ASSET_ICONS[a.type] ?? Package
                  return (
                    <div key={a.id} className="text-sm text-brand-100 py-1 border-b border-brand-10 last:border-0">
                      <span className="inline-flex items-center gap-1"><Icon className="w-3.5 h-3.5 text-ink-60" strokeWidth={2} aria-hidden /> {a.brand} {a.model}</span>
                      <div className="font-mono text-xs text-ink-60">{a.serie}</div>
                    </div>
                  )
                })}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2 flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Licencias ({selectedLicenseObjs.length})</p>
                {selectedLicenseObjs.length === 0 ? (
                  <p className="text-sm text-ink-60">Ninguna</p>
                ) : selectedLicenseObjs.map(l => (
                  <div key={l.id} className="flex justify-between text-sm py-1 border-b border-brand-10 last:border-0">
                    <span className="text-brand-100">{l.name}</span>
                    <span className="text-brand font-medium">${licAnnualCost(l).toFixed(0)}/año</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-page border border-brand-10 rounded-md p-4 mb-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-3 flex items-center gap-1.5"><DollarSign className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Costo estimado</p>
              {hwCost > 0 && (
                <div className="flex justify-between text-sm py-1.5 border-b border-brand-10">
                  <span className="text-brand-100">Hardware</span>
                  <span className="font-mono font-semibold text-brand-100">${hwCost.toFixed(0)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm py-1.5 border-b border-brand-10">
                <span className="text-brand-100">Licencias / año</span>
                <span className="font-mono font-semibold text-brand">${licCost.toFixed(0)}</span>
              </div>
              <div className="flex justify-between text-sm py-1.5 font-bold">
                <span className="text-brand-100">Total primer año</span>
                <span className="font-mono text-brand">${(hwCost + licCost).toFixed(0)}</span>
              </div>
            </div>

            <div className="text-xs text-ink-60 bg-info-10 border border-info-150/20 rounded-sm p-3 flex items-start gap-2">
              <Info className="w-4 h-4 text-info-150 flex-shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
              <span>Esta acción registrará el usuario y asignará los recursos seleccionados.</span>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mt-3 text-xs text-error-100 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2">
            {error}
          </div>
        )}

        {/* Footer */}
        <div className="flex justify-between mt-6 pt-4 border-t border-brand-10">
          <button
            onClick={() => step === 1 ? router.push('/portales/it-manager') : setStep(s => s - 1)}
            className="border border-brand-10 text-ink-60 px-4 py-2 rounded-sm text-sm hover:bg-page"
          >
            {step === 1 ? 'Cancelar' : <span className="inline-flex items-center gap-1"><ArrowLeft className="w-4 h-4" strokeWidth={2} aria-hidden /> Atrás</span>}
          </button>
          {step < 4 ? (
            <button
              onClick={handleNext}
              className="bg-brand-hover text-ink-0 px-4 py-2 rounded-sm text-sm font-semibold hover:bg-brand"
            >
              <span className="inline-flex items-center gap-1">Siguiente <ArrowRight className="w-4 h-4" strokeWidth={2} aria-hidden /></span>
            </button>
          ) : (
            <button
              onClick={handleConfirm}
              disabled={loading}
              className="bg-brand-hover text-ink-0 px-4 py-2 rounded-sm text-sm font-semibold hover:bg-brand disabled:opacity-50"
            >
              {loading ? 'Procesando...' : <span className="inline-flex items-center gap-1"><CircleCheck className="w-4 h-4" strokeWidth={2} aria-hidden /> Confirmar Onboarding</span>}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
