'use client'

import { useEffect, useRef, useState, type ComponentType } from 'react'
import type { OpcionesGuiadas } from '@/lib/rrhh/permisos-guiado/guiadas-actions'
import type { TipoGuiado } from '@/lib/rrhh/permisos-guiado/etapas'
import { TarjetasTipo } from './tarjetas-tipo'
import type { PropsForm } from './forms/comun'
import { VacacionesForm } from './forms/vacaciones-form'
import { HomeOfficeForm } from './forms/home-office-form'
import { DiligenciaForm } from './forms/diligencia-form'
import { SalidaForm } from './forms/salida-form'

const FORMULARIOS: Record<TipoGuiado, ComponentType<PropsForm>> = {
  vacaciones: VacacionesForm,
  home_office: HomeOfficeForm,
  diligencia_personal: DiligenciaForm,
  salida_trabajo: SalidaForm,
}

/**
 * Los pasos de la solicitud guiada: 1) qué necesitas, 2) el formulario de ese tipo.
 *
 * Volver sin perder lo escrito: un formulario ya abierto NO se desmonta al volver al paso 1, queda
 * montado con `hidden` (fuera de la vista y del lector de pantalla) y reaparece tal cual al elegir de
 * nuevo su tarjeta. Cada tipo tiene su propio formulario: lo escrito en uno no pasa a otro.
 *
 * Al cambiar de paso el foco va al título del paso que se abre (el h2 del formulario, o el del
 * paso 1 al volver), para que el teclado y el lector de pantalla no queden en un botón que ya no
 * se ve. Al cargar la página no se mueve.
 *
 * Esta pantalla no muestra ni recibe el nombre del colaborador: la persona es la de la sesión.
 */
export function NuevaSolicitudFlujo({ opciones }: { opciones: OpcionesGuiadas }) {
  const [tipo, setTipo] = useState<TipoGuiado | null>(null)
  const [abiertos, setAbiertos] = useState<TipoGuiado[]>([])

  const elegir = (t: TipoGuiado) => {
    setAbiertos(a => (a.includes(t) ? a : [...a, t]))
    setTipo(t)
  }
  const volver = () => setTipo(null)

  const contenedor = useRef<HTMLDivElement>(null)
  // Comparar con el último tipo enfocado (y no con 'primera vez') aguanta el doble efecto del modo estricto.
  const enfocado = useRef<TipoGuiado | null>(tipo)
  useEffect(() => {
    if (enfocado.current === tipo) return
    enfocado.current = tipo
    const titulo = tipo === null ? '#paso-1' : `[data-paso-2="${tipo}"] h2`
    contenedor.current?.querySelector<HTMLElement>(titulo)?.focus()
  }, [tipo])

  return (
    <div ref={contenedor}>
      {tipo === null && (
        <section aria-labelledby="paso-1" className="space-y-4">
          <h2 id="paso-1" tabIndex={-1} className="text-sm font-medium text-ink-100 outline-none">¿Qué necesitas?</h2>
          <TarjetasTipo tipos={opciones.tiposDisponibles} onElegir={elegir} />
        </section>
      )}
      {abiertos.map(t => {
        const Formulario = FORMULARIOS[t]
        return (
          <div key={t} data-paso-2={t} hidden={t !== tipo}>
            <Formulario opciones={opciones} onVolver={volver} />
          </div>
        )
      })}
    </div>
  )
}
