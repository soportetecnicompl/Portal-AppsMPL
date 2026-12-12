'use client'
import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  ChevronDown, ChevronRight, CircleCheck, ClipboardList, PenLine, Plus, Send, Trash2,
  TriangleAlert, X,
} from 'lucide-react'
import {
  ESCALA_MAX, ESCALA_MIN, panoramaDesempeno, type EstadoEvaluacion,
} from '@/lib/rrhh/desempeno'
import type { EvaluacionResuelta } from '@/lib/rrhh/desempeno-server'
import {
  crearEvaluacion, eliminarEvaluacion, enviarEvaluacion, firmarEvaluacion, guardarRespuesta,
} from '@/lib/rrhh/desempeno-actions'
import {
  compararRespuestas, mayoresDiferencias, veLaAutoevaluacion, type PoliticaAutoevaluacion,
} from '@/lib/rrhh/autoevaluacion'
import { ComparacionEvaluacion } from '@/components/rrhh/comparacion-evaluacion'
import { EstadoVacio } from '@/components/ui/estado-vacio'

/**
 * Las evaluaciones de desempeño.
 *
 * ── Lo que esta pantalla NO muestra ──
 * Una etiqueta para la calificación. Un 4.2 se muestra como "4.2 de 5", no como "Destacado". Un
 * rótulo así es una rúbrica y MPL no la definió; inventarla sería dejar en el expediente de alguien
 * un veredicto que el sistema se sacó de encima.
 *
 * ── La firma ──
 * El botón de firmar sólo aparece para la persona evaluada, y sólo cuando la evaluación está enviada.
 * El servidor lo comprueba comparando el correo de la sesión con el del padrón — acá se oculta el
 * botón para no ofrecer algo que va a fallar, pero lo que MANDA es la acción.
 */

const INP = 'px-2 py-1.5 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors w-full'

const ESTADO_META: Record<EstadoEvaluacion, { label: string; chip: string; barra: string }> = {
  borrador: { label: 'Borrador', chip: 'bg-ink-10 text-ink-40', barra: 'bg-ink-40' },
  enviada:  { label: 'Enviada — pendiente de firma', chip: 'bg-warning-10 text-warning-150', barra: 'bg-warning-100' },
  firmada:  { label: 'Firmada', chip: 'bg-success-10 text-success-150', barra: 'bg-success-150' },
}

/** El orden del ciclo, no el alfabético: es como avanza una evaluación. */
const ORDEN_ESTADOS: EstadoEvaluacion[] = ['borrador', 'enviada', 'firmada']

/** La escala necesita significado para que el evaluador pueda usarla. No es una rúbrica global. */
const LEYENDA = [
  '1 · muy por debajo de lo esperado',
  '2 · por debajo',
  '3 · lo esperado',
  '4 · por encima',
  '5 · muy por encima',
]

interface Colaborador { id: string; nombre: string }

interface Props {
  evaluaciones: EvaluacionResuelta[]
  colaboradores: Colaborador[]
  /** El correo de quien está mirando. Decide si se le ofrece firmar. */
  miEmail: string
  /** Las dos políticas de autoevaluación, resueltas por el servidor. */
  politicaAuto: PoliticaAutoevaluacion
  puedeCrear: boolean
  puedeBorrar: boolean
  /**
   * El flujo anterior quedó solo para consulta: se ocultan crear, calificar, enviar, borrar y firmar.
   * La acción del servidor también lo rechaza; esto evita ofrecer botones que van a fallar.
   */
  soloLectura: boolean
}

