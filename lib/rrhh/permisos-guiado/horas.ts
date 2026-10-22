/**
 * Validación de los permisos por horas (diligencia personal y salida por trabajo) y de la
 * ventana "hoy o mañana". Módulo puro: el instante `ahora` siempre entra como argumento y el día
 * y la hora se leen en la zona de Honduras, nunca en la del servidor (que corre en UTC).
 */

import { fechaEnHonduras } from '@/lib/fechas'
import { ZONA } from '@/lib/formato'

export type TipoPorHoras = 'diligencia_personal' | 'salida_trabajo'

export type ResultadoHoras = { ok: true; minutos: number } | { ok: false; error: string }

const MAX_HORAS_POR_DEFECTO = 4
const MAX_HORAS_TOPE = 12

/** `HH:mm` de 24 horas: 00:00 a 23:59, sin segundos. */
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/

/** `h23` evita que algunos motores devuelvan "24" a la medianoche. */
const HORA_HONDURAS = new Intl.DateTimeFormat('en-GB', {
  timeZone: ZONA,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function minutosDe(hora: string): number | null {
  const m = HORA.exec(hora)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** El minuto del día en que está Honduras en un instante (los segundos se descartan). */
function minutoActualEnHonduras(ahora: Date): number {
  const partes = HORA_HONDURAS.formatToParts(ahora)
  const valor = (tipo: 'hour' | 'minute') => Number(partes.find((p) => p.type === tipo)?.value)
  return valor('hour') * 60 + valor('minute')
}

/** El día de Honduras en `ahora` y el siguiente, ambos 'YYYY-MM-DD'. */
export function hoyYMañana(ahora: Date): { hoy: string; manana: string } {
  const hoy = fechaEnHonduras(ahora)
  const [anio, mes, dia] = hoy.split('-').map(Number)
  // Aritmética de calendario en UTC sobre la fecha ya resuelta: no depende de la zona del proceso.
  const manana = new Date(Date.UTC(anio, mes - 1, dia + 1)).toISOString().slice(0, 10)
  return { hoy, manana }
}

/** Máximo de horas de una diligencia según la política `diligencia.max_horas`: entero de 1 a 12, si no 4. */
export function maxHorasDeDiligencia(valorPolitica: string | undefined): number {
  const texto = valorPolitica?.trim() ?? ''
  if (!/^\d+$/.test(texto)) return MAX_HORAS_POR_DEFECTO
  const horas = Number(texto)
  return horas >= 1 && horas <= MAX_HORAS_TOPE ? horas : MAX_HORAS_POR_DEFECTO
}

export function validarPorHoras(args: {
  tipo: TipoPorHoras
  dia: string
  horaDesde: string
  horaHasta: string
  ahora: Date
  maxHorasDiligencia: number
}): ResultadoHoras {
  const { tipo, dia, horaDesde, horaHasta, ahora, maxHorasDiligencia } = args

  const desde = minutosDe(horaDesde)
  const hasta = minutosDe(horaHasta)
  if (desde === null || hasta === null) {
    return { ok: false, error: 'Escribe las horas en formato de 24 horas, por ejemplo 08:30.' }
  }

  const { hoy, manana } = hoyYMañana(ahora)
  if (dia !== hoy && dia !== manana) {
    return { ok: false, error: 'Solo puedes pedirlo para hoy o para mañana.' }
  }

  // Con horas del mismo día, un fin menor o igual al inicio es también un cruce de medianoche.
  if (hasta <= desde) {
    return { ok: false, error: 'La hora de fin debe ser posterior a la de inicio.' }
  }

  if (tipo === 'diligencia_personal') {
    // Empezar en el minuto actual no es "ya pasado".
    if (dia === hoy && desde < minutoActualEnHonduras(ahora)) {
      return { ok: false, error: 'La hora de inicio de una diligencia no puede haber pasado ya.' }
    }
    if (hasta - desde > maxHorasDiligencia * 60) {
      return { ok: false, error: `Una diligencia personal puede durar como máximo ${maxHorasDiligencia} horas.` }
    }
  }

  return { ok: true, minutos: hasta - desde }
}
