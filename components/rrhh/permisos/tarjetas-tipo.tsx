'use client'

import { useId, type ComponentType } from 'react'
import { Clock, Home, MapPin, Palmtree } from 'lucide-react'
import type { TipoGuiado } from '@/lib/rrhh/permisos-guiado/etapas'

type Icono = ComponentType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>

/** Lo que dice cada tarjeta. El ícono va solo, sin círculo ni caja de color detrás. */
const TARJETAS: Record<TipoGuiado, { titulo: string; ayuda: string; Icono: Icono }> = {
  vacaciones: { titulo: 'Vacaciones', ayuda: 'Días libres', Icono: Palmtree },
  home_office: { titulo: 'Home Office', ayuda: 'Trabajar desde casa', Icono: Home },
  diligencia_personal: { titulo: 'Diligencia personal', ayuda: 'Salir unas horas hoy o mañana', Icono: Clock },
  salida_trabajo: {
    titulo: 'Salgo por trabajo', ayuda: 'Visita a un cliente o un caso · solo aviso', Icono: MapPin,
  },
}

/**
 * Paso 1: qué necesitas. Una tarjeta por tipo disponible, apiladas en el teléfono y de a dos desde
 * `sm`. Son botones nativos: Tab, Enter y Espacio funcionan sin código extra. El nombre accesible
 * es el título (`aria-labelledby`) y la ayuda va como descripción, para que el lector de pantalla no los lea fundidos.
 */
export function TarjetasTipo({ tipos, onElegir }: {
  tipos: TipoGuiado[]
  onElegir: (tipo: TipoGuiado) => void
}) {
  const base = useId()
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {tipos.map(tipo => {
        const { titulo, ayuda, Icono } = TARJETAS[tipo]
        const idTitulo = `${base}-${tipo}-titulo`
        const idAyuda = `${base}-${tipo}-ayuda`
        return (
          <li key={tipo}>
            <button
              type="button"
              onClick={() => onElegir(tipo)}
              aria-labelledby={idTitulo}
              aria-describedby={idAyuda}
              className="w-full min-h-11 md:min-h-0 flex items-center gap-4 p-4 text-left rounded-md border border-brand-10 bg-ink-0 hover:border-brand-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-100 focus-visible:ring-offset-2"
            >
              <Icono className="w-8 h-8 shrink-0 text-brand-100" strokeWidth={1.5} aria-hidden />
              <span className="min-w-0">
                <span id={idTitulo} className="block text-sm font-medium text-ink-100">{titulo}</span>
                <span id={idAyuda} className="block text-sm text-ink-60 mt-0.5">{ayuda}</span>
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
