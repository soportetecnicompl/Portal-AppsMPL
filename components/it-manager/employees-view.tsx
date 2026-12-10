'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { updateEmployee, deleteEmployee, assignAsset, assignLicense, revokeLicense } from '@/lib/it-manager/actions'
import { empName, licAnnualCost } from '@/lib/it-manager/types'
import type { Employee, Asset, License, Sede } from '@/lib/it-manager/types'
import type { Departamento } from '@/lib/rrhh/types'
import { AsyncActivityFeed } from './activity-feed'
import { useViewMode, ViewToggle } from './view-toggle'
import { usePerms } from './permission-context'
import { User, Laptop, Monitor, Smartphone, Cable, Package, KeyRound, ClipboardList, Eye, Pencil, Trash2, UserPlus, Cloud, Search } from 'lucide-react'
import { moneda } from '@/lib/formato'
import { generarCsv } from '@/lib/csv'
import { hijosDe, etiquetaEquipo } from '@/lib/it-manager/vinculos'
import { pedirHojaEquipos } from '@/lib/firma/hoja-equipos-actions'
import { avisoHoja, hojaSinProblema } from '@/lib/firma/hoja-equipos-avisos'
import { avisoDevolucion, devolucionSinProblema } from '@/lib/firma/devolucion-avisos'
import type { RespuestaHoja } from '@/lib/firma/hoja-equipos-server'
import { BotonExportar, Field, INP, InfoRow, Modal, Toasts, useConfirm, usePestanas, useToast } from './ui'
import { PanelCuentaGoogle } from './google/panel-cuenta'
import { puedeGoogle } from '@/lib/google/permisos'
import { puestosDeLicencia, FUENTE_DE_PUESTOS_EN_LINEA, type ConsumoPorEmpresa } from '@/lib/google/consumo'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Button } from '@/components/ui/button'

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

/*
  Lo que este formulario EDITA, y nada más.

  `handleSave` manda `form` entero a `updateEmployee`, así que cada clave de acá es una columna
  que se escribe en todo guardado. Como `empleadoEditarSchema` es `.partial()` y no lleva
  defaults, lo que no está en este objeto simplemente no viaja y el update no lo toca: quitar una
  clave NO la borra de la fila.

  Por eso la capa organizacional de RRHH —`empresa_id`, `puesto_id`, `jefe_id`, `tipo_contrato`—
  no está acá: no hay un solo control para ella en este modal, se administra en /portales/rrhh, y
  dejarla viajar significaba reponer el valor que tenía cuando se ABRIÓ la ficha. Si RRHH cambia
  el jefe de alguien mientras un técnico de IT lo tiene abierto, IT le ganaba al guardar.

  `departamento_id` sí está: es la única de las seis que este formulario edita, con el <select>
  del catálogo. `dept` tampoco está, y esa es la otra mitad de la misma decisión — lo escribe el
  trigger `b_rrhh_sincronizar_dept` desnormalizando el nombre del catálogo, y dos autores sobre
  una columna se pisan.
*/
const BLANK_EMP = {
  first_name: '', last_name: '', email: '', sede: 'TGU' as Sede,
  id_usuario: '', start_date: '' as string | null, end_date: null as string | null,
  status: 'active' as 'active' | 'inactive', notes: '',
  departamento_id: null as string | null,
}

interface Assignment { license_id: string; employee_id: string }

interface Props {
  employees: Employee[]
  assets: Asset[]
  licenses: License[]
  allAssignments: Assignment[]
  /** Catálogo de RRHH. El departamento dejó de ser texto libre: ver el select de abajo. */
  departamentos: Departamento[]
  /**
   * Cuántas asignaciones tiene cada SKU en Google, por empresa. Opcional y vacío por defecto: es un
   * dato accesorio, y si Google no contestó (o el rol no ve Google) «Asignar licencia» cae al
   * conteo interno, etiquetado, y NUNCA esconde una licencia por no haber podido leer Google.
   */
  consumo?: ConsumoPorEmpresa
}

/** Sin dato de Google: referencia estable, y nunca un `{}` nuevo por render. */
const SIN_CONSUMO: ConsumoPorEmpresa = {}

/**
 * Sin 'create': el alta del padrón se hace en RRHH desde el Incremento 3.
 *
 * Se saca del TIPO y no solo del formulario, para que el compilador cace cualquier camino que
 * vuelva a intentar crear un empleado desde este portal.
 */
