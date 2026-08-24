'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { XCircle, History, CheckCircle2, AlertTriangle, ExternalLink, CalendarDays, Building2, User, ChevronDown, ChevronRight } from 'lucide-react'
import { buscarPolizasAction, busquedasRecientesAction, crearReclamoGM, type SincronizacionResultado } from '@/lib/reclamos/actions'
import { validarFechaGasto, hoyISO } from '@/lib/reclamos/fecha-gasto'
import { identidadAsegurado } from '@/lib/reclamos/identidad'
import { formatTerminoBusqueda } from '@/lib/reclamos/termino-busqueda'
import { cubreFecha, esColectiva, formatoFechaCorta, agruparPolizas, polizaInicial } from '@/lib/reclamos/vigencia-poliza'
import { numeroPolizaVisible } from '@/lib/reclamos/presentacion'
import { armarDatosReclamo, linkCaseSalesforce } from '@/lib/reclamos/copiar-datos'
import { BotonCopiar } from '@/components/reclamos/boton-copiar'
import type { Poliza, PolizaDependiente } from '@/lib/reclamos/polizas'
import { AdjuntosDrop } from '@/components/reclamos/adjuntos-drop'
import type { AdjuntoPendiente } from '@/lib/reclamos/schemas'
import type { ReclamoBusqueda } from '@/lib/reclamos/types'

const INP = 'border border-brand-10 rounded-sm px-3 py-2 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 w-full bg-ink-0'

interface Afectado { nombre: string; dependiente_id: string; certificado: string }

