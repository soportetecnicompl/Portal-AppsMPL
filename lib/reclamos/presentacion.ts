/**
 * Presentación de reclamos y pólizas en tablero y wizard: qué número de
 * póliza se muestra y cómo se rotula el tipo. Centralizado para que el
 * selector de búsqueda, lo que se guarda en el reclamo y el tablero
 * enseñen siempre lo mismo.
 */

import { esColectiva } from './vigencia-poliza'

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

/** "Gastos Médicos · Colectiva" / "· Individual"; sin ramo (reclamos viejos), solo el nombre. */
export function etiquetaTipo(nombre: string, ramo: unknown): string {
  if (typeof ramo !== 'string' || !ramo.trim()) return nombre
  return `${nombre} · ${esColectiva(ramo) ? 'Colectiva' : 'Individual'}`
}
