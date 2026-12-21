'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Laptop } from 'lucide-react'
import { completarTareaIt, asignarEquipoIt, asignarLicenciasIt } from '@/lib/it-manager/onboarding-tarjeta-actions'
import { hijosDe, etiquetaEquipo } from '@/lib/it-manager/vinculos'
import { licAnnualCost } from '@/lib/it-manager/types'
import type { Asset, License } from '@/lib/it-manager/types'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { moneda } from '@/lib/formato'
import { puestosDeLicencia, FUENTE_DE_PUESTOS_EN_LINEA, type ConsumoPorEmpresa } from '@/lib/google/consumo'
import type { ProcesoParaIt, TareaItTarjeta } from '@/lib/rrhh/procesos-server'
import { FechaChip } from '@/components/rrhh/fecha-chip'
import { EstadoVacio } from '@/components/ui/estado-vacio'

interface Props {
  /** Los procesos de ingreso abiertos que el servidor devolvió: solo sobre esos se ofrecen acciones. */
  procesos: ProcesoParaIt[]
  hoy: string
  availableAssets: Asset[]
  licenses: License[]
  empresas: Empresa[]
  /** Puestos por SKU según Google. Dato accesorio: vacío si Google no contestó. */
  consumo?: ConsumoPorEmpresa
}

const SIN_CONSUMO: ConsumoPorEmpresa = {}

type Panel = { tipo: 'equipo' } | { tipo: 'licencias' } | { tipo: 'valor'; tarea: TareaItTarjeta }

const BTN = 'min-h-11 md:min-h-0 px-4 rounded-sm text-sm font-medium border border-brand-30 text-brand hover:bg-brand-10'
const BTN_PRIMARIO =
  'min-h-11 md:min-h-0 px-4 rounded-sm text-sm font-medium bg-brand text-ink-0 hover:bg-brand-hover disabled:opacity-50 disabled:cursor-not-allowed'

/** «Asignar» para equipo y licencias (se eligen del inventario); «Completar» para las de ticket. */
function accionDe(t: TareaItTarjeta): { etiqueta: 'Asignar' | 'Completar'; panel: Panel } | null {
  if (t.estado === 'completada') return null
  if (t.clave === 'equipo_asignado') return { etiqueta: 'Asignar', panel: { tipo: 'equipo' } }
  if (t.clave === 'licencias_asignadas') return { etiqueta: 'Asignar', panel: { tipo: 'licencias' } }
  if (t.clase === 'ticket') return { etiqueta: 'Completar', panel: { tipo: 'valor', tarea: t } }
  return null
}

function preguntaDe(t: TareaItTarjeta): string {
  if (t.clave === 'correo_creado') return 'Correo creado'
  if (t.clave === 'accesos_sistemas') return 'Sistemas con acceso'
  return 'Qué quedó hecho'
}

export function OnboardingTarjetas({
  procesos, hoy, availableAssets, licenses, empresas, consumo = SIN_CONSUMO,
}: Props) {
  return (
    <div className="max-w-2xl mx-auto space-y-3">
      <p className="text-sm text-ink-60">Aquí solo ves lo que le toca a IT.</p>
      {procesos.length === 0 ? (
        <EstadoVacio icono={Laptop} titulo="No hay altas en curso" />
      ) : (
        procesos.map(p => (
          <Tarjeta
            key={p.id} proceso={p} hoy={hoy} availableAssets={availableAssets}
            licenses={licenses} empresas={empresas} consumo={consumo}
          />
        ))
      )}
    </div>
  )
}

