'use client'

import { useId, useState } from 'react'
import { SelectorDiaHoras, problemaDeHoras, type DiaHoras } from '../selector-dia-horas'
import { CAMPO, ETIQUETA, MarcoForm, type PropsForm } from './comun'
import type { SolicitudGuiada } from '@/lib/rrhh/permisos-guiado/esquemas'

/**
 * Salgo por trabajo: hoy o mañana, de qué hora a qué hora y a dónde o por qué (obligatorio). No
 * tiene tope de horas ni aprobación: nace registrada.
 */
export function SalidaForm({ opciones, onVolver }: PropsForm) {
  const id = useId()
  const [horas, setHoras] = useState<DiaHoras>({ dia: 'hoy', horaDesde: '', horaHasta: '' })
  const [destino, setDestino] = useState('')

  return (
    <MarcoForm
      tipo="salida_trabajo"
      titulo="Salgo por trabajo"
      opciones={opciones}
      onVolver={onVolver}
      puedeEnviar={problemaDeHoras(horas) === null}
      textoEnviar="Registrar salida"
      entrada={() => ({
        tipo: 'salida_trabajo', dia: horas.dia, horaDesde: horas.horaDesde, horaHasta: horas.horaHasta, destino,
      }) satisfies SolicitudGuiada}
    >
      <SelectorDiaHoras valor={horas} onChange={setHoras} hoy={opciones.hoy} manana={opciones.manana} />
      <div>
        <label htmlFor={`${id}-destino`} className={ETIQUETA}>¿A dónde o por qué?</label>
        <input id={`${id}-destino`} type="text" required maxLength={200} autoComplete="off"
               enterKeyHint="send" className={CAMPO} placeholder="Visita a un cliente, un caso…"
               value={destino} onChange={e => setDestino(e.target.value)} />
      </div>
    </MarcoForm>
  )
}
