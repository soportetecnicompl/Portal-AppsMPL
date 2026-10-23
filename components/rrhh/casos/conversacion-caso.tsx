'use client'
import { useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { responderMiCaso, responderPorCodigo } from '@/lib/rrhh/casos/casos-actions'
import { ESTADO_CASO_META, TIPO_CASO_META, type CasoParaReportante } from '@/lib/rrhh/casos/tipos'
import { fechaLarga } from '@/lib/rrhh/tramites/marcadores'
import { Button } from '@/components/ui/button'

export type ModoConversacion = { tipo: 'con_nombre'; casoId: string } | { tipo: 'codigo'; codigo: string }

const INP = 'w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 outline-none focus:border-brand transition-colors min-h-24'
// El mismo texto genérico que da la acción cuando algo falla: no se inventa uno que diga más.
const FALLO = 'No se pudo enviar tu mensaje, inténtalo de nuevo'

/**
 * El caso visto por quien lo reportó: estado, los mensajes CON él/ella en el orden de `n` y, si el caso
 * sigue abierto, la caja para responder. Los mensajes de RRHH dicen "Recursos Humanos", nunca quién
 * los escribió (la vista ya no trae autor).
 *
 * Con código, el código llega como prop desde el estado del cliente y va solo a la acción: nunca a la
 * URL, ni a localStorage, ni a un registro. Ese caso no se puede recargar por la URL: tras enviar se
 * llama a `alResponder`, que vuelve a leer el caso y dice si la conversación quedó al día; si no
 * (o no hay `alResponder`), el aviso dice que el mensaje se verá la próxima vez. Con nombre se
 * refresca la página.
 *
 * Un error se muestra tal cual lo devuelve la acción y deja el texto escrito en su lugar. El aviso
 * role="status" está siempre montado (solo cambia su texto) para que el lector de pantalla lo anuncie.
 */
export function ConversacionCaso({ caso, modo, alResponder }: {
  caso: CasoParaReportante
  modo: ModoConversacion
  alResponder?: () => Promise<boolean>
}) {
  const id = useId()
  const router = useRouter()
  const [texto, setTexto] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviado, setEnviado] = useState<'al_dia' | 'pendiente' | null>(null)
  const [isPending, startTransition] = useTransition()
  const enviando = useRef(false)

  const mensajes = [...caso.mensajes].sort((a, b) => a.n - b.n)
  const vacio = texto.trim() === ''

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (vacio || enviando.current) return
    enviando.current = true
    setError(null)
    setEnviado(null)
    startTransition(async () => {
      try {
        const r = modo.tipo === 'con_nombre'
          ? await responderMiCaso(modo.casoId, texto)
          : await responderPorCodigo(modo.codigo, texto)
        if (!r.ok) {
          setError(r.error)
          return
        }
        setTexto('')
        if (modo.tipo === 'con_nombre') {
          setEnviado('al_dia')
          router.refresh()
          return
        }
        // El mensaje ya se guardó: si releer el caso falla, no es un error de envío.
        const alDia = alResponder ? await alResponder().catch(() => false) : false
        setEnviado(alDia ? 'al_dia' : 'pendiente')
      } catch {
        setError(FALLO)
      } finally {
        enviando.current = false
      }
    })
  }

  return (
    <div className="space-y-5">
      <div className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-sm font-medium text-ink-100">{TIPO_CASO_META[caso.tipo].label}</span>
          <span className="text-xs font-medium text-brand-100">{ESTADO_CASO_META[caso.estado].label}</span>
        </div>
        <p className="text-xs text-ink-60">Reportado el {fechaLarga(caso.creadoDia)}</p>
      </div>

      <section aria-labelledby={`${id}-mensajes`} className="space-y-3">
        <h2 id={`${id}-mensajes`} className="text-sm font-semibold text-ink-100">Mensajes</h2>
        {mensajes.length === 0 ? (
          <p className="text-sm text-ink-60">Todavía no hay mensajes en este caso.</p>
        ) : (
          <ol aria-labelledby={`${id}-mensajes`} className="space-y-2">
            {mensajes.map(msj => (
              <li key={msj.n}
                  className={`rounded-md border px-4 py-3 ${msj.de === 'tu' ? 'bg-page border-brand-20' : 'bg-ink-0 border-brand-10'}`}>
                <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span className="font-semibold text-ink-100">{msj.de === 'rrhh' ? 'Recursos Humanos' : 'Tú'}</span>
                  <span className="text-ink-60">{fechaLarga(msj.dia)}</span>
                </p>
                <p className="text-sm text-ink-100 mt-1 whitespace-pre-wrap break-words">{msj.texto}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {caso.puedeResponder ? (
        <form onSubmit={enviar} className="space-y-3">
          <div>
            <label htmlFor={`${id}-respuesta`} className="block text-xs text-ink-60 mb-1">Tu respuesta</label>
            <textarea id={`${id}-respuesta`} className={INP} value={texto}
                      onChange={e => { setTexto(e.target.value); setEnviado(null) }} />
          </div>
          {error && <p role="alert" className="text-sm text-error-150">{error}</p>}
          <div className="flex justify-end">
            <Button tamano="md" type="submit" className="min-h-11 md:min-h-0 w-full sm:w-auto"
                    cargando={isPending} disabled={vacio || isPending}>
              Enviar
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-ink-60">Este caso está cerrado: ya no se puede responder.</p>
      )}
      {/* Vacío no suma el margen de space-y; `!` porque el selector de space-y tiene más especificidad. */}
      <p role="status" className="text-sm text-ink-60 empty:!mt-0">
        {enviado === 'al_dia' && 'Tu mensaje se envió a Recursos Humanos.'}
        {enviado === 'pendiente' && 'Tu mensaje se envió a Recursos Humanos. Lo verás la próxima vez que entres con tu código.'}
      </p>
    </div>
  )
}
