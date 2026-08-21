/**
 * `licenses.renewal_date` se guarda como texto 'YYYY-MM' porque el formulario
 * usa un input `type="month"`.
 */
export const MES_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * Fecha efectiva de la renovación: el ÚLTIMO día de ese mes, a medianoche
 * local. Una licencia que "renueva en agosto 2026" no está vencida hasta el 1
 * de septiembre.
 *
 * Antes esto se calculaba en tres sitios como `new Date(renewal_date + '-01')`,
 * lo que (a) la trataba como vencida desde el día 2 del mes y (b) parseaba en
 * UTC contra un `now` local, desfasando un día en Honduras (UTC−6).
 */
export function fechaRenovacion(renewalDate: string | null | undefined): Date | null {
  if (!renewalDate || !MES_ISO.test(renewalDate)) return null
  const [anio, mes] = renewalDate.split('-').map(Number)
  // El día 0 del mes siguiente es el último día de este mes, en hora local.
  return new Date(anio, mes, 0)
}

/**
 * Días desde hoy hasta la renovación. Negativo si ya venció, 0 el último día
 * del mes de renovación. Ambos extremos se normalizan a medianoche local, así
 * que la hora del día no altera el resultado.
 */
export function diasHastaRenovacion(
  renewalDate: string | null | undefined,
  hoy: Date = new Date(),
): number | null {
  const fecha = fechaRenovacion(renewalDate)
  if (!fecha) return null
  const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
  return Math.round((fecha.getTime() - base.getTime()) / 86_400_000)
}

export type EstadoRenovacion = 'vencida' | 'urgente' | 'proxima' | 'lejana'

/** Clasificación compartida por el dashboard, Licencias y Renovaciones. */
export function estadoRenovacion(dias: number): EstadoRenovacion {
  if (dias < 0) return 'vencida'
  if (dias <= 7) return 'urgente'
  if (dias <= 30) return 'proxima'
  return 'lejana'
}
