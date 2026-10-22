'use client'

import { useId, useState } from 'react'
import { AREA, CamposRango, ETIQUETA, MarcoForm, type PropsForm } from './comun'
import type { SolicitudGuiada } from '@/lib/rrhh/permisos-guiado/esquemas'

/** Home Office: desde, hasta y un motivo opcional. Con o sin sueldo lo deciden el jefe y RRHH, nunca este formulario. */
export function HomeOfficeForm({ opciones, onVolver }: PropsForm) {
  const id = useId()
  const [rango, setRango] = useState({ desde: '', hasta: '' })
  const [motivo, setMotivo] = useState('')
  const { desde, hasta } = rango

  return (
    <MarcoForm
      tipo="home_office"
      titulo="Home Office"
      opciones={opciones}
      onVolver={onVolver}
      puedeEnviar
      textoEnviar="Enviar solicitud"
      entrada={() => ({ tipo: 'home_office', desde, hasta, ...(motivo.trim() !== '' ? { motivo } : {}) }) satisfies SolicitudGuiada}
    >
      <CamposRango desde={desde} hasta={hasta} onCambio={setRango} />
      <div>
        <label htmlFor={`${id}-motivo`} className={ETIQUETA}>Motivo (opcional)</label>
        <textarea id={`${id}-motivo`} className={AREA} rows={3} maxLength={500} autoComplete="off"
                  value={motivo} onChange={e => setMotivo(e.target.value)} />
      </div>
    </MarcoForm>
  )
}
