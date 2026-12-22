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

/**
 * En el celular el detalle va DEBAJO del título (en una fila a 375px se salía de la tarjeta y se
 * cortaba); desde md vuelve a ir a la derecha en la misma fila.
 */
const ENLACE = 'flex min-h-11 min-w-0 flex-col justify-center gap-0.5 px-4 py-2.5 hover:bg-brand-10/40 transition-colors md:flex-row md:items-center md:justify-between md:gap-3'
const TITULO = 'min-w-0 break-words text-sm text-ink-100'
const DETALLE = 'min-w-0 break-words text-xs text-ink-40 tabular-nums md:shrink-0'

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
                    <span className={TITULO}>{p.etiqueta} · {p.persona}</span>
                    <span className={DETALLE}>{p.detalle}</span>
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
                    <span className={TITULO}>
                      {p.etiqueta}
                      {p.etapa && (
                        <span className="ml-2 rounded-full bg-warning-10 px-2 py-0.5 text-xs text-warning-150">{p.etapa}</span>
                      )}
                    </span>
                    <span className={DETALLE}>{p.detalle}</span>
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
                  <span className={TITULO}>
                    {p.etiqueta}
                    <span className="ml-2 rounded-full bg-ink-10 px-2 py-0.5 text-xs text-ink-60">{p.estado}</span>
                  </span>
                  <span className={DETALLE}>{p.detalle}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