type ModalMode = 'edit' | 'view' | null
type ViewTab = 'perfil' | 'equipos' | 'licencias' | 'historial' | 'google'

/**
 * Las pestañas de la ficha. Hay DOS listas y no una con un filtro suelto porque la misma lista
 * alimenta tres cosas —`usePestanas` (teclado y aria), el `map` del encabezado y el panel que se
 * renderiza—: si se desincronizan queda una pestaña que no selecciona nada.
 *
 * El `viewer` no lleva 'google': §6 del diseño dice que no ve NADA de Google, ni siquiera de
 * lectura, porque saber que una cuenta existe, cuándo entró por última vez y si tiene 2FA es
 * información de seguridad, no de inventario. La pestaña se OMITE, no se deshabilita.
 */
const PESTANAS_BASE: readonly ViewTab[] = ['perfil', 'equipos', 'licencias', 'historial']
const PESTANAS_CON_GOOGLE: readonly ViewTab[] = [...PESTANAS_BASE, 'google']

// ─── Shared detail panel content ─────────────────────────────
interface PanelProps {
  selected: Employee
  viewTab: ViewTab
  setViewTab: (t: ViewTab) => void
  empAssets: Asset[]
  empLicenses: License[]
  availableAssets: Asset[]
  assignableLicenses: License[]
  /** El consumo de Google con el que se rotulan los puestos disponibles; ver `Props.consumo`. */
  consumo?: ConsumoPorEmpresa
  quickAsset: string
  setQuickAsset: (v: string) => void
  quickLicense: string
  setQuickLicense: (v: string) => void
  onUnassignAsset: (id: string) => void
  onAssignAsset: () => void
  /** Pide (o reenvía) la hoja de responsabilidad de los equipos de la persona. Sin esto no hay botón. */
  onPedirHoja?: () => void
  /** La persona ya tiene una hoja pedida en esta sesión: el botón pasa a «Reenviar hoja». */
  hojaPedida?: boolean
  onRevokeLicense: (id: string) => void
  onAssignLicense: () => void
  isPending: boolean
  compact?: boolean
}

