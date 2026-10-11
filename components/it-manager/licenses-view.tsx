'use client'
import { useState, useTransition, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { KeyRound, DollarSign, Users, ClipboardList, Check, Pencil, Trash2, AlertTriangle, AlertCircle, Clock } from 'lucide-react'
import type { License, Employee } from '@/lib/it-manager/types'
import { licAnnualCost, empName } from '@/lib/it-manager/types'
import { createLicense, updateLicense, deleteLicense, assignLicense, revokeLicense } from '@/lib/it-manager/actions'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { AsyncActivityFeed } from './activity-feed'
import { useViewMode, ViewToggle } from './view-toggle'
import { usePerms } from './permission-context'
import { moneda } from '@/lib/formato'
import { consumoDeLicencia, type ConsumoPorEmpresa, type SkuConocido } from '@/lib/google/consumo'
import { generarCsv } from '@/lib/csv'
import { diasHastaRenovacion, estadoRenovacion } from '@/lib/it-manager/fechas'
import { BotonCrear, BotonExportar, Modal, Toasts, useConfirm, usePestanas, useToast } from './ui'

interface Props {
  licenses: License[]
  employees: Employee[]
  empresas: Empresa[]
  /** `esConsolidado(ambito)`, resuelto en el servidor. Apaga el alta (§7). */
  consolidado: boolean
  /**
   * Cuántas asignaciones tiene cada SKU en Google, por empresa. Opcional y vacío por defecto: es un
   * dato accesorio, y si Google no contestó (o el rol no ve Google) la lista se pinta igual, sin él.
   */
  consumo?: ConsumoPorEmpresa
  /** Los SKU que Google reporta, para el selector del formulario. */
  skusConocidos?: SkuConocido[]
}

/**
 * De dónde sale la cifra de uso de una licencia:
 * - `google`: conteo de Google (hay `google_sku_id` y dato).
 * - `portal-sin-google`: hay `google_sku_id` pero no dato de Google; se cae al registro del portal.
 * - `portal`: no es una licencia de Google (Adobe y compañía); el registro del portal es la única fuente.
 */
type FuenteDeUso = 'google' | 'portal-sin-google' | 'portal'

/** Cómo se dice la fuente en pantalla. `portal` no se etiqueta: no hay otra con la que confundirla. */
const ETIQUETA_FUENTE: Record<FuenteDeUso, string | null> = {
  google: 'Asignadas en Google',
  'portal-sin-google': 'Registro del portal (sin dato de Google)',
  portal: null,
}

/** Cómo se dice la fuente en el CSV: siempre, porque ahí no hay contexto alrededor. */
const FUENTE_CSV: Record<FuenteDeUso, string> = {
  google: 'Google',
  'portal-sin-google': 'Portal (sin dato de Google)',
  portal: 'Portal',
}

/**
 * Cuántas unidades están en uso, y de quién sale la cifra. UN número por licencia, con su fuente.
 *
 * Con `google_sku_id` y dato de Google, manda Google: el conteo REEMPLAZA al del portal (que es lo
 * que una persona fue anotando a mano en `license_assignments`) y la pantalla lo etiqueta como
 * tal. Dos cifras distintas en el mismo renglón sin decir cuál manda empujaban a decisiones de
 * compra sobre la equivocada: 0 en el registro interno y 10 en Google se leía como "sobran 10".
 *
 * Sin `google_sku_id` (Adobe y compañía) no hay otra fuente: queda el registro del portal.
 * Con `google_sku_id` pero sin dato de Google (la API falló, nadie tiene ese SKU, el rol no ve
 * Google) también se devuelve el del portal para pintar la barra, pero la fuente lo dice
 * (`portal-sin-google`) y `ahorroPorAnio` se niega a calcular encima de él.
 *
 * La misma función alimenta la pantalla (las tres vistas) y el CSV: no puede haber una segunda
 * versión de la verdad entre lo que se ve y lo que se exporta.
 */
function usoDeLicencia(l: License, consumo: ConsumoPorEmpresa): { usadas: number; fuente: FuenteDeUso } {
  const deGoogle = consumoDeLicencia(consumo, l)
  if (deGoogle !== null) return { usadas: deGoogle, fuente: 'google' }
  return { usadas: l.assigned_count ?? 0, fuente: l.google_sku_id ? 'portal-sin-google' : 'portal' }
}

/**
 * Lo que se ahorraría al renovar por las unidades sin usar. Devuelve 0 cuando no se puede decir.
 *
 * Una licencia de Google (`google_sku_id` presente) sin dato de Google NO se calcula: un ahorro
 * sobre el registro interno es justo la cifra que no queremos que nadie mire, porque el registro
 * interno puede decir 0 con todos los puestos ocupados. El 0 hace que ni el distintivo ni el banner
 * la cuenten.
 */
function ahorroPorAnio(l: License, consumo: ConsumoPorEmpresa): number {
  const { usadas, fuente } = usoDeLicencia(l, consumo)
  if (fuente === 'portal-sin-google') return 0
  const unused = l.total_units - usadas
  if (unused <= 0) return 0
  return unused * licAnnualCost(l)
}

/**
 * La fuente de la cifra de uso, SIN repetir la cifra (esa ya la dice la barra o el "Uso: n/m"):
 * un número por licencia, con su fuente visible. No pinta nada para una licencia que no es de
 * Google, donde el registro del portal es la única fuente.
 */
function EtiquetaFuente({ l, consumo }: { l: License; consumo: ConsumoPorEmpresa }) {
  const etiqueta = ETIQUETA_FUENTE[usoDeLicencia(l, consumo).fuente]
  if (!etiqueta) return null
  return <span className="block text-xs text-ink-60">{etiqueta}</span>
}

function RenewalAlert({ days, name }: { days: number; name: string }) {
  const estado = estadoRenovacion(days)
  if (estado === 'lejana') return null
  const isOverdue = estado === 'vencida'
  const isUrgent  = estado === 'urgente'
  const cls = isOverdue ? 'bg-error-10 border-error-100/20 text-error-150' :
              isUrgent  ? 'bg-warning-10 border-warning-150/20 text-warning-150' :
                          'bg-warning-10 border-warning-150/20 text-warning-150'
  const Icon = isOverdue ? AlertTriangle : isUrgent ? AlertCircle : Clock
  const label = isOverdue ? `Venció hace ${Math.abs(days)}d` : days === 0 ? 'Hoy' : `${days}d`
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-sm border ${cls}`}>
      <Icon className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {name} · <span className="font-bold">{label}</span>
    </span>
  )
}

function SavingsBadge({ savings }: { savings: number }) {
  if (savings <= 0) return null
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-success-10 text-success-150 border border-success-150/20">
      <DollarSign className="w-3 h-3" strokeWidth={2} aria-hidden /> Ahorro: {moneda(savings)}/año
    </span>
  )
}

/** Referencia estable para cuando las asignaciones todavía no llegaron. */
const VACIO_IDS: ReadonlySet<string> = new Set()

function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0
  const color = pct > 90 ? 'bg-error-100' : pct > 70 ? 'bg-warning-100' : 'bg-info-100'
  return (
    <div className="flex items-center gap-2">
      <div className="w-16 h-1.5 bg-ink-10 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-ink-60">{value}/{max}</span>
    </div>
  )
}

function RenewalBadge({ date }: { date: string }) {
  if (!date) return <span className="text-xs text-ink-40">—</span>
  const past = new Date(date + '-01') < new Date()
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${past ? 'bg-error-10 text-error-150' : 'bg-info-10 text-info-150'}`}>
      {date}
    </span>
  )
}

