'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleCheck, Send, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import { responderPulse } from '@/lib/rrhh/pulse/pulse-actions'
import { MAX_MENSAJE_CONTACTO, MAX_TEXTO_RESPUESTA, type EncuestaParaResponder } from '@/lib/rrhh/pulse/tipos'

/**
 * Responder una encuesta Pulse.
 *
 * ── Lo que se dice antes de responder ──
 * Que es anónima y qué significa: sin nombre, sin hora, y solo en grupos de 5 o más. Y, si la
 * persona marca la casilla de contacto, que ESO sí va con su nombre y solo lo ve RRHH. Decirlo en
 * la pantalla es parte del diseño: una encuesta de clima en la que la gente no confía no mide nada.
 * Y no se promete más de lo que el sistema hace.
 *
 * ── Lo que se manda ──
 * Pregunta y valor, nada más. El nombre de la persona lo pone el servidor desde la sesión, para la
 * participación, y nunca llega a las respuestas: esta vista no recibe ni conoce quién es.
 */

const ESCALA = [1, 2, 3, 4, 5]
const ENPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-base md:text-sm text-ink-100 outline-none focus:border-brand'
const OPCION = 'w-11 h-11 md:w-9 md:h-9 inline-flex items-center justify-center rounded-sm border text-sm cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-brand'
const OPCION_ELEGIDA = 'bg-accent text-ink-0 border-accent'
const OPCION_LIBRE = 'bg-ink-0 text-ink-100 border-brand-20 hover:bg-brand-10'

const MENSAJE_CONTACTO_VACIO = 'Escribe cómo quieres que te contacten'

export function ResponderPulseView({ encuestas }: { encuestas: EncuestaParaResponder[] }) {
  // Las confirmaciones viven acá, no en cada encuesta: al responder, la acción revalida y la página
  // vuelve SIN esa encuesta, así que su componente se desmonta y perdería su estado. Este padre sí
  // sobrevive al refresh.
  const [enviadas, setEnviadas] = useState<{ id: string; nombre: string }[]>([])
  const ids = new Set(enviadas.map(e => e.id))
  const abiertas = encuestas.filter(e => !ids.has(e.id))

  if (abiertas.length === 0 && enviadas.length === 0) {
    return (
      <EstadoVacio
        icono={CircleCheck}
        titulo="No tienes encuestas Pulse pendientes"
        texto="Cuando RRHH abra una para tu grupo, aparecerá aquí y en tu Inicio."
      />
    )
  }
  return (
    <div className="space-y-5">
      {enviadas.map(e => (
        <EstadoVacio
          key={e.id}
          icono={CircleCheck}
          titulo={`Gracias, tu respuesta a «${e.nombre}» quedó registrada`}
          texto="Es anónima: tus respuestas no se vinculan contigo y solo se ven en grupos de 5 personas o más."
        />
      ))}
      {abiertas.map(e => (
        <Encuesta
          key={e.id}
          encuesta={e}
          alEnviar={() => setEnviadas(x => [...x, { id: e.id, nombre: e.nombre }])}
        />
      ))}
    </div>
  )
}