function Tarjeta({
  proceso: p, hoy, availableAssets, licenses, empresas, consumo,
}: Omit<Props, 'procesos' | 'consumo'> & { proceso: ProcesoParaIt; consumo: ConsumoPorEmpresa }) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const hechas = p.totalIt - p.pendientesIt
  const avance = p.totalIt === 0 ? 100 : Math.round((hechas / p.totalIt) * 100)

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md shadow-2 p-4" aria-label={p.colaborador}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-medium text-brand-100 truncate">{p.colaborador}</h2>
          {p.sede && <p className="text-xs text-ink-60 mt-0.5">{p.sede}</p>}
        </div>
        <FechaChip fechaObjetivo={p.fecha_objetivo} diasRestantes={p.diasRestantes} tipo={p.tipo} hoy={hoy} />
      </div>

      <div className="mt-3 flex items-center gap-2" aria-hidden>
        <span className="flex-1 h-1.5 rounded-full bg-brand-10 overflow-hidden">
          <span
            className={`block h-full rounded-full ${avance === 100 ? 'bg-success-150' : 'bg-brand-60'}`}
            style={{ width: `${avance}%` }}
          />
        </span>
        <span className="text-xs text-ink-60 tabular-nums w-8 text-right">{avance}%</span>
      </div>
      <p className="text-xs text-ink-60 mt-1">
        {p.pendientesIt === 0 ? 'Todo listo por parte de IT' : `Falta: ${p.pendientesIt} de ${p.totalIt} tareas de IT`}
      </p>

      <ul className="mt-3 divide-y divide-brand-10">
        {p.tareasIt.map(t => {
          const accion = accionDe(t)
          const hecha = t.estado === 'completada'
          return (
            <li key={t.id} className="flex items-center gap-3 py-2 min-h-11">
              <span
                className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center ${
                  hecha ? 'bg-success-150 text-ink-0' : 'border-2 border-brand-30'
                }`}
                role="img" aria-label={hecha ? 'Hecha' : 'Pendiente'}
              >
                {hecha && <Check className="w-3 h-3" strokeWidth={3} aria-hidden />}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-brand-100">{t.titulo}</p>
                <p className="text-xs text-ink-60">
                  {t.comprobacion}
                  {t.ticket_numero !== null && ` · Ticket #${t.ticket_numero} ${hecha ? 'resuelto' : 'abierto'}`}
                  {hecha && t.valor && ` · ${t.valor}`}
                </p>
              </div>
              {accion && (
                <button
                  type="button" className={`${BTN} shrink-0`}
                  aria-label={`${accion.etiqueta} ${t.titulo}`}
                  onClick={() => setPanel(accion.panel)}
                >
                  {accion.etiqueta}
                </button>
              )}
            </li>
          )
        })}
      </ul>

      {panel?.tipo === 'equipo' && (
        <PanelEquipo procesoId={p.id} disponibles={availableAssets} onCerrar={() => setPanel(null)} />
      )}
      {panel?.tipo === 'licencias' && (
        <PanelLicencias
          procesoId={p.id} licenses={licenses} empresas={empresas} consumo={consumo}
          onCerrar={() => setPanel(null)}
        />
      )}
      {panel?.tipo === 'valor' && (
        <PanelValor tarea={panel.tarea} onCerrar={() => setPanel(null)} />
      )}
    </section>
  )
}

/** Marco común de los paneles: título, error del servidor y cierre. */
function Marco({ titulo, error, onCerrar, children }: {
  titulo: string; error: string; onCerrar: () => void; children: React.ReactNode
}) {
  return (
    <div className="mt-3 border border-brand-30 rounded-md bg-page p-3" role="group" aria-label={titulo}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-semibold text-brand-100">{titulo}</p>
        <button type="button" onClick={onCerrar} className="min-h-11 md:min-h-0 px-3 text-sm text-ink-60 hover:text-brand-100">
          Cancelar
        </button>
      </div>
      {children}
      {error && (
        <div role="alert" className="mt-3 text-xs text-error-100 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2">
          {error}
        </div>
      )}
    </div>
  )
}

/**
 * Corre una acción del servidor y refresca. Si falló a medias («ya se asignaron i de n») también
 * refresca: lo que sí se asignó ya cuenta y la tarjeta tiene que releerlo.
 */
function useAccion(onListo: () => void) {
  const router = useRouter()
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  async function correr(fn: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setCargando(true)
    setError('')
    try {
      const r = await fn()
      if (r.ok) { onListo(); router.refresh(); return }
      setError(r.error)
      if (/ya se asignaron/.test(r.error)) router.refresh()
    } finally {
      setCargando(false)
    }
  }
  return { cargando, error, correr }
}

