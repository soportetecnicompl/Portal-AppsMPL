'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { MessageSquare, Send, Trash2 } from 'lucide-react'
import { LIMITE_COMENTARIO } from '@/lib/rrhh/edicion'
import type { Comentario } from '@/lib/rrhh/comentarios-server'
import {
  borrarComentario, comentarIncapacidad, comentarSolicitud,
} from '@/lib/rrhh/comentarios-actions'
import { comentarTramite } from '@/lib/rrhh/tramites/tramites-actions'

/**
 * El hilo de comentarios de una solicitud, de una incapacidad o de un trámite (en un trámite
 * comentan solo la persona dueña y RRHH: lo decide `comentarTramite`).
 *
 * ── Uno solo para las dos ──
 * La conversación es la misma cosa en los dos casos: alguien pregunta, alguien contesta, y la
 * decisión queda con su porqué. Duplicar el componente habría dejado dos formularios que validan
 * lo mismo y dos formas de mostrar la misma lista.
 *
 * Lo único que cambia es a qué acción escribe, y eso entra por `sobre`. La acción se elige acá y
 * no se recibe por prop para que el componente no pueda apuntar a una escritura arbitraria.
 *
 * ── Quién puede escribir ──
 * Cualquiera cuyo alcance llegue a la fila — lo comprueba la acción, no esta pantalla. Acá no hay
 * un `puedeComentar`: esconder la caja de texto no protege nada, y mostrarla a quien la acción va a
 * rechazar es un error que se ve al primer intento. Lo que sí se esconde es el botón de borrar de
 * los comentarios ajenos, porque ahí sí hay una regla —sólo el autor— y ofrecerla sería mentir.
 */
interface Props {
  sobre:
    | { tipo: 'solicitud'; id: string }
    | { tipo: 'incapacidad'; id: string }
    | { tipo: 'tramite'; id: string }
  comentarios: Comentario[]
  miEmail: string
  /** Texto del recuadro cuando el hilo está vacío. Cambia entre una solicitud y una incapacidad. */
  vacio?: string
}

export function HiloComentarios({ sobre, comentarios, miEmail, vacio }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [texto, setTexto] = useState('')
  const [error, setError] = useState<string | null>(null)

  function enviar() {
    const limpio = texto.trim()
    if (!limpio) return
    setError(null)
    startTransition(async () => {
      const r = sobre.tipo === 'solicitud'
        ? await comentarSolicitud(sobre.id, limpio)
        : sobre.tipo === 'incapacidad'
          ? await comentarIncapacidad(sobre.id, limpio)
          : await comentarTramite(sobre.id, limpio)
      if (!r.ok) { setError(r.error); return }
      setTexto('')
      router.refresh()
    })
  }

  function borrar(id: string) {
    startTransition(async () => {
      const r = await borrarComentario(id)
      if (!r.ok) { setError(r.error); return }
      router.refresh()
    })
  }

  const restantes = LIMITE_COMENTARIO - texto.trim().length

  return (
    <div className="mt-2 border-t border-brand-10 pt-2.5 space-y-2">
      {comentarios.length === 0 ? (
        <p className="text-xs text-ink-40 flex items-center gap-1.5">
          <MessageSquare className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
          {vacio ?? 'Todavía no hay comentarios.'}
        </p>
      ) : (
        <ul className="space-y-1.5">
          {comentarios.map(c => {
            const mio = c.autor_email === miEmail
            return (
              <li key={c.id} className="group flex items-start gap-2 text-xs">
                <span className={`shrink-0 w-1 self-stretch rounded-full ${
                  mio ? 'bg-brand-60' : 'bg-brand-10'
                }`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-ink-100 leading-relaxed whitespace-pre-wrap break-words">
                    {c.texto}
                  </p>
                  <p className="text-ink-40 mt-0.5">
                    {mio ? 'Vos' : c.autor_email} · {c.created_at.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>
                {mio && (
                  <button type="button" onClick={() => borrar(c.id)} disabled={isPending}
                          aria-label="Borrar mi comentario"
                          className="shrink-0 p-1 text-ink-40 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-error-150 transition-all disabled:opacity-50">
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {error && <p className="text-xs text-error-150 leading-relaxed">{error}</p>}

      <div className="flex items-start gap-1.5">
        <textarea
          value={texto}
          onChange={e => setTexto(e.target.value)}
          rows={1}
          placeholder="Escribí un comentario…"
          aria-label="Nuevo comentario"
          className="flex-1 px-2 py-1.5 rounded-sm border border-brand-20 bg-page text-xs text-ink-100 outline-none focus:border-brand transition-colors resize-y min-h-[2rem]"
        />
        <button type="button" onClick={enviar} disabled={isPending || !texto.trim()}
                aria-label="Enviar comentario"
                className="shrink-0 p-1.5 rounded-sm bg-brand-100 text-ink-0 hover:bg-brand-hover disabled:opacity-40 transition-colors">
          <Send className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
        </button>
      </div>
      {/*
        El contador aparece sólo cerca del tope. Mostrarlo siempre convierte una caja de comentario
        en un formulario con reglas; mostrarlo tarde deja a alguien escribiendo de más sin avisar.
      */}
      {restantes < 200 && (
        <p className={`text-[11px] tabular-nums ${restantes < 0 ? 'text-error-150' : 'text-ink-40'}`}>
          {restantes < 0
            ? `Te pasaste por ${-restantes} caracteres`
            : `${restantes} caracteres restantes`}
        </p>
      )}
    </div>
  )
}
