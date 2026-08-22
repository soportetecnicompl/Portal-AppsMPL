'use client'
import { useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  CircleCheck, FileText, HeartPulse, Info, Paperclip, Plus, TriangleAlert, Wrench, X,
} from 'lucide-react'
import { crearUrlSubida, registrarDocumento } from '@/lib/rrhh/documentos-actions'
import { validarDocumento } from '@/lib/rrhh/documentos'
import type { Reparto, TipoIncapacidad } from '@/lib/rrhh/incapacidades'
import type { IncapacidadResuelta } from '@/lib/rrhh/incapacidades-server'
import {
  anularIncapacidad, registrarIncapacidad, repararDias,
} from '@/lib/rrhh/incapacidades-actions'

/**
 * Las incapacidades: registrarlas, verlas y anularlas.
 *
 * ── Lo que esta pantalla NO hace, y es la decisión de diseño del incremento ──
 * No muestra un reparto entre patrono e IHSS cuando no puede justificarlo. En su lugar dice POR QUÉ
 * no puede, con el nombre de lo que falta. Hoy falta el parámetro —los días a cargo de cada parte no
 * están confirmados con el contador— así que eso es lo que se va a ver.
 *
 * Un reparto inventado se vería igual de bien que uno correcto, y saldría plausible. La incapacidad
 * se registra completa igual: los días, el tipo, la boleta, el médico. Nada de eso depende del
 * parámetro.
 */

const INP = 'px-2 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'

const TIPO_META: Record<TipoIncapacidad, { label: string; chip: string }> = {
  enfermedad:         { label: 'Enfermedad',          chip: 'bg-info-10 text-info-150' },
  maternidad:         { label: 'Maternidad',          chip: 'bg-brand-10 text-brand-100' },
  riesgo_profesional: { label: 'Riesgo profesional',  chip: 'bg-warning-10 text-warning-150' },
}

/**
 * Cada motivo por el que no hay reparto tiene su propio texto, porque cada uno se arregla distinto.
 * Colapsarlos en "no se pudo calcular" dejaría a la persona sin saber a quién preguntar.
 */
function explicarMotivo(r: Extract<Reparto, { ok: false }>): { titulo: string; detalle: string } {
  switch (r.motivo) {
    case 'sin_parametro':
      return {
        titulo: 'Falta el parámetro de días',
        detalle: `Los días a cargo del patrono para este tipo no están confirmados. Hay que ` +
          `cargar "${r.clave}" en los parámetros legales, con el dato del contador.`,
      }
    case 'valor_invalido':
      return {
        titulo: 'El parámetro cargado no es válido',
        detalle: `"${r.clave}" tiene el valor ${r.valor}, que no es un número entero de días. ` +
          `Corregilo en los parámetros legales.`,
      }
    case 'unidad_desconocida':
      return {
        titulo: 'El parámetro no está en días',
        detalle: `"${r.clave}" está expresado en "${r.unidad}", que no sirve para repartir días. ` +
          `Tiene que ser días calendario o días hábiles.`,
      }
    case 'vigencia_ambigua':
      return {
        titulo: 'Hay dos parámetros vigentes',
        detalle: `${r.cuantos} filas de "${r.clave}" cubren esta fecha, así que no se puede saber ` +
          `cuál aplica. Cerrá la vigencia de la que ya no rige.`,
      }
    case 'feriados_incompletos':
      return {
        titulo: 'Faltan feriados por cargar',
        detalle: `El parámetro se cuenta en días hábiles y no hay feriados cargados para ` +
          `${r.anios.join(' y ')}. Sin ellos el conteo daría más días de los reales.`,
      }
  }
}

interface Colaborador { id: string; nombre: string }

interface Props {
  incapacidades: IncapacidadResuelta[]
  colaboradores: Colaborador[]
  puedeEditar: boolean
}

