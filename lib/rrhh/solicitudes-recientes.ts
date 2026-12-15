import type { EstadoSolicitud } from './estados-solicitud'

/**
 * Lo mínimo de una solicitud para la lista "Mis solicitudes recientes" del inicio. Es un
 * subconjunto de la fila de `rrhh_solicitudes`: la lista no necesita nada más, y lo que no se pide
 * a la pantalla no hay que protegerlo en ella.
 */
export interface SolicitudReciente {
  id: string
  tipo: string
  estado: EstadoSolicitud
  desde: string
  hasta: string
  dias_habiles: number | null
  created_at: string
}

/** Cuántas se muestran. El historial completo está en "Mi saldo y mi historial". */
export const MAXIMO_RECIENTES = 5

/** Las más recientes primero, por fecha de creación, y sin las canceladas ni los borradores. */
export function solicitudesRecientes<T extends Pick<SolicitudReciente, 'estado' | 'created_at'>>(
  todas: T[], maximo = MAXIMO_RECIENTES,
): T[] {
  return todas
    .filter(s => s.estado !== 'cancelada' && s.estado !== 'borrador')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, maximo)
}

/**
 * "15 dic" o "15–19 dic" (o "30 dic – 2 ene" si cruza de mes), sin pasar por `Date`: las fechas
 * vienen como 'AAAA-MM-DD' y `new Date('2026-12-15')` es medianoche UTC, que en Honduras es el día
 * anterior. Partir el texto no tiene zona horaria.
 */
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

export function rangoCorto(desde: string, hasta: string): string {
  const [, md, dd] = desde.split('-').map(Number)
  const [, mh, dh] = hasta.split('-').map(Number)
  if (!md || !dd || !mh || !dh) return `${desde} – ${hasta}`
  if (desde === hasta) return `${dd} ${MESES[md - 1]}`
  if (md === mh) return `${dd}–${dh} ${MESES[md - 1]}`
  return `${dd} ${MESES[md - 1]} – ${dh} ${MESES[mh - 1]}`
}
