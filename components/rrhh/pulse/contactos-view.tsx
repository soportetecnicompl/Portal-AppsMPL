'use client'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Inbox, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fechaCorta } from '@/lib/formato'
import { atenderContactoPulse } from '@/lib/rrhh/pulse/admin-actions'
import type { ContactoPulse } from '@/lib/rrhh/pulse/resultados-server'

/**
 * Las solicitudes de contacto del Pulse. Llegan CON nombre porque la persona lo pidió en una casilla
 * aparte; no se cruzan con sus respuestas, que siguen siendo anónimas. Solo las ve RRHH: la página
 * ni siquiera las lee para una jefatura.
 */
export function ContactosView({ contactos }: { contactos: ContactoPulse[] }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const enCurso = useRef(false)
  const [error, setError] = useState<string | null>(null)

  function atender(id: string) {
    if (enCurso.current) return
    enCurso.current = true
    setError(null)
    startTransition(async () => {
      try {
        const r = await atenderContactoPulse(id)
        if (!r.ok) { setError(r.error); return }
        router.refresh()
      } catch {
        setError('No se pudo marcar la solicitud. Inténtalo de nuevo en un momento.')
      } finally {
        enCurso.current = false
      }
    })
  }

  return (
    <section aria-label="Solicitudes de contacto" className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-subtitle text-brand-100 flex items-center gap-1.5">
          <Inbox className="w-4 h-4 text-brand-60" strokeWidth={2} aria-hidden />
          Solicitudes de contacto
        </h2>
        <p className="text-xs text-ink-60 mt-0.5 max-w-2xl">
          Llegan con nombre porque la persona lo pidió. No se cruzan con sus respuestas, que siguen siendo anónimas.
        </p>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 px-4 py-2.5 text-sm border-b bg-error-10 text-error-150 border-error-150/25">
          <TriangleAlert className="w-4 h-4 shrink-0" strokeWidth={2} aria-hidden />
          {error}
        </div>
      )}

      {contactos.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-60">No hay solicitudes de contacto.</p>
      ) : (
        <ul className="divide-y divide-brand-10">
          {contactos.map(c => (
            <li key={c.id} aria-label={c.persona} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-ink-100 font-medium">{c.persona}</p>
                {/* `creado` es un día 'AAAA-MM-DD' de Honduras: al mediodía UTC no se corre de día. */}
                <p className="text-xs text-ink-60">{c.ronda} · {fechaCorta(`${c.creado}T12:00:00Z`)}</p>
                {c.mensaje && <p className="text-sm text-ink-100 mt-1.5 whitespace-pre-wrap max-w-2xl">{c.mensaje}</p>}
              </div>
              {c.estado === 'nuevo' ? (
                <Button variante="secundario" tamano="sm" disabled={isPending} onClick={() => atender(c.id)}>
                  Marcar atendida
                </Button>
              ) : (
                <p className="text-xs text-ink-40">Atendida por {c.atendidoPor}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
