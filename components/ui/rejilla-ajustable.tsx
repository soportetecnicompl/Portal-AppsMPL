'use client'
import { useMemo, type ReactNode } from 'react'
import { RectangleHorizontal, RectangleVertical } from 'lucide-react'
import {
  COLUMNAS, leerPrefs, PREFS_POR_DEFECTO, serializarPrefs, TAMANOS,
  type Orientacion, type PrefsTarjetas, type Tamano,
} from '@/lib/ui/tarjetas-prefs'
import { useAlmacenLocal } from '@/components/ui/use-almacen-local'

/**
 * Rejilla de tarjetas que cada persona ajusta a su gusto: orientación (vertical u horizontal) y
 * tamaño (compacto, normal o grande). Lo elegido se recuerda en este navegador.
 *
 * Las tarjetas hijas (`TarjetaAccion`) son de servidor: esta rejilla solo pone dos atributos en su
 * contenedor y ellas se adaptan con CSS. La primera pintura sale con los valores por defecto (el
 * servidor no tiene localStorage) y la preferencia guardada entra justo después.
 */
const TAMANO_ETIQUETA: Record<Tamano, string> = { compacto: 'Compacto', normal: 'Normal', grande: 'Grande' }

const BOTON = 'px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
const ON = 'bg-accent text-ink-0'
const OFF = 'bg-ink-0 text-ink-60 hover:bg-accent-10 hover:text-brand-100'

export function RejillaAjustable({ clave, children }: {
  /** Nombre con el que se guarda la preferencia: una rejilla, una clave. */
  clave: string
  children: ReactNode
}) {
  const [crudo, guardar] = useAlmacenLocal(`mpl_tarjetas_${clave}`, serializarPrefs(PREFS_POR_DEFECTO))
  const prefs = useMemo(() => leerPrefs(crudo), [crudo])

  function cambiar(parcial: Partial<PrefsTarjetas>) {
    guardar(serializarPrefs({ ...prefs, ...parcial }))
  }

  const orientaciones: { valor: Orientacion; etiqueta: string; Icon: typeof RectangleVertical }[] = [
    { valor: 'vertical', etiqueta: 'Tarjetas verticales', Icon: RectangleVertical },
    { valor: 'horizontal', etiqueta: 'Tarjetas horizontales', Icon: RectangleHorizontal },
  ]

  return (
    <div>
      <div className="flex flex-wrap items-center justify-end gap-2 mb-3">
        <div role="group" aria-label="Orientación de las tarjetas" className="inline-flex overflow-hidden rounded-sm border border-brand-20">
          {orientaciones.map(({ valor, etiqueta, Icon }) => (
            <button
              key={valor}
              type="button"
              aria-label={etiqueta}
              title={etiqueta}
              aria-pressed={prefs.orientacion === valor}
              onClick={() => cambiar({ orientacion: valor })}
              className={`${BOTON} ${prefs.orientacion === valor ? ON : OFF}`}
            >
              <Icon className="w-4 h-4" strokeWidth={2} aria-hidden />
            </button>
          ))}
        </div>
        <div role="group" aria-label="Tamaño de las tarjetas" className="inline-flex overflow-hidden rounded-sm border border-brand-20">
          {TAMANOS.map(t => (
            <button
              key={t}
              type="button"
              aria-pressed={prefs.tamano === t}
              onClick={() => cambiar({ tamano: t })}
              className={`${BOTON} ${prefs.tamano === t ? ON : OFF}`}
            >
              {TAMANO_ETIQUETA[t]}
            </button>
          ))}
        </div>
      </div>

      <div
        data-orientacion={prefs.orientacion}
        data-tamano={prefs.tamano}
        className={`group/rej grid gap-3 ${COLUMNAS[prefs.tamano]}`}
      >
        {children}
      </div>
    </div>
  )
}
