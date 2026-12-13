import type { EstadoReclamo } from './types'

export const ESTADO_META: Record<EstadoReclamo, { label: string; color: string; bg: string; dot: string }> = {
  nuevo:                    { label: 'Nuevo', color: 'text-info-150', bg: 'bg-info-10 border-info-150/25', dot: 'bg-info-150' },
  documentacion_incompleta: { label: 'Documentación incompleta', color: 'text-warning-150', bg: 'bg-warning-10 border-warning-150/25', dot: 'bg-warning-150' },
  en_proceso:               { label: 'En proceso', color: 'text-accent', bg: 'bg-accent-10 border-accent-20', dot: 'bg-accent' },
  enviado_aseguradora:      { label: 'Enviado a aseguradora', color: 'text-brand-100', bg: 'bg-brand-10 border-brand-20', dot: 'bg-brand-100' },
  aprobado:                 { label: 'Aprobado', color: 'text-success-150', bg: 'bg-success-10 border-success-150/25', dot: 'bg-success-150' },
  rechazado:                { label: 'Rechazado', color: 'text-error-150', bg: 'bg-error-10 border-error-150/25', dot: 'bg-error-150' },
  pagado_cerrado:           { label: 'Pagado / Cerrado', color: 'text-ink-60', bg: 'bg-ink-10 border-ink-40/30', dot: 'bg-ink-40' },
}

const TRANSICIONES: Record<EstadoReclamo, EstadoReclamo[]> = {
  nuevo:                    ['documentacion_incompleta', 'en_proceso'],
  documentacion_incompleta: ['en_proceso'],
  en_proceso:               ['documentacion_incompleta', 'enviado_aseguradora'],
  enviado_aseguradora:      ['aprobado', 'rechazado'],
  aprobado:                 ['pagado_cerrado'],
  rechazado:                ['pagado_cerrado'],
  pagado_cerrado:           [],
}

export function transicionesValidas(actual: EstadoReclamo, esAdmin: boolean): EstadoReclamo[] {
  if (actual === 'pagado_cerrado') return esAdmin ? ['en_proceso'] : []
  return [...TRANSICIONES[actual]]
}

export function puedeTransicionar(actual: EstadoReclamo, siguiente: EstadoReclamo, esAdmin: boolean): boolean {
  return transicionesValidas(actual, esAdmin).includes(siguiente)
}
