'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Laptop, Monitor, Smartphone, Plug, Package, Check, KeyRound, DollarSign, Info, CircleCheck, ArrowLeft, ArrowRight } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { confirmOnboarding } from '@/lib/it-manager/actions'
import { empName, licAnnualCost } from '@/lib/it-manager/types'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { moneda } from '@/lib/formato'
import { hijosDe, etiquetaEquipo } from '@/lib/it-manager/vinculos'
import type { Employee, Asset, License } from '@/lib/it-manager/types'
import type { ProcesoParaIt } from '@/lib/rrhh/procesos-server'
import { puestosDeLicencia, FUENTE_DE_PUESTOS_EN_LINEA, type ConsumoPorEmpresa } from '@/lib/google/consumo'

const ASSET_ICONS: Record<string, LucideIcon> = {
  laptop: Laptop, desktop: Monitor, monitor: Monitor, phone: Smartphone, accessory: Plug, other: Package,
}

interface Props {
  employees: Employee[]
  availableAssets: Asset[]
  licenses: License[]
  empresas: Empresa[]
  /**
   * Los onboardings que RRHH tiene en curso, con la fecha de ingreso REAL.
   *
   * Es el "IT sabe la fecha de ingreso y no la escucha por WhatsApp" de §4.2 del spec. Solo trae
   * el carril de IT: el avance del carril de RRHH no es asunto de este portal.
   */
  procesos: ProcesoParaIt[]
  /**
   * Cuántas asignaciones tiene cada SKU en Google, por empresa. Opcional y vacío por defecto: es un
   * dato accesorio, y si Google no contestó (o el rol no ve Google) el paso de licencias cae al
   * conteo interno, etiquetado, y NUNCA deja una licencia sin poder elegirse por no haber podido
   * leer Google.
   */
  consumo?: ConsumoPorEmpresa
}

/** Sin dato de Google: referencia estable, y nunca un `{}` nuevo por render. */
const SIN_CONSUMO: ConsumoPorEmpresa = {}

const STEPS = ['Empleado', 'Equipos', 'Licencias', 'Resumen']

/**
 * El carril de IT del onboarding: equipo y licencias.
 *
 * ── Ya no crea personas ──
 * Hasta el Incremento 3 el paso 1 tenía un formulario de alta, y era el problema de fondo: el
 * portal que daba de alta NO tenía la fecha de ingreso, ni la empresa, ni el puesto, ni la
 * jefatura. Por decisión de MPL el padrón se escribe en RRHH y este portal lo consume; acá se
 * elige a quién, no se inventa.
 */
