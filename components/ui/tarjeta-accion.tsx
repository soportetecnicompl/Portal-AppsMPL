import type { ComponentType, ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { PuntoNovedad } from '@/components/ui/punto-novedad'

/**
 * Tarjeta de acción: un acceso directo con ícono, título y una línea de ayuda ("Solicitar
 * vacaciones", "Pedir soporte de TI").
 *
 * Es de SERVIDOR y no sabe de orientación ni de tamaño: eso lo decide `RejillaAjustable`, que pone
 * `data-orientacion` y `data-tamano` en su contenedor, y esta tarjeta reacciona con las variantes
 * `group-data-[…]/rej`. Así las tarjetas siguen siendo componentes de servidor (sin estado, sin
 * hidratar una por una) y el ajuste es solo CSS.
 *
 * El ícono va en un círculo azul claro. El punto de acento solo aparece si hay novedades
 * (`novedades`): no es adorno, avisa de que algo espera.
 */
interface Props {
  href: string
  titulo: string
  descripcion?: string
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>
  /** Una cifra o etiqueta corta a la derecha del título (p. ej. "12 días"). */
  nota?: ReactNode
  /** La acción principal de la pantalla: fondo de acento, para que se vea primero. */
  destacada?: boolean
  /** Cuántas novedades tiene lo que abre esta tarjeta. Sin ellas (0 o sin el prop) no hay punto. */
  novedades?: number
}

export function TarjetaAccion({ href, titulo, descripcion, Icon, nota, destacada = false, novedades = 0 }: Props) {
  return (
    <Link
      href={href}
      className={[
        'group/tarjeta relative flex flex-col gap-3 rounded-md border p-5 shadow-2 transition-all duration-200',
        'hover:-translate-y-0.5 hover:shadow-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
        'group-data-[orientacion=horizontal]/rej:flex-row group-data-[orientacion=horizontal]/rej:items-center group-data-[orientacion=horizontal]/rej:gap-4',
        'group-data-[tamano=compacto]/rej:p-3 group-data-[tamano=grande]/rej:p-7',
        destacada
          ? 'bg-accent text-ink-0 border-accent hover:bg-accent-hover'
          : 'bg-ink-0 border-brand-10 hover:border-accent-20',
      ].join(' ')}
    >
      <span
        className={[
          'relative grid shrink-0 place-items-center rounded-full w-12 h-12',
          'group-data-[tamano=compacto]/rej:w-9 group-data-[tamano=compacto]/rej:h-9',
          'group-data-[tamano=grande]/rej:w-16 group-data-[tamano=grande]/rej:h-16',
          destacada ? 'bg-ink-0/15 text-ink-0' : 'bg-accent-20 text-brand-100',
        ].join(' ')}
      >
        <Icon className="w-5 h-5 group-data-[tamano=grande]/rej:w-7 group-data-[tamano=grande]/rej:h-7" strokeWidth={1.75} />
        <PuntoNovedad novedades={novedades} sobreFondoDeAcento={destacada} />
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="font-semibold text-sm leading-snug group-data-[tamano=grande]/rej:text-base">{titulo}</span>
          {nota !== undefined && (
            <span className={`text-xs tabular-nums shrink-0 ${destacada ? 'text-ink-0/80' : 'text-ink-60'}`}>{nota}</span>
          )}
        </span>
        {descripcion && (
          <span
            className={`mt-0.5 block text-xs leading-relaxed group-data-[tamano=compacto]/rej:hidden ${
              destacada ? 'text-ink-0/80' : 'text-ink-60'
            }`}
          >
            {descripcion}
          </span>
        )}
      </span>

      <ArrowRight
        className="w-4 h-4 shrink-0 self-end opacity-0 -translate-x-1 group-hover/tarjeta:opacity-100 group-hover/tarjeta:translate-x-0 transition-all group-data-[orientacion=horizontal]/rej:self-center group-data-[tamano=compacto]/rej:hidden"
        strokeWidth={2}
        aria-hidden
      />
    </Link>
  )
}
