'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createAsset, updateAsset, deleteAsset, assignAsset, asignarConVinculados, vincularEquipos, desvincularEquipo } from '@/lib/it-manager/actions'
import { empName } from '@/lib/it-manager/types'
import { etiquetaCondicion, type Condicion } from '@/lib/firma/hoja-equipos'
import { pedirHojaEquipos } from '@/lib/firma/hoja-equipos-actions'
import { avisoHoja, hojaSinProblema } from '@/lib/firma/hoja-equipos-avisos'
import { avisoDevolucion, devolucionSinProblema } from '@/lib/firma/devolucion-avisos'
import type { RespuestaHoja } from '@/lib/firma/hoja-equipos-server'
import type { Asset, Employee, AssetType, AssetStatus } from '@/lib/it-manager/types'
import { AsyncActivityFeed } from './activity-feed'
import { useViewMode, ViewToggle } from './view-toggle'
import { usePerms } from './permission-context'
import { Laptop, Monitor, Smartphone, Cable, Package, User, Search, ClipboardList, Eye, Link2, Unlink, Pencil, Trash2, AlertTriangle } from 'lucide-react'
import { moneda } from '@/lib/formato'
import { generarCsv } from '@/lib/csv'
import { candidatosAHijo, candidatosAPadre, hijosDe, etiquetaEquipo, consecuenciasAlAsignar, consecuenciasAlLiberar } from '@/lib/it-manager/vinculos'
import { BotonCrear, BotonExportar, Field, INP, InfoRow, Modal, Toasts, useConfirm, usePestanas, useToast } from './ui'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { Button } from '@/components/ui/button'

const TYPE_ICON: Record<string, string> = {
  laptop: '💻', desktop: '🖥️', monitor: '🖥️', phone: '📱', accessory: '🔌', other: '📦',
}

// Iconos lucide para renderizado standalone (los <option> no pueden contener SVG)
const TYPE_LUCIDE: Record<string, typeof Laptop> = {
  laptop: Laptop, desktop: Monitor, monitor: Monitor, phone: Smartphone, accessory: Cable, other: Package,
}
function TypeIcon({ type, className }: { type: string; className?: string }) {
  const Icon = TYPE_LUCIDE[type] ?? Package
  return <Icon className={className} strokeWidth={2} aria-hidden />
}

const STATUS_BADGE: Record<string, string> = {
  available: 'bg-success-10 text-success-150',
  assigned: 'bg-info-10 text-info-150',
  maintenance: 'bg-warning-10 text-warning-150',
  retired: 'bg-ink-10 text-ink-40',
}

const STATUS_LABEL: Record<string, string> = {
  available: 'Disponible', assigned: 'Asignado',
  maintenance: 'Mantenimiento', retired: 'Dado de baja',
}

const CONDICIONES_OPCIONES: Condicion[] = ['nueva', 'buena', 'usada', 'reacondicionada']

const BLANK_ASSET = {
  type: 'laptop' as AssetType,
  brand: '', model: '', serie: '', it_tag: '', anydesk: '',
  status: 'available' as AssetStatus,
  assigned_to_id: null as string | null,
  assigned_date: null as string | null,
  parent_id: null as string | null,
  condicion: null as Condicion | null,
  purchase_price: 0 as number,
  purchase_date: null as string | null,
  notes: '',
}

interface Props {
  assets: Asset[]
  employees: Employee[]
  /** Para resolver el nombre de la empresa de cada equipo en el consolidado (§7). */
  empresas: Empresa[]
  /** `esConsolidado(ambito)`, resuelto en el servidor. Apaga el alta y enciende la columna Empresa. */
  consolidado: boolean
}
type ModalMode = 'create' | 'edit' | 'assign' | null
type ViewTab = 'detalle' | 'historial'

