import type { ReactNode } from 'react'

/**
 * El panel de control de una pantalla de lista (el de Odoo): una sola barra, sobre la lista, con
 * la búsqueda, los filtros y el cambio de vista. Antes cada pantalla armaba la suya con clases
 * sueltas; así todas se ven y se usan igual.
 *
 * Es una pieza de maquetación: no sabe nada de qué se filtra. Los campos que van adentro usan
 * `CAMPO_PANEL` para verse del mismo tamaño.
 */
export const CAMPO_PANEL =
  'h-9 px-3 rounded-full border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none transition-colors focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30'

/** El marco de la barra, para las pantallas cuya barra lleva más que búsqueda y filtros (IT Manager). */
export const BARRA_PANEL =
  'flex flex-wrap items-center gap-2 rounded-md border border-brand-10 bg-ink-0 p-2.5 shadow-2'

export function PanelControl({ children, derecha }: {
  /** Búsqueda y filtros, a la izquierda. */
  children: ReactNode
  /** Lo que va pegado a la derecha: cambio de vista, acciones. */
  derecha?: ReactNode
}) {
  return (
    <div className={BARRA_PANEL}>
      <div className="flex flex-1 flex-wrap items-center gap-2 min-w-0">{children}</div>
      {derecha && <div className="flex items-center gap-2 shrink-0">{derecha}</div>}
    </div>
  )
}

/** Cambio de vista (lista / tarjetas): un grupo de botones con uno activo. */
export function AlternadorVista<T extends string>({ etiqueta, valor, opciones, onCambio }: {
  etiqueta: string
  valor: T
  opciones: { valor: T; etiqueta: string; icono: ReactNode }[]
  onCambio: (v: T) => void
}) {
  return (
    <div role="group" aria-label={etiqueta} className="inline-flex overflow-hidden rounded-full border border-brand-20">
      {opciones.map(o => (
        <button
          key={o.valor}
          type="button"
          aria-label={o.etiqueta}
          title={o.etiqueta}
          aria-pressed={valor === o.valor}
          onClick={() => onCambio(o.valor)}
          className={`h-9 w-10 grid place-items-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            valor === o.valor ? 'bg-accent text-ink-0' : 'bg-ink-0 text-ink-60 hover:bg-accent-10 hover:text-brand-100'
          }`}
        >
          {o.icono}
        </button>
      ))}
    </div>
  )
}
