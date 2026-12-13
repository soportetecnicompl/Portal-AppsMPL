import type { ReactNode } from 'react'

/**
 * La insignia (píldora de estado o categoría) de la plataforma.
 *
 * Una sola receta para lo que hoy está copiado a mano en decenas de vistas
 * (`text-[10px] font-semibold px-2 py-0.5 rounded-full bg-success-10 text-success-150`…). El color
 * dice QUÉ ES, no decora: `exito`/`aviso`/`error`/`info` son estados; `neutro` es una categoría o
 * dato sin carga; `acento` es lo seleccionado o destacado.
 *
 * Los pares fondo/texto salen de los tokens (texto 150 sobre fondo 10): contraste AA.
 */
export type VarianteInsignia = 'neutro' | 'acento' | 'exito' | 'aviso' | 'error' | 'info'

const VARIANTES: Record<VarianteInsignia, string> = {
  neutro: 'bg-brand-10 text-brand-100',
  acento: 'bg-accent-10 text-accent',
  exito: 'bg-success-10 text-success-150',
  aviso: 'bg-warning-10 text-warning-150',
  error: 'bg-error-10 text-error-150',
  info: 'bg-info-10 text-info-150',
}

export function Insignia({
  variante = 'neutro',
  className,
  children,
}: {
  variante?: VarianteInsignia
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        VARIANTES[variante],
        className,
      ].filter(Boolean).join(' ')}
    >
      {children}
    </span>
  )
}
