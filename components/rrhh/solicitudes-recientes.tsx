import Link from 'next/link'
import { metaTipoAusencia } from '@/lib/rrhh/estados-solicitud'
import { rangoCorto, type SolicitudReciente } from '@/lib/rrhh/solicitudes-recientes'
import { SeguimientoSolicitud } from '@/components/rrhh/seguimiento-solicitud'

/**
 * "Mis solicitudes": lo último que pedí y en qué paso va, a la vista en el Inicio. Cada una lleva
 * su recorrido de cuatro pasos, no solo un estado suelto: es lo que responde "¿en qué va lo mío?".
 *
 * Componente de SERVIDOR y sin acciones: cancelar o conversar se hace en "Vacaciones y permisos",
 * que ya valida lo suyo. Sin solicitudes no pinta nada.
 */
export function SolicitudesRecientes({ solicitudes }: { solicitudes: SolicitudReciente[] }) {
  if (solicitudes.length === 0) return null

  return (
    <section aria-labelledby="recientes-titulo" className="bg-ink-0 border border-brand-10 rounded-md shadow-2 overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10 flex items-center justify-between gap-3">
        <h2 id="recientes-titulo" className="text-sm font-semibold text-brand-100">Mis solicitudes</h2>
        <Link href="/portales/rrhh/mis-vacaciones" className="text-xs font-semibold text-accent hover:underline shrink-0">
          Ver todas →
        </Link>
      </div>
      <ul className="divide-y divide-brand-10">
        {solicitudes.map(s => (
          <li key={s.id} className="px-4 py-3 space-y-2">
            <p className="text-sm">
              <span className="font-semibold text-ink-100">{metaTipoAusencia(s.tipo).label}</span>
              <span className="text-ink-60"> · {rangoCorto(s.desde, s.hasta)}</span>
              {s.dias_habiles !== null && (
                <span className="text-ink-60 tabular-nums"> · {s.dias_habiles} {s.dias_habiles === 1 ? 'día' : 'días'}</span>
              )}
            </p>
            <SeguimientoSolicitud estado={s.estado} />
          </li>
        ))}
      </ul>
    </section>
  )
}