export function OnboardingWizard({ employees, availableAssets, licenses, empresas, procesos, consumo = SIN_CONSUMO }: Props) {
  const router = useRouter()
  const nombresEmpresa = nombresDeEmpresa(empresas)
  const [step, setStep] = useState(1)
  const [empId, setEmpId] = useState('')
  const [selectedAssets, setSelectedAssets] = useState<string[]>([])
  const [selectedLicenses, setSelectedLicenses] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const selectedEmp = employees.find(e => e.id === empId)
  /** El proceso de RRHH de la persona elegida, si tiene uno abierto. */
  const procesoDe = procesos.find(p => p.employee_id === empId && p.tipo === 'onboarding')

  function toggleAsset(id: string) {
    // Marcar un equipo principal marca lo que cuelga de él: se entregan juntos.
    const hijos = hijosDe(availableAssets, id).map(h => h.id)
    const conjunto = [id, ...hijos]
    setSelectedAssets(prev =>
      prev.includes(id)
        ? prev.filter(x => !conjunto.includes(x))
        : [...prev.filter(x => !conjunto.includes(x)), ...conjunto],
    )
  }

  function toggleLicense(id: string) {
    setSelectedLicenses(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  function handleNext() {
    setError('')
    if (step === 1 && !empId) {
      setError('Elegí a la persona. Si no está en la lista, RRHH tiene que darla de alta primero.')
      return
    }
    setStep(s => s + 1)
  }

  async function handleConfirm() {
    setLoading(true)
    setError('')
    try {
      // Asignar el equipo y las licencias es TODO lo que hace este wizard. Las tareas derivadas del
      // proceso de RRHH —"equipo asignado", "licencias asignadas"— se resuelven contra el
      // inventario al leerlas, así que no hay nada que avisarle a nadie: quedan cumplidas porque
      // el inventario lo dice.
      const res = await confirmOnboarding(empId, selectedAssets, selectedLicenses)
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

  const displayName = selectedEmp ? empName(selectedEmp) : 'Sin elegir'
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

        {/* Step 1: Empleado */}
        {step === 1 && (
          <div className="space-y-4">
            {/*
              Los onboardings que RRHH tiene en curso, con la fecha de ingreso REAL. Es lo que este
              portal no tenía: la fecha llegaba por WhatsApp o no llegaba.
            */}
            {procesos.length > 0 && (
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block">
                  Onboardings en curso de Recursos Humanos
                </label>
                <div className="space-y-2">
                  {procesos.filter(p => p.tipo === 'onboarding').map(p => {
                    const elegido = empId === p.employee_id
                    const urgente = p.diasRestantes !== null && p.diasRestantes <= 3
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setEmpId(p.employee_id)}
                        className={`w-full text-left border rounded-sm px-3 py-2.5 transition-colors ${
                          elegido ? 'border-brand bg-brand-10' : 'border-brand-10 bg-page hover:border-brand-30'
                        }`}
                      >
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-sm font-semibold text-brand-100">{p.colaborador}</span>
                          {p.sede && <span className="text-xs text-ink-60">{p.sede}</span>}
                          <span className={`text-xs font-medium ml-auto ${urgente ? 'text-error-150' : 'text-ink-60'}`}>
                            {p.fecha_objetivo
                              ? p.diasRestantes === null ? `Ingresa el ${p.fecha_objetivo}`
                                : p.diasRestantes < 0 ? `Ingresó el ${p.fecha_objetivo}`
                                : p.diasRestantes === 0 ? `Ingresa HOY (${p.fecha_objetivo})`
                                : `Ingresa el ${p.fecha_objetivo} · en ${p.diasRestantes} días`
                              : 'Sin fecha de ingreso'}
                          </span>
                        </span>
                        <span className="block text-xs text-ink-60 mt-0.5">
                          {p.pendientesIt === 0
                            ? 'Nada pendiente del carril de IT'
                            : `${p.pendientesIt} de ${p.totalIt} pendientes en el carril de IT`}
                          {p.sinMaterializar > 0 && ` · ${p.sinMaterializar} sin ticket todavía`}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1 block">
                {procesos.length > 0 ? 'O elegir cualquier persona del padrón' : 'Seleccionar usuario'}
              </label>
              <select
                className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full text-brand-100"
                value={empId}
                onChange={e => setEmpId(e.target.value)}
              >
                <option value="">— Elegir persona —</option>
                {employees.map(e => (
                  <option key={e.id} value={e.id}>{empName(e)} ({e.email})</option>
                ))}
              </select>
            </div>

            {/*
              El alta se movió a RRHH, que es donde está la fecha de ingreso, la empresa, el puesto
              y la jefatura. Quitar el formulario sin decir dónde quedó el alta sería peor que
              dejarlo: este aviso es la mitad útil del cambio.
            */}
            <div className="flex items-start gap-2 bg-info-10 border border-info-150/25 rounded-sm px-3 py-2.5">
              <Info className="w-4 h-4 text-info-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
              <p className="text-sm text-ink-60 leading-relaxed">
                Si la persona no aparece,{' '}
                <Link href="/portales/rrhh/colaboradores"
                   className="font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
                  Recursos Humanos tiene que darla de alta
                </Link>{' '}
                primero. Ahí se captura la fecha de ingreso, y de ahí sale la solicitud a este
                portal para el equipo y las licencias.
              </p>
            </div>

            {selectedEmp && (
              <div className="flex items-center gap-4 p-4 bg-page border border-brand-10 rounded-md">
                <div className="w-12 h-12 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-lg flex-shrink-0">
                  {(selectedEmp.first_name[0] ?? '') + (selectedEmp.last_name[0] ?? '')}
                </div>
                <div>
                  <div className="font-semibold text-brand-100">{empName(selectedEmp)}</div>
                  <div className="text-sm text-ink-60">{selectedEmp.email}</div>
                  <div className="text-xs text-ink-60 mt-0.5">
                    {selectedEmp.sede} {selectedEmp.dept ? `· ${selectedEmp.dept}` : ''}
                    {selectedEmp.start_date && ` · ingresa el ${selectedEmp.start_date}`}
                  </div>
                </div>
                {procesoDe && (
                  <span className="ml-auto text-[10px] font-semibold px-2 py-0.5 rounded-full bg-info-10 text-info-150 shrink-0">
                    Con onboarding en curso
                  </span>
                )}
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
                {/* Los hijos no llevan tarjeta propia: van dentro de la de su
                    principal, porque se entregan con él. Los que cuelgan de un
                    equipo que NO está disponible sí se muestran solos, para no
                    perderlos de la lista. */}
                {availableAssets
                  .filter(a => !a.parent_id || !availableAssets.some(x => x.id === a.parent_id))
                  .map(a => {
                  const Icon = ASSET_ICONS[a.type] ?? Package
                  const hijos = hijosDe(availableAssets, a.id)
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
                        <div className="text-xs text-ink-60 mt-1">{moneda(a.purchase_price)}</div>
                      )}
                      {hijos.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-brand-10 space-y-1">
                          <p className="text-[10px] uppercase tracking-wide text-ink-60 font-semibold">Se entrega con</p>
                          {hijos.map(h => (
                            <p key={h.id} className="text-xs text-ink-60">· {etiquetaEquipo(h)}</p>
                          ))}
                        </div>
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
                // Acá la cifra no es sólo texto: `isFull` apaga el clic. Se ofrece sólo si las DOS
                // fuentes tienen lugar (Google, si hay dato, y el registro del portal, contra el que
                // el servidor valida el cupo) y se etiqueta con la que limita; sin dato de Google,
                // el conteo interno etiquetado — ver `puestosDeLicencia`.
                const { disponibles: avail, llena: isFull, fuente } = puestosDeLicencia(l, consumo)
                const fuenteEnLinea = FUENTE_DE_PUESTOS_EN_LINEA[fuente]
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
                        {l.provider} · {nombresEmpresa.get(l.empresa_id) ?? 'Empresa desconocida'} · {isFull
                          ? <span className="text-error-100">Sin cupo{fuenteEnLinea ? ` ${fuenteEnLinea}` : ''}</span>
                          : `${avail}/${l.total_units} disponibles${fuenteEnLinea ? ` ${fuenteEnLinea}` : ''}`}
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-brand flex-shrink-0">
                      {moneda(licAnnualCost(l))}/año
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
                <div className="text-sm text-ink-60">{selectedEmp?.email}</div>
                <div className="text-xs text-ink-60">
                  {selectedEmp?.sede}
                  {selectedEmp?.dept ? ` · ${selectedEmp.dept}` : ''}
                  {procesoDe?.fecha_objetivo && ` · ingresa el ${procesoDe.fecha_objetivo}`}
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
                    <span className="text-brand font-medium">{moneda(licAnnualCost(l))}/año</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-page border border-brand-10 rounded-md p-4 mb-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-3 flex items-center gap-1.5"><DollarSign className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Costo estimado</p>
              {hwCost > 0 && (
                <div className="flex justify-between text-sm py-1.5 border-b border-brand-10">
                  <span className="text-brand-100">Hardware</span>
                  <span className="font-mono font-semibold text-brand-100">{moneda(hwCost)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm py-1.5 border-b border-brand-10">
                <span className="text-brand-100">Licencias / año</span>
                <span className="font-mono font-semibold text-brand">{moneda(licCost)}</span>
              </div>
              <div className="flex justify-between text-sm py-1.5 font-bold">
                <span className="text-brand-100">Total primer año</span>
                <span className="font-mono text-brand">{moneda(hwCost + licCost)}</span>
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