/** Se exporta para que employees-view.test.tsx pruebe el juego de pestañas por rol renderizando. */
export function EmployeeDetailPanel(p: PanelProps) {
  const { selected, viewTab, setViewTab, empAssets, empLicenses, availableAssets, assignableLicenses, compact } = p
  const consumo = p.consumo ?? SIN_CONSUMO
  const { canEdit, role } = usePerms()
  const veGoogle = puedeGoogle(role, 'ver')
  const pestanas = veGoogle ? PESTANAS_CON_GOOGLE : PESTANAS_BASE
  const aria = usePestanas(pestanas, viewTab, setViewTab)
  return (
    <>
      {/* Tabs */}
      <div className={`flex border-b border-brand-10 flex-shrink-0 ${compact ? '' : ''}`} {...aria.tablist}>
        {pestanas.map(tab => (
          <button
            key={tab}
            {...aria.tab(tab)}
            className={`flex-1 py-2.5 text-xs font-medium transition-colors border-b-2 ${
              viewTab === tab ? 'border-brand text-brand' : 'border-transparent text-ink-60 hover:text-brand-100'
            }`}
          >
            {tab === 'perfil'    && <span className="inline-flex items-center gap-1.5"><User className="w-4 h-4" strokeWidth={2} aria-hidden /> Perfil</span>}
            {tab === 'equipos'   && <span className="inline-flex items-center gap-1.5"><Laptop className="w-4 h-4" strokeWidth={2} aria-hidden /> Equipos ({empAssets.length})</span>}
            {tab === 'licencias' && <span className="inline-flex items-center gap-1.5"><KeyRound className="w-4 h-4" strokeWidth={2} aria-hidden /> Lic. ({empLicenses.length})</span>}
            {tab === 'historial' && <span className="inline-flex items-center gap-1.5"><ClipboardList className="w-4 h-4" strokeWidth={2} aria-hidden /> Historial</span>}
            {tab === 'google'    && <span className="inline-flex items-center gap-1.5"><Cloud className="w-4 h-4" strokeWidth={2} aria-hidden /> Google</span>}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="px-5 py-4 overflow-y-auto flex-1" {...aria.panel}>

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
                {(() => {
                  // Los equipos vinculados van debajo de su principal, para que no
                  // parezca que la persona tiene tres cosas sueltas cuando en
                  // realidad tiene un kit.
                  //
                  // `huerfanos` son los hijos cuyo padre está con OTRA persona (se
                  // puede mover un hijo solo). Van al final, sin sangría, para que
                  // no queden colgando de un padre que no está en esta lista.
                  const padres = empAssets.filter(a => !a.parent_id)
                  const huerfanos = empAssets.filter(a => a.parent_id && !empAssets.some(x => x.id === a.parent_id))
                  return [
                    ...padres.flatMap(padre => [
                      { a: padre, esHijo: false },
                      ...hijosDe(empAssets, padre.id).map(h => ({ a: h, esHijo: true })),
                    ]),
                    ...huerfanos.map(a => ({ a, esHijo: false })),
                  ]
                })().map(({ a, esHijo }) => (
                  <div
                    key={a.id}
                    className={`flex items-center gap-3 p-3 bg-page rounded-sm border border-brand-10 ${
                      esHijo ? 'ml-6 border-l-2 border-l-brand-30' : ''
                    }`}
                  >
                    <AssetTypeIcon type={a.type} className="w-5 h-5 flex-shrink-0 text-ink-60" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-brand-100">
                        {a.brand} {a.model}
                        {esHijo && (
                          <span className="ml-1.5 text-[10px] font-normal text-ink-60">
                            · viene con {etiquetaEquipo(empAssets.find(x => x.id === a.parent_id)!)}
                          </span>
                        )}
                      </p>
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
            {canEdit && p.onPedirHoja && empAssets.length > 0 && (
              <div className="border-t border-brand-10 pt-3 flex items-center justify-between gap-3">
                <p className="text-xs text-ink-60">Firma de la hoja de responsabilidad por los equipos que tiene asignados.</p>
                <Button onClick={p.onPedirHoja} disabled={p.isPending} className="flex-shrink-0">
                  {p.hojaPedida ? 'Reenviar hoja' : 'Pedir hoja de responsabilidad'}
                </Button>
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
                  <Button onClick={p.onAssignAsset} disabled={!p.quickAsset || p.isPending}
                    className="flex-shrink-0">
                    Asignar
                  </Button>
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
                        {l.provider} · <span className="font-medium text-brand">{moneda(licAnnualCost(l))}/año</span>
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
                      // "Disponibles" es una afirmación sobre puestos: se ofrece sólo si las DOS fuentes
                      // tienen lugar (Google, si hay dato, y el registro del portal, contra el que el
                      // servidor valida el cupo) y se etiqueta con la que limita (`puestosDeLicencia`).
                      // Sin cupo NO desaparece: queda deshabilitada y dice por qué.
                      const { disponibles: slots, llena, fuente } = puestosDeLicencia(l, consumo)
                      const fuenteEnLinea = FUENTE_DE_PUESTOS_EN_LINEA[fuente]
                      const detalle = fuenteEnLinea ? ` ${fuenteEnLinea}` : ''
                      return (
                        <option key={l.id} value={l.id} disabled={llena}>
                          {l.name}{l.plan ? ` · ${l.plan}` : ''} ({llena ? `sin cupo${detalle}` : `${slots} disponible${slots !== 1 ? 's' : ''}${detalle}`})
                        </option>
                      )
                    })}
                  </select>
                  <Button onClick={p.onAssignLicense} disabled={!p.quickLicense || p.isPending}
                    className="flex-shrink-0">
                    Asignar
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {viewTab === 'historial' && (
          <AsyncActivityFeed url={`/api/it-manager/activity?employeeId=${selected.id}`} compact />
        )}

        {viewTab === 'google' && veGoogle && (
          <PanelCuentaGoogle key={selected.id} employeeId={selected.id} />
        )}
      </div>
    </>
  )
}

// ─── Main component ───────────────────────────────────────────
export function EmployeesView({ employees, assets, licenses, allAssignments, departamentos, consumo = SIN_CONSUMO }: Props) {
  const router = useRouter()
  const { canCreate, canEdit, canDelete } = usePerms()
  const [isPending, startTransition] = useTransition()
  const { toasts, show } = useToast()
  const { pedir, dialogo } = useConfirm()
  const [viewMode, setViewMode] = useViewMode('employees')
  // Personas a las que ya se les pidió la hoja en esta sesión: el botón pasa a «Reenviar hoja».
  const [hojaPedida, setHojaPedida] = useState<Set<string>>(() => new Set())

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
  // Las llenas NO se esconden: se listan deshabilitadas y explicadas (ver el <option>), porque quien
  // sabe que la licencia existe no tiene cómo entender por qué no está. Lo que decide si se puede
  // elegir es `puestosDeLicencia(...).llena`, no esta lista.
  const assignableLicenses = licenses.filter(l => !empLicenseIds.includes(l.id))

  function openEdit(e: Employee) {
    setForm({
      first_name: e.first_name, last_name: e.last_name, email: e.email,
      sede: e.sede || 'TGU', id_usuario: e.id_usuario,
      start_date: e.start_date, end_date: e.end_date, status: e.status, notes: e.notes,
      // Sólo `departamento_id` de la capa organizacional: es la única que este formulario edita.
      // Las otras cinco no se pierden por no estar acá — `empleadoEditarSchema` es `.partial()`
      // sin defaults, así que una columna que no viaja no se toca. Ver el comentario de BLANK_EMP.
      departamento_id: e.departamento_id,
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

  function handleDelete(e: Employee) {
    pedir({
      titulo: 'Eliminar usuario',
      mensaje: `${empName(e)} (${e.email}) se eliminará del portal.`,
      consecuencias: [
        'Sus equipos quedan liberados al inventario',
        'Se revocan todas sus licencias asignadas',
        'Sus tickets quedan sin usuario asociado',
        'Su historial de movimientos deja de estar vinculado a él',
      ],
      onConfirm: () => startTransition(async () => {
        const res = await deleteEmployee(e.id)
        if (res.error) { show(res.error, false); return }
        show('Usuario eliminado')
        if (selected?.id === e.id) { setSelected(null); closeModal() }
        router.refresh()
      }),
    })
  }

  /** Los avisos de la hoja que pidió una asignación: nunca cambian el éxito de la asignación. */
  function avisarHoja(descargo: RespuestaHoja | undefined, correo?: string) {
    if (!descargo) return
    const aviso = avisoHoja(descargo, correo)
    if (aviso) show(aviso, hojaSinProblema(descargo))
    if (descargo.estado === 'solicitado' || descargo.estado === 'no_enviado' || descargo.estado === 'ya_existia') {
      if (selected) setHojaPedida(h => new Set(h).add(selected.id))
    }
  }

  /** El aviso de la constancia de devolución al liberar: aparte de la hoja, no toca `hojaPedida`. */
  function avisarDevolucion(devolucion: RespuestaHoja | undefined, correo?: string) {
    if (!devolucion) return
    const aviso = avisoDevolucion(devolucion, correo)
    if (aviso) show(aviso, devolucionSinProblema(devolucion))
  }

  function handlePedirHoja() {
    if (!selected) return
    const persona = selected
    const reenviar = hojaPedida.has(persona.id)
    startTransition(async () => {
      const res = await pedirHojaEquipos(persona.id, { reenviar })
      if (!res.ok) { show(res.error, false); return }
      avisarHoja(res.resultado, persona.email)
      router.refresh()
    })
  }

  async function handleUnassignAsset(assetId: string) {
    startTransition(async () => {
      const res = await assignAsset(assetId, null)
      if (res.error) { show(res.error, false); return }
      show('Equipo liberado'); avisarHoja(res.descargo, selected?.email); avisarDevolucion(res.devolucion); router.refresh()
    })
  }

  async function handleQuickAssignAsset() {
    if (!selected || !quickAsset) return
    startTransition(async () => {
      const res = await assignAsset(quickAsset, selected.id)
      if (res.error) { show(res.error, false); return }
      show('Equipo asignado'); avisarHoja(res.descargo, selected.email); setQuickAsset(''); router.refresh()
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
    availableAssets, assignableLicenses, consumo,
    quickAsset, setQuickAsset,
    quickLicense, setQuickLicense,
    onUnassignAsset: handleUnassignAsset,
    onAssignAsset: handleQuickAssignAsset,
    onPedirHoja: handlePedirHoja,
    hojaPedida: selected ? hojaPedida.has(selected.id) : false,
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
          <BotonExportar
            nombreArchivo="usuarios-it"
            deshabilitado={filtered.length === 0}
            onGenerar={() => generarCsv(filtered, [
              { encabezado: 'Nombre',       valor: e => e.first_name },
              { encabezado: 'Apellido',     valor: e => e.last_name },
              { encabezado: 'Correo',       valor: e => e.email },
              { encabezado: 'Sede',         valor: e => e.sede },
              { encabezado: 'Departamento', valor: e => e.dept },
              { encabezado: 'Estado',       valor: e => (e.status === 'active' ? 'Activo' : 'Inactivo') },
              { encabezado: 'Ingreso',      valor: e => e.start_date ?? '' },
              { encabezado: 'Salida',       valor: e => e.end_date ?? '' },
              { encabezado: 'Usuario',      valor: e => e.id_usuario },
              { encabezado: 'Equipos',      valor: e => assets.filter(a => a.assigned_to_id === e.id).length },
              { encabezado: 'Licencias',    valor: e => allAssignments.filter(a => a.employee_id === e.id).length },
            ])}
          />
          <ViewToggle mode={viewMode} onChange={setViewMode} />
          {/*
            El alta ya no se hace acá: el padrón se escribe en RRHH, que es donde está la fecha de
            ingreso, la empresa, el puesto y la jefatura. Este portal consume ese padrón. El enlace
            queda porque quitar el botón sin decir dónde quedó el alta sería peor que dejarlo.
          */}
          {canCreate && (
            <Link
              href="/portales/rrhh/colaboradores"
              className="border border-brand-20 text-brand-100 hover:bg-brand-10 text-sm font-semibold px-4 py-2 rounded-sm transition-colors flex items-center gap-1.5"
              title="El alta de colaboradores se hace en Recursos Humanos"
            >
              <UserPlus className="w-4 h-4" strokeWidth={2.5} aria-hidden />
              Dar de alta en RRHH
            </Link>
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
            <EstadoVacio className="col-span-full" icono={Search} titulo="Sin resultados" />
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

      {/* ─── Modal Editar ─── */}
      {modalMode === 'edit' && (
        <Modal
          ancho="w-[520px]"
          onClose={closeModal}
          titulo="Editar Usuario"
          pie={
            <>
              <button onClick={closeModal} className="border border-brand-10 text-ink-60 hover:text-ink-100 hover:border-brand-30 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
              <Button onClick={handleSave} disabled={isPending}>
                {isPending ? 'Guardando...' : 'Guardar'}
              </Button>
            </>
          }
        >
            <div className="px-6 py-4 space-y-4">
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
                    'Produccion ' y 'Prod'. Ahora escribe `departamento_id` y el trigger
                    `b_rrhh_sincronizar_dept` desnormaliza el nombre del catálogo a `dept`.
                    Los departamentos se administran en /portales/rrhh.

                    Elegir «Sin departamento» desliga la fila del catálogo pero NO vacía `dept`:
                    el trigger sólo escribe cuando `departamento_id` no es nulo, a propósito —un
                    `set dept = null` vaciaría de golpe el de los 31 empleados que nunca se
                    ligaron y colapsaría la pestaña "Por Departamento" del reporte de costos.
                    Así que `dept` queda con el último departamento que la persona tuvo de
                    verdad, que es la única lectura honesta de una columna desnormalizada.
                    Verificado contra Postgres 15 con la migración real: ligar, desligar, y una
                    fila nunca ligada que no se toca.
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
        </Modal>
      )}

      {/* ─── Modal Ver Perfil (modo listado / cuadrícula) ─── */}
      {modalMode === 'view' && selected && (
        <Modal
          ancho="w-[660px]"
          onClose={closeModal}
          titulo={
            <span className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-md bg-gradient-brand-v flex items-center justify-center text-ink-0 font-bold text-base flex-shrink-0">
                {selected.first_name[0]}{selected.last_name[0]}
              </span>
              <span className="min-w-0">
                <span className="block leading-tight truncate">{empName(selected)}</span>
                <span className="block text-xs text-ink-60 font-normal truncate">{selected.email}</span>
              </span>
            </span>
          }
          pie={
            <>
              <button onClick={closeModal} className="border border-brand-10 text-ink-60 hover:text-ink-100 text-sm px-4 py-2 rounded-sm bg-ink-0">Cerrar</button>
              {canEdit && (
                <Button onClick={() => { const e = selected; closeModal(); openEdit(e) }}>
                  <Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /> Editar datos
                </Button>
              )}
            </>
          }
        >
          <EmployeeDetailPanel {...panelProps} />
        </Modal>
      )}

      {dialogo}
      <Toasts toasts={toasts} />
    </div>
  )
}