function PanelEquipo({ procesoId, disponibles, onCerrar }: {
  procesoId: string; disponibles: Asset[]; onCerrar: () => void
}) {
  const [elegidos, setElegidos] = useState<string[]>([])
  const { cargando, error, correr } = useAccion(onCerrar)

  function alternar(id: string) {
    // Marcar un equipo principal marca lo que cuelga de él: se entregan juntos.
    const conjunto = [id, ...hijosDe(disponibles, id).map(h => h.id)]
    setElegidos(prev =>
      prev.includes(id)
        ? prev.filter(x => !conjunto.includes(x))
        : [...prev.filter(x => !conjunto.includes(x)), ...conjunto],
    )
  }

  const raices = disponibles.filter(a => !a.parent_id || !disponibles.some(x => x.id === a.parent_id))

  return (
    <Marco titulo="Equipo disponible" error={error} onCerrar={onCerrar}>
      {disponibles.length === 0 ? (
        <p className="text-sm text-ink-60">No hay equipos disponibles en este momento.</p>
      ) : (
        <ul className="space-y-1">
          {raices.map(a => {
            const hijos = hijosDe(disponibles, a.id)
            return (
              <li key={a.id}>
                <label className="flex items-center gap-3 min-h-11 md:min-h-0 px-2 rounded-sm cursor-pointer hover:bg-brand-10">
                  <input
                    type="checkbox" className="w-5 h-5 md:w-4 md:h-4 shrink-0"
                    checked={elegidos.includes(a.id)} onChange={() => alternar(a.id)}
                  />
                  <span className="text-sm text-brand-100">
                    {etiquetaEquipo(a)}
                    {hijos.length > 0 && (
                      <span className="block text-xs text-ink-60">
                        Se entrega con: {hijos.map(etiquetaEquipo).join(', ')}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      )}
      <button
        type="button" className={`${BTN_PRIMARIO} w-full mt-3`}
        disabled={elegidos.length === 0 || cargando}
        onClick={() => correr(() => asignarEquipoIt(procesoId, elegidos))}
      >
        {cargando ? 'Asignando…' : `Asignar ${elegidos.length} equipo(s)`}
      </button>
    </Marco>
  )
}

function PanelLicencias({ procesoId, licenses, empresas, consumo, onCerrar }: {
  procesoId: string; licenses: License[]; empresas: Empresa[]; consumo: ConsumoPorEmpresa; onCerrar: () => void
}) {
  const [elegidas, setElegidas] = useState<string[]>([])
  const { cargando, error, correr } = useAccion(onCerrar)
  const nombresEmpresa = nombresDeEmpresa(empresas)

  function alternar(id: string) {
    setElegidas(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  return (
    <Marco titulo="Licencias" error={error} onCerrar={onCerrar}>
      <ul className="space-y-1">
        {licenses.map(l => {
          // Misma regla que el asistente anterior: se ofrece solo si las DOS fuentes tienen lugar
          // (Google, si hay dato, y el padrón del portal, contra el que el servidor valida el cupo),
          // y se etiqueta con la que limita. Ver `puestosDeLicencia`.
          const { disponibles, llena, fuente } = puestosDeLicencia(l, consumo)
          const fuenteEnLinea = FUENTE_DE_PUESTOS_EN_LINEA[fuente]
          const sel = elegidas.includes(l.id)
          return (
            <li key={l.id}>
              <label
                className={`flex items-center gap-3 min-h-11 md:min-h-0 px-2 rounded-sm ${
                  llena && !sel ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-brand-10'
                }`}
              >
                <input
                  type="checkbox" className="w-5 h-5 md:w-4 md:h-4 shrink-0"
                  checked={sel} disabled={llena && !sel} onChange={() => alternar(l.id)}
                />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-brand-100">
                    {l.name} <span className="text-ink-60">{l.plan}</span>
                  </span>
                  <span className="block text-xs text-ink-60">
                    {l.provider} · {nombresEmpresa.get(l.empresa_id) ?? 'Empresa desconocida'} · {llena
                      ? <span className="text-error-100">Sin cupo{fuenteEnLinea ? ` ${fuenteEnLinea}` : ''}</span>
                      : `${disponibles}/${l.total_units} disponibles${fuenteEnLinea ? ` ${fuenteEnLinea}` : ''}`}
                  </span>
                </span>
                <span className="text-xs font-semibold text-brand shrink-0">{moneda(licAnnualCost(l))}/año</span>
              </label>
            </li>
          )
        })}
      </ul>
      <button
        type="button" className={`${BTN_PRIMARIO} w-full mt-3`}
        disabled={elegidas.length === 0 || cargando}
        onClick={() => correr(() => asignarLicenciasIt(procesoId, elegidas))}
      >
        {cargando ? 'Asignando…' : `Asignar ${elegidas.length} licencia(s)`}
      </button>
    </Marco>
  )
}

function PanelValor({ tarea, onCerrar }: { tarea: TareaItTarjeta; onCerrar: () => void }) {
  const [valor, setValor] = useState('')
  const { cargando, error, correr } = useAccion(onCerrar)
  const pregunta = preguntaDe(tarea)

  return (
    <Marco titulo={tarea.titulo} error={error} onCerrar={onCerrar}>
      <label className="block text-xs font-semibold uppercase tracking-wide text-ink-60 mb-1" htmlFor={`valor-${tarea.id}`}>
        {pregunta}
      </label>
      <input
        id={`valor-${tarea.id}`}
        className="w-full min-h-11 md:min-h-0 border border-brand-10 rounded-sm px-3 py-2 text-base md:text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 text-brand-100"
        value={valor} onChange={e => setValor(e.target.value)} maxLength={500}
      />
      <button
        type="button" className={`${BTN_PRIMARIO} w-full mt-3`}
        disabled={!valor.trim() || cargando}
        onClick={() => correr(() => completarTareaIt(tarea.id, valor))}
      >
        {cargando ? 'Completando…' : 'Completar y resolver el ticket'}
      </button>
    </Marco>
  )
}