export function IncapacidadesView({ incapacidades, colaboradores, puedeEditar }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [anulando, setAnulando] = useState<string | null>(null)
  const [motivo, setMotivo] = useState('')
  const entrada = useRef<HTMLInputElement>(null)

  const [nueva, setNueva] = useState({
    employeeId: '', tipo: 'enfermedad' as TipoIncapacidad,
    desde: '', hasta: '', diasBoleta: '', diagnostico: '', medico: '', centroMedico: '', notas: '',
  })

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 8000)
  }

  /**
   * Las claves que hay que cargar, sin repetir. Es el aviso que resume la pantalla: en vez de
   * repetir "falta el parámetro" en cada fila, se dice una vez qué falta y para cuántos casos.
   */
  const clavesFaltantes = useMemo(() => {
    const claves = new Map<string, number>()
    for (const i of incapacidades) {
      if (i.reparto.ok || i.reparto.motivo !== 'sin_parametro') continue
      claves.set(i.reparto.clave, (claves.get(i.reparto.clave) ?? 0) + 1)
    }
    return [...claves.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [incapacidades])

  const incompletas = incapacidades.filter(i => i.diasIncompletos).length

  // El alcance decide QUÉ colaboradores, el permiso decide si se puede escribir. Con uno solo en el
  // alcance no hay nada que elegir, y un `select` de un elemento se ve como si hubiera opciones.
  const unico = colaboradores.length === 1 ? colaboradores[0] : null
  const employeeIdElegido = unico ? unico.id : nueva.employeeId

  async function guardar() {
    if (!employeeIdElegido) { mostrar('Elegí a quién le corresponde la incapacidad', false); return }

    let boletaDocumentoId: string | null = null
    const archivo = entrada.current?.files?.[0] ?? null

    if (archivo) {
      // Se valida acá también, aunque el servidor lo repita: es lo que permite avisar al instante
      // en vez de después de subir 10 MB. La validación que MANDA es la del servidor.
      const valido = validarDocumento(archivo.name, archivo.type, archivo.size)
      if (!valido.ok) { mostrar(valido.error, false); return }

      setSubiendo(true)
      try {
        const preparado = await crearUrlSubida(employeeIdElegido, archivo.name, archivo.type, archivo.size)
        if (!preparado.ok) { mostrar(preparado.error, false); return }

        const respuesta = await fetch(preparado.url, {
          method: 'PUT', body: archivo, headers: { 'content-type': archivo.type },
        })
        if (!respuesta.ok) { mostrar(`No se pudo subir la boleta (${respuesta.status})`, false); return }

        const registrado = await registrarDocumento(employeeIdElegido, {
          storagePath: preparado.path,
          nombreOriginal: archivo.name,
          tipoMime: archivo.type,
          bytes: archivo.size,
          tipo: 'boleta_incapacidad',
          fechaEmision: nueva.desde || null,
        })
        if (!registrado.ok) { mostrar(registrado.error, false); return }
        boletaDocumentoId = registrado.id
      } finally {
        setSubiendo(false)
      }
    }

    startTransition(async () => {
      const r = await registrarIncapacidad({
        employeeId: employeeIdElegido,
        tipo: nueva.tipo,
        desde: nueva.desde,
        hasta: nueva.hasta,
        diasBoleta: nueva.diasBoleta === '' ? null : Number(nueva.diasBoleta),
        diagnostico: nueva.diagnostico,
        medico: nueva.medico,
        centroMedico: nueva.centroMedico,
        boletaDocumentoId,
        notas: nueva.notas,
      })
      if (!r.ok) { mostrar(r.error, false); return }

      mostrar(`Incapacidad registrada con ${r.dias} ${r.dias === 1 ? 'día' : 'días'} hábiles`)
      setAbierto(false)
      setNueva({
        employeeId: '', tipo: 'enfermedad', desde: '', hasta: '',
        diasBoleta: '', diagnostico: '', medico: '', centroMedico: '', notas: '',
      })
      if (entrada.current) entrada.current.value = ''
      router.refresh()
    })
  }

  function anular(id: string) {
    if (!motivo.trim()) { mostrar('Escribí por qué se anula: queda en el registro', false); return }
    startTransition(async () => {
      const r = await anularIncapacidad(id, motivo)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Incapacidad anulada. Se revirtieron ${r.diasRevertidos} días de ausencia.`)
      setAnulando(null)
      setMotivo('')
      router.refresh()
    })
  }

  function reparar(id: string) {
    startTransition(async () => {
      const r = await repararDias(id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(`Días completados: ${r.dias}`)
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

      {/*
        El aviso que explica la pantalla entera. Aparece una vez y no en cada fila, y nombra las
        claves exactas que hay que cargar: sin ellas ninguna incapacidad puede mostrar su reparto.
      */}
      {clavesFaltantes.length > 0 && (
        <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <Info className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <div className="text-sm text-ink-60 leading-relaxed">
            <p>
              <strong className="text-warning-200">El reparto entre patrono e IHSS no se está calculando.</strong>{' '}
              Los días a cargo de cada parte son un parámetro, y todavía no están confirmados con el
              contador. Las incapacidades se registran completas igual; lo único que no se muestra es
              el reparto.
            </p>
            <ul className="mt-2 space-y-0.5">
              {clavesFaltantes.map(([clave, cuantas]) => (
                <li key={clave} className="tabular-nums">
                  <code className="text-xs bg-ink-0 border border-brand-20 rounded-sm px-1.5 py-0.5">{clave}</code>
                  <span className="text-ink-40 ml-2">
                    {cuantas} {cuantas === 1 ? 'caso' : 'casos'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {incompletas > 0 && (
        <div className="bg-error-10 border border-error-150/25 rounded-md px-4 py-3 flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 text-error-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          <p className="text-sm text-ink-60 leading-relaxed">
            <strong className="text-error-150">
              {incompletas === 1 ? 'Una incapacidad' : `${incompletas} incapacidades`}
            </strong>{' '}
            tiene menos días registrados de los que le corresponden, así que la planilla no los ve
            todos. Usá &quot;completar días&quot; en cada una.
          </p>
        </div>
      )}

      {puedeEditar && (
        <div className="bg-ink-0 border border-brand-10 rounded-md">
          <button type="button" onClick={() => setAbierto(v => !v)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-sm font-medium text-ink-100 hover:bg-brand-10/40 transition-colors">
            {abierto ? <X className="w-4 h-4 text-ink-60" strokeWidth={2} aria-hidden />
                     : <Plus className="w-4 h-4 text-brand-100" strokeWidth={2} aria-hidden />}
            {abierto ? 'Cancelar' : 'Registrar una incapacidad'}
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
                        onChange={e => setNueva({ ...nueva, tipo: e.target.value as TipoIncapacidad })}>
                  {(Object.keys(TIPO_META) as TipoIncapacidad[]).map(t => (
                    <option key={t} value={t}>{TIPO_META[t].label}</option>
                  ))}
                </select>
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">
                  Días según la boleta <span className="text-ink-40">(opcional)</span>
                </span>
                <input type="number" min={1} className={`${INP} tabular-nums`} value={nueva.diasBoleta}
                       onChange={e => setNueva({ ...nueva, diasBoleta: e.target.value })}
                       placeholder="Lo que escribió el médico" />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Desde</span>
                <input type="date" className={INP} value={nueva.desde}
                       onChange={e => setNueva({ ...nueva, desde: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Hasta</span>
                <input type="date" className={INP} value={nueva.hasta}
                       onChange={e => setNueva({ ...nueva, hasta: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Médico</span>
                <input className={INP} value={nueva.medico}
                       onChange={e => setNueva({ ...nueva, medico: e.target.value })} />
              </label>

              <label className="text-sm">
                <span className="block text-ink-60 mb-1">Centro médico</span>
                <input className={INP} value={nueva.centroMedico}
                       onChange={e => setNueva({ ...nueva, centroMedico: e.target.value })} />
              </label>

              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">
                  Diagnóstico <span className="text-ink-40">(opcional)</span>
                </span>
                <input className={INP} value={nueva.diagnostico}
                       onChange={e => setNueva({ ...nueva, diagnostico: e.target.value })} />
              </label>

              <label className="text-sm sm:col-span-2">
                <span className="block text-ink-60 mb-1">
                  Boleta escaneada <span className="text-ink-40">(opcional, PDF o imagen)</span>
                </span>
                <input ref={entrada} type="file" accept=".pdf,image/*" className={`${INP} py-1`} />
                <span className="block text-xs text-ink-40 mt-1">
                  Se guarda en el expediente de la persona como boleta de incapacidad.
                </span>
              </label>

              <div className="sm:col-span-2 flex justify-end">
                <button type="button" onClick={guardar} disabled={isPending || subiendo}
                        className="px-4 py-2 rounded-sm bg-brand-100 text-ink-0 text-sm font-medium hover:bg-brand-hover disabled:opacity-50 transition-colors">
                  {subiendo ? 'Subiendo la boleta…' : isPending ? 'Guardando…' : 'Registrar'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {incapacidades.length === 0 ? (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
          <HeartPulse className="w-6 h-6 text-ink-40 mx-auto mb-2" strokeWidth={1.5} aria-hidden />
          <p className="text-sm text-ink-100 font-medium">No hay incapacidades registradas.</p>
          <p className="text-sm text-ink-60 mt-1.5">
            Se registran cuando alguien entrega su boleta, con los días que dice el médico.
          </p>
        </div>
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {incapacidades.map(i => {
            const meta = TIPO_META[i.tipo]
            const anulada = i.estado === 'anulada'
            return (
              <li key={i.id} className={`px-4 py-3 ${anulada ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-ink-100">{i.colaborador}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${meta.chip}`}>{meta.label}</span>
                      {anulada && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-ink-10 text-ink-40">Anulada</span>
                      )}
                      {i.diasIncompletos && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-error-10 text-error-150">
                          Días incompletos
                        </span>
                      )}
                      {i.boleta_documento_id && (
                        <Paperclip className="w-3.5 h-3.5 text-ink-40" strokeWidth={2} aria-label="Con boleta" />
                      )}
                    </div>

                    <p className="text-sm text-ink-60 mt-1 tabular-nums">
                      {i.desde} al {i.hasta} — {i.conteo.calendario} calendario,{' '}
                      {i.conteo.habiles} hábiles
                      {!anulada && i.diasRegistrados !== i.conteo.habiles && (
                        <span className="text-error-150"> ({i.diasRegistrados} registrados)</span>
                      )}
                    </p>

                    {i.contraste.estado === 'difiere' && (
                      <p className="text-xs text-warning-150 mt-1 leading-relaxed">
                        La boleta dice {i.contraste.diasBoleta} días y el rango capturado da{' '}
                        {i.contraste.calendario} calendario / {i.contraste.habiles} hábiles.
                        Revisá las fechas o la transcripción.
                      </p>
                    )}

                    {/*
                      "Diagnóstico reservado" y "nadie escribió un diagnóstico" se ven igual si se
                      pinta un vacío, y no son lo mismo. El servidor no manda la columna cuando el
                      alcance es de equipo; acá se dice por qué falta.
                    */}
                    {(i.medico || i.centro_medico || i.diagnostico || !i.verDiagnostico) && (
                      <p className="text-xs text-ink-40 mt-1">
                        {[
                          i.verDiagnostico ? i.diagnostico : 'Diagnóstico reservado',
                          i.medico,
                          i.centro_medico,
                        ].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    {anulada && i.motivo_anulacion && (
                      <p className="text-xs text-ink-40 mt-1">
                        Anulada por {i.anulado_por_email || 'alguien'}: {i.motivo_anulacion}
                      </p>
                    )}
                  </div>

                  {/* El reparto, o el motivo por el que no hay. Nunca un número sin respaldo. */}
                  <div className="text-right shrink-0 max-w-xs">
                    {i.reparto.ok ? (
                      <>
                        <p className="text-sm text-ink-100 tabular-nums">
                          Patrono <strong>{i.reparto.patrono}</strong> · IHSS{' '}
                          <strong>{i.reparto.ihss}</strong>
                        </p>
                        <p className="text-xs text-ink-40 mt-0.5">
                          {i.reparto.parametro.fuente || 'sin fuente'} · rige desde{' '}
                          {i.reparto.parametro.vigente_desde}
                        </p>
                      </>
                    ) : (
                      <div className="text-left bg-page border border-brand-10 rounded-sm px-2.5 py-2">
                        <p className="text-xs font-medium text-ink-100">
                          {explicarMotivo(i.reparto).titulo}
                        </p>
                        <p className="text-xs text-ink-40 mt-0.5 leading-relaxed">
                          {explicarMotivo(i.reparto).detalle}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {puedeEditar && !anulada && (
                  <div className="mt-2 flex items-center gap-2 flex-wrap">
                    {i.diasIncompletos && (
                      <button type="button" onClick={() => reparar(i.id)} disabled={isPending}
                              className="text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-brand hover:text-ink-100 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5">
                        <Wrench className="w-3 h-3" strokeWidth={2} aria-hidden />
                        Completar días
                      </button>
                    )}
                    {anulando === i.id ? (
                      <div className="flex items-center gap-2 flex-1 min-w-[16rem]">
                        <input className={`${INP} text-xs py-1`} value={motivo} autoFocus
                               placeholder="¿Por qué se anula?"
                               onChange={e => setMotivo(e.target.value)} />
                        <button type="button" onClick={() => anular(i.id)} disabled={isPending}
                                className="text-xs px-2.5 py-1 rounded-sm bg-error-150 text-ink-0 hover:opacity-90 disabled:opacity-50 transition-opacity shrink-0">
                          Anular
                        </button>
                        <button type="button" onClick={() => { setAnulando(null); setMotivo('') }}
                                className="text-xs px-2 py-1 text-ink-40 hover:text-ink-100 transition-colors shrink-0">
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => { setAnulando(i.id); setMotivo('') }}
                              className="text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-error-150 hover:text-error-150 transition-colors inline-flex items-center gap-1.5">
                        <FileText className="w-3 h-3" strokeWidth={2} aria-hidden />
                        Anular
                      </button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
