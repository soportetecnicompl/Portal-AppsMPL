/**
 * Fechas de renovación de licencias.
 *
 * Todo se maneja como texto ISO `YYYY-MM-DD` y la aritmética se hace en UTC: el
 * resultado NO debe depender de la zona horaria del proceso. Es la misma
 * convención que `lib/rrhh/habiles.ts`, y por la misma razón.
 *
 * La versión anterior usaba `new Date(anio, mes, 0)` y leía `getDate()` del
 * "hoy", o sea la hora local del proceso. Las funciones de Vercel corren en UTC,
 * no en `America/Tegucigalpa`, así que entre las 18:00 y la medianoche de
 * Honduras el servidor ya estaba en el día siguiente: una licencia que renovaba
 * en el mes en curso figuraba VENCIDA seis horas antes de tiempo.
 */

/** `licenses.renewal_date` es texto 'YYYY-MM' (el formulario usa `type="month"`). */
export const MES_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

/** Zona horaria de la operación. Honduras no tiene horario de verano. */
export const ZONA = 'America/Tegucigalpa'

const MS_DIA = 86_400_000

const FORMATO_ISO = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit',
})

/**
 * El día ('YYYY-MM-DD') en que está Honduras en un instante dado.
 *
 * Se apoya en `Intl` con `timeZone` explícito, que ignora la zona del proceso —
 * a diferencia de `getFullYear()`/`getMonth()`/`getDate()`.
 */
export function fechaEnHonduras(instante: Date = new Date()): string {
  return FORMATO_ISO.format(instante)
}

/**
 * Fecha efectiva de la renovación: el ÚLTIMO día de ese mes, como texto ISO.
 * Una licencia que "renueva en agosto 2026" no está vencida hasta el 1 de
 * septiembre.
 */
export function fechaRenovacion(renewalDate: string | null | undefined): string | null {
  if (!renewalDate || !MES_ISO.test(renewalDate)) return null
  const [anio, mes] = renewalDate.split('-').map(Number)
  // Día 0 del mes siguiente = último día de este mes. Construido en UTC para
  // que no lo mueva la zona del proceso.
  return new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10)
}

/**
 * Días desde hoy (en Honduras) hasta la renovación. Negativo si ya venció, 0 el
 * último día del mes de renovación.
 */
export function diasHastaRenovacion(
  renewalDate: string | null | undefined,
  hoy: Date = new Date(),
): number | null {
  const fin = fechaRenovacion(renewalDate)
  if (!fin) return null
  const inicio = fechaEnHonduras(hoy)
  return Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / MS_DIA)
}

export type EstadoRenovacion = 'vencida' | 'urgente' | 'proxima' | 'lejana'

/** Clasificación compartida por el dashboard, Licencias y Renovaciones. */
export function estadoRenovacion(dias: number): EstadoRenovacion {
  if (dias < 0) return 'vencida'
  if (dias <= 7) return 'urgente'
  if (dias <= 30) return 'proxima'
  return 'lejana'
}
