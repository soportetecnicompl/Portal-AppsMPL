import { ETIQUETA_PESTANA_ALTA, PESTANAS_ALTA, type PestanaAlta } from '@/lib/rrhh/procesos'

/**
 * La fila de pestañas de la pantalla de Altas. Componente de SERVIDOR: son enlaces, no estado.
 *
 * Cada pestaña dice CUÁNTOS hay detrás: sin el número hay que abrirlas todas para saber si alguna
 * tiene algo. «Bajas» conserva el filtro `?ver=salidas` para que las salidas sigan al alcance.
 * `activa` es null cuando se llegó con un filtro heredado (`?ver=bloqueados`, etc.): ninguna se resalta.
 */
export function AltasPestanas({ activa, cuentas, bajas }: {
  activa: PestanaAlta | 'bajas' | null
  cuentas: Record<PestanaAlta, number>
  bajas: number
}) {
  const items: { clave: PestanaAlta | 'bajas'; etiqueta: string; cuantos: number; href: string }[] = [
    ...PESTANAS_ALTA.map(p => ({
      clave: p, etiqueta: ETIQUETA_PESTANA_ALTA[p], cuantos: cuentas[p],
      href: `/portales/rrhh/procesos?pestana=${p}`,
    })),
    { clave: 'bajas', etiqueta: 'Bajas', cuantos: bajas, href: '/portales/rrhh/procesos?ver=salidas' },
  ]

  return (
    <nav aria-label="Altas y bajas"
         className="flex w-full gap-1 border border-brand-10 rounded-sm overflow-x-auto p-0.5">
      {items.map(({ clave, etiqueta, cuantos, href }) => {
        const activo = clave === activa
        return (
          <a key={clave} href={href}
             aria-current={activo ? 'page' : undefined}
             className={`flex-1 min-h-11 md:min-h-0 px-2 md:px-3 md:py-1.5 text-xs font-medium whitespace-nowrap rounded-sm transition-colors inline-flex items-center justify-center gap-1.5 ${
               activo ? 'bg-brand-10 text-brand-100' : 'text-ink-60 hover:text-ink-100'
             }`}>
            {etiqueta}
            <span className={`tabular-nums ${cuantos === 0 ? 'text-ink-40' : activo ? 'text-brand-100' : 'text-ink-40'}`}>
              {cuantos}
            </span>
          </a>
        )
      })}
    </nav>
  )
}
