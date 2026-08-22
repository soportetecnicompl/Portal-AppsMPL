/**
 * Utilidades de vigencia para las tarjetas de póliza del wizard: quién cubre
 * la fecha actual, en qué orden se muestran y el rótulo legible de las fechas.
 * Fechas como AAAA-MM-DD (la comparación de texto equivale a la cronológica);
 * "N/D" y vacíos cuentan como sin dato.
 */

const FECHA_ISO_SIMPLE = /^\d{4}-\d{2}-\d{2}$/

interface VigenciaPoliza {
  vigencia_desde?: string
  vencimiento?: string
}

export function cubreFecha(poliza: VigenciaPoliza, fechaISO: string): boolean {
  const desde = poliza.vigencia_desde ?? ''
  const hasta = poliza.vencimiento ?? ''
  if (!FECHA_ISO_SIMPLE.test(desde) || !FECHA_ISO_SIMPLE.test(hasta)) return false
  return desde <= fechaISO && fechaISO <= hasta
}

/** Las pólizas que cubren hoy van primero; el resto conserva su orden. */
export function ordenarPolizasPorVigencia<T extends VigenciaPoliza>(polizas: T[], hoyISO: string): T[] {
  return [...polizas.filter(p => cubreFecha(p, hoyISO)), ...polizas.filter(p => !cubreFecha(p, hoyISO))]
}

export function esColectiva(ramo: string | undefined): boolean {
  return /colectivo/i.test(ramo ?? '')
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** "2026-06-01" → "01 jun 2026". Null si la fecha no viene o no es ISO. */
export function formatoFechaCorta(fechaISO: string | undefined): string | null {
  if (!fechaISO || !FECHA_ISO_SIMPLE.test(fechaISO)) return null
  const [anio, mes, dia] = fechaISO.split('-')
  const nombreMes = MESES[Number(mes) - 1]
  if (!nombreMes) return null
  return `${dia} ${nombreMes} ${anio}`
}
