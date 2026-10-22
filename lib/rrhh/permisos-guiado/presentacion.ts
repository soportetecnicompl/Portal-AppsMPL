/**
 * Cómo se muestra una solicitud en la bandeja y en el historial. Puro y sin imports de servidor: lo
 * usan componentes de cliente y de servidor.
 */

import { fechaCorta } from '@/lib/formato'
import type { EstadoSolicitud } from '../estados-solicitud'

type Sueldo = 'con_sueldo' | 'sin_sueldo'

export const TEXTO_SUELDO: Record<Sueldo, string> = {
  con_sueldo: 'Con sueldo',
  sin_sueldo: 'Sin sueldo',
}

/** Lo confirmado por RRHH manda; si no, lo propuesto por el jefe; si no hay ninguno, nada. */
export function etiquetaSueldo(s: {
  sueldo_propuesto?: Sueldo | null
  sueldo_confirmado?: Sueldo | null
}): string | null {
  if (s.sueldo_confirmado) return `${TEXTO_SUELDO[s.sueldo_confirmado]} · confirmado por RRHH`
  if (s.sueldo_propuesto) return `${TEXTO_SUELDO[s.sueldo_propuesto]} · propuesto por el jefe`
  return null
}

const NBSP = String.fromCharCode(0xa0)

/**
 * Un día YYYY-MM-DD legible ("23 de oct de 2026"). Al mediodía UTC: cae en el mismo día en Honduras.
 * Con espacios duros para que la fecha no se parta en dos líneas en el celular.
 */
export function fechaDeDia(dia: string): string {
  return fechaCorta(`${dia}T12:00:00Z`).replace(/ /g, NBSP)
}

/**
 * Las fechas de una solicitud: una sola si es un día, las dos si es un rango; las de horas
 * (diligencia, salida) llevan su franja del día.
 */
export function rangoDeSolicitud(s: {
  desde: string
  hasta: string
  hora_desde?: string | null
  hora_hasta?: string | null
}): string {
  const desde = fechaDeDia(s.desde)
  if (s.hora_desde && s.hora_hasta) return `${desde} · ${s.hora_desde.slice(0, 5)} a ${s.hora_hasta.slice(0, 5)}`
  return s.desde === s.hasta ? desde : `${desde} a ${fechaDeDia(s.hasta)}`
}

/** "1 día hábil", "3 días hábiles": lo que va después del número. */
export function textoDiasHabiles(n: number): string {
  return n === 1 ? 'día hábil' : 'días hábiles'
}

/** Los estados que esperan que alguien resuelva: la etapa del jefe y la de RRHH. */
export function esperaResolucion(estado: EstadoSolicitud): boolean {
  return estado === 'pendiente' || estado === 'pendiente_rrhh'
}

/**
 * Lo que va en "Pendientes" (pestaña y cabecera de la bandeja): las dos etapas y una diligencia con
 * el sueldo SIN confirmar que este actor puede confirmar. Una ya confirmada se puede cambiar desde
 * "Todas", pero no espera nada.
 */
export function esPorResolver(
  s: { estado: EstadoSolicitud; sueldo_confirmado?: 'con_sueldo' | 'sin_sueldo' | null },
  acciones: { acciones: readonly string[] } | undefined,
): boolean {
  return esperaResolucion(s.estado)
    || (!!acciones?.acciones.includes('confirmar_sueldo') && s.sueldo_confirmado == null)
}
