import type { EstadoReclamo } from './types'

export const ESTADO_META: Record<EstadoReclamo, { label: string; color: string; bg: string; dot: string }> = {
  nuevo:                    { label: 'Nuevo',                    color: 'text-blue-700',   bg: 'bg-blue-50 border-blue-200',     dot: 'bg-blue-500'   },
  documentacion_incompleta: { label: 'Documentación incompleta', color: 'text-amber-700',  bg: 'bg-amber-50 border-amber-200',   dot: 'bg-amber-500'  },
  en_proceso:               { label: 'En proceso',               color: 'text-indigo-700', bg: 'bg-indigo-50 border-indigo-200', dot: 'bg-indigo-500' },
  enviado_aseguradora:      { label: 'Enviado a aseguradora',    color: 'text-purple-700', bg: 'bg-purple-50 border-purple-200', dot: 'bg-purple-500' },
  aprobado:                 { label: 'Aprobado',                 color: 'text-green-700',  bg: 'bg-green-50 border-green-200',   dot: 'bg-green-500'  },
  rechazado:                { label: 'Rechazado',                color: 'text-red-700',    bg: 'bg-red-50 border-red-200',       dot: 'bg-red-500'    },
  pagado_cerrado:           { label: 'Pagado / Cerrado',         color: 'text-gray-600',   bg: 'bg-gray-100 border-gray-200',    dot: 'bg-gray-400'   },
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