interface FormState {
  name: string; provider: string; plan: string
  billing_cycle: 'annual' | 'monthly'; cost_per_unit: string; total_units: string
  renewal_date: string; payment_method: string; notes: string
  /** '' = no es una licencia de Google (el esquema lo guarda como null). */
  google_sku_id: string
}

const emptyForm: FormState = {
  name: '', provider: '', plan: '',
  billing_cycle: 'annual', cost_per_unit: '', total_units: '1',
  renewal_date: '', payment_method: '', notes: '', google_sku_id: '',
}

function licenseToForm(l: License): FormState {
  return {
    name: l.name, provider: l.provider, plan: l.plan,
    billing_cycle: l.billing_cycle, cost_per_unit: String(l.cost_per_unit),
    total_units: String(l.total_units), renewal_date: l.renewal_date,
    payment_method: l.payment_method, notes: l.notes, google_sku_id: l.google_sku_id ?? '',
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
  // Las asignaciones se guardan CON el id de la licencia del que salieron. Antes había un `loading`
  // aparte que el efecto ponía en true de forma sincrónica — un render en cascada. Con el id
  // guardado, "todavía no hay datos de ESTA licencia" se deriva, y de paso una respuesta que llegue
  // tarde no puede mostrar las asignaciones de otra licencia.
  const [datos, setDatos] = useState<{ id: string; ids: Set<string> } | null>(null)
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'asignaciones' | 'historial'>('asignaciones')
  const aria = usePestanas(['asignaciones', 'historial'] as const, tab, setTab)

  useEffect(() => {
    fetch(`/api/it-manager/license-assignments?licenseId=${license.id}`)
      .then(r => r.json())
      .then((data: { employee_id: string }[]) =>
        setDatos({ id: license.id, ids: new Set(data.map(d => d.employee_id)) }))
      // Un fallo deja la lista vacía y no cargando para siempre.
      .catch(() => setDatos({ id: license.id, ids: new Set() }))
  }, [license.id])

  const cargado = datos !== null && datos.id === license.id
  const assignedIds = cargado ? datos.ids : VACIO_IDS
  const loading = !cargado

  const activeEmployees = employees.filter(e => e.status === 'active')
  const filtered = activeEmployees.filter(e => {
    if (!q) return true
    return `${e.first_name} ${e.last_name} ${e.email}`.toLowerCase().includes(q.toLowerCase())
  })
  const available = license.total_units - assignedIds.size

  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      {/* Tabs */}
      <div className="flex border-b border-brand-10 flex-shrink-0" {...aria.tablist}>
        {(['asignaciones','historial'] as const).map(t => (
          <button key={t} {...aria.tab(t)}
            className={`flex-1 py-2.5 text-xs font-medium transition-colors border-b-2 ${
              tab === t ? 'border-brand text-brand' : 'border-transparent text-ink-60 hover:text-brand-100'
            }`}
          >
            {t === 'asignaciones'
              ? <span className="inline-flex items-center justify-center gap-1.5"><Users className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Asignaciones</span>
              : <span className="inline-flex items-center justify-center gap-1.5"><ClipboardList className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Historial</span>}
          </button>
        ))}
      </div>

      <div {...aria.panel} className="flex flex-col flex-1 overflow-hidden">
      {tab === 'asignaciones' && (
        <>
          <div className="px-4 pt-3 pb-2 flex-shrink-0">
            <div className="flex items-center justify-between mb-2">
              {/* Acá va el registro del portal a propósito, NO el conteo de Google: este panel
                  administra las filas de `license_assignments` (a quién se la dio el portal), no
                  cuántos puestos ocupa Google. */}
              <span className="text-xs text-ink-60">
                {assignedIds.size}/{license.total_units} asignados ·{' '}
                <span className={available <= 0 ? 'text-error-150 font-semibold' : 'text-success-150 font-semibold'}>
                  {available} disponibles
                </span>
              </span>
            </div>
            <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-full"
              placeholder="Buscar empleado..."
              value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <div className="overflow-y-auto flex-1 px-4 pb-4">
            {loading ? (
              <div className="text-center py-8 text-ink-60 text-sm">Cargando...</div>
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
                        setDatos(prev => {
                          // Si los datos ya no son de esta licencia, el clic quedó viejo.
                          if (!prev || prev.id !== license.id) return prev
                          const next = new Set(prev.ids)
                          if (now) next.delete(e.id); else next.add(e.id)
                          return { id: prev.id, ids: next }
                        })
                        onToggle(license.id, e.id, now)
                      }}
                      className={`flex items-center gap-3 px-3 py-2.5 rounded-sm border text-left transition-colors ${
                        isAssigned ? 'border-brand-30 bg-brand-10'
                          : isFull ? 'border-brand-10 bg-page opacity-50 cursor-not-allowed'
                          : 'border-brand-10 bg-ink-0 hover:border-brand-30 hover:bg-brand-10/40'
                      }`}
                    >
                      <div className={`w-4 h-4 rounded flex items-center justify-center flex-shrink-0 border-2 text-[10px] ${isAssigned ? 'bg-brand-hover border-brand-hover text-ink-0' : 'border-brand-30'}`}>
                        {isAssigned && <Check className="w-3 h-3" strokeWidth={3} aria-hidden />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-medium text-brand-100 truncate">{empName(e)}</div>
                        <div className="text-xs text-ink-60 truncate">{e.email}</div>
                      </div>
                      <span className={`text-xs px-2 py-0.5 rounded font-semibold ${
                        e.sede === 'TGU' ? 'bg-info-10 text-info-150' :
                        e.sede === 'SPS' ? 'bg-brand-10 text-brand' :
                        e.sede === 'OS'  ? 'bg-success-10 text-success-150' :
                        'bg-warning-10 text-warning-150'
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
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────
export function LicensesView({ licenses, employees, empresas, consolidado, consumo = {}, skusConocidos = [] }: Props) {
  const router = useRouter()
  const { canCreate, canEdit, canDelete } = usePerms()
  const nombresEmpresa = nombresDeEmpresa(empresas)
  const empresaNombre = (l: License) => nombresEmpresa.get(l.empresa_id) ?? 'Empresa desconocida'
  const [isPending, startTransition] = useTransition()
  const [q, setQ] = useState('')
  const { toasts, show } = useToast()
  const { pedir, dialogo } = useConfirm()
  const [viewMode, setViewMode] = useViewMode('licenses')

  const [licModal, setLicModal] = useState<{ open: boolean; editing: License | null }>({ open: false, editing: null })
  const [form, setForm] = useState<FormState>(emptyForm)
  // «Otro (escribirlo)» es un modo del selector, no un valor: si fuera un valor del campo, elegirlo
  // lo vaciaría y el selector volvería a «No es una licencia de Google» sin dejar escribir.
  const [skuManual, setSkuManual] = useState(false)

  const [assignModal, setAssignModal] = useState<{ open: boolean; license: License | null }>({ open: false, license: null })
  const [assignPending, setAssignPending] = useState<string | null>(null)

  const [selectedLic, setSelectedLic] = useState<License | null>(null)

  function openNew() { setForm(emptyForm); setSkuManual(false); setLicModal({ open: true, editing: null }) }
  function openEdit(l: License) {
    const f = licenseToForm(l)
    // Un SKU que Google no lista (el de un plan que nadie tiene todavía) sólo se puede escribir.
    setSkuManual(f.google_sku_id !== '' && !skusConocidos.some(s => s.skuId === f.google_sku_id))
    setForm(f)
    setLicModal({ open: true, editing: l })
  }
  function closeModal() { setLicModal({ open: false, editing: null }) }

  function setField<K extends keyof FormState>(k: K, v: FormState[K]) {
    setForm(prev => ({ ...prev, [k]: v }))
  }

  function handleSave() {
    if (!form.name.trim()) { show('Nombre requerido', false); return }
    const data = {
      name: form.name.trim(), provider: form.provider.trim(), plan: form.plan.trim(),
      billing_cycle: form.billing_cycle,
      cost_per_unit: parseFloat(form.cost_per_unit) || 0,
      total_units: parseInt(form.total_units) || 1,
      renewal_date: form.renewal_date, payment_method: form.payment_method.trim(), notes: form.notes.trim(),
      google_sku_id: form.google_sku_id.trim(),
    }
    startTransition(async () => {
      const res = licModal.editing ? await updateLicense(licModal.editing.id, data) : await createLicense(data)
      if ('error' in res && res.error) { show(res.error, false); return }
      show(licModal.editing ? 'Licencia actualizada' : 'Licencia creada')
      closeModal(); router.refresh()
    })
  }

  function handleDelete(l: License) {
    pedir({
      titulo: 'Eliminar licencia',
      mensaje: `"${l.name}" se eliminará del catálogo.`,
      consecuencias: [
        // Registro del portal a propósito: son las filas de `license_assignments` que se van a
        // borrar con la licencia, no los puestos que Google tenga ocupados.
        `Se revocan sus ${l.assigned_count ?? 0} asignación(es) actuales`,
        'Los tickets vinculados quedan sin licencia asociada',
      ],
      onConfirm: () => startTransition(async () => {
        const res = await deleteLicense(l.id)
        if (res.error) { show(res.error, false); return }
        show('Licencia eliminada')
        if (selectedLic?.id === l.id) setSelectedLic(null)
        router.refresh()
      }),
    })
  }

  async function handleToggleAssign(licenseId: string, empId: string, currently: boolean) {
    setAssignPending(empId)
    const res = currently ? await revokeLicense(licenseId, empId) : await assignLicense(licenseId, empId)
    setAssignPending(null)
    if ('error' in res && res.error) { show(res.error, false); return }
    show(currently ? 'Licencia revocada' : 'Licencia asignada')
    router.refresh()
  }

  function openAssignments(l: License) {
    if (viewMode === 'lateral') { setSelectedLic(l); return }
    setAssignModal({ open: true, license: l })
  }

  const filtered = licenses.filter(l => {
    if (!q) return true
    return [l.name, l.provider, l.plan, empresaNombre(l)].some(v => v.toLowerCase().includes(q.toLowerCase()))
  })
  const totalAnual = filtered.reduce((s, l) => s + licAnnualCost(l) * l.total_units, 0)

  // Alertas de renovación
  const renewalAlerts = licenses
    .map(l => ({ l, days: diasHastaRenovacion(l.renewal_date) }))
    .filter(({ days }) => days !== null && days <= 30)
    .sort((a, b) => (a.days ?? 999) - (b.days ?? 999))

  // Ahorro total potencial
  const totalSavings = licenses.reduce((s, l) => s + ahorroPorAnio(l, consumo), 0)

  return (
    <div>
      {dialogo}
      <Toasts toasts={toasts} />

      {/* Banner renovaciones próximas */}
      {renewalAlerts.length > 0 && (
        <div className="mb-4 bg-warning-10 border border-warning-150/20 rounded-md px-4 py-3">
          <div className="flex items-center gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-warning-200"><AlertTriangle className="w-4 h-4" strokeWidth={2} aria-hidden /> Renovaciones próximas</span>
            <span className="text-xs text-warning-150">{renewalAlerts.length} licencia{renewalAlerts.length !== 1 ? 's' : ''} en los próximos 30 días</span>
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
        <div className="mb-4 bg-success-10 border border-success-150/20 rounded-md px-4 py-3 flex items-center justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-sm font-bold text-success-200"><DollarSign className="w-4 h-4" strokeWidth={2} aria-hidden /> Ahorro potencial al renovar</p>
            <p className="text-xs text-success-150 mt-0.5">
              Existen unidades sin asignar. Reducir las licencias al uso actual ahorraría:
            </p>
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-xl font-black text-success-150">{moneda(totalSavings)}</p>
            <p className="text-[10px] text-success-150 font-semibold">por año</p>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex gap-3 mb-4 items-center flex-wrap">
        <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-64"
          placeholder="Buscar servicio, proveedor..."
          value={q} onChange={e => setQ(e.target.value)} />
        <span className="text-sm text-ink-60">
          Total anual: <strong className="text-brand">{moneda(totalAnual)}</strong>
        </span>
        <div className="ml-auto flex gap-2">
          <BotonExportar
            nombreArchivo="licencias"
            deshabilitado={filtered.length === 0}
            onGenerar={() => generarCsv(filtered, [
              { encabezado: 'Licencia',          valor: l => l.name },
              { encabezado: 'Proveedor',         valor: l => l.provider },
              { encabezado: 'Plan',              valor: l => l.plan },
              { encabezado: 'Empresa',           valor: l => empresaNombre(l) },
              { encabezado: 'Ciclo',             valor: l => (l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual') },
              { encabezado: 'Costo unitario',    valor: l => l.cost_per_unit },
              { encabezado: 'Unidades',          valor: l => l.total_units },
              // La misma regla que la pantalla (`usoDeLicencia`): con SKU y dato de Google, el número
              // de Google. La fuente va en su propia columna para que quien se lleve el archivo sepa
              // qué está mirando.
              { encabezado: 'Asignadas',         valor: l => usoDeLicencia(l, consumo).usadas },
              { encabezado: 'Fuente de asignadas', valor: l => FUENTE_CSV[usoDeLicencia(l, consumo).fuente] },
              { encabezado: 'Costo anual total', valor: l => licAnnualCost(l) * l.total_units },
              { encabezado: 'Renovación',        valor: l => l.renewal_date },
              { encabezado: 'Días para renovar', valor: l => diasHastaRenovacion(l.renewal_date) ?? '' },
              { encabezado: 'Forma de pago',     valor: l => l.payment_method },
            ])}
          />
          <ViewToggle mode={viewMode} onChange={setViewMode} />
          {canCreate && (
            <BotonCrear etiqueta="+ Nueva Licencia" consolidado={consolidado} onClick={openNew} />
          )}
        </div>
      </div>

      {/* ─── Vista Listado ─── */}
      {viewMode === 'list' && (
        <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 overflow-hidden">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-page border-b border-brand-10">
              <tr>
                {['Servicio','Plan','Empresa','Proveedor','Costo/unidad','Ciclo','Uso','Total anual','Renovación','Método pago',''].map(h => (
                  <th key={h} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-60 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={11} className="text-center py-12 text-ink-60"><KeyRound className="w-8 h-8 mx-auto mb-2 opacity-40" strokeWidth={1.75} aria-hidden />Sin licencias</td></tr>
              ) : filtered.map(l => (
                <tr key={l.id} className="border-t border-brand-10 hover:bg-brand-10/30">
                  <td className="px-4 py-3 font-semibold text-brand-100">
                    <button className="hover:text-brand text-left" onClick={() => openAssignments(l)}>{l.name}</button>
                  </td>
                  <td className="px-4 py-3 text-ink-60 text-xs">{l.plan}</td>
                  <td className="px-4 py-3"><span className="inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-brand-10 text-brand">{empresaNombre(l)}</span></td>
                  <td className="px-4 py-3 text-ink-60 text-xs">{l.provider}</td>
                  <td className="px-4 py-3 font-mono font-semibold text-brand text-xs">{moneda(l.cost_per_unit, { decimales: 2 })}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${l.billing_cycle === 'monthly' ? 'bg-warning-10 text-warning-150' : 'bg-brand-10 text-brand'}`}>
                      {l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <ProgressBar value={usoDeLicencia(l, consumo).usadas} max={l.total_units} />
                    <EtiquetaFuente l={l} consumo={consumo} />
                    <SavingsBadge savings={ahorroPorAnio(l, consumo)} />
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-brand text-xs">{moneda(licAnnualCost(l) * l.total_units)}</td>
                  <td className="px-4 py-3"><RenewalBadge date={l.renewal_date} /></td>
                  <td className="px-4 py-3 text-xs text-ink-60">{l.payment_method || '—'}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      {canEdit && <button aria-label={`Editar ${l.name}`} onClick={() => openEdit(l)} className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-ink-100 hover:bg-ink-10 text-sm"><Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                      {canDelete && <button onClick={() => handleDelete(l)} className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-error-150 hover:bg-error-10 text-sm"><Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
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
            <div className="col-span-full text-center py-12 text-ink-60">Sin licencias</div>
          )}
          {filtered.map(l => {
            const annual = licAnnualCost(l) * l.total_units
            const used = usoDeLicencia(l, consumo).usadas
            const pct = l.total_units > 0 ? Math.round((used / l.total_units) * 100) : 0
            const barColor = pct > 90 ? 'bg-error-100' : pct > 70 ? 'bg-warning-100' : 'bg-info-100'
            return (
              <div key={l.id} className="bg-ink-0 rounded-md border border-brand-10 p-4 hover:border-brand-30 hover:shadow-4 transition-all flex flex-col gap-3">
                <div>
                  <p className="font-semibold text-brand-100 text-sm truncate">{l.name}</p>
                  {l.plan && <p className="text-xs text-ink-60 truncate">{l.plan}</p>}
                </div>
                <div className="flex gap-1.5 flex-wrap text-[10px]">
                  <span className="px-2 py-0.5 rounded font-semibold bg-brand-10 text-brand">{empresaNombre(l)}</span>
                  <span className={`px-2 py-0.5 rounded font-semibold ${l.billing_cycle === 'monthly' ? 'bg-warning-10 text-warning-150' : 'bg-ink-10 text-ink-60'}`}>
                    {l.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
                  </span>
                </div>
                {/* Barra de uso */}
                <div>
                  <div className="flex justify-between text-[10px] text-ink-60 mb-1">
                    <span>Uso: {used}/{l.total_units}</span>
                    <span>{pct}%</span>
                  </div>
                  <div className="h-1.5 bg-ink-10 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1"><EtiquetaFuente l={l} consumo={consumo} /></div>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-ink-60">Renueva: <span className={`font-medium ${(() => { const d = diasHastaRenovacion(l.renewal_date); return d !== null && d <= 7 ? 'text-error-150' : d !== null && d <= 30 ? 'text-warning-150' : 'text-brand-100' })()}`}>{l.renewal_date || '—'}</span></span>
                  <span className="font-semibold text-brand">{moneda(annual)}/año</span>
                </div>
                {ahorroPorAnio(l, consumo) > 0 && (
                  <SavingsBadge savings={ahorroPorAnio(l, consumo)} />
                )}
                <div className="flex gap-1.5 pt-1 border-t border-brand-10">
                  <button onClick={() => openAssignments(l)} className="flex-1 text-xs py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors text-center">
                    <span className="inline-flex items-center justify-center gap-1"><Users className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {canEdit ? 'Asignar' : 'Ver'}</span>
                  </button>
                  {canEdit && <button aria-label={`Editar ${l.name}`} onClick={() => openEdit(l)} className="px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-brand-30 hover:text-ink-100 hover:bg-page transition-colors text-xs"><Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                  {canDelete && <button onClick={() => handleDelete(l)} className="px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-error-100/20 hover:text-error-150 hover:bg-error-10 transition-colors text-xs"><Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ─── Vista Lateral ─── */}
      {viewMode === 'lateral' && (
        <div className="flex rounded-md border border-brand-10 shadow-2 overflow-hidden bg-ink-0" style={{ maxHeight: 'calc(100vh - 240px)', minHeight: '500px' }}>
          {/* Panel izquierdo */}
          <div className="w-72 flex-shrink-0 border-r border-brand-10 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-sm text-ink-60">Sin licencias</div>
            ) : filtered.map(l => {
              const used = usoDeLicencia(l, consumo).usadas
              return (
                <button key={l.id} onClick={() => setSelectedLic(l)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 border-b border-brand-10 transition-colors text-left ${
                    selectedLic?.id === l.id
                      ? 'bg-brand-10 border-l-[3px] border-l-brand pl-[9px]'
                      : 'hover:bg-page border-l-[3px] border-l-transparent'
                  }`}
                >
                  <div className="w-8 h-8 rounded-sm bg-brand-10 flex items-center justify-center flex-shrink-0"><KeyRound className="w-4 h-4 text-brand" strokeWidth={2} aria-hidden /></div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-brand-100 truncate">{l.name}</p>
                    <p className="text-xs text-ink-60 truncate">{used}/{l.total_units} · {empresaNombre(l)}</p>
                  </div>
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${used >= l.total_units ? 'bg-error-100' : used > l.total_units * 0.7 ? 'bg-warning-100' : 'bg-success-100'}`} />
                </button>
              )
            })}
          </div>

          {/* Panel derecho */}
          <div className="flex-1 overflow-hidden flex flex-col">
            {!selectedLic ? (
              <div className="flex flex-col items-center justify-center h-full text-ink-60 gap-3 select-none">
                <KeyRound className="w-12 h-12 opacity-20" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">Selecciona una licencia para gestionar sus asignaciones</p>
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-brand-10 flex items-center gap-3 flex-shrink-0">
                  <div className="w-10 h-10 rounded-md bg-brand-10 flex items-center justify-center flex-shrink-0"><KeyRound className="w-5 h-5 text-brand" strokeWidth={2} aria-hidden /></div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-brand-100 leading-tight truncate">{selectedLic.name}</p>
                    <p className="text-xs text-ink-60">{selectedLic.provider}{selectedLic.plan ? ` · ${selectedLic.plan}` : ''} · {moneda(licAnnualCost(selectedLic))}/año</p>
                    {usoDeLicencia(selectedLic, consumo).fuente !== 'portal' && (
                      <span className="block text-xs text-ink-60">
                        Uso: {usoDeLicencia(selectedLic, consumo).usadas}/{selectedLic.total_units} · {ETIQUETA_FUENTE[usoDeLicencia(selectedLic, consumo).fuente]}
                      </span>
                    )}
                    {ahorroPorAnio(selectedLic, consumo) > 0 && <div className="mt-1"><SavingsBadge savings={ahorroPorAnio(selectedLic, consumo)} /></div>}
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    {canEdit && <button aria-label={`Editar ${selectedLic.name}`} onClick={() => openEdit(selectedLic)} className="text-xs px-3 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors"><Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                    {canDelete && <button onClick={() => handleDelete(selectedLic)} className="text-xs px-2 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-error-100/20 hover:text-error-150 hover:bg-error-10 transition-colors"><Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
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
        <Modal
          ancho="w-[560px]"
          onClose={closeModal}
          titulo={licModal.editing ? 'Editar Licencia' : 'Nueva Licencia'}
          pie={
            <>
              <button onClick={closeModal} className="border border-brand-10 text-ink-60 text-sm px-4 py-2 rounded-sm bg-ink-0 hover:bg-page">Cancelar</button>
              <button onClick={handleSave} disabled={isPending} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm disabled:opacity-50">
                {isPending ? 'Guardando...' : 'Guardar'}
              </button>
            </>
          }
        >
            <div className="px-6 py-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Nombre del Servicio</label>
                  <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full" value={form.name} onChange={e => setField('name', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Proveedor</label>
                  <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full" value={form.provider} onChange={e => setField('provider', e.target.value)} />
                </div>
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Plan / Tipo</label>
                  <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full" value={form.plan} onChange={e => setField('plan', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Ciclo de Pago</label>
                  <select className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand w-full bg-ink-0" value={form.billing_cycle} onChange={e => setField('billing_cycle', e.target.value as 'annual' | 'monthly')}>
                    <option value="annual">Anual</option>
                    <option value="monthly">Mensual</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Costo por Unidad (USD)</label>
                  <input type="number" step="0.01" className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full" value={form.cost_per_unit} onChange={e => setField('cost_per_unit', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Total Unidades</label>
                  <input type="number" className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full" value={form.total_units} onChange={e => setField('total_units', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Fecha Renovación</label>
                  <input type="month" className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full" value={form.renewal_date} onChange={e => setField('renewal_date', e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Método de Pago</label>
                  <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full" value={form.payment_method} onChange={e => setField('payment_method', e.target.value)} />
                </div>
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label htmlFor="lic-sku-google" className="text-xs font-semibold uppercase tracking-wide text-ink-60">SKU de Google</label>
                  <select
                    id="lic-sku-google"
                    className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand w-full bg-ink-0"
                    value={skuManual ? 'otro' : form.google_sku_id}
                    onChange={e => {
                      if (e.target.value === 'otro') { setSkuManual(true); return }
                      setSkuManual(false)
                      setField('google_sku_id', e.target.value)
                    }}
                  >
                    <option value="">No es una licencia de Google</option>
                    {skusConocidos.map(s => (
                      <option key={s.skuId} value={s.skuId}>{s.skuName || s.skuId}</option>
                    ))}
                    <option value="otro">Otro (escribirlo)</option>
                  </select>
                  {/* El SKU de una licencia que todavía no tiene a nadie asignado NO aparece en la lista:
                      esa lista se deriva de las asignaciones. Por eso hace falta poder escribirlo. */}
                  {skuManual && (
                    <>
                      <label htmlFor="lic-sku-google-texto" className="text-xs font-semibold uppercase tracking-wide text-ink-60 mt-1">Escribir el SKU</label>
                      <input
                        id="lic-sku-google-texto"
                        type="text"
                        className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full"
                        value={form.google_sku_id}
                        onChange={e => setField('google_sku_id', e.target.value)}
                        placeholder="1010020020"
                      />
                      <p className="text-xs text-ink-60">El SKU se ve en la consola de Google, en Facturación → Suscripciones.</p>
                    </>
                  )}
                </div>
                <div className="col-span-2 flex flex-col gap-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wide text-ink-60">Notas</label>
                  <textarea rows={2} className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full resize-none" value={form.notes} onChange={e => setField('notes', e.target.value)} />
                </div>
              </div>
            </div>
        </Modal>
      )}

      {/* ─── Modal Asignaciones (modo listado / cuadrícula) ─── */}
      {assignModal.open && assignModal.license && (
        <Modal
          ancho="w-[540px]"
          onClose={() => { setAssignModal({ open: false, license: null }); router.refresh() }}
          titulo={
            <>
              <span className="block truncate">{assignModal.license.name}</span>
              <span className="block text-xs text-ink-60 mt-0.5 font-normal">{assignModal.license.provider}{assignModal.license.plan ? ` · ${assignModal.license.plan}` : ''}</span>
            </>
          }
          pie={
            <button onClick={() => { setAssignModal({ open: false, license: null }); router.refresh() }} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-5 py-2 rounded-sm">
              Listo
            </button>
          }
        >
          <AssignmentsPanel
            license={assignModal.license}
            employees={employees}
            onToggle={handleToggleAssign}
            pending={assignPending}
          />
        </Modal>
      )}
    </div>
  )
}