export function NuevoWizard({ busquedasIniciales = [] }: { busquedasIniciales?: ReclamoBusqueda[] }) {
  const router = useRouter()
  const [paso, setPaso] = useState<1 | 2 | 3 | 4>(1)
  const [creado, setCreado] = useState<{ id: string; numero: string; sync: SincronizacionResultado } | null>(null)
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState('')

  // Paso 1
  const [termino, setTermino] = useState('')
  const [polizas, setPolizas] = useState<Poliza[] | null>(null)
  // Selector compacto: qué póliza está expandida y si se muestran las anteriores
  const [expandida, setExpandida] = useState<string | null>(null)
  const [verAnteriores, setVerAnteriores] = useState(false)
  const [poliza, setPoliza] = useState<Poliza | null>(null)
  const [afectado, setAfectado] = useState<Afectado | null>(null)
  const [busquedas, setBusquedas] = useState<ReclamoBusqueda[]>(busquedasIniciales)

  // Paso 2
  const [diagnostico, setDiagnostico] = useState('')
  const [total, setTotal] = useState('')
  const [fechaGasto, setFechaGasto] = useState('')
  const [avisoFecha, setAvisoFecha] = useState('')
  // El id se genera aquí para poder subir los archivos antes de crear el
  // reclamo; la server action lo usa como id del insert.
  const [reclamoId] = useState(() => crypto.randomUUID())
  const [totalAdjuntos, setTotalAdjuntos] = useState(0)
  const [adjuntosPendientes, setAdjuntosPendientes] = useState<AdjuntoPendiente[]>([])
  // Bloquea "Continuar" mientras haya una subida en curso: el snapshot de
  // adjuntosPendientes que se manda a crearReclamoGM solo incluye archivos
  // ya subidos, así que avanzar antes de que termine perdería ese archivo
  // (queda en el bucket pero nunca se registra en reclamo_adjuntos).
  const [hayAdjuntosSubiendo, setHayAdjuntosSubiendo] = useState(false)

  function buscar(terminoABuscar = termino) {
    setError('')
    startTransition(async () => {
      const res = await buscarPolizasAction(terminoABuscar)
      if (!res.ok) { setError(res.error); setPolizas(null); return }
      setPolizas(res.polizas)
      setExpandida(polizaInicial(res.polizas, hoyISO()))
      setVerAnteriores(false)
      if (res.polizas.length === 0) {
        setError('No se encontraron pólizas para esa búsqueda.')
        return
      }
      // El historial cambió con esta búsqueda: se relee para que la lista quede al día
      setBusquedas(await busquedasRecientesAction())
    })
  }

  function retomar(b: ReclamoBusqueda) {
    setTermino(b.identidad)
    buscar(b.identidad)
  }

  function elegirTitular(p: Poliza) {
    setPoliza(p)
    setAfectado({ nombre: p.nombre_titular ?? '', dependiente_id: '', certificado: p.certificado ?? '' })
    setPaso(2)
  }
  function elegirDependiente(p: Poliza, dep: PolizaDependiente) {
    setPoliza(p)
    setAfectado({ nombre: dep.nombre, dependiente_id: dep.id, certificado: dep.certificado })
    setPaso(2)
  }

  function irAResumen() {
    setError('')
    setAvisoFecha('')
    if (hayAdjuntosSubiendo) { setError('Espera a que terminen de subirse los documentos antes de continuar.'); return }
    if (!diagnostico.trim()) { setError('El diagnóstico es requerido'); return }
    const t = Number(total)
    if (!Number.isFinite(t) || t <= 0) { setError('El monto debe ser mayor a 0'); return }

    const v = validarFechaGasto(fechaGasto, hoyISO(), poliza?.vigencia_desde, poliza?.vencimiento)
    if (!v.ok) { setError(v.error); return }
    if (v.aviso) setAvisoFecha(v.aviso)

    setPaso(3)
  }

  function crear() {
    if (!poliza || !afectado) return
    setError('')
    startTransition(async () => {
      const res = await crearReclamoGM({
        id: reclamoId,
        adjuntos: adjuntosPendientes,
        afectado_nombre: afectado.nombre,
        fecha_gasto: fechaGasto,
        poliza_numero: numeroPolizaVisible(poliza),
        aseguradora: poliza.aseguradora ?? '',
        asegurado_nombre: poliza.nombre_titular ?? poliza.cliente_principal ?? '',
        asegurado_identidad: identidadAsegurado(poliza, termino),
        datos_tipo: {
          diagnostico: diagnostico.trim(),
          total: Number(total),
          detalle_id: poliza.detalle_id,
          dependiente_id: afectado.dependiente_id,
          certificado: afectado.certificado,
          ramo: poliza.ramo ?? '',
        },
      })
      if ('error' in res) { setError(res.error); return }
      setCreado({ id: res.id, numero: res.numero, sync: res.sync })
      setPaso(4)
    })
  }

  return (
    <div>
      {/* Indicador de pasos */}
      <div className="flex items-center gap-2 mb-6 text-xs font-medium">
        {[1, 2, 3, 4].map(n => (
          <div key={n} className={`flex items-center gap-2 ${paso >= n ? 'text-brand' : 'text-ink-40'}`}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center border ${paso >= n ? 'border-brand bg-brand-10' : 'border-brand-10'}`}>{n}</span>
            {n === 1 ? 'Póliza' : n === 2 ? 'Datos' : n === 3 ? 'Resumen' : 'Envío'}
            {n < 4 && <span className="w-8 h-px bg-brand-10" />}
          </div>
        ))}
      </div>

      {error && (
        <p className="inline-flex items-center gap-1.5 text-xs text-error-150 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2 mb-4">
          <XCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {error}
        </p>
      )}

      {/* Paso 1 */}
      {paso === 1 && (
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Buscar póliza</label>
            <div className="flex gap-2">
              <input
                className={INP}
                placeholder="Identidad, no. de póliza o nombre"
                value={termino}
                onChange={e => setTermino(formatTerminoBusqueda(e.target.value))}
                onKeyDown={e => { if (e.key === 'Enter') buscar() }}
              />
              <button onClick={() => buscar()} disabled={isPending} className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 rounded-sm disabled:opacity-50 whitespace-nowrap transition-colors">
                {isPending ? 'Buscando...' : 'Buscar'}
              </button>
            </div>
          </div>

          {busquedas.length > 0 && !polizas && (
            <div className="border border-brand-10 rounded-md bg-ink-0 overflow-hidden">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-60 px-3 py-2 border-b border-brand-10">
                <History className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Búsquedas recientes
              </p>
              <ul>
                {busquedas.map(b => (
                  <li key={b.id}>
                    <button
                      onClick={() => retomar(b)}
                      disabled={isPending}
                      className="w-full text-left px-3 py-2 flex items-center justify-between gap-3 hover:bg-brand-10/40 disabled:opacity-50 transition-colors border-b border-brand-10/50 last:border-0"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm text-brand-100 truncate">{b.nombre_titular || 'Sin nombre'}</span>
                        <span className="block text-[11px] font-mono text-ink-40">{b.identidad}</span>
                      </span>
                      <span className="text-[11px] text-ink-60 flex-shrink-0">{b.polizas} póliza(s)</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {polizas && polizas.length > 0 && (() => {
            const grupos = agruparPolizas(polizas, hoyISO())

            const fila = (p: Poliza) => {
              const colectiva = esColectiva(p.ramo)
              const abierta = expandida === p.detalle_id
              const cubreHoy = cubreFecha(p, hoyISO())
              const desde = formatoFechaCorta(p.vigencia_desde)
              const hasta = formatoFechaCorta(p.vencimiento)
              const Icono = colectiva ? Building2 : User
              const Flecha = abierta ? ChevronDown : ChevronRight
              const numero = numeroPolizaVisible(p)
              // Las coincidencias de la búsqueda van primero dentro de la fila
              const deps = [...(p.dependientes ?? [])].sort((a, b) => Number(Boolean(b.coincide)) - Number(Boolean(a.coincide)))
              const hayCoincidencia = Boolean(p.coincide_titular) || deps.some(d => d.coincide)

              return (
                <div key={p.detalle_id} className={`border rounded-md bg-ink-0 overflow-hidden ${cubreHoy ? 'border-success-150/40' : 'border-brand-10'}`}>
                  <button
                    onClick={() => setExpandida(abierta ? null : p.detalle_id)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors ${colectiva ? 'bg-brand-10/40 hover:bg-brand-10/60' : 'hover:bg-page'}`}
                  >
                    <Icono className={`w-5 h-5 flex-shrink-0 ${colectiva ? 'text-brand' : 'text-ink-60'}`} strokeWidth={2} aria-hidden />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-brand-100 truncate">
                        {colectiva ? `Colectiva · ${p.cliente_principal ?? p.nombre_titular}` : `Individual · ${p.nombre_titular ?? p.cliente_principal}`}
                      </span>
                      <span className="block text-[11px] text-ink-60 truncate">
                        {numero} · {p.aseguradora} · {p.estado}{desde && hasta ? ` · ${desde} → ${hasta}` : ''}
                      </span>
                    </span>
                    {cubreHoy && (
                      <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold text-success-200 bg-success-10 border border-success-150/20 px-2 py-0.5 rounded-full flex-shrink-0">
                        <CheckCircle2 className="w-3 h-3" strokeWidth={2.5} aria-hidden /> Cubre hoy
                      </span>
                    )}
                    <Flecha className="w-4 h-4 text-ink-40 flex-shrink-0" strokeWidth={2} aria-hidden />
                  </button>

                  {abierta && (
                    <div className="px-3 py-3 border-t border-brand-10">
                      {hayCoincidencia && (
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-60 mb-1.5">Coincide con tu búsqueda</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => elegirTitular(p)}
                          className={`text-xs font-medium px-3 py-1.5 rounded-sm border transition-colors ${p.coincide_titular ? 'bg-brand-10 text-brand-100 border-brand-30 font-semibold' : 'bg-brand-10 text-brand-100 border-brand-10 hover:bg-brand-10/70'}`}
                        >
                          {colectiva ? 'Reclamar empleado' : 'Reclamar titular'}: {p.nombre_titular}
                        </button>
                        {deps.map(dep => (
                          <button
                            key={dep.id}
                            onClick={() => elegirDependiente(p, dep)}
                            className={`text-xs font-medium px-3 py-1.5 rounded-sm border transition-colors ${dep.coincide ? 'bg-brand-10 text-brand-100 border-brand-30 font-semibold' : 'bg-page text-ink-60 border-brand-10 hover:border-brand-30'}`}
                          >
                            <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${dep.estatus === 'Vigente' ? 'bg-success-100' : 'bg-error-100'}`} />
                            {dep.nombre} ({dep.parentesco})
                          </button>
                        ))}
                      </div>
                      {(p.reclamos ?? []).length > 0 && (
                        <div className="mt-3 pt-3 border-t border-brand-10">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-60 mb-1.5">
                            Ya tiene {(p.reclamos ?? []).length} reclamo(s) en Salesforce
                          </p>
                          <ul className="space-y-1">
                            {(p.reclamos ?? []).slice(0, 5).map(r => (
                              <li key={r.numero} className="text-xs text-ink-60 flex flex-wrap items-baseline gap-x-2">
                                <span className="font-mono font-semibold text-brand-100">{r.numero}</span>
                                <span>{r.estado}</span>
                                {r.diagnostico && <span>· {r.diagnostico}</span>}
                                {r.monto > 0 && <span>· L. {r.monto.toLocaleString('es-HN', { minimumFractionDigits: 2 })}</span>}
                                {r.fecha && <span className="text-ink-40">· {r.fecha.slice(0, 10)}</span>}
                              </li>
                            ))}
                          </ul>
                          {(p.reclamos ?? []).length > 5 && (
                            <p className="text-[11px] text-ink-40 mt-1">y {(p.reclamos ?? []).length - 5} más</p>
                          )}
                          <p className="text-[11px] text-warning-200 mt-1.5">Revisa que el gasto que vas a registrar no sea uno de estos.</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            }

            return (
              <div className="space-y-2">
                {grupos.cubrenHoy.length > 0 && (
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-success-200">
                    <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2.5} aria-hidden /> Cubren hoy
                  </p>
                )}
                {grupos.cubrenHoy.map(fila)}
                {grupos.anteriores.length > 0 && !verAnteriores && (
                  <button
                    onClick={() => setVerAnteriores(true)}
                    className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-ink-60 hover:text-brand-100 py-2 transition-colors"
                  >
                    <History className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                    Ver {grupos.anteriores.length} póliza(s) anterior(es)
                  </button>
                )}
                {grupos.anteriores.length > 0 && verAnteriores && (
                  <>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-60 pt-1">Anteriores — para gastos de fechas pasadas</p>
                    {grupos.anteriores.map(fila)}
                  </>
                )}
              </div>
            )
          })()}
        </div>
      )}

      {/* Paso 2. Se mantiene montado (oculto con `hidden`) mientras `afectado`
          exista, aunque el paso activo sea otro: AdjuntosDrop guarda su
          estado de subidas en local, y desmontarlo al navegar entre pasos
          vacía la lista visible, desconecta los adjuntos ya subidos y puede
          dejar "Continuar" bloqueado si había una subida en vuelo. */}
      {afectado && (
        <div className={paso === 2 ? 'space-y-4' : 'hidden'}>
          <div className="bg-page border border-brand-10 rounded-sm p-3 text-sm">
            <p className="text-brand-100"><strong>Afectado:</strong> {afectado.nombre}</p>
            <p className="text-ink-60 text-xs">Póliza {poliza && numeroPolizaVisible(poliza)} · {poliza?.aseguradora}</p>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Diagnóstico *</label>
            <input className={INP} list="diagnosticos-list" value={diagnostico} onChange={e => setDiagnostico(e.target.value)} placeholder="Ej. Rinitis" autoComplete="off" />
            <datalist id="diagnosticos-list">
              {['Tratamiento Dental','Embarazo','Rinitis','Astigmatismo','Control Niño Sano','Rinofaringitis','Miopia','Hipertensión Arterial','Caries','Hipotiroidismo','Tratamiento Medico','Dislipidemia','Bronquitis','Diabetes','Dermatitis','Lumbalgia','Rinitis Alergica','Dolor Abdominal','Faringitis','Cefalea','Gastritis','Control Prenatal','Reflujo','Otitis','COVID-19','Conjuntivitis','Gastroenteritis Aguda'].map(d => <option key={d} value={d} />)}
            </datalist>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Monto total facturado (L.) *</label>
            <input className={INP} type="number" step="0.01" min="0" value={total} onChange={e => setTotal(e.target.value)} placeholder="0.00" />
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Fecha del gasto *</label>
            <input
              className={INP}
              type="date"
              max={hoyISO()}
              value={fechaGasto}
              onChange={e => { setFechaGasto(e.target.value); setAvisoFecha('') }}
            />
            <p className="text-[11px] text-ink-40 mt-1">Cuándo ocurrió el gasto. La fecha del reclamo es la de hoy y se asigna automáticamente.</p>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Documentos (opcional)</label>
            <AdjuntosDrop
              reclamoId={reclamoId}
              registroDiferido
              onCambio={(cantidad, subiendo) => { setTotalAdjuntos(cantidad); setHayAdjuntosSubiendo(subiendo) }}
              onAdjuntosPendientesCambio={setAdjuntosPendientes}
            />
            {hayAdjuntosSubiendo && (
              <p className="text-[11px] text-warning-150 bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2 mt-2">
                Espera a que terminen de subirse los documentos antes de continuar.
              </p>
            )}
          </div>
          <div className="flex justify-between">
            <button onClick={() => setPaso(1)} className="text-sm text-ink-60 hover:text-brand-100 px-4 py-2 transition-colors">← Atrás</button>
            <button
              onClick={irAResumen}
              disabled={hayAdjuntosSubiendo}
              className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-5 py-2 rounded-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Continuar
            </button>
          </div>
        </div>
      )}

      {/* Paso 3 */}
      {paso === 3 && afectado && poliza && (
        <div className="space-y-4">
          <div className="bg-page border border-brand-10 rounded-sm p-4 text-sm space-y-1.5">
            <p className="text-brand-100"><strong>Tipo:</strong> 🏥 Gastos Médicos</p>
            <p className="text-brand-100"><strong>Afectado:</strong> {afectado.nombre}</p>
            <p className="text-brand-100"><strong>Póliza:</strong> {numeroPolizaVisible(poliza)} · {poliza.aseguradora}</p>
            <p className="text-brand-100"><strong>Titular:</strong> {poliza.nombre_titular}</p>
            <p className="text-brand-100"><strong>Diagnóstico:</strong> {diagnostico}</p>
            <p className="text-brand-100"><strong>Monto:</strong> L. {Number(total).toLocaleString('es-HN', { minimumFractionDigits: 2 })}</p>
            <p className="text-brand-100"><strong>Fecha del gasto:</strong> {fechaGasto}</p>
            <p className="text-brand-100"><strong>Documentos:</strong> {totalAdjuntos > 0 ? `${totalAdjuntos} archivo(s)` : 'ninguno'}</p>
          </div>
          {avisoFecha && (
            <p className="text-xs text-warning-200 bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2">
              {avisoFecha}
            </p>
          )}
          <p className="text-xs text-ink-60 bg-page border border-brand-10 rounded-sm px-3 py-2">
            Al crear, el reclamo se registra en el Hub y se envía a Salesforce con sus documentos. Si el envío falla, el reclamo queda guardado y podrás reintentarlo desde su detalle.
          </p>
          <div className="flex justify-between">
            <button onClick={() => setPaso(2)} className="text-sm text-ink-60 hover:text-brand-100 px-4 py-2 transition-colors">← Atrás</button>
            <button onClick={crear} disabled={isPending} className="bg-success-150 hover:bg-success-200 text-ink-0 text-sm font-semibold px-5 py-2 rounded-sm disabled:opacity-50 transition-colors">
              {isPending ? 'Creando...' : 'Crear reclamo'}
            </button>
          </div>
        </div>
      )}

      {/* Paso 4: resultado del envío */}
      {paso === 4 && creado && afectado && poliza && (() => {
        const linkSalesforce = creado.sync.ok ? linkCaseSalesforce(creado.sync.caseId) : null
        const datosParaCopiar = armarDatosReclamo({
          caso: creado.sync.ok ? creado.sync.caseNumber : null,
          paciente: afectado.nombre,
          titular: poliza.nombre_titular ?? poliza.cliente_principal,
          identidad: identidadAsegurado(poliza, termino),
          poliza: numeroPolizaVisible(poliza),
          aseguradora: poliza.aseguradora,
          diagnostico: diagnostico.trim(),
          monto: Number(total),
          fecha_gasto: fechaGasto,
        })
        return (
          <div className="space-y-4">
            {creado.sync.ok ? (
              <div className="bg-success-10 border border-success-150/20 rounded-md p-4">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-success-200">
                  <CheckCircle2 className="w-4 h-4" strokeWidth={2} aria-hidden /> Reclamo enviado a Salesforce
                </p>
                <p className="text-sm text-brand-100 mt-2">
                  Caso: <span className="font-mono font-semibold">{creado.sync.caseNumber}</span>
                  <span className="text-ink-60"> · Hub: {creado.numero}</span>
                </p>
              </div>
            ) : (
              <div className="bg-warning-10 border border-warning-150/20 rounded-md p-4">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-warning-200">
                  <AlertTriangle className="w-4 h-4" strokeWidth={2} aria-hidden /> El reclamo se guardó, pero el envío a Salesforce falló
                </p>
                <p className="text-xs text-warning-200 mt-1.5">{creado.sync.error}</p>
                <p className="text-xs text-ink-60 mt-1">Nada se perdió: podés reintentar el envío desde el detalle del reclamo.</p>
              </div>
            )}

            <div className="bg-page border border-brand-10 rounded-sm p-4 text-sm space-y-1.5">
              {datosParaCopiar.split('\n').map(linea => {
                const [etiqueta, ...resto] = linea.split(': ')
                return <p key={etiqueta} className="text-brand-100"><strong>{etiqueta}:</strong> {resto.join(': ')}</p>
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <BotonCopiar texto={datosParaCopiar} />
              {linkSalesforce && (
                <a
                  href={linkSalesforce}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-sm border border-brand-10 text-brand-100 bg-ink-0 hover:bg-brand-10/40 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Abrir en Salesforce
                </a>
              )}
            </div>

            <div className="flex justify-between pt-2">
              <button
                onClick={() => router.push(`/portales/seguros/reclamos/${creado.id}`)}
                className="text-sm font-semibold px-4 py-2 rounded-sm border border-brand-10 text-brand-100 bg-ink-0 hover:bg-brand-10/40 transition-colors"
              >
                Ver reclamo
              </button>
              <button
                onClick={() => window.location.reload()}
                className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-5 py-2 rounded-sm transition-colors"
              >
                Crear otro reclamo
              </button>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
