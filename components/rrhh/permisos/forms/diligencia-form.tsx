'use client'

import { useId, useState } from 'react'
import { SelectorDiaHoras, problemaDeHoras, type DiaHoras } from '../selector-dia-horas'
import { AREA, ETIQUETA, MarcoForm, type PropsForm } from './comun'
import type { SolicitudGuiada } from '@/lib/rrhh/permisos-guiado/esquemas'

/**
 * Diligencia personal: hoy o mañana, de qué hora a qué hora y el motivo. Con una duración por
 * encima de `maxHorasDiligencia` (o un fin antes del inicio) el envío se deshabilita y el selector
 * dice por qué. Con o sin sueldo lo deciden el jefe y RRHH, nunca este formulario.
 */
export function DiligenciaForm({ opciones, onVolver }: PropsForm) {
  const id = useId()
  const [horas, setHoras] = useState<DiaHoras>({ dia: 'hoy', horaDesde: '', horaHasta: '' })
  const [motivo, setMotivo] = useState('')

  return (
    <MarcoForm
      tipo="diligencia_personal"
      titulo="Diligencia personal"
      opciones={opciones}
      onVolver={onVolver}
      puedeEnviar={problemaDeHoras(horas, opciones.maxHorasDiligencia) === null}
      textoEnviar="Enviar solicitud"
      entrada={() => ({
        tipo: 'diligencia_personal', dia: horas.dia, horaDesde: horas.horaDesde, horaHasta: horas.horaHasta, motivo,
      }) satisfies SolicitudGuiada}
    >
      <SelectorDiaHoras valor={horas} onChange={setHoras} hoy={opciones.hoy} manana={opciones.manana}
                        maxHoras={opciones.maxHorasDiligencia} />
      <div>
        <label htmlFor={`${id}-motivo`} className={ETIQUETA}>Motivo</label>
        <textarea id={`${id}-motivo`} className={AREA} rows={3} required maxLength={500} autoComplete="off"
                  value={motivo} onChange={e => setMotivo(e.target.value)} />
      </div>
    </MarcoForm>
  )
}
