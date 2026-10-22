'use client'

import { useId, useState } from 'react'
import { contarDiasHabiles } from '@/lib/rrhh/habiles'
import { AREA, CamposRango, ETIQUETA, MarcoForm, type PropsForm } from './comun'
import type { SolicitudGuiada } from '@/lib/rrhh/permisos-guiado/esquemas'

const NUMERO = new Intl.NumberFormat('es-HN', { maximumFractionDigits: 2 })
const SIN_FERIADOS: ReadonlySet<string> = new Set()

const dias = (n: number) => `${NUMERO.format(n)} ${n === 1 ? 'día' : 'días'}`

/**
 * Vacaciones: desde, hasta y una nota opcional. Los días hábiles y el saldo que quedaría son solo
 * informativos y se dicen como aproximados: la pantalla no tiene los feriados (no se inventan), así
 * que cuenta de lunes a viernes. El servidor cuenta con los feriados y decide; un saldo que no
 * alcanza se avisa pero no bloquea el envío.
 */
export function VacacionesForm({ opciones, onVolver }: PropsForm) {
  const id = useId()
  const [rango, setRango] = useState({ desde: '', hasta: '' })
  const [nota, setNota] = useState('')
  const { desde, hasta } = rango
  const habiles = desde !== '' && hasta !== '' && hasta >= desde
    ? contarDiasHabiles(desde, hasta, SIN_FERIADOS)
    : null
  const restante = habiles === null ? null : opciones.saldo - habiles

  return (
    <MarcoForm
      tipo="vacaciones"
      titulo="Vacaciones"
      opciones={opciones}
      onVolver={onVolver}
      puedeEnviar
      textoEnviar="Enviar solicitud"
      entrada={() => ({ tipo: 'vacaciones', desde, hasta, ...(nota.trim() !== '' ? { nota } : {}) }) satisfies SolicitudGuiada}
    >
      <CamposRango desde={desde} hasta={hasta} onCambio={setRango} min={opciones.hoy} />

      <div aria-live="polite" className="text-sm space-y-1 border border-brand-10 rounded-sm p-3">
        <p className="text-ink-100">
          Tienes {dias(opciones.saldo)} {opciones.saldo === 1 ? 'disponible' : 'disponibles'}.
        </p>
        {habiles !== null && (
          <p className="text-ink-100">
            {habiles === 1 ? 'Es 1 día hábil' : `Son ${NUMERO.format(habiles)} días hábiles`} aprox. (sin contar feriados).
          </p>
        )}
        {restante !== null && (restante < 0
          ? <p className="text-warning-150">Tu saldo no alcanza para estos días.</p>
          : <p className="text-ink-60">{restante === 1 ? 'Te quedaría 1 día.' : `Te quedarían ${dias(restante)}.`}</p>)}
      </div>

      <div>
        <label htmlFor={`${id}-nota`} className={ETIQUETA}>
          {opciones.tieneJefe ? 'Nota para tu jefe (opcional)' : 'Nota para RRHH (opcional)'}
        </label>
        <textarea id={`${id}-nota`} className={AREA} rows={3} maxLength={500} autoComplete="off"
                  value={nota} onChange={e => setNota(e.target.value)} />
      </div>
    </MarcoForm>
  )
}
