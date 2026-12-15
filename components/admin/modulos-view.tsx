'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PortalIcon } from '@/components/portal-icon'
import { Insignia } from '@/components/ui/insignia'
import { setModuloHabilitado } from '@/lib/portal-admin/modulos-actions'
import type { PortalIconName } from '@/lib/portales'

export interface FilaVista {
  id: string
  nombre: string
  descripcion: string
  icon: PortalIconName
  habilitado: boolean
  /** Módulo que todavía no existe (Nómina, Inventario): apagado, ni se pinta en la pantalla principal. */
  sinConstruir?: boolean
  /** Es uno de los tres de Seguros y Seguros está apagado: no abre aunque su propio interruptor esté encendido. */
  apagadoPorSeguros?: boolean
  actualizadoPor: string | null
  actualizadoEl: string | null
}

/**
 * La lista de módulos con su interruptor. Cada interruptor es un `role="switch"`: lo lee un lector
 * de pantalla como "Reclamos, activado". Al apagar un módulo se pide confirmación, porque deja de
 * abrir para todo el mundo; encenderlo no la pide.
 */
export function ModulosView({ filas }: { filas: FilaVista[] }) {
  const router = useRouter()
  const [pendiente, empezar] = useTransition()
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState<string | null>(null)

  function cambiar(f: FilaVista, habilitar: boolean) {
    setError(null)
    setOcupado(f.id)
    setConfirmando(null)
    empezar(async () => {
      const r = await setModuloHabilitado(f.id, habilitar)
      if (r.error) setError(r.error)
      else router.refresh()
      setOcupado(null)
    })
  }

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-sm text-error-150 bg-error-10 rounded-sm px-4 py-2.5">{error}</p>
      )}
      <ul className="bg-ink-0 border border-brand-10 rounded-md shadow-2 divide-y divide-brand-10">
        {filas.map(f => (
          <li key={f.id} className="flex items-center gap-4 px-5 py-4">
            <span className={`w-11 h-11 rounded-full grid place-items-center shrink-0 ${f.habilitado ? 'bg-accent-20 text-brand-100' : 'bg-brand-10 text-brand-40'}`}>
              <PortalIcon name={f.icon} className="w-5 h-5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-sm text-brand-100">{f.nombre}</span>
                {!f.habilitado && <Insignia variante="aviso">Deshabilitado</Insignia>}
                {f.habilitado && f.apagadoPorSeguros && <Insignia variante="aviso">Apagado con Seguros</Insignia>}
                {f.sinConstruir && <Insignia variante="neutro">Aún no existe</Insignia>}
              </div>
              <p className="text-xs text-ink-60 mt-0.5 leading-relaxed">{f.descripcion}</p>
              {!f.habilitado && f.actualizadoPor && (
                <p className="text-xs text-ink-40 mt-0.5">
                  Lo deshabilitó {f.actualizadoPor}{f.actualizadoEl ? ` el ${f.actualizadoEl.slice(0, 10)}` : ''}.
                </p>
              )}
            </div>

            {confirmando === f.id ? (
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-ink-60 hidden sm:inline">¿Deshabilitar para todos?</span>
                <button type="button" onClick={() => cambiar(f, false)} className="text-xs font-semibold text-ink-0 bg-error-100 hover:bg-error-150 rounded-sm px-3 py-1.5">
                  Sí, deshabilitar
                </button>
                <button type="button" onClick={() => setConfirmando(null)} className="text-xs font-semibold text-ink-60 hover:text-brand-100 px-2 py-1.5">
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                role="switch"
                aria-checked={f.habilitado}
                aria-label={`${f.nombre}: ${f.habilitado ? 'habilitado' : 'deshabilitado'}`}
                disabled={pendiente && ocupado === f.id}
                onClick={() => (f.habilitado ? setConfirmando(f.id) : cambiar(f, true))}
                className={`relative w-11 h-6 rounded-full shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${f.habilitado ? 'bg-accent' : 'bg-ink-40'}`}
              >
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-ink-0 shadow-2 transition-transform ${f.habilitado ? 'translate-x-5' : ''}`} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
