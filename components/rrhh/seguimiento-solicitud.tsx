import { Check, X } from 'lucide-react'
import { PASOS_SOLICITUD, seguimientoDe } from '@/lib/rrhh/seguimiento-solicitud'
import type { EstadoSolicitud } from '@/lib/rrhh/estados-solicitud'

/**
 * Los cuatro pasos de una solicitud —Enviada, Con tu jefe, Con RRHH, Lista— con el actual
 * resaltado. Es el mismo recorrido para vacaciones, permisos y home office, para que nadie tenga
 * que preguntar en qué va lo suyo.
 *
 * Componente de SERVIDOR, sin estado. Una solicitud cancelada no pinta nada.
 */
export function SeguimientoSolicitud({ estado }: { estado: EstadoSolicitud }) {
  const s = seguimientoDe(estado)
  if (s === null) return null

  return (
    <div role="group" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs" aria-label="Recorrido de la solicitud">
      {PASOS_SOLICITUD.map((nombre, i) => {
        const hecho = i < s.paso || (s.terminada && !s.rechazada && i === s.paso)
        const actual = i === s.paso && !s.terminada
        const cortado = s.rechazada && i === s.paso
        const clase = cortado
          ? 'bg-error-10 text-error-150'
          : hecho
            ? 'bg-success-10 text-success-150'
            : actual
              ? 'bg-accent text-ink-0'
              : 'bg-ink-10 text-ink-40'
        return (
          <span key={nombre} className="flex items-center gap-1.5" aria-current={actual ? 'step' : undefined}>
            {i > 0 && <span className="text-ink-40" aria-hidden>→</span>}
            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold whitespace-nowrap ${clase}`}>
              {hecho && <Check className="w-3 h-3" strokeWidth={3} aria-hidden />}
              {cortado && <X className="w-3 h-3" strokeWidth={3} aria-hidden />}
              {cortado ? 'No aprobada' : nombre}
            </span>
          </span>
        )
      })}
    </div>
  )
}
