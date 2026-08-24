/**
 * Presentación de reclamos y pólizas en tablero y wizard: qué número de
 * póliza se muestra y cómo se rotula el tipo. Centralizado para que el
 * selector de búsqueda, lo que se guarda en el reclamo y el tablero
 * enseñen siempre lo mismo.
 */

import { esColectiva } from './vigencia-poliza'
import { ZONA } from '@/lib/formato'

interface ConNumeroPoliza {
  poliza_maestra?: string
  numero_poliza: string
}

/**
 * El número que ve el usuario en el selector de búsqueda: la póliza maestra
 * cuando existe (en colectivas el numero_poliza es el certificado del
 * empleado), y si no, el número del detalle.
 */
export function numeroPolizaVisible(p: ConNumeroPoliza): string {
  const maestra = (p.poliza_maestra ?? '').trim()
  if (maestra && maestra !== 'N/A') return maestra
  return p.numero_poliza
}

/**
 * "Colectiva" / "Individual" según el ramo de la póliza, para la segunda
 * línea de la columna Tipo. Null sin ramo (reclamos sin el dato).
 */
export function subtipoRamo(ramo: unknown): string | null {
  if (typeof ramo !== 'string' || !ramo.trim()) return null
  return esColectiva(ramo) ? 'Colectiva' : 'Individual'
}

// 'en-CA' porque su formato es AAAA-MM-DD; las zonas explícitas evitan el
// corrimiento de día de Vercel (corre en UTC).
const DIA_HONDURAS = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' })
const HORA_HONDURAS = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hour12: false })

/** Fecha compacta para la tabla del tablero: "24/08/26" en una línea, la hora en otra. */
export function fechaTablero(iso: string | null | undefined): { dia: string; hora: string } | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const d = new Date(ms)
  const [anio, mes, dia] = DIA_HONDURAS.format(d).split('-')
  if (!anio || !mes || !dia) return null
  return { dia: `${dia}/${mes}/${anio.slice(2)}`, hora: HORA_HONDURAS.format(d) }
}
