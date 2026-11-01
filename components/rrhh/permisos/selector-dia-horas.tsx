'use client'

import { useId } from 'react'

export type DiaHoras = { dia: 'hoy' | 'manana'; horaDesde: string; horaHasta: string }

/** `HH:mm` de 24 horas, igual que el esquema del servidor: con segundos no vale. */
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/

/** Minutos entre dos horas del mismo día; `null` si falta una o el fin no es posterior al inicio. */
export function minutosEntre(desde: string, hasta: string): number | null {
  const a = HORA.exec(desde)
  const b = HORA.exec(hasta)
  if (!a || !b) return null
  const minutos = (Number(b[1]) * 60 + Number(b[2])) - (Number(a[1]) * 60 + Number(a[2]))
  return minutos > 0 ? minutos : null
}

/**
 * Lo que impide enviar unas horas ya escritas: un fin que no es posterior al inicio, o una duración
 * por encima del tope. Con una hora todavía vacía no hay problema que mostrar (la pide `required`).
 */
export function problemaDeHoras(valor: DiaHoras, maxHoras?: number): 'fin' | 'maximo' | null {
  if (valor.horaDesde === '' || valor.horaHasta === '') return null
  const minutos = minutosEntre(valor.horaDesde, valor.horaHasta)
  if (minutos === null) return 'fin'
  return maxHoras !== undefined && minutos > maxHoras * 60 ? 'maximo' : null
}

function duracion(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return [h > 0 ? `${h} h` : '', m > 0 ? `${m} min` : ''].filter(Boolean).join(' ')
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** "jue 22 oct". La fecha ya es el día de Honduras: se lee en UTC para no correrla. */
function fechaBoton(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  if (!Number.isFinite(d.getTime())) return ''
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`
}

const CAMPO =
  'w-full min-h-11 md:min-h-0 px-3 py-2 rounded-sm border border-brand-20 bg-page text-base md:text-sm ' +
  'text-ink-100 outline-none focus:border-brand focus-visible:ring-2 focus-visible:ring-brand-100 transition-colors'

/**
 * Hoy o mañana y de qué hora a qué hora, para los permisos por horas. Controlado: el estado vive en
 * el formulario. El día viaja como `'hoy' | 'manana'` y las fechas de los botones (`hoy`, `manana`,
 * del servidor en hora de Honduras) son solo para leer. Los `<input type="time">` van sin `step`:
 * así el navegador no agrega segundos y el valor llega como `HH:mm`.
 *
 * La duración y el aviso de máximo son informativos; quien deshabilita el envío es el formulario
 * (con `minutosEntre`), y el servidor vuelve a validar todo.
 */
export function SelectorDiaHoras({ valor, onChange, hoy, manana, maxHoras }: {
  valor: DiaHoras
  onChange: (valor: DiaHoras) => void
  hoy: string
  manana: string
  /** Tope en horas (diligencia). Sin tope, no hay aviso. */
  maxHoras?: number
}) {
  const id = useId()
  const minutos = minutosEntre(valor.horaDesde, valor.horaHasta)
  const problema = problemaDeHoras(valor, maxHoras)

  const botonDia = (dia: DiaHoras['dia'], titulo: string, fecha: string) => {
    const elegido = valor.dia === dia
    return (
      <button
        type="button"
        aria-pressed={elegido}
        onClick={() => onChange({ ...valor, dia })}
        className={
          'flex-1 min-h-11 md:min-h-0 px-3 py-2 rounded-sm border text-sm transition-colors ' +
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-100 ' +
          (elegido
            ? 'border-brand-100 bg-brand-10 text-brand-100 font-medium'
            : 'border-brand-20 bg-ink-0 text-ink-100 hover:border-brand-100')
        }
      >
        {titulo} <span className="text-ink-60 font-normal">· {fechaBoton(fecha)}</span>
      </button>
    )
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-labelledby={`${id}-dia`}>
        <p id={`${id}-dia`} className="block text-xs text-ink-60 mb-1">¿Qué día?</p>
        <div className="flex gap-2">
          {botonDia('hoy', 'Hoy', hoy)}
          {botonDia('manana', 'Mañana', manana)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-desde`} className="block text-xs text-ink-60 mb-1">Desde</label>
          <input id={`${id}-desde`} type="time" required className={CAMPO} value={valor.horaDesde}
                 onChange={e => onChange({ ...valor, horaDesde: e.target.value })} />
        </div>
        <div>
          <label htmlFor={`${id}-hasta`} className="block text-xs text-ink-60 mb-1">Hasta</label>
          <input id={`${id}-hasta`} type="time" required className={CAMPO} value={valor.horaHasta}
                 onChange={e => onChange({ ...valor, horaHasta: e.target.value })} />
        </div>
      </div>

      {/* La duración se lee al recorrer el formulario; solo el problema se anuncia al aparecer. */}
      {minutos !== null && <p className="text-sm text-ink-100">Duración: {duracion(minutos)}</p>}
      <div aria-live="polite" className="text-sm space-y-1">
        {problema === 'fin' && <p className="text-error-150">La hora de fin debe ser posterior a la de inicio.</p>}
        {problema === 'maximo' && (
          <p className="text-error-150">
            Puede durar como máximo {maxHoras} {maxHoras === 1 ? 'hora' : 'horas'}.
          </p>
        )}
      </div>
    </div>
  )
}
