'use client'
import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CircleCheck, MessageSquare, Paperclip, Plus, ShieldAlert, Trash2, TriangleAlert, X,
} from 'lucide-react'
import { validarDocumento } from '@/lib/rrhh/documentos'
import { crearUrlSubida, registrarDocumento } from '@/lib/rrhh/documentos-actions'
import { historialDisciplinario, type TipoAmonestacion } from '@/lib/rrhh/desempeno'
import type { AmonestacionResuelta } from '@/lib/rrhh/desempeno-server'
import {
  eliminarAmonestacion, registrarAmonestacion, registrarDescargo,
} from '@/lib/rrhh/desempeno-actions'

/**
 * Las amonestaciones.
 *
 * ── Las dos cosas que esta pantalla defiende ──
 * **La constancia.** Para una escrita o una suspensión el archivo es obligatorio, y el formulario no
 * deja guardar sin él. No es formalismo: en Honduras es el documento el que sostiene un despido con
 * causa justificada. El CHECK de la base lo exige igual; acá se dice antes y con una frase.
 *
 * **El descargo.** Lo que dijo la persona, con su fecha. Un expediente con una sola versión de los
 * hechos es la mitad que un juzgado va a pedir. Lo puede escribir RRHH transcribiéndolo o la propia
 * persona desde el portal.
 *
 * ── Lo que NO hace ──
 * No recomienda sanciones. Muestra los conteos de la ventana reciente y los históricos, y ahí para.
 * La escalada disciplinaria es política de MPL y no está definida; un umbral inventado acá aparecería
 * como recomendación del sistema en un expediente.
 */

const INP = 'px-2 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'

const TIPO_META: Record<TipoAmonestacion, { label: string; chip: string; constancia: boolean }> = {
  verbal:     { label: 'Verbal',     chip: 'bg-info-10 text-info-150',       constancia: false },
  escrita:    { label: 'Escrita',    chip: 'bg-warning-10 text-warning-150', constancia: true },
  suspension: { label: 'Suspensión', chip: 'bg-error-10 text-error-150',     constancia: true },
}

interface Colaborador { id: string; nombre: string }

interface Props {
  amonestaciones: AmonestacionResuelta[]
  colaboradores: Colaborador[]
  /** El correo de quien mira: decide si se le ofrece escribir su propio descargo. */
  miEmail: string
  /** El id de esa persona en el padrón, si está en el padrón. */
  miEmployeeId: string | null
  hoy: string
  ventanaMeses: number
  puedeEditar: boolean
  puedeBorrar: boolean
}

