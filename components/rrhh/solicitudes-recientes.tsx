import Link from 'next/link'
import { ESTADO_SOLICITUD_META, metaTipoAusencia } from '@/lib/rrhh/estados-solicitud'
import { rangoCorto, type SolicitudReciente } from '@/lib/rrhh/solicitudes-recientes'

/**
 * "Mis solicitudes recientes": lo último que pedí y en qué quedó, a la vista en el inicio. Es una
 * tabla corta, no el historial: ese está en "Mi saldo y mi historial", a un clic.
 *
 * Componente de SERVIDOR y sin acciones, como el tablero: cancelar o seguir una solicitud se hace
 * en su pantalla, que ya valida lo suyo. Sin solicitudes no pinta nada: una tabla vacía no
 * le dice nada a quien todavía no ha pedido.
 */
export function SolicitudesRecientes({ solicitudes }: { solicitudes: SolicitudReciente[] }) {
  if (solicitudes.length === 0) return null

  return (
    <section aria-labelledby="recientes-titulo" className="bg-ink-0 border border-brand-10 rounded-md shadow-2 overflow-hidden">
      <div className="px-4 py-3 border-b border-brand-10 flex items-center justify-between gap-3">
        <h2 id="recientes-titulo" className="text-sm font-semibold text-brand-100">Mis solicitudes recientes</h2>
        <Link href="/portales/rrhh/mis-vacaciones" className="text-xs font-semibold text-accent hover:underline shrink-0">
          Ver todo →
        </Link>
      </div>
      <table className="w-full text-sm">
        <caption className="sr-only">Sus últimas solicitudes y su estado</caption>
        <tbody>
          {solicitudes.map(s => {
            const estado = ESTADO_SOLICITUD_META[s.estado]
            return (
              <tr key={s.id} className="border-t border-brand-10 first:border-t-0">
                <td className="px-4 py-2.5">
                  <span className="font-semibold text-ink-100">{metaTipoAusencia(s.tipo).label}</span>
                  <span className="text-ink-60"> · {rangoCorto(s.desde, s.hasta)}</span>
                </td>
                <td className="px-4 py-2.5 text-ink-60 tabular-nums whitespace-nowrap">
                  {s.dias_habiles !== null && `${s.dias_habiles} ${s.dias_habiles === 1 ? 'día' : 'días'}`}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${estado.bg} ${estado.color}`}>
                    {estado.label}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
