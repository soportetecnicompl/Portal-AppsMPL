import Link from 'next/link'
import type { ItemPropio, PendienteDeResolver } from '@/lib/rrhh/pendientes'
import type { Pendiente } from '@/lib/rrhh/tablero'

interface Props {
  /** null oculta la sección "Por resolver" (quien no resuelve nada de nadie). */
  porResolver: PendienteDeResolver[] | null
  /**
   * Alguna lectura de lo por resolver falló (la página ya muestra la alerta): una lista vacía no
   * quiere decir que no haya nada, así que no se dice.
   */
  porResolverIncompleto?: boolean
  /** null oculta "Esperando respuesta" (sin vínculo con el padrón no hay nada propio que esperar). */
  mios: Pendiente[] | null
  /** Lo último que pidió la persona, con su estado. Sin la sección si viene vacío. */
  loMio: ItemPropio[]
}

const ENLACE = 'flex min-h-11 items-center justify-between gap-3 px-4 py-2.5 hover:bg-brand-10/40 transition-colors'

/** Pendientes: lo que espera a la persona, con enlaces de alto táctil. Componente de servidor. */
export function PendientesView({ porResolver, porResolverIncompleto = false, mios, loMio }: Props) {
  const muestraPorResolver = porResolver !== null && (porResolver.length > 0 || !porResolverIncompleto)
  return (
    <div className="space-y-5">
      {muestraPorResolver && (
        <section className="bg-ink-0 border border-brand-10 rounded-md">
          <h2 className="px-4 py-2.5 text-sm font-medium text-ink-100 border-b border-brand-10">Por resolver</h2>
          {porResolver.length === 0 ? (
            <p className="px-4 py-6 text-sm text-ink-60">No tenés nada por resolver.</p>
          ) : (
            <ul className="divide-y divide-brand-10">
              {porResolver.map(p => (
                <li key={p.clave}>
                  <Link href={p.href} className={ENLACE}>
                    <span className="text-sm text-ink-100">{p.etiqueta} · {p.persona}</span>
                    <span className="text-xs text-ink-40 tabular-nums shrink-0">{p.detalle}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {mios !== null && (
        <section className="bg-ink-0 border border-brand-10 rounded-md">
          <h2 className="px-4 py-2.5 text-sm font-medium text-ink-100 border-b border-brand-10">Esperando respuesta</h2>
          {mios.length === 0 ? (
            <p className="px-4 py-6 text-sm text-ink-60">No tenés solicitudes propias esperando respuesta.</p>
          ) : (
            <ul className="divide-y divide-brand-10">
              {mios.map(p => (
                <li key={p.clave}>
                  <Link href={p.href} className={ENLACE}>
                    <span className="text-sm text-ink-100">{p.etiqueta}</span>
                    <span className="text-xs text-ink-40 tabular-nums shrink-0">{p.detalle}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {loMio.length > 0 && (
        <section className="bg-ink-0 border border-brand-10 rounded-md">
          <h2 className="px-4 py-2.5 text-sm font-medium text-ink-100 border-b border-brand-10">Lo último que pediste</h2>
          <ul className="divide-y divide-brand-10">
            {loMio.map(p => (
              <li key={p.clave}>
                <Link href={p.href} className={ENLACE}>
                  <span className="text-sm text-ink-100">
                    {p.etiqueta}
                    <span className="ml-2 rounded-full bg-ink-10 px-2 py-0.5 text-xs text-ink-60">{p.estado}</span>
                  </span>
                  <span className="text-xs text-ink-40 tabular-nums shrink-0">{p.detalle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