export function AmonestacionesView({
  amonestaciones, colaboradores, miEmail, miEmployeeId, hoy, ventanaMeses, puedeEditar, puedeBorrar,
}: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [descargando, setDescargando] = useState<string | null>(null)
  const [textoDescargo, setTextoDescargo] = useState('')
  const entrada = useRef<HTMLInputElement>(null)

  const [nueva, setNueva] = useState({
    employeeId: '', tipo: 'verbal' as TipoAmonestacion, fecha: hoy,
    motivo: '', diasSuspension: '', notas: '',
  })

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 8000)
  }

  const unico = colaboradores.length === 1 ? colaboradores[0] : null
  const employeeIdElegido = unico ? unico.id : nueva.employeeId
  const necesitaConstancia = TIPO_META[nueva.tipo].constancia

  /** El historial por persona, para poner el contexto al lado de cada amonestación. */
  const historialPorPersona = useMemo(() => {
    const porId = new Map<string, AmonestacionResuelta[]>()
    for (const a of amonestaciones) {
      const lista = porId.get(a.employee_id) ?? []
      lista.push(a)
      porId.set(a.employee_id, lista)
    }
    return new Map(
      [...porId.entries()].map(([id, lista]) => [
        id,
        historialDisciplinario(
          lista.map(a => ({ tipo: a.tipo, fecha: a.fecha, dias_suspension: a.dias_suspension })),
          hoy,
          ventanaMeses,
        ),
      ]),
    )
  }, [amonestaciones, hoy, ventanaMeses])

  async function guardar() {
    if (!employeeIdElegido) { mostrar('Elegí a quién se amonesta', false); return }

    let documentoId: string | null = null
    const archivo = entrada.current?.files?.[0] ?? null

    if (necesitaConstancia && !archivo) {
      mostrar(
        `Una amonestación ${TIPO_META[nueva.tipo].label.toLowerCase()} necesita su constancia ` +
        `adjunta. En Honduras es el documento el que la sostiene.`,
        false,
      )
      return
    }

    if (archivo) {
      const valido = validarDocumento(archivo.name, archivo.type, archivo.size)
      if (!valido.ok) { mostrar(valido.error, false); return }

      setSubiendo(true)
      try {
        const preparado = await crearUrlSubida(employeeIdElegido, archivo.name, archivo.type, archivo.size)
        if (!preparado.ok) { mostrar(preparado.error, false); return }

        const respuesta = await fetch(preparado.url, {
          method: 'PUT', body: archivo, headers: { 'content-type': archivo.type },
        })
        if (!respuesta.ok) { mostrar(`No se pudo subir la constancia (${respuesta.status})`, false); return }

        const registrado = await registrarDocumento(employeeIdElegido, {
          storagePath: preparado.path,
          nombreOriginal: archivo.name,
          tipoMime: archivo.type,
          bytes: archivo.size,
          tipo: 'amonestacion',
          fechaEmision: nueva.fecha || null,
        })
        if (!registrado.ok) { mostrar(registrado.error, false); return }
        documentoId = registrado.id
      } finally {
        setSubiendo(false)
      }
    }

    startTransition(async () => {
      const r = await registrarAmonestacion({
        employeeId: employeeIdElegido,
        tipo: nueva.tipo,
        fecha: nueva.fecha,
        motivo: nueva.motivo,
        diasSuspension: nueva.diasSuspension === '' ? 0 : Number(nueva.diasSuspension),
        documentoId,
        notas: nueva.notas,
      })
      if (!r.ok) { mostrar(r.error, false); return }

      mostrar('Amonestación registrada.')
      setAbierto(false)
      setNueva({ employeeId: '', tipo: 'verbal', fecha: hoy, motivo: '', diasSuspension: '', notas: '' })
      if (entrada.current) entrada.current.value = ''
      router.refresh()
    })
  }

  function guardarDescargo(id: string) {
    if (!textoDescargo.trim()) { mostrar('El descargo está vacío', false); return }
    startTransition(async () => {
      const r = await registrarDescargo(id, textoDescargo)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar('Descargo guardado.')
      setDescargando(null)
      setTextoDescargo('')
      router.refresh()
    })
  }

  function borrar(id: string) {
    if (!confirm('¿Borrar esta amonestación? Queda fuera del expediente y no se puede deshacer.')) return
    startTransition(async () => {
      const r = await eliminarAmonestacion(id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar('Amonestación eliminada.')
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {aviso && (
        <div className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
          aviso.ok ? 'bg-success-10 text-success-200 border-success-150/25'
                   : 'bg-error-10 text-error-150 border-error-150/25'
        }`} role="status">
          {aviso.ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                    : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
          <span className="leading-relaxed">{aviso.msg}</span>
        </div>
      )}

      {puedeEditar && (
        <div className="bg-ink-0 border border-brand-10 rounded-md">
          <button type="button" onClick={() => setAbierto(v => !v)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-sm font-medium text-ink-100 hover:bg-brand-10/40 transition-colors">
            {abierto ? <X className="w-4 h-4 text-ink-60" strokeWidth={2} aria-hidden />
                     : <Plus className="w-4 h-4 text-brand-100" strokeWidth={2} aria-hidden />}
            {abierto ? 'Cancelar' : 'Registrar una amonestación'}
          </button>

          {abierto && (
            <div className="border-t border-brand-10 p-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">Colaborador</span>
                {unico ? (
                  <input className={`${INP} text-ink-60`} value={unico.nombre} disabled readOnly />
                ) : (
                  <select className={INP} value={nueva.employeeId}
                          onChange={e => setNueva({ ...nueva, employeeId: e.target.value })}>
                    <option value="">Elegí a quién</option>
                    {colaboradores.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                )}
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Tipo</span>
                <select className={INP} value={nueva.tipo}
                        onChange={e => setNueva({
                          ...nueva,
                          tipo: e.target.value as TipoAmonestacion,
                          // Los días sólo existen en una suspensión: cambiar de tipo los limpia, en
                          // vez de dejar un número escondido que el CHECK después rechaza.
                          diasSuspension: e.target.value === 'suspension' ? nueva.diasSuspension : '',
                        })}>
                  {(Object.keys(TIPO_META) as TipoAmonestacion[]).map(t => (
                    <option key={t} value={t}>{TIPO_META[t].label}</option>
                  ))}
                </select>
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Fecha</span>
                <input type="date" className={INP} value={nueva.fecha}
                       onChange={e => setNueva({ ...nueva, fecha: e.target.value })} />
              </label>

              {nueva.tipo === 'suspension' && (
                <label className="text-sm">
                  <span className="block text-ink-60 mb-1">Días de suspensión</span>
                  <input type="number" min={1} className={`${INP} tabular-nums`}
                         value={nueva.diasSuspension}
                         onChange={e => setNueva({ ...nueva, diasSuspension: e.target.value })} />
                </label>
              )}

              <label className={`text-sm ${nueva.tipo === 'suspension' ? '' : 'sm:col-span-2'}`}>
                <span className="block text-ink-60 mb-1">
                  Constancia{' '}
                  {necesitaConstancia
                    ? <span className="text-error-150">obligatoria</span>
                    : <span className="text-ink-40">(opcional en una verbal)</span>}
                </span>
                <input ref={entrada} type="file" accept=".pdf,image/*" className={`${INP} py-1`} />
              </label>

              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">Motivo</span>
                <input className={INP} value={nueva.motivo}
                       onChange={e => setNueva({ ...nueva, motivo: e.target.value })}
                       placeholder="Los hechos, con fechas si las hay" />
              </label>

              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">
                  Notas <span className="text-ink-40">(opcional)</span>
                </span>
                <input className={INP} value={nueva.notas}
                       onChange={e => setNueva({ ...nueva, notas: e.target.value })} />
              </label>

              <div className="sm:col-span-2 flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-ink-40 max-w-md leading-relaxed">
                  El descargo de la persona se agrega después, cuando lo dé. Se puede escribir acá o
                  lo puede escribir ella misma desde el portal.
                </p>
                <button type="button" onClick={guardar} disabled={isPending || subiendo}
                        className="px-4 py-2 rounded-sm bg-brand-100 text-ink-0 text-sm font-medium hover:bg-brand-hover disabled:opacity-50 transition-colors">
                  {subiendo ? 'Subiendo la constancia…' : isPending ? 'Guardando…' : 'Registrar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {amonestaciones.length === 0 ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <ShieldAlert className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">No hay amonestaciones registradas.</p>
        </div>
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {amonestaciones.map(a => {
            const meta = TIPO_META[a.tipo]
            const h = historialPorPersona.get(a.employee_id)
            const esMia = miEmployeeId === a.employee_id
            const puedeDescargar = (puedeEditar || esMia) && !a.descargo

            return (
              <li key={a.id} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-ink-100">{a.colaborador}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${meta.chip}`}>{meta.label}</span>
                      <span className="text-xs text-ink-40 tabular-nums">{a.fecha}</span>
                      {a.dias_suspension > 0 && (
                        <span className="text-xs text-ink-40 tabular-nums">
                          {a.dias_suspension} {a.dias_suspension === 1 ? 'día' : 'días'}
                        </span>
                      )}
                      {a.documento_id && (
                        <Paperclip className="w-3.5 h-3.5 text-ink-40" strokeWidth={2} aria-label="Con constancia" />
                      )}
                    </div>

                    <p className="text-sm text-ink-60 mt-1 leading-relaxed">{a.motivo}</p>

                    {a.descargo ? (
                      <p className="text-sm text-ink-60 mt-1.5 pl-3 border-l-2 border-brand-20 leading-relaxed">
                        <span className="text-ink-40">Descargo</span>
                        {a.descargo_el && (
                          <span className="text-ink-40 tabular-nums"> ({a.descargo_el.slice(0, 10)})</span>
                        )}
                        <span className="text-ink-40">: </span>
                        {a.descargo}
                      </p>
                    ) : (
                      <p className="text-xs text-warning-150 mt-1">
                        Sin descargo: falta la versión de la persona.
                      </p>
                    )}

                    {a.notas && <p className="text-xs text-ink-40 mt-1">{a.notas}</p>}
                  </div>

                  {/* El contexto, en números y sin veredicto. Ver el bloque de cabecera. */}
                  {h && (
                    <p className="text-xs text-ink-40 tabular-nums text-right shrink-0 leading-relaxed">
                      {h.enVentana.total} en {h.ventanaMeses} meses<br />
                      {h.historico.total} en total
                      {h.historico.diasSuspension > 0 && (
                        <>
                          <br />{h.historico.diasSuspension} días de suspensión
                        </>
                      )}
                    </p>
                  )}
                </div>

                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  {puedeDescargar && (descargando === a.id ? (
                    <div className="flex items-center gap-2 flex-1 min-w-[16rem]">
                      <input className={`${INP} text-xs py-1`} value={textoDescargo} autoFocus
                             placeholder={esMia ? 'Tu versión de los hechos' : 'Lo que dijo la persona'}
                             onChange={e => setTextoDescargo(e.target.value)} />
                      <button type="button" onClick={() => guardarDescargo(a.id)} disabled={isPending}
                              className="text-xs px-2.5 py-1 rounded-sm bg-brand-100 text-ink-0 hover:bg-brand-hover disabled:opacity-50 transition-colors shrink-0">
                        Guardar
                      </button>
                      <button type="button" onClick={() => { setDescargando(null); setTextoDescargo('') }}
                              className="text-xs px-2 py-1 text-ink-40 hover:text-ink-100 transition-colors shrink-0">
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => { setDescargando(a.id); setTextoDescargo('') }}
                            className="text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-brand hover:text-ink-100 transition-colors inline-flex items-center gap-1.5">
                      <MessageSquare className="w-3 h-3" strokeWidth={2} aria-hidden />
                      {esMia ? 'Escribir mi descargo' : 'Agregar el descargo'}
                    </button>
                  ))}

                  {puedeBorrar && (
                    <button type="button" onClick={() => borrar(a.id)} disabled={isPending}
                            className="text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-error-150 hover:text-error-150 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5">
                      <Trash2 className="w-3 h-3" strokeWidth={2} aria-hidden />
                      Borrar
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