function Encuesta({ encuesta, alEnviar }: { encuesta: EncuestaParaResponder; alEnviar: () => void }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [valores, setValores] = useState<Record<number, number>>({})
  const [textos, setTextos] = useState<Record<number, string>>({})
  const [pedirContacto, setPedirContacto] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const [error, setError] = useState<string | null>(null)

  const obligatorias = encuesta.preguntas.filter(p => p.tipo === 'escala' || p.tipo === 'enps')
  const completa = obligatorias.every(p => valores[p.orden] !== undefined)

  function enviar(ev: React.FormEvent) {
    ev.preventDefault()
    if (isPending || !completa) return
    // Mismo mensaje que el servidor: si pide contacto, tiene que decir cómo. Se frena acá para no
    // gastar el envío (una sola oportunidad) en algo que el servidor rechazaría.
    if (pedirContacto && !mensaje.trim()) { setError(MENSAJE_CONTACTO_VACIO); return }
    setError(null)
    const respuestas = encuesta.preguntas.flatMap((p): { orden: number; valor?: number; texto?: string }[] => {
      if (p.tipo === 'escala' || p.tipo === 'enps') return [{ orden: p.orden, valor: valores[p.orden]! }]
      const texto = (textos[p.orden] ?? '').trim()
      if (p.tipo === 'abierta' && texto) return [{ orden: p.orden, texto }]
      return []
    })
    startTransition(async () => {
      const r = await responderPulse({
        rondaId: encuesta.id,
        respuestas,
        contacto: { pedir: pedirContacto, mensaje: pedirContacto ? mensaje : '' },
      })
      if (!r.ok) { setError(r.error); return }
      alEnviar()
      router.refresh()
    })
  }

  return (
    <form onSubmit={enviar} noValidate aria-label={encuesta.nombre} className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100">{encuesta.nombre}</h2>
        <p className="text-xs text-ink-60 mt-0.5">Cierra el {encuesta.cierra}</p>
        <p className="text-xs text-ink-60 mt-2 flex items-start gap-1.5 max-w-2xl leading-relaxed">
          <ShieldCheck className="w-3.5 h-3.5 text-success-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          Es anónima: tus respuestas se guardan sin tu nombre y sin la hora, no se vinculan contigo y solo se ven en grupos de 5 personas o más.
        </p>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 px-4 py-2.5 text-sm border-b bg-error-10 text-error-150 border-error-150/25">
          <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
          {error}
        </div>
      )}

      <div className="px-4 py-4 space-y-5">
        {encuesta.preguntas.map(p => {
          if (p.tipo === 'escala' || p.tipo === 'enps') {
            const opciones = p.tipo === 'escala' ? ESCALA : ENPS
            return (
              <fieldset key={p.orden} className="space-y-2">
                <legend className="text-sm text-ink-100 font-medium">{p.texto}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {opciones.map(v => (
                    <label key={v} className={`${OPCION} ${valores[p.orden] === v ? OPCION_ELEGIDA : OPCION_LIBRE}`}>
                      <input
                        type="radio"
                        className="sr-only"
                        name={`p-${encuesta.id}-${p.orden}`}
                        value={v}
                        checked={valores[p.orden] === v}
                        onChange={() => setValores(x => ({ ...x, [p.orden]: v }))}
                      />
                      {v}
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-ink-40">
                  {p.tipo === 'escala' ? '1 = muy en desacuerdo · 5 = muy de acuerdo' : '0 = nada probable · 10 = muy probable'}
                </p>
              </fieldset>
            )
          }

          if (p.tipo === 'abierta') {
            return (
              <div key={p.orden} className="space-y-1.5">
                <p className="text-sm text-ink-100 font-medium">
                  {p.texto} <span className="text-xs text-ink-40 font-normal">(opcional)</span>
                </p>
                <textarea
                  aria-label={p.texto}
                  className={`${INP} min-h-20`}
                  maxLength={MAX_TEXTO_RESPUESTA}
                  value={textos[p.orden] ?? ''}
                  onChange={e => setTextos(x => ({ ...x, [p.orden]: e.target.value }))}
                />
              </div>
            )
          }

          return (
            <div key={p.orden} className="space-y-2 border-t border-brand-10 pt-4">
              <label className="flex items-start gap-2 text-sm text-ink-100">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={pedirContacto}
                  onChange={e => setPedirContacto(e.target.checked)}
                />
                {p.texto}
              </label>
              {pedirContacto && (
                <>
                  <p className="text-xs text-warning-150 leading-relaxed max-w-2xl">
                    Esta solicitud va con tu nombre y solo lo ve RRHH. Tus respuestas de arriba siguen siendo anónimas: no se unen con ella.
                  </p>
                  <p className="text-xs text-ink-60">Mensaje para RRHH (obligatorio): dinos cómo quieres que te contacten.</p>
                  <textarea
                    aria-label="Mensaje para RRHH"
                    aria-required
                    required
                    className={`${INP} min-h-16`}
                    maxLength={MAX_MENSAJE_CONTACTO}
                    value={mensaje}
                    onChange={e => setMensaje(e.target.value)}
                  />
                </>
              )}
            </div>
          )
        })}
      </div>

      <div className="px-4 py-3 border-t border-brand-10 flex items-center justify-between gap-3">
        <p className="text-xs text-ink-40">Una vez enviada, no se puede cambiar.</p>
        <Button
          type="submit"
          cargando={isPending}
          disabled={!completa}
          icono={<Send className="w-4 h-4" strokeWidth={2} aria-hidden />}
        >
          Enviar respuestas
        </Button>
      </div>
    </form>
  )
}