// ─── Panel de detalle compartido ─────────────────────────────
interface DetalleProps {
  asset: Asset
  viewTab: ViewTab
  setViewTab: (t: ViewTab) => void
  /** Pide (o reenvía) la hoja de los equipos de la persona. Sin esto, o sin persona, no hay botón. */
  onPedirHoja?: () => void
  /** A esa persona ya se le pidió la hoja en esta sesión: el botón pasa a «Reenviar hoja». */
  hojaPedida?: boolean
  pendiente?: boolean
}

function AssetDetailPanel({ asset, viewTab, setViewTab, onPedirHoja, hojaPedida, pendiente }: DetalleProps) {
  const aria = usePestanas(['detalle', 'historial'] as const, viewTab, setViewTab)
  return (
    <>
      <div className="flex border-b border-brand-10 flex-shrink-0" {...aria.tablist}>
        {(['detalle','historial'] as ViewTab[]).map(tab => (
          <button key={tab} {...aria.tab(tab)}
            className={`flex-1 py-2.5 text-xs font-medium transition-colors border-b-2 ${
              viewTab === tab ? 'border-brand text-brand' : 'border-transparent text-ink-60 hover:text-brand-100'
            }`}
          >
            {tab === 'detalle'
              ? <span className="inline-flex items-center gap-1.5"><Search className="w-4 h-4" strokeWidth={2} aria-hidden /> Detalle</span>
              : <span className="inline-flex items-center gap-1.5"><ClipboardList className="w-4 h-4" strokeWidth={2} aria-hidden /> Historial</span>}
          </button>
        ))}
      </div>
      <div className="px-5 py-4 overflow-y-auto flex-1" {...aria.panel}>
        {viewTab === 'detalle' && (
          <div className="grid grid-cols-2 gap-2.5">
            <InfoRow label="Estado">
              <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[asset.status] ?? 'bg-ink-10 text-ink-40'}`}>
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
            <InfoRow label="Condición">{etiquetaCondicion(asset.condicion)}</InfoRow>
            <InfoRow label="Precio de Compra">
              {asset.purchase_price > 0 ? moneda(asset.purchase_price) : '—'}
            </InfoRow>
            <InfoRow label="Fecha de Compra">{asset.purchase_date || '—'}</InfoRow>
            <InfoRow label="Fecha de Asignación">{asset.assigned_date || '—'}</InfoRow>
            {onPedirHoja && asset.assigned_to_id && (
              <div className="col-span-2 flex items-center justify-between gap-3 p-3 bg-page border border-brand-10 rounded-sm">
                <p className="text-xs text-ink-60">Hoja de responsabilidad de los equipos de esta persona.</p>
                <Button onClick={onPedirHoja} disabled={pendiente} className="flex-shrink-0">
                  {hojaPedida ? 'Reenviar hoja' : 'Pedir hoja de responsabilidad'}
                </Button>
              </div>
            )}
            {asset.notes && (
              <div className="col-span-2 p-3 bg-warning-10 border border-warning-150/20 rounded-sm">
                <p className="text-xs text-warning-150"><span className="font-semibold">Notas: </span>{asset.notes}</p>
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
export function AssetsView({ assets, employees, empresas, consolidado }: Props) {
  const router = useRouter()
  const { canCreate, canEdit, canDelete } = usePerms()
  const nombresEmpresa = nombresDeEmpresa(empresas)
  const empresaNombre = (a: Asset) => nombresEmpresa.get(a.empresa_id) ?? 'Empresa desconocida'
  const [isPending, startTransition] = useTransition()
  const { toasts, show } = useToast()
  const { pedir, dialogo } = useConfirm()
  const [viewMode, setViewMode] = useViewMode('assets')
  // Personas a las que ya se les pidió la hoja en esta sesión: el botón pasa a «Reenviar hoja».
  const [hojaPedida, setHojaPedida] = useState<Set<string>>(() => new Set())

  const [q, setQ] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [modalMode, setModalMode] = useState<ModalMode>(null)
  const [selected, setSelected] = useState<Asset | null>(null)
  const [form, setForm] = useState<typeof BLANK_ASSET>(BLANK_ASSET)
  const [assignTarget, setAssignTarget] = useState<string>('')
  const [vincularPara, setVincularPara] = useState<Asset | null>(null)
  const [hijosElegidos, setHijosElegidos] = useState<string[]>([])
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
      assigned_date: a.assigned_date, parent_id: a.parent_id, condicion: a.condicion ?? null,
      purchase_price: a.purchase_price,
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
    // Solo la marca es obligatoria, igual que en el esquema del servidor
    // (`model` tiene default ''). Exigir el modelo dejaba fuera justo lo que se
    // vincula: un monitor del que solo se sabe la marca, un cable genérico.
    if (!form.brand.trim()) { show('La marca es requerida', false); return }
    startTransition(async () => {
      if (modalMode === 'create') {
        const res = await createAsset(form)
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

  /** Los avisos de la hoja que pidió una asignación: nunca cambian el éxito de la asignación. */
  function avisarHoja(descargo: RespuestaHoja | undefined, personaId: string | null, correo?: string) {
    if (!descargo) return
    const aviso = avisoHoja(descargo, correo)
    if (aviso) show(aviso, hojaSinProblema(descargo))
    if (personaId && (descargo.estado === 'solicitado' || descargo.estado === 'no_enviado' || descargo.estado === 'ya_existia')) {
      setHojaPedida(h => new Set(h).add(personaId))
    }
  }

  /** El aviso de la constancia de devolución al liberar: aparte de la hoja, no toca `hojaPedida`. */
  function avisarDevolucion(devolucion: RespuestaHoja | undefined, correo?: string) {
    if (!devolucion) return
    const aviso = avisoDevolucion(devolucion, correo)
    if (aviso) show(aviso, devolucionSinProblema(devolucion))
  }

  function handlePedirHoja() {
    const personaId = selected?.assigned_to_id
    if (!personaId) return
    const correo = employees.find(e => e.id === personaId)?.email
    const reenviar = hojaPedida.has(personaId)
    startTransition(async () => {
      const res = await pedirHojaEquipos(personaId, { reenviar })
      if (!res.ok) { show(res.error, false); return }
      avisarHoja(res.resultado, personaId, correo)
      router.refresh()
    })
  }

  const detalle = (a: Asset) => ({
    asset: a, viewTab, setViewTab,
    onPedirHoja: canEdit ? handlePedirHoja : undefined,
    hojaPedida: a.assigned_to_id ? hojaPedida.has(a.assigned_to_id) : false,
    pendiente: isPending,
  })

  function handleAssign() {
    if (!selected) return
    const destino = assignTarget || null
    const frases = destino
      ? consecuenciasAlAsignar(assets, selected.id)
      : consecuenciasAlLiberar(assets, selected.id)

    // Sin hijos que arrastrar no hay nada que confirmar: se asigna directo.
    if (frases.length === 0) {
      startTransition(async () => {
        const res = await assignAsset(selected.id, destino)
        if (res.error) { show(res.error, false); return }
        show(destino ? 'Equipo asignado' : 'Equipo liberado')
        avisarHoja(res.descargo, destino, employees.find(e => e.id === destino)?.email)
        avisarDevolucion(res.devolucion)
        closeModal(); router.refresh()
      })
      return
    }

    pedir({
      titulo: destino ? 'Asignar el conjunto' : 'Liberar el conjunto',
      mensaje: `${etiquetaEquipo(selected)} tiene ${frases.length} equipo(s) vinculado(s).`,
      consecuencias: frases,
      confirmar: destino ? 'Asignar todo' : 'Liberar todo',
      onConfirm: () => startTransition(async () => {
        const res = await asignarConVinculados(selected.id, destino)
        if (res.error) { show(res.error, false); return }
        show(destino ? 'Conjunto asignado' : 'Conjunto liberado')
        avisarHoja(res.descargo, destino, employees.find(e => e.id === destino)?.email)
        avisarDevolucion(res.devolucion)
        closeModal(); router.refresh()
      }),
    })
  }

  function handleDelete(a: Asset) {
    pedir({
      titulo: 'Eliminar equipo',
      mensaje: `${a.brand} ${a.model}${a.serie ? ` · ${a.serie}` : ''} se eliminará del inventario.`,
      consecuencias: [
        'Se pierde su historial de asignaciones',
        'Los tickets vinculados quedan sin equipo asociado',
      ],
      onConfirm: () => startTransition(async () => {
        const res = await deleteAsset(a.id)
        if (res.error) { show(res.error, false); return }
        show('Equipo eliminado')
        if (selected?.id === a.id) setSelected(null)
        router.refresh()
      }),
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
              className={`rounded-md border p-3 text-left transition-all ${statusFilter === s ? 'border-brand-30 ring-2 ring-brand-10 bg-brand-10' : 'bg-ink-0 border-brand-10 hover:border-brand-30'}`}>
              <p className="text-2xl font-bold text-brand-100">{count}</p>
              <p className="text-xs text-ink-60 mt-0.5">{STATUS_LABEL[s]}</p>
            </button>
          )
        })}
      </div>

      {/* Toolbar */}
      <div className="flex gap-3 mb-4 items-center flex-wrap">
        <input className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-56"
          placeholder="Buscar marca, serie, AnyDesk..."
          value={q} onChange={e => setQ(e.target.value)} />
        <select className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand bg-ink-0"
          value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
          <option value="">Todos los tipos</option>
          {Object.keys(TYPE_ICON).map(t => (
            <option key={t} value={t}>{TYPE_ICON[t]} {t.charAt(0).toUpperCase() + t.slice(1)}</option>
          ))}
        </select>
        <select className="border border-brand-10 rounded-sm px-3 py-2 text-sm outline-none focus:border-brand bg-ink-0"
          value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
          <option value="">Todos los estados</option>
          {Object.keys(STATUS_LABEL).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <span className="text-sm text-ink-60 font-medium">{filtered.length} equipos</span>
        <div className="ml-auto flex gap-2">
          <BotonExportar
            nombreArchivo="inventario-equipos"
            deshabilitado={filtered.length === 0}
            onGenerar={() => generarCsv(filtered, [
              { encabezado: 'Tipo',        valor: a => a.type },
              { encabezado: 'Empresa',     valor: a => empresaNombre(a) },
              { encabezado: 'Marca',       valor: a => a.brand },
              { encabezado: 'Modelo',      valor: a => a.model },
              { encabezado: 'Serie',       valor: a => a.serie },
              { encabezado: 'Etiqueta IT', valor: a => a.it_tag },
              { encabezado: 'AnyDesk',     valor: a => a.anydesk },
              { encabezado: 'Estado',      valor: a => STATUS_LABEL[a.status] ?? a.status },
              { encabezado: 'Asignado a',  valor: a => (a.employee ? empName(a.employee) : '') },
              { encabezado: 'Correo',      valor: a => a.employee?.email ?? '' },
              { encabezado: 'Compra',      valor: a => a.purchase_date ?? '' },
              { encabezado: 'Precio',      valor: a => a.purchase_price },
            ])}
          />
          <ViewToggle mode={viewMode} onChange={setViewMode} />
          {canCreate && (
            <BotonCrear etiqueta="+ Nuevo Equipo" consolidado={consolidado} onClick={openCreate} />
          )}
        </div>
      </div>

      {/* ─── Vista Listado ─── */}
      {viewMode === 'list' && (
        <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 overflow-hidden">
          <table className="w-full border-collapse">
            <thead>
              <tr className="bg-page border-b border-brand-10">
                {['Tipo','Marca / Modelo',...(consolidado ? ['Empresa'] : []),'Serie','AnyDesk','Tag','Estado','Asignado a','Precio',''].map((h, i) => (
                  <th key={i} className="px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-ink-60">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr><td colSpan={consolidado ? 10 : 9} className="text-center py-12 text-ink-60">Sin resultados</td></tr>
              ) : filtered.map(a => (
                <tr key={a.id} className="border-t border-brand-10 hover:bg-brand-10/30">
                  <td className="px-4 py-3 text-center"><TypeIcon type={a.type} className="w-5 h-5 inline-block text-ink-60" /></td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-brand-100 text-sm">{a.brand}</p>
                    <p className="text-xs text-ink-60">
                      {a.model}
                      {a.parent && (
                        <span className="ml-1.5 inline-flex items-center gap-1 text-[10px] text-ink-60" title={`Cuelga de ${etiquetaEquipo(a.parent)}`}>
                          <Link2 className="w-3 h-3 flex-shrink-0" strokeWidth={2} aria-hidden />
                          vinculado
                        </span>
                      )}
                      {(a.children?.length ?? 0) > 0 && (
                        <span className="ml-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-brand" title={`Tiene ${a.children!.length} equipo(s) vinculado(s)`}>
                          <Link2 className="w-3 h-3 flex-shrink-0" strokeWidth={2} aria-hidden />
                          +{a.children!.length}
                        </span>
                      )}
                    </p>
                  </td>
                  {consolidado && (
                    <td className="px-4 py-3">
                      <span className="inline-flex px-2 py-0.5 rounded text-xs font-semibold bg-brand-10 text-brand">{empresaNombre(a)}</span>
                    </td>
                  )}
                  <td className="px-4 py-3">
                    {a.serie ? <span className="font-mono text-xs bg-ink-10 border border-brand-10 rounded px-1.5 py-0.5 text-brand">{a.serie}</span>
                      : <span className="text-ink-60 text-xs">—</span>}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-60 font-mono">{a.anydesk || '—'}</td>
                  <td className="px-4 py-3 text-xs text-ink-60">{a.it_tag || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[a.status] ?? 'bg-ink-10 text-ink-40'}`}>
                      {STATUS_LABEL[a.status] ?? a.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-60">
                    {a.employee ? <div><p className="font-medium text-brand-100">{empName(a.employee)}</p><p>{a.employee.email}</p></div> : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-ink-60 font-medium">
                    {a.purchase_price > 0 ? moneda(a.purchase_price) : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <button onClick={() => openView(a)} title="Ver detalle" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-ink-100 hover:bg-ink-10"><Eye className="w-4 h-4" strokeWidth={2} aria-hidden /></button>
                      {canEdit && <button onClick={() => openAssign(a)} title="Asignar" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-brand hover:bg-brand-10"><User className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                      {canEdit && !a.parent_id && <button onClick={() => { setVincularPara(a); setHijosElegidos([]) }} title="Vincular equipos" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-brand hover:bg-brand-10"><Link2 className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                      {canEdit && <button onClick={() => openEdit(a)} title="Editar" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-ink-100 hover:bg-ink-10"><Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
                      {canDelete && <button onClick={() => handleDelete(a)} title="Eliminar" className="p-1.5 rounded-sm bg-page border border-brand-10 text-ink-40 hover:text-error-100 hover:bg-error-10"><Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden /></button>}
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
            <EstadoVacio className="col-span-full" icono={Search} titulo="Sin resultados" />
          )}
          {filtered.map(a => (
            <div key={a.id} className="bg-ink-0 rounded-md border border-brand-10 p-4 hover:border-brand-30 hover:shadow-4 transition-all flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-md bg-ink-10 flex items-center justify-center flex-shrink-0">
                  <TypeIcon type={a.type} className="w-5 h-5 text-ink-60" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-brand-100 text-sm truncate">{a.brand} {a.model}</p>
                  {a.serie && <p className="text-xs font-mono text-ink-60 truncate">{a.serie}</p>}
                </div>
                <span className={`inline-flex items-center rounded-sm px-2 py-0.5 text-[10px] font-semibold flex-shrink-0 ${STATUS_BADGE[a.status] ?? 'bg-ink-10 text-ink-40'}`}>
                  {STATUS_LABEL[a.status]}
                </span>
              </div>
              {consolidado && (
                <span className="self-start px-2 py-0.5 rounded text-[10px] font-semibold bg-brand-10 text-brand">{empresaNombre(a)}</span>
              )}
              {a.employee && (
                <div className="flex items-center gap-2 text-xs text-ink-60 bg-brand-10 rounded-sm px-3 py-2">
                  <User className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
                  <span className="truncate font-medium text-brand">{empName(a.employee)}</span>
                </div>
              )}
              <div className="flex gap-3 text-xs text-ink-60">
                {a.anydesk && <span>AnyDesk: {a.anydesk}</span>}
                {a.it_tag && <span>Tag: {a.it_tag}</span>}
                {a.purchase_price > 0 && <span className="ml-auto font-medium text-brand-100">{moneda(a.purchase_price)}</span>}
              </div>
              <div className="flex gap-1.5 pt-1 border-t border-brand-10">
                <button onClick={() => openView(a)} className="flex-1 inline-flex items-center justify-center gap-1 text-xs py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors text-center">
                  <Eye className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Ver
                </button>
                {canEdit && <button onClick={() => openAssign(a)} className="flex-1 inline-flex items-center justify-center gap-1 text-xs py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors text-center"><Link2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Asignar</button>}
                {canEdit && <button onClick={() => openEdit(a)} className="px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-brand-30 hover:text-ink-100 hover:bg-page transition-colors text-xs"><Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /></button>}
                {canDelete && <button onClick={() => handleDelete(a)} className="px-2.5 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-error-100/20 hover:text-error-100 hover:bg-error-10 transition-colors text-xs"><Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /></button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ─── Vista Lateral ─── */}
      {viewMode === 'lateral' && (
        <div className="flex rounded-md border border-brand-10 shadow-2 overflow-hidden bg-ink-0" style={{ maxHeight: 'calc(100vh - 280px)', minHeight: '500px' }}>
          {/* Panel izquierdo */}
          <div className="w-72 flex-shrink-0 border-r border-brand-10 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="text-center py-12 text-sm text-ink-60">Sin resultados</div>
            ) : filtered.map(a => (
              <button key={a.id} onClick={() => { setSelected(a); setViewTab('detalle') }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 border-b border-brand-10 transition-colors text-left ${
                  selected?.id === a.id
                    ? 'bg-brand-10 border-l-[3px] border-l-brand pl-[9px]'
                    : 'hover:bg-page border-l-[3px] border-l-transparent'
                }`}
              >
                <div className="w-8 h-8 rounded-sm bg-ink-10 flex items-center justify-center flex-shrink-0">
                  <TypeIcon type={a.type} className="w-4 h-4 text-ink-60" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-brand-100 truncate">{a.brand} {a.model}</p>
                  <p className="text-xs text-ink-60 truncate">
                    {a.serie || STATUS_LABEL[a.status]}
                    {consolidado && <> · {empresaNombre(a)}</>}
                  </p>
                </div>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${a.status === 'available' ? 'bg-success-150' : a.status === 'assigned' ? 'bg-info-150' : a.status === 'maintenance' ? 'bg-warning-150' : 'bg-ink-40'}`} />
              </button>
            ))}
          </div>

          {/* Panel derecho */}
          <div className="flex-1 overflow-y-auto flex flex-col">
            {!selected ? (
              <div className="flex flex-col items-center justify-center h-full text-ink-60 gap-3 select-none">
                <Laptop className="w-16 h-16 text-ink-40 opacity-20" strokeWidth={1.75} aria-hidden />
                <p className="text-sm">Selecciona un equipo para ver su detalle</p>
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-brand-10 flex items-center gap-3 flex-shrink-0">
                  <div className="w-10 h-10 rounded-md bg-ink-10 flex items-center justify-center flex-shrink-0">
                    <TypeIcon type={selected.type} className="w-5 h-5 text-ink-60" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-brand-100 leading-tight truncate">{selected.brand} {selected.model}</p>
                    <p className="text-xs text-ink-60">{selected.serie || 'Sin serie'}</p>
                  </div>
                  <div className="flex gap-1 flex-shrink-0">
                    {canEdit && <button onClick={() => openAssign(selected)} className="text-xs px-3 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors"><Link2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /></button>}
                    {canEdit && <button onClick={() => openEdit(selected)} className="text-xs px-3 py-1.5 rounded-sm border border-brand-10 text-ink-60 hover:border-brand-30 hover:text-brand hover:bg-brand-10 transition-colors"><Pencil className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /></button>}
                    {canDelete && <button onClick={() => handleDelete(selected)} className="text-xs px-2 py-1.5 rounded-sm border border-brand-10 text-ink-40 hover:border-error-100/20 hover:text-error-100 hover:bg-error-10 transition-colors"><Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /></button>}
                  </div>
                </div>
                <AssetDetailPanel {...detalle(selected)} />
              </>
            )}
          </div>
        </div>
      )}

      {/* ─── Modal Ver Detalle (modo listado / cuadrícula) ─── */}
      {selected && viewMode !== 'lateral' && modalMode === null && (
        <Modal
          ancho="w-[600px]"
          onClose={() => setSelected(null)}
          titulo={
            <span className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-md bg-ink-10 flex items-center justify-center flex-shrink-0"><TypeIcon type={selected.type} className="w-5 h-5 text-ink-60" /></span>
              <span className="min-w-0">
                <span className="block truncate">{selected.brand} {selected.model}</span>
                <span className="block text-xs text-ink-60 font-normal">{selected.serie || 'Sin serie'}</span>
              </span>
            </span>
          }
          pie={
            <>
              <button onClick={() => setSelected(null)} className="border border-brand-10 text-ink-60 text-sm px-4 py-2 rounded-sm bg-ink-0">Cerrar</button>
              {canEdit && (
                <Button onClick={() => { const a = selected; setSelected(null); openEdit(a) }}>
                  <Pencil className="w-4 h-4" strokeWidth={2} aria-hidden /> Editar
                </Button>
              )}
            </>
          }
        >
          <AssetDetailPanel {...detalle(selected)} />
        </Modal>
      )}

      {/* ─── Modal Crear / Editar ─── */}
      {(modalMode === 'create' || modalMode === 'edit') && (
        <Modal
          ancho="w-[560px]"
          onClose={closeModal}
          titulo={modalMode === 'create' ? 'Nuevo Equipo' : 'Editar Equipo'}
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
                <Field label="Condición">
                  <select className={INP} value={form.condicion ?? ''} onChange={e => setField('condicion', (e.target.value || null) as Condicion | null)}>
                    <option value="">Sin especificar</option>
                    {CONDICIONES_OPCIONES.map(c => <option key={c} value={c}>{etiquetaCondicion(c)}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="Precio de Compra">
                <input className={INP} type="number" min="0" step="0.01" value={form.purchase_price || ''} onChange={e => setField('purchase_price', parseFloat(e.target.value) || 0)} />
              </Field>
              <Field label="Fecha de Compra">
                <input className={INP} type="date" value={form.purchase_date ?? ''} onChange={e => setField('purchase_date', e.target.value || null)} />
              </Field>
              <Field label="Pertenece a (equipo principal)">
                <select className={INP} value={form.parent_id ?? ''} onChange={e => setField('parent_id', e.target.value || null)}>
                  <option value="">— Equipo independiente —</option>
                  {candidatosAPadre(assets, selected?.id ?? '').map(c => (
                    <option key={c.id} value={c.id}>{etiquetaEquipo(c)}</option>
                  ))}
                </select>
              </Field>
              <Field label="Notas">
                <textarea className={`${INP} min-h-[60px] resize-y`} value={form.notes} onChange={e => setField('notes', e.target.value)} />
              </Field>
            </div>
        </Modal>
      )}

      {/* ─── Modal Asignar ─── */}
      {modalMode === 'assign' && selected && (
        <Modal
          ancho="w-[420px]"
          onClose={closeModal}
          titulo="Asignar Equipo"
          pie={
            <>
              <button onClick={closeModal} className="border border-brand-10 text-ink-60 hover:text-ink-100 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
              <Button onClick={handleAssign} disabled={isPending}>
                {isPending ? 'Guardando...' : assignTarget ? 'Asignar' : 'Liberar'}
              </Button>
            </>
          }
        >
            <div className="px-6 py-5 space-y-4">
              <div className="flex items-center gap-3 p-3 bg-page rounded-md border border-brand-10">
                <TypeIcon type={selected.type} className="w-5 h-5 text-ink-60" />
                <div>
                  <p className="font-semibold text-brand-100 text-sm">{selected.brand} {selected.model}</p>
                  {selected.serie && <p className="text-xs font-mono text-ink-60">{selected.serie}</p>}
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
                <p className="text-xs text-warning-150 bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2 inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden /> Esto liberará el equipo y lo marcará como disponible.
                </p>
              )}
            </div>
        </Modal>
      )}

      {/* ─── Modal Vincular equipos ─── */}
      {vincularPara && (
        <Modal
          ancho="w-[560px]"
          titulo={`Vincular equipos a ${etiquetaEquipo(vincularPara)}`}
          onClose={() => setVincularPara(null)}
          pie={
            <>
              <button onClick={() => setVincularPara(null)} className="border border-brand-10 text-ink-60 text-sm px-4 py-2 rounded-sm bg-ink-0">Cancelar</button>
              <Button
                onClick={() => startTransition(async () => {
                  const res = await vincularEquipos({ padre_id: vincularPara.id, hijos: hijosElegidos })
                  if (res.error) { show(res.error, false); return }
                  show(`${hijosElegidos.length} equipo(s) vinculado(s)`)
                  setVincularPara(null); router.refresh()
                })}
                disabled={hijosElegidos.length === 0 || isPending}
              >
                Vincular{hijosElegidos.length > 0 ? ` (${hijosElegidos.length})` : ''}
              </Button>
            </>
          }
        >
          <div className="px-6 py-5 space-y-4">
            {hijosDe(assets, vincularPara.id).length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2">Ya vinculados</p>
                <div className="space-y-1.5">
                  {hijosDe(assets, vincularPara.id).map(h => (
                    <div key={h.id} className="flex items-center justify-between gap-2 bg-page border border-brand-10 rounded-sm px-3 py-2">
                      <span className="text-sm text-brand-100 inline-flex items-center gap-2">
                        <TypeIcon type={h.type} className="w-4 h-4 text-ink-60" />
                        {etiquetaEquipo(h)}
                      </span>
                      <button
                        onClick={() => startTransition(async () => {
                          const res = await desvincularEquipo(h.id)
                          if (res.error) { show(res.error, false); return }
                          show('Equipo desvinculado')
                          router.refresh()
                        })}
                        disabled={isPending}
                        className="text-xs text-ink-60 hover:text-error-150 inline-flex items-center gap-1 disabled:opacity-40"
                      >
                        <Unlink className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden />
                        Desvincular
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-60 mb-2">Equipos disponibles para vincular</p>
              {candidatosAHijo(assets, vincularPara.id).length === 0 ? (
                <p className="text-sm text-ink-60">
                  No hay equipos que se puedan vincular. Solo se permite un nivel, así que no
                  aparecen los que ya cuelgan de otro ni los que ya tienen equipos vinculados.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {candidatosAHijo(assets, vincularPara.id).map(c => (
                    <label key={c.id} className="flex items-center gap-2.5 bg-ink-0 border border-brand-10 rounded-sm px-3 py-2 cursor-pointer hover:border-brand-30">
                      <input
                        type="checkbox"
                        checked={hijosElegidos.includes(c.id)}
                        onChange={() => setHijosElegidos(prev =>
                          prev.includes(c.id) ? prev.filter(x => x !== c.id) : [...prev, c.id])}
                      />
                      <TypeIcon type={c.type} className="w-4 h-4 text-ink-60" />
                      <span className="text-sm text-brand-100">{etiquetaEquipo(c)}</span>
                      {c.employee && <span className="ml-auto text-xs text-ink-60">{empName(c.employee)}</span>}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {dialogo}
      <Toasts toasts={toasts} />
    </div>
  )
}
