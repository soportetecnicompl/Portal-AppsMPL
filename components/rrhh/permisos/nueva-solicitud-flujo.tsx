'use client'

import { useState, type ReactNode } from 'react'
import type { OpcionesGuiadas } from '@/lib/rrhh/permisos-guiado/guiadas-actions'
import type { TipoGuiado } from '@/lib/rrhh/permisos-guiado/etapas'
import { TarjetasTipo } from './tarjetas-tipo'

/**
 * Los pasos de la solicitud guiada. El estado del paso vive acá; el paso 2 (fechas, horas y
 * motivo) es de la Task 9 y entra por `renderPaso2`: recibe el tipo elegido y la función que
 * vuelve al paso 1. Mientras no se pase, se muestra un marcador mínimo.
 *
 * Esta pantalla no muestra ni recibe el nombre del colaborador: la persona es la de la sesión.
 */
export function NuevaSolicitudFlujo({ opciones, renderPaso2 }: {
  opciones: OpcionesGuiadas
  renderPaso2?: (tipo: TipoGuiado, volver: () => void) => ReactNode
}) {
  const [tipo, setTipo] = useState<TipoGuiado | null>(null)
  const volver = () => setTipo(null)

  if (tipo === null) {
    return (
      <section aria-labelledby="paso-1" className="space-y-4">
        <h2 id="paso-1" className="text-sm font-medium text-ink-100">¿Qué necesitas?</h2>
        <TarjetasTipo tipos={opciones.tiposDisponibles} onElegir={setTipo} />
      </section>
    )
  }
  return renderPaso2 ? renderPaso2(tipo, volver) : <PasoDosPendiente tipo={tipo} volver={volver} />
}

/** Marcador del paso 2: la Task 9 lo reemplaza pasando `renderPaso2`. */
function PasoDosPendiente({ tipo, volver }: { tipo: TipoGuiado; volver: () => void }) {
  return (
    <section data-testid="paso-2" className="space-y-4">
      <h2 className="text-sm font-medium text-ink-100">Paso 2</h2>
      <p className="text-sm text-ink-60">{tipo}</p>
      <button type="button" onClick={volver}
        className="min-h-11 md:min-h-0 px-3.5 py-2 rounded-sm border border-brand-10 text-sm text-ink-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-100">
        Volver
      </button>
    </section>
  )
}
