'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { TriangleAlert } from 'lucide-react'
import { habilitarGestor } from '@/lib/plantillas/gestores-actions'
import type { Gestor } from '@/lib/plantillas/gestores-server'

/**
 * El panel del administrador: quién, además de él, puede editar y aplicar las plantillas de la
 * empresa. Solo lo renderiza la página para `admin_rrhh` y con una empresa elegida; la acción
 * `habilitarGestor` vuelve a comprobar ambas cosas en el servidor.
 *
 * El interruptor no cambia hasta que el servidor confirma: si rechaza, queda como estaba y el motivo
 * sale en un `role="alert"`.
 */
export function PanelGestores({ gestores, error }: { gestores: Gestor[]; error?: string }) {
  const router = useRouter()
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [falla, setFalla] = useState<string | null>(null)

  async function cambiar(g: Gestor) {
    setOcupado(g.email)
    setFalla(null)
    try {
      const r = await habilitarGestor(g.email, !g.habilitado)
      if (!r.ok) { setFalla(r.error); return }
      router.refresh()
    } catch {
      setFalla('No se pudo completar la acción. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setOcupado(null)
    }
  }

  const mensaje = error ?? falla

  return (
    <section aria-label="Gestores de plantillas" className="bg-ink-0 border border-brand-10 rounded-md">
      <header className="px-4 py-3 border-b border-brand-10">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">Gestores de plantillas</h2>
        <p className="text-xs text-ink-40 mt-0.5">
          Un gestor habilitado (analistas y jefaturas de RRHH) puede editar y aplicar plantillas de esa
          empresa. Los administradores de RRHH siempre pueden.
        </p>
      </header>

      {mensaje && (
        <p className="px-4 py-3 text-sm text-error-150 flex items-start gap-2" role="alert">
          <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          {mensaje}
        </p>
      )}

      {gestores.length === 0 ? (
        !error && <p className="px-4 py-4 text-sm text-ink-60">No hay otros usuarios de RRHH a quienes habilitar.</p>
      ) : (
        <ul className="divide-y divide-brand-10">
          {gestores.map(g => (
            <li key={g.email} className="px-4 py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-100 truncate">{g.nombre || g.email}</p>
                <p className="text-xs text-ink-60 truncate">{g.email}</p>
              </div>
              <button type="button" role="switch" aria-checked={g.habilitado}
                aria-label={`Permitir a ${g.nombre || g.email} gestionar plantillas`}
                disabled={ocupado !== null} onClick={() => cambiar(g)}
                className={`relative shrink-0 w-11 h-6 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-60 ${
                  g.habilitado ? 'bg-brand-hover' : 'bg-ink-20'}`}>
                <span aria-hidden className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-ink-0 shadow transition-transform ${
                  g.habilitado ? 'translate-x-5' : ''}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
