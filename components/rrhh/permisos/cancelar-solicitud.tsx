'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { cancelarGuiada } from '@/lib/rrhh/permisos-guiado/etapas-actions'
import { resolverSolicitud } from '@/lib/rrhh/solicitudes-actions'
import { Button } from '@/components/ui/button'

/**
 * Cancelar una solicitud, con confirmación. Solo se pinta donde el servidor ya decidió que se puede
 * (y la acción lo vuelve a validar): `flujo` 2 va por `cancelarGuiada`, `flujo` 1 por la vía de
 * siempre. El error de la acción se muestra tal cual.
 */
export function CancelarSolicitud({ solicitudId, flujo }: { solicitudId: string; flujo: 1 | 2 }) {
  const router = useRouter()
  const [confirmando, setConfirmando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function cancelar() {
    setError(null)
    startTransition(async () => {
      const r = flujo === 2 ? await cancelarGuiada(solicitudId) : await resolverSolicitud(solicitudId, 'cancelada')
      if (!r.ok) { setError(r.error); return }
      setConfirmando(false)
      router.refresh()
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-2 basis-full md:basis-auto">
      {confirmando ? (
        <>
          <span className="text-xs text-ink-60">¿Cancelar esta solicitud?</span>
          <Button tamano="tactil" variante="destructivo" onClick={cancelar} disabled={isPending} cargando={isPending}>
            Sí, cancelar
          </Button>
          <Button tamano="tactil" variante="secundario" onClick={() => { setConfirmando(false); setError(null) }}
            disabled={isPending}>
            No
          </Button>
        </>
      ) : (
        <Button tamano="tactil" variante="secundario" onClick={() => setConfirmando(true)}
          aria-label="Cancelar esta solicitud">
          Cancelar
        </Button>
      )}
      {error && <p role="alert" className="basis-full text-sm text-error-150">{error}</p>}
    </div>
  )
}
