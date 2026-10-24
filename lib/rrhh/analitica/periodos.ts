import { diasDelRango } from '@/lib/rrhh/calendario'
import { diferenciaEnDias, sumarDias } from '@/lib/rrhh/tablero'
import type { Rango } from './tipos'

/**
 * Todo lo que tiene que ver con rangos de fechas de la analítica. Fechas ISO (YYYY-MM-DD) y
 * aritmética en UTC: la hora local del servidor no interviene (Vercel corre en UTC, no en Honduras).
 */
export type Preset = 'mes' | 'trimestre' | 'anio'

/** Cinco años. Más que eso casi seguro es un error de captura, y cada mes cuesta una consulta. */
export const MAX_DIAS_RANGO = 1826

/**
 * Años admitidos. Sin tope, '9999-12-31' llega a `ventanasMensuales`, donde sumarDias devuelve
 * '+010000-01' (y '+' < '9'), y el bucle no termina.
 */
export const ANIO_MIN = 1900
export const ANIO_MAX = 2100

const ISO = /^\d{4}-\d{2}-\d{2}$/
const pad = (n: number) => String(n).padStart(2, '0')

/** ¿Es una fecha ISO que existe? '2026-02-30' tiene el formato pero no existe. */
export function esFechaIso(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO.test(s)) return false
  const [a, m, d] = s.split('-').map(Number)
  const t = new Date(Date.UTC(a!, m! - 1, d!))
  return t.getUTCFullYear() === a && t.getUTCMonth() === m! - 1 && t.getUTCDate() === d
}

function ultimoDia(anio: number, mes: number): string {
  // Día 0 del mes siguiente = último día de este (mes va de 1 a 12).
  return `${anio}-${pad(mes)}-${pad(new Date(Date.UTC(anio, mes, 0)).getUTCDate())}`
}

/** El mes, trimestre o año calendario que contiene a `hoy`. */
export function rangoDePreset(preset: Preset, hoy: string): Rango {
  const [a, m] = hoy.split('-').map(Number) as [number, number]
  if (preset === 'anio') return { desde: `${a}-01-01`, hasta: `${a}-12-31` }
  if (preset === 'trimestre') {
    const inicio = Math.floor((m - 1) / 3) * 3 + 1
    return { desde: `${a}-${pad(inicio)}-01`, hasta: ultimoDia(a, inicio + 2) }
  }
  return { desde: `${a}-${pad(m)}-01`, hasta: ultimoDia(a, m) }
}

export interface RangoValidado {
  rango: Rango
  /** `true` si lo que llegó no servía y se usó el mes en curso. Sin parámetros NO es corrección. */
  corregido: boolean
  motivo?: string
}

/**
 * El rango que llega por la URL, corregido si hace falta. Nunca lanza: una URL editada a mano no
 * puede tumbar la pantalla, y tampoco se queda con un rango que no se pueda calcular.
 */
export function validarRango(entrada: { desde?: string; hasta?: string }, hoy: string): RangoValidado {
  const defecto = rangoDePreset('mes', hoy)
  if (entrada.desde === undefined && entrada.hasta === undefined) {
    return { rango: defecto, corregido: false }
  }
  const { desde, hasta } = entrada
  if (!esFechaIso(desde) || !esFechaIso(hasta)) {
    return { rango: defecto, corregido: true, motivo: 'Las fechas no son válidas; se muestra el mes en curso.' }
  }
  const anioDe = (f: string) => Number(f.slice(0, 4))
  if (anioDe(desde) < ANIO_MIN || anioDe(desde) > ANIO_MAX || anioDe(hasta) < ANIO_MIN || anioDe(hasta) > ANIO_MAX) {
    return { rango: defecto, corregido: true, motivo: `Las fechas deben estar entre ${ANIO_MIN} y ${ANIO_MAX}; se muestra el mes en curso.` }
  }
  if (desde > hasta) {
    return { rango: defecto, corregido: true, motivo: 'La fecha "desde" es posterior a "hasta"; se muestra el mes en curso.' }
  }
  if (diferenciaEnDias(desde, hasta) + 1 > MAX_DIAS_RANGO) {
    return { rango: defecto, corregido: true, motivo: 'El rango supera los 5 años; se muestra el mes en curso.' }
  }
  return { rango: { desde, hasta }, corregido: false }
}

/** El tramo inmediatamente anterior, de igual duración en días. */
export function periodoAnterior(r: Rango): Rango {
  const dias = diferenciaEnDias(r.desde, r.hasta) + 1
  return { desde: sumarDias(r.desde, -dias), hasta: sumarDias(r.desde, -1) }
}

/** Días de lunes a viernes que no son feriado. Los días del rango van de `desde` a `hasta`. */
export function diasHabiles(r: Rango, feriados: ReadonlySet<string>): number {
  return diasDelRango(r.desde, r.hasta).filter(f => {
    const dia = new Date(`${f}T00:00:00Z`).getUTCDay() // 0 = domingo, 6 = sábado
    return dia >= 1 && dia <= 5 && !feriados.has(f)
  }).length
}

/** El rango partido en tramos por mes calendario (el primero y el último pueden ser parciales). */
export function ventanasMensuales(r: Rango): Rango[] {
  const ventanas: Rango[] = []
  let inicio = r.desde
  while (inicio <= r.hasta) {
    const [a, m] = inicio.split('-').map(Number) as [number, number]
    const finMes = ultimoDia(a, m)
    const fin = finMes < r.hasta ? finMes : r.hasta
    ventanas.push({ desde: inicio, hasta: fin })
    inicio = sumarDias(fin, 1)
  }
  return ventanas
}

/** Los meses que toca el rango, como 'YYYY-MM'. */
export function mesesDelRango(r: Rango): string[] {
  return ventanasMensuales(r).map(v => v.desde.slice(0, 7))
}

/** ¿Alguno de los tres botones rápidos coincide exactamente con este rango? */
export function presetActivo(r: Rango, hoy: string): Preset | null {
  for (const p of ['mes', 'trimestre', 'anio'] as const) {
    const candidato = rangoDePreset(p, hoy)
    if (candidato.desde === r.desde && candidato.hasta === r.hasta) return p
  }
  return null
}
