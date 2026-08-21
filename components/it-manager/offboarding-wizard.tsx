'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Laptop, Monitor, Smartphone, Plug, Package, Check, KeyRound, DollarSign, AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, Link2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { confirmOffboarding } from '@/lib/it-manager/actions'
import { empName, licAnnualCost } from '@/lib/it-manager/types'
import { moneda } from '@/lib/formato'
import { etiquetaEquipo } from '@/lib/it-manager/vinculos'
import type { Employee, Asset, License } from '@/lib/it-manager/types'

const ASSET_ICONS: Record<string, LucideIcon> = {
  laptop: Laptop, desktop: Monitor, monitor: Monitor, phone: Smartphone, accessory: Plug, other: Package,
}

const STEPS = ['Empleado', 'Equipos', 'Licencias', 'Resumen']

interface Assignment { employee_id: string; license_id: string }

interface Props {
  employees: Employee[]
  assets: Asset[]
  licenses: License[]
  allAssignments: Assignment[]
}

export function OffboardingWizard({ employees, assets, licenses, allAssignments }: Props) {
  const router = useRouter()
  const [step, setStep] = useState(1)
  const [empId, setEmpId] = useState('')
  const [assetsToReturn, setAssetsToReturn] = useState<string[]>([])
  const [licensesToRevoke, setLicensesToRevoke] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const selectedEmp = employees.find(e => e.id === empId)

  const empAssets = assets.filter(a => a.assigned_to_id === empId)
  const empLicenseIds = allAssignments.filter(a => a.employee_id === empId).map(a => a.license_id)
  const empLicenses = licenses.filter(l => empLicenseIds.includes(l.id))

  function toggleAsset(id: string) {
    setAssetsToReturn(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  function toggleLicense(id: string) {
    setLicensesToRevoke(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  function selectAllAssets() {
    setAssetsToReturn(empAssets.map(a => a.id))
  }

  function selectAllLicenses() {
    setLicensesToRevoke(empLicenses.map(l => l.id))
  }

  function handleEmpChange(id: string) {
    setEmpId(id)
    const newEmpAssetIds = assets.filter(a => a.assigned_to_id === id).map(a => a.id)
    const newEmpLicenseIds = allAssignments.filter(a => a.employee_id === id).map(a => a.license_id)
    setAssetsToReturn(newEmpAssetIds)
    setLicensesToRevoke(newEmpLicenseIds)
  }

  function handleNext() {
    setError('')
    if (step === 1 && !empId) { setError('Selecciona un empleado'); return }
    setStep(s => s + 1)
  }

  async function handleConfirm() {
    if (!empId) { setError('Empleado no seleccionado'); return }
    setLoading(true)
    setError('')
    try {
      const res = await confirmOffboarding(empId, assetsToReturn, licensesToRevoke)
      if (res.error) { setError(res.error); return }
      router.push('/portales/it-manager')
    } finally {
      setLoading(false)
    }
  }

  const returnAssetObjs = assets.filter(a => assetsToReturn.includes(a.id))
  const revokeLicenseObjs = licenses.filter(l => licensesToRevoke.includes(l.id))
  const licSavings = revokeLicenseObjs.reduce((s, l) => s + licAnnualCost(l), 0)
  const hwRecovered = returnAssetObjs.reduce((s, a) => s + (a.purchase_price ?? 0), 0)

  const initials = selectedEmp
    ? (selectedEmp.first_name[0] ?? '') + (selectedEmp.last_name[0] ?? '')
    : '?'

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

        {/* Step 1: Selección de empleado */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">
                Usuario a dar de baja
              </label>
              <select
                className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                value={empId}
                onChange={e => handleEmpChange(e.target.value)}
              >
                <option value="">— Seleccionar usuario —</option>
                {employees.map(e => (
                  <option key={e.id} value={e.id}>{empName(e)} ({e.email})</option>
                ))}
              </select>
            </div>

            {selectedEmp && (
              <div className="border border-brand-10 rounded-md overflow-hidden">
                <div className="bg-brand-10 p-4">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-xl flex-shrink-0">
                      {initials.toUpperCase()}
                    </div>
                    <div>
                      <div className="font-bold text-brand-100 text-lg">{empName(selectedEmp)}</div>
                      <div className="text-sm text-ink-60">{selectedEmp.email}</div>
                      <div className="text-xs text-ink-60 mt-0.5">
                        {selectedEmp.sede} {selectedEmp.dept ? `· ${selectedEmp.dept}` : ''}
                        {selectedEmp.start_date && ` · Desde ${selectedEmp.start_date}`}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 divide-x divide-brand-10 border-t border-brand-10 bg-ink-0 text-center text-sm">
                  <div className="py-3">
                    <div className="font-bold text-2xl text-brand-100">{empAssets.length}</div>
                    <div className="text-xs text-ink-60 mt-0.5">Equipo(s)</div>
                  </div>
                  <div className="py-3">
                    <div className="font-bold text-2xl text-brand-100">{empLicenses.length}</div>
                    <div className="text-xs text-ink-60 mt-0.5">Licencia(s)</div>
                  </div>
                </div>
              </div>
            )}

            <div className="text-xs bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2 text-warning-150 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
              <span>Al completar el offboarding, el usuario quedará inactivo en el sistema.</span>
            </div>
          </div>
        )}

        {/* Step 2: Equipos a recuperar */}
        {step === 2 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm text-ink-60">
                {empAssets.length} equipo(s) asignado(s)
                {assetsToReturn.length > 0 && <span className="ml-2 text-brand font-medium">· {assetsToReturn.length} a recuperar</span>}
              </p>
              {empAssets.length > 0 && (
                <button
                  onClick={selectAllAssets}
                  className="text-xs text-brand hover:underline"
                >
                  Seleccionar todos
                </button>
              )}
            </div>
            {empAssets.length === 0 ? (
              <div className="text-center py-10 text-ink-60">
                <Laptop className="w-8 h-8 mx-auto mb-2 opacity-50" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">El usuario no tiene equipos asignados</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {empAssets.map(a => {
                  const Icon = ASSET_ICONS[a.type] ?? Package
                  return (
                    <div
                      key={a.id}
                      onClick={() => toggleAsset(a.id)}
                      className={`border rounded-sm p-3 cursor-pointer transition-colors ${
                        assetsToReturn.includes(a.id)
                          ? 'border-brand bg-brand-10'
                          : 'border-brand-10 bg-page hover:border-brand-30'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Icon className="w-4 h-4 text-ink-60" strokeWidth={2} aria-hidden />
                        <span className="font-medium text-sm text-brand-100">{a.brand} {a.model}</span>
                        {a.parent_id && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-ink-60" title="Cuelga de otro equipo">
                            <Link2 className="w-3 h-3 flex-shrink-0" strokeWidth={2} aria-hidden />
                            vinculado
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-xs text-brand bg-ink-0 border border-brand-10 rounded px-1.5 py-0.5 inline-block">
                        {a.serie || '—'}
                      </div>
                      {a.anydesk && (
                        <div className="text-xs text-ink-60 mt-1">AnyDesk: {a.anydesk}</div>
                      )}
                      {a.it_tag && (
                        <div className="text-xs text-ink-60">Tag: {a.it_tag}</div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Step 3: Licencias a revocar */}
        {step === 3 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm text-ink-60">
                {empLicenses.length} licencia(s) activa(s)
                {licensesToRevoke.length > 0 && <span className="ml-2 text-brand font-medium">· {licensesToRevoke.length} a revocar</span>}
              </p>
              {empLicenses.length > 0 && (
                <button
                  onClick={selectAllLicenses}
                  className="text-xs text-brand hover:underline"
                >
                  Seleccionar todas
                </button>
              )}
            </div>
            {empLicenses.length === 0 ? (
              <div className="text-center py-10 text-ink-60">
                <KeyRound className="w-8 h-8 mx-auto mb-2 opacity-50" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">El usuario no tiene licencias asignadas</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {empLicenses.map(l => {
                  const sel = licensesToRevoke.includes(l.id)
                  return (
                    <div
                      key={l.id}
                      onClick={() => toggleLicense(l.id)}
                      className={`flex items-center border rounded-sm p-3 gap-3 cursor-pointer transition-colors ${
                        sel ? 'border-brand bg-brand-10' : 'border-brand-10 bg-ink-0 hover:border-brand-30'
                      }`}
                    >
                      <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 text-ink-0 text-xs ${
                        sel ? 'bg-brand border-brand' : 'border-brand-30'
                      }`}>
                        {sel && <Check className="w-3 h-3" strokeWidth={3} aria-hidden />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-brand-100">{l.name} <span className="text-ink-60 font-normal">{l.plan}</span></div>
                        <div className="text-xs text-ink-60">{l.provider} · {l.company}</div>
                      </div>
                      <div className="text-xs font-semibold text-brand flex-shrink-0">
                        {moneda(licAnnualCost(l))}/año
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* Step 4: Resumen y confirmación */}
        {step === 4 && selectedEmp && (
          <div>
            {/* Perfil */}
            <div className="flex items-center gap-4 p-4 bg-brand-10 border border-brand-10 rounded-md mb-4">
              <div className="w-12 h-12 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-lg flex-shrink-0">
                {initials.toUpperCase()}
              </div>
              <div>
                <div className="font-semibold text-brand-100">{empName(selectedEmp)}</div>
                <div className="text-sm text-ink-60">{selectedEmp.email}</div>
                <div className="text-xs text-ink-60">
                  {selectedEmp.sede} {selectedEmp.dept ? `· ${selectedEmp.dept}` : ''}
                </div>
              </div>
              <div className="ml-auto">
                <span className="text-xs bg-error-10 text-error-150 border border-error-100/20 rounded-full px-2 py-1 font-medium inline-flex items-center gap-1">
                  <ArrowDown className="w-3 h-3" strokeWidth={2.5} aria-hidden /> Inactivo
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2 flex items-center gap-1.5"><Laptop className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Equipos a recuperar ({returnAssetObjs.length})</p>
                {returnAssetObjs.length === 0 ? (
                  <p className="text-sm text-ink-60">Ninguno</p>
                ) : returnAssetObjs.map(a => {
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
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2 flex items-center gap-1.5"><KeyRound className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Licencias a revocar ({revokeLicenseObjs.length})</p>
                {revokeLicenseObjs.length === 0 ? (
                  <p className="text-sm text-ink-60">Ninguna</p>
                ) : revokeLicenseObjs.map(l => (
                  <div key={l.id} className="flex justify-between text-sm py-1 border-b border-brand-10 last:border-0">
                    <span className="text-brand-100">{l.name}</span>
                    <span className="text-brand font-medium">{moneda(licAnnualCost(l))}/año</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-success-10 border border-success-150/20 rounded-md p-4 mb-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-success-150 mb-3 flex items-center gap-1.5"><DollarSign className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Ahorro estimado</p>
              {hwRecovered > 0 && (
                <div className="flex justify-between text-sm py-1.5 border-b border-success-150/20">
                  <span className="text-brand-100">Hardware recuperado</span>
                  <span className="font-mono font-semibold text-brand-100">{moneda(hwRecovered)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm py-1.5 font-bold">
                <span className="text-brand-100">Ahorro en licencias / año</span>
                <span className="font-mono text-success-150">{moneda(licSavings)}</span>
              </div>
            </div>

            <div className="text-xs bg-error-10 border border-error-100/20 rounded-sm p-3 text-error-150 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
              <span>Esta acción es permanente. El usuario será marcado como inactivo con fecha de hoy y no podrá revertirse fácilmente.</span>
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
              className="bg-error-150 text-ink-0 px-4 py-2 rounded-sm text-sm font-semibold hover:bg-error-100 disabled:opacity-50"
            >
              {loading ? 'Procesando...' : <span className="inline-flex items-center gap-1"><AlertTriangle className="w-4 h-4" strokeWidth={2} aria-hidden /> Confirmar Offboarding</span>}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