export function EvaluacionesView({
  evaluaciones, colaboradores, miEmail, politicaAuto, puedeCrear, puedeBorrar, soloLectura,
}: Props) {
  const router = useRouter()
  // El panorama se calcula en el módulo puro, que tiene tests. Acá sólo se dibuja.
  const panorama = useMemo(
    () => panoramaDesempeno(evaluaciones, ORDEN_ESTADOS), [evaluaciones])
  const [isPending, startTransition] = useTransition()
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [expandida, setExpandida] = useState<string | null>(null)
  const [firmando, setFirmando] = useState<string | null>(null)
  const [comentarioFirma, setComentarioFirma] = useState('')
  const [nueva, setNueva] = useState({ employeeId: '', periodo: '' })

  function mostrar(msg: string, ok = true) {
    setAviso({ msg, ok })
    setTimeout(() => setAviso(null), 8000)
  }

  const unico = colaboradores.length === 1 ? colaboradores[0] : null

  function crear() {
    const employeeId = unico ? unico.id : nueva.employeeId
    if (!employeeId) { mostrar('Elegí a quién se evalúa', false); return }
    startTransition(async () => {
      const r = await crearEvaluacion({ employeeId, periodo: nueva.periodo })
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar(r.yaExistia
        ? 'Ya había una evaluación de ese período: se abrió esa.'
        : 'Evaluación creada como borrador.')
      setAbierto(false)
      setNueva({ employeeId: '', periodo: '' })
      setExpandida(r.id)
      router.refresh()
    })
  }

  function calificar(evaluacionId: string, competenciaId: string, calificacion: number) {
    startTransition(async () => {
      const r = await guardarRespuesta(evaluacionId, { competenciaId, calificacion })
      if (!r.ok) { mostrar(r.error, false); return }
      router.refresh()
    })
  }

  function enviar(id: string) {
    startTransition(async () => {
      const r = await enviarEvaluacion(id)
      if (!r.ok) { mostrar(r.error, false); return }
      // El aviso por correo es best-effort: la evaluación quedó enviada igual. Cuando no sale se
      // DICE, porque "el colaborador ya la puede ver" y "al colaborador le avisamos" no son lo
      // mismo, y quien evalúa necesita saber cuál de las dos pasó.
      mostrar(
        r.avisoColaborador
          ? `Evaluación enviada, pero el aviso por correo no salió: ${r.avisoColaborador}`
          : 'Evaluación enviada. Al colaborador le llegó el aviso para verla y firmarla.',
        !r.avisoColaborador,
      )
      router.refresh()
    })
  }

  function firmar(id: string) {
    startTransition(async () => {
      const r = await firmarEvaluacion(id, comentarioFirma)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar('Evaluación firmada.')
      setFirmando(null)
      setComentarioFirma('')
      router.refresh()
    })
  }

  function borrar(id: string) {
    if (!confirm('¿Borrar este borrador? No se puede deshacer.')) return
    startTransition(async () => {
      const r = await eliminarEvaluacion(id)
      if (!r.ok) { mostrar(r.error, false); return }
      mostrar('Borrador eliminado.')
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      {evaluaciones.length > 0 && <Panorama panorama={panorama} soloLectura={soloLectura} />}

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

      {puedeCrear && !soloLectura && (
        <div className="bg-ink-0 border border-brand-10 rounded-md">
          <button type="button" onClick={() => setAbierto(v => !v)}
                  className="w-full flex items-center gap-2 px-4 py-3 text-sm font-medium text-ink-100 hover:bg-brand-10/40 transition-colors">
            {abierto ? <X className="w-4 h-4 text-ink-60" strokeWidth={2} aria-hidden />
                     : <Plus className="w-4 h-4 text-brand-100" strokeWidth={2} aria-hidden />}
            {abierto ? 'Cancelar' : 'Nueva evaluación'}
          </button>
          {abierto && (
            <div className="border-t border-brand-10 p-4 grid gap-3 sm:grid-cols-[2fr_1fr_auto] items-end">
              <label className="text-sm">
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
                <span className="block text-ink-60 mb-1">Período</span>
                <input className={INP} value={nueva.periodo} placeholder="2026-S1"
                       onChange={e => setNueva({ ...nueva, periodo: e.target.value })} />
              </label>
              <button type="button" onClick={crear} disabled={isPending}
                      className="px-4 py-2 rounded-sm bg-brand-100 text-ink-0 text-sm font-medium hover:bg-brand-hover disabled:opacity-50 transition-colors">
                {isPending ? 'Creando…' : 'Crear borrador'}
              </button>
              <p className="sm:col-span-3 text-xs text-ink-40">
                Nadie se evalúa a sí mismo: si aparecés en la lista, esa evaluación la tiene que crear
                otra persona.
              </p>
            </div>
          )}
        </div>
      )}

      {evaluaciones.length === 0 ? (
        <EstadoVacio
          icono={ClipboardList}
          titulo={soloLectura ? 'Sin evaluaciones anteriores.' : 'No hay evaluaciones.'}
          texto={soloLectura
            ? 'Las evaluaciones nuevas están en Mis evaluaciones.'
            : 'Se crea una por persona y período, y el colaborador la firma cuando la recibe.'}
        />
      ) : (
        <ul className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
          {evaluaciones.map(e => {
            const meta = ESTADO_META[e.estado]
            const abierta = expandida === e.id
            const esMia = !!e.colaborador_email &&
              e.colaborador_email.trim().toLowerCase() === miEmail.trim().toLowerCase()
            const puedoFirmar = esMia && e.estado === 'enviada' && !soloLectura
            const sinCompletar = soloLectura && e.estado !== 'firmada'
            // SÓLO las del evaluador: desde la autoevaluación esta lista trae dos columnas, y sin
            // el filtro los botones de la escala mostrarían marcada la nota que se puso la persona
            // como si la hubiera puesto su jefatura.
            const respondidas = new Map(
              e.respuestas.filter(r => r.origen === 'evaluador').map(r => [r.competencia_nombre, r]),
            )
            // El catálogo viene con la evaluación, resuelto para el puesto de la persona. Antes
            // había acá un respaldo al catálogo general, y ese respaldo era justamente lo que
            // escondía que la lista midiera contra el catálogo equivocado.
            const catalogo = e.catalogo

            return (
              <li key={e.id}>
                <div className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <button type="button" onClick={() => setExpandida(abierta ? null : e.id)}
                            className="flex items-start gap-2 text-left min-w-0 group">
                      {abierta ? <ChevronDown className="w-4 h-4 text-ink-40 mt-0.5 shrink-0" strokeWidth={2} aria-hidden />
                               : <ChevronRight className="w-4 h-4 text-ink-40 mt-0.5 shrink-0" strokeWidth={2} aria-hidden />}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-ink-100 group-hover:text-brand-100 transition-colors">
                            {e.colaborador}
                          </span>
                          <span className="text-xs text-ink-40 tabular-nums">{e.periodo}</span>
                          {/* En solo lectura nadie puede firmar: una enviada no está «pendiente de firma», está sin completar. */}
                          {!(sinCompletar && e.estado === 'enviada') && (
                            <span className={`text-xs px-2 py-0.5 rounded-full ${meta.chip}`}>{meta.label}</span>
                          )}
                          {sinCompletar && (
                            <span className="text-xs px-2 py-0.5 rounded-full border border-brand-20 text-ink-60">
                              Sin completar (flujo anterior)
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ink-40 mt-0.5 tabular-nums">
                          {e.progreso.respondidas} de {e.progreso.total} competencias
                          {e.evaluador_email && ` · evalúa ${e.evaluador_email}`}
                          {e.firmada_el && ` · firmada ${e.firmada_el.slice(0, 10)}`}
                        </p>
                      </div>
                    </button>

                    <div className="text-right shrink-0">
                      {e.global.ok ? (
                        <p className="text-sm text-ink-100 tabular-nums">
                          <strong>{e.global.valor}</strong>
                          <span className="text-ink-40"> de {ESCALA_MAX}</span>
                        </p>
                      ) : (
                        <p className="text-xs text-ink-40">
                          {e.global.motivo === 'sin_respuestas'
                            ? 'Sin calificar'
                            : 'Hay una calificación fuera de escala'}
                        </p>
                      )}
                    </div>
                  </div>

                  {abierta && (
                    <div className="mt-3 pl-6 space-y-3">
                      <p className="text-xs text-ink-40">{LEYENDA.join('   ·   ')}</p>

                      <ul className="space-y-1.5">
                        {catalogo.map(c => {
                          const r = respondidas.get(c.nombre)
                          const editable = e.estado === 'borrador' && puedeCrear && !soloLectura
                          return (
                            <li key={c.id} className="flex items-center justify-between gap-3 flex-wrap">
                              <span className="text-sm text-ink-60 min-w-0">
                                {c.nombre}
                                {c.peso !== 1 && (
                                  <span className="text-xs text-ink-40 tabular-nums"> · peso {c.peso}</span>
                                )}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {Array.from({ length: ESCALA_MAX - ESCALA_MIN + 1 }, (_, i) => i + ESCALA_MIN).map(n => (
                                  <button key={n} type="button" disabled={!editable || isPending}
                                          onClick={() => calificar(e.id, c.id, n)}
                                          aria-label={`${c.nombre}: ${n}`}
                                          aria-pressed={r?.calificacion === n}
                                          className={`w-7 h-7 rounded-sm text-xs tabular-nums border transition-colors ${
                                            r?.calificacion === n
                                              ? 'bg-brand-100 text-ink-0 border-brand-100'
                                              : 'border-brand-20 text-ink-60 hover:border-brand disabled:hover:border-brand-20'
                                          } disabled:opacity-60`}>
                                    {n}
                                  </button>
                                ))}
                              </div>
                            </li>
                          )
                        })}
                      </ul>

                      {/*
                        Las dos columnas. Se calcula acá con el módulo puro y con la MISMA política
                        que el servidor usó para decidir qué respuestas mandar: si la política
                        esconde la autoevaluación, `e.respuestas` no trae las del colaborador, y
                        este bloque dice que existe sin revelar ninguna nota.
                      */}
                      {politicaAuto.activa && (
                        <ComparacionEvaluacion
                          filas={compararRespuestas(e.respuestas, catalogo)}
                          mayores={mayoresDiferencias(compararRespuestas(e.respuestas, catalogo))}
                          velada={!veLaAutoevaluacion({
                            politica: politicaAuto,
                            esElEvaluado: esMia,
                            estadoEvaluacion: e.estado,
                          })}
                          autoevaluacionEnviada={e.autoevaluacion_enviada_el !== null}
                          soloLectura={soloLectura}
                        />
                      )}

                      {/* Las respuestas de competencias que ya no están en el catálogo. Se muestran
                          porque forman parte de la evaluación firmada, aunque no se puedan cambiar. */}
                      {e.respuestas.filter(r => !catalogo.some(c => c.nombre === r.competencia_nombre)).map(r => (
                        <p key={r.id} className="text-xs text-ink-40">
                          {r.competencia_nombre}: {r.calificacion} de {ESCALA_MAX}
                          <span className="ml-1">(competencia retirada del catálogo)</span>
                        </p>
                      ))}

                      {e.plan_accion && (
                        <p className="text-sm text-ink-60">
                          <span className="text-ink-40">Plan de acción: </span>{e.plan_accion}
                        </p>
                      )}
                      {e.comentario_evaluador && (
                        <p className="text-sm text-ink-60">
                          <span className="text-ink-40">Comentario del evaluador: </span>
                          {e.comentario_evaluador}
                        </p>
                      )}
                      {e.comentario_colaborador && (
                        <p className="text-sm text-ink-60">
                          <span className="text-ink-40">Comentario del colaborador: </span>
                          {e.comentario_colaborador}
                        </p>
                      )}

                      <div className="flex items-center gap-2 flex-wrap">
                        {e.estado === 'borrador' && puedeCrear && !soloLectura && (
                          <button type="button" onClick={() => enviar(e.id)}
                                  disabled={isPending || e.progreso.faltan.length > 0}
                                  className="min-h-11 md:min-h-0 text-xs px-2.5 py-1 rounded-sm bg-brand-100 text-ink-0 hover:bg-brand-hover disabled:opacity-50 transition-colors inline-flex items-center gap-1.5">
                            <Send className="w-3 h-3" strokeWidth={2} aria-hidden />
                            Enviar al colaborador
                          </button>
                        )}
                        {e.estado === 'borrador' && !soloLectura && e.progreso.faltan.length > 0 && (
                          <span className="text-xs text-ink-40">
                            Faltan: {e.progreso.faltan.join(', ')}
                          </span>
                        )}
                        {e.estado === 'borrador' && puedeBorrar && !soloLectura && (
                          <button type="button" onClick={() => borrar(e.id)} disabled={isPending}
                                  className="min-h-11 md:min-h-0 text-xs px-2.5 py-1 rounded-sm border border-brand-20 text-ink-60 hover:border-error-150 hover:text-error-150 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5">
                            <Trash2 className="w-3 h-3" strokeWidth={2} aria-hidden />
                            Borrar borrador
                          </button>
                        )}

                        {puedoFirmar && (firmando === e.id ? (
                          <div className="flex items-center gap-2 flex-1 min-w-[16rem]">
                            <input className={`${INP} text-xs py-1`} value={comentarioFirma} autoFocus
                                   placeholder="Tu comentario (opcional)"
                                   onChange={ev => setComentarioFirma(ev.target.value)} />
                            <button type="button" onClick={() => firmar(e.id)} disabled={isPending}
                                    className="min-h-11 md:min-h-0 text-xs px-2.5 py-1 rounded-sm bg-success-150 text-ink-0 hover:opacity-90 disabled:opacity-50 transition-opacity shrink-0">
                              Firmar
                            </button>
                            <button type="button" onClick={() => { setFirmando(null); setComentarioFirma('') }}
                                    className="min-h-11 md:min-h-0 text-xs px-2 py-1 text-ink-40 hover:text-ink-100 transition-colors shrink-0">
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setFirmando(e.id)}
                                  className="min-h-11 md:min-h-0 text-xs px-2.5 py-1 rounded-sm border border-success-150/40 text-success-150 hover:bg-success-10 transition-colors inline-flex items-center gap-1.5">
                            <PenLine className="w-3 h-3" strokeWidth={2} aria-hidden />
                            Firmar mi evaluación
                          </button>
                        ))}
                      </div>
                    </div>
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

/**
 * El panorama del conjunto: en qué estado están y cómo se reparten las notas.
 *
 * ── Por qué un histograma y no un promedio grande ──
 * Un equipo con la mitad en 5 y la mitad en 1 promedia 3, que es exactamente el número que
 * esconde el problema. El promedio está —es útil— pero abajo y en chico; lo que ocupa el espacio
 * es la distribución, que es lo que se mira para decidir algo.
 *
 * ── Y por qué las barras no llevan colores de "bueno" y "malo" ──
 * Porque MPL no definió esa escala. Pintar el 5 de verde y el 1 de rojo sería el sistema
 * inventando una rúbrica, que es lo mismo que no hacer con los parámetros de incapacidad. Las
 * barras son de un solo color y la leyenda de la escala, que sí está escrita, vive en el
 * formulario donde se califica.
 */
function Panorama({ panorama, soloLectura }: { panorama: ReturnType<typeof panoramaDesempeno>; soloLectura: boolean }) {
  const pico = Math.max(1, ...panorama.histograma)
  const total = panorama.porEstado.reduce((n, e) => n + e.cuantas, 0)

  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md p-4 grid gap-5 sm:grid-cols-[1fr_auto]">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60 mb-2">
          Distribución de calificaciones
        </h2>
        <div className="flex items-end gap-1.5 h-24">
          {panorama.histograma.map((cuantas, i) => {
            const nota = ESCALA_MIN + i
            return (
              <div key={nota} className="flex-1 flex flex-col items-center justify-end gap-1">
                <span className="text-[11px] text-ink-60 tabular-nums">{cuantas || ''}</span>
                <div
                  className="w-full bg-brand-60 rounded-t-sm min-h-[2px] transition-[height]"
                  style={{ height: `${(cuantas / pico) * 100}%` }}
                  role="img"
                  aria-label={`${cuantas} ${cuantas === 1 ? 'evaluación' : 'evaluaciones'} en ${nota}`}
                />
                <span className="text-[11px] text-ink-40 tabular-nums">{nota}</span>
              </div>
            )
          })}
        </div>
        <p className="text-xs text-ink-40 mt-2">
          {panorama.promedio === null ? (
            'Todavía no hay ninguna evaluación con calificación.'
          ) : (
            <>
              Promedio <strong className="text-ink-100 tabular-nums">
                {panorama.promedio.toFixed(1)}
              </strong> de {ESCALA_MAX}
              {panorama.sinCalificar.cuantas > 0 && (
                <span className="text-warning-150">
                  {' · '}{panorama.sinCalificar.cuantas} sin calificar
                </span>
              )}
            </>
          )}
        </p>
      </div>

      <div className="sm:w-52">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60 mb-2">
          En qué van
        </h2>
        <ul className="space-y-1.5">
          {panorama.porEstado.map(e => {
            const meta = ESTADO_META[e.estado as EstadoEvaluacion]
            // En solo lectura nadie puede firmar: una enviada no está «pendiente de firma», está sin completar.
            const etiqueta = soloLectura && e.estado === 'enviada'
              ? 'Sin completar (flujo anterior)'
              : (meta?.label ?? e.estado)
            return (
              <li key={e.estado} className="text-xs">
                <div className="flex items-center justify-between gap-2 text-ink-60">
                  <span className="truncate">{etiqueta}</span>
                  <span className="tabular-nums text-ink-100 font-medium">{e.cuantas}</span>
                </div>
                <div className="h-1.5 bg-brand-10 rounded-full mt-0.5 overflow-hidden">
                  <div className={`h-full rounded-full ${meta?.barra ?? 'bg-ink-40'}`}
                       style={{ width: `${total === 0 ? 0 : (e.cuantas / total) * 100}%` }} />
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
