'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { confirmOffboarding } from '@/lib/it-manager/actions'
import { empName, licAnnualCost } from '@/lib/it-manager/types'
import type { Employee, Asset, License } from '@/lib/it-manager/types'

const ASSET_ICONS: Record<string, string> = {
  laptop: '💻', desktop: '🖥️', monitor: '🖥️', phone: '📱', accessory: '🔌', other: '📦',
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
      <div className="flex border border-gray-200 rounded-xl overflow-hidden bg-white mb-6">
        {STEPS.map((label, i) => {
          const n = i + 1
          const done = step > n
          const active = step === n
          return (
            <div
              key={label}
              className={`flex-1 flex items-center justify-center py-3 px-2 text-sm border-r last:border-r-0 border-gray-200 transition-colors ${
                done ? 'bg-green-50 text-green-700 font-semibold' :
                active ? 'bg-orange-50 text-orange-700 font-semibold' :
                'bg-gray-50 text-[#6b7a99]'
              }`}
            >
              <span className={`w-6 h-6 rounded-full text-xs flex items-center justify-center mr-2 flex-shrink-0 ${
                done ? 'bg-green-500 text-white' :
                active ? 'bg-orange-500 text-white' :
                'bg-gray-200 text-gray-500'
              }`}>
                {done ? '✓' : n}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </div>
          )
        })}
      </div>

      {/* Panel */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6">

        {/* Step 1: Selección de empleado */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] mb-1 block">
                Usuario a dar de baja
              </label>
              <select
                className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 w-full text-[#1a2035]"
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
              <div className="border border-orange-100 rounded-xl overflow-hidden">
                <div className="bg-orange-50 p-4">
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-orange-400 to-red-500 flex items-center justify-center text-white font-bold text-xl flex-shrink-0">
                      {initials.toUpperCase()}
                    </div>
                    <div>
                      <div className="font-bold text-[#1a2035] text-lg">{empName(selectedEmp)}</div>
                      <div className="text-sm text-[#6b7a99]">{selectedEmp.email}</div>
                      <div className="text-xs text-[#6b7a99] mt-0.5">
                        {selectedEmp.sede} {selectedEmp.dept ? `· ${selectedEmp.dept}` : ''}
                        {selectedEmp.start_date && ` · Desde ${selectedEmp.start_date}`}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 divide-x divide-gray-100 border-t border-orange-100 bg-white text-center text-sm">
                  <div className="py-3">
                    <div className="font-bold text-2xl text-[#1a2035]">{empAssets.length}</div>
                    <div className="text-xs text-[#6b7a99] mt-0.5">Equipo(s)</div>
                  </div>
                  <div className="py-3">
                    <div className="font-bold text-2xl text-[#1a2035]">{empLicenses.length}</div>
                    <div className="text-xs text-[#6b7a99] mt-0.5">Licencia(s)</div>
                  </div>
                </div>
              </div>
            )}

            <div className="text-xs bg-orange-50 border border-orange-100 rounded-lg px-3 py-2 text-orange-700">
              ⚠️ Al completar el offboarding, el usuario quedará inactivo en el sistema.
            </div>
          </div>
        )}

        {/* Step 2: Equipos a recuperar */}
        {step === 2 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm text-[#6b7a99]">
                {empAssets.length} equipo(s) asignado(s)
                {assetsToReturn.length > 0 && <span className="ml-2 text-orange-600 font-medium">· {assetsToReturn.length} a recuperar</span>}
              </p>
              {empAssets.length > 0 && (
                <button
                  onClick={selectAllAssets}
                  className="text-xs text-orange-600 hover:underline"
                >
                  Seleccionar todos
                </button>
              )}
            </div>
            {empAssets.length === 0 ? (
              <div className="text-center py-10 text-[#6b7a99]">
                <div className="text-3xl mb-2 opacity-50">💻</div>
                <p className="text-sm">El usuario no tiene equipos asignados</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {empAssets.map(a => (
                  <div
                    key={a.id}
                    onClick={() => toggleAsset(a.id)}
                    className={`border rounded-lg p-3 cursor-pointer transition-colors ${
                      assetsToReturn.includes(a.id)
                        ? 'border-orange-500 bg-orange-50'
                        : 'border-gray-200 bg-gray-50 hover:border-orange-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span>{ASSET_ICONS[a.type] ?? '📦'}</span>
                      <span className="font-medium text-sm text-[#1a2035]">{a.brand} {a.model}</span>
                    </div>
                    <div className="font-mono text-xs text-orange-700 bg-white border border-gray-200 rounded px-1.5 py-0.5 inline-block">
                      {a.serie || '—'}
                    </div>
                    {a.anydesk && (
                      <div className="text-xs text-[#6b7a99] mt-1">AnyDesk: {a.anydesk}</div>
                    )}
                    {a.it_tag && (
                      <div className="text-xs text-[#6b7a99]">Tag: {a.it_tag}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Step 3: Licencias a revocar */}
        {step === 3 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm text-[#6b7a99]">
                {empLicenses.length} licencia(s) activa(s)
                {licensesToRevoke.length > 0 && <span className="ml-2 text-orange-600 font-medium">· {licensesToRevoke.length} a revocar</span>}
              </p>
              {empLicenses.length > 0 && (
                <button
                  onClick={selectAllLicenses}
                  className="text-xs text-orange-600 hover:underline"
                >
                  Seleccionar todas
                </button>
              )}
            </div>
            {empLicenses.length === 0 ? (
              <div className="text-center py-10 text-[#6b7a99]">
                <div className="text-3xl mb-2 opacity-50">🔑</div>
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
                      className={`flex items-center border rounded-lg p-3 gap-3 cursor-pointer transition-colors ${
                        sel ? 'border-orange-500 bg-orange-50' : 'border-gray-200 bg-white hover:border-orange-300'
                      }`}
                    >
                      <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 text-white text-xs ${
                        sel ? 'bg-orange-500 border-orange-500' : 'border-gray-300'
                      }`}>
                        {sel && '✓'}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-[#1a2035]">{l.name} <span className="text-[#6b7a99] font-normal">{l.plan}</span></div>
                        <div className="text-xs text-[#6b7a99]">{l.provider} · {l.company}</div>
                      </div>
                      <div className="text-xs font-semibold text-orange-600 flex-shrink-0">
                        ${licAnnualCost(l).toFixed(0)}/año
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
            <div className="flex items-center gap-4 p-4 bg-orange-50 border border-orange-100 rounded-xl mb-4">
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-orange-400 to-red-500 flex items-center justify-center text-white font-bold text-lg flex-shrink-0">
                {initials.toUpperCase()}
              </div>
              <div>
                <div className="font-semibold text-[#1a2035]">{empName(selectedEmp)}</div>
                <div className="text-sm text-[#6b7a99]">{selectedEmp.email}</div>
                <div className="text-xs text-[#6b7a99]">
                  {selectedEmp.sede} {selectedEmp.dept ? `· ${selectedEmp.dept}` : ''}
                </div>
              </div>
              <div className="ml-auto">
                <span className="text-xs bg-red-100 text-red-700 border border-red-200 rounded-full px-2 py-1 font-medium">
                  ↓ Inactivo
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 mb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] mb-2">💻 Equipos a recuperar ({returnAssetObjs.length})</p>
                {returnAssetObjs.length === 0 ? (
                  <p className="text-sm text-[#6b7a99]">Ninguno</p>
                ) : returnAssetObjs.map(a => (
                  <div key={a.id} className="text-sm text-[#1a2035] py-1 border-b border-gray-100 last:border-0">
                    {ASSET_ICONS[a.type]} {a.brand} {a.model}
                    <div className="font-mono text-xs text-[#6b7a99]">{a.serie}</div>
                  </div>
                ))}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#6b7a99] mb-2">🔑 Licencias a revocar ({revokeLicenseObjs.length})</p>
                {revokeLicenseObjs.length === 0 ? (
                  <p className="text-sm text-[#6b7a99]">Ninguna</p>
                ) : revokeLicenseObjs.map(l => (
                  <div key={l.id} className="flex justify-between text-sm py-1 border-b border-gray-100 last:border-0">
                    <span className="text-[#1a2035]">{l.name}</span>
                    <span className="text-orange-600 font-medium">${licAnnualCost(l).toFixed(0)}/año</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-green-50 border border-green-100 rounded-xl p-4 mb-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-green-700 mb-3">💰 Ahorro estimado</p>
              {hwRecovered > 0 && (
                <div className="flex justify-between text-sm py-1.5 border-b border-green-200">
                  <span className="text-[#1a2035]">Hardware recuperado</span>
                  <span className="font-mono font-semibold text-[#1a2035]">${hwRecovered.toFixed(0)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm py-1.5 font-bold">
                <span className="text-[#1a2035]">Ahorro en licencias / año</span>
                <span className="font-mono text-green-700">${licSavings.toFixed(0)}</span>
              </div>
            </div>

            <div className="text-xs bg-red-50 border border-red-200 rounded-lg p-3 text-red-700">
              ⚠️ Esta acción es permanente. El usuario será marcado como inactivo con fecha de hoy y no podrá revertirse fácilmente.
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="mt-3 text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        {/* Footer */}
        <div className="flex justify-between mt-6 pt-4 border-t border-gray-100">
          <button
            onClick={() => step === 1 ? router.push('/portales/it-manager') : setStep(s => s - 1)}
            className="border border-gray-200 text-gray-500 px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            {step === 1 ? 'Cancelar' : '← Atrás'}
          </button>
          {step < 4 ? (
            <button
              onClick={handleNext}
              className="bg-orange-500 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-orange-600"
            >
              Siguiente →
            </button>
          ) : (
            <button
              onClick={handleConfirm}
              disabled={loading}
              className="bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
            >
              {loading ? 'Procesando...' : '⚠️ Confirmar Offboarding'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
