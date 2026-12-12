import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

/**
 * El botón del portal.
 *
 * Reemplaza la receta `px-4 py-2 rounded-sm bg-brand-hover text-ink-0 text-sm font-semibold …` que
 * estaba copiada a mano en más de veinte vistas, cada una con sus pequeñas diferencias (unas con
 * `disabled:bg-coral-60`, otras con `disabled:opacity-50`, otras sin estado deshabilitado, ninguna
 * con foco visible).
 *
 * Los colores salen de lo que ya se ve en pantalla: primario azul, destructivo rojo de Merlin. El
 * "coral" de Merlin (#919395, un gris) NO se usa para la acción.
 *
 * `type="button"` por defecto: un `<button>` sin tipo dentro de un `<form>` envía el formulario, y
 * eso es un accidente esperando a ocurrir. Quien deba enviar lo pide con `type="submit"`.
 */
export type VarianteBoton = 'primario' | 'secundario' | 'terciario' | 'destructivo'
export type TamanoBoton = 'sm' | 'md' | 'lg' | 'tactil'

const BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-sm font-semibold transition-colors ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 ' +
  'disabled:cursor-not-allowed'

const VARIANTES: Record<VarianteBoton, string> = {
  primario: 'bg-accent text-ink-0 hover:bg-accent-hover disabled:bg-coral-60 disabled:text-coral-30',
  secundario:
    'bg-ink-0 text-brand-100 border border-brand-20 hover:bg-brand-10 ' +
    'disabled:bg-coral-10 disabled:text-coral-30 disabled:border-coral-30',
  terciario: 'bg-brand-10 text-brand-100 hover:bg-brand-20 disabled:bg-coral-10 disabled:text-coral-30',
  destructivo: 'bg-error-100 text-ink-0 hover:bg-error-150 disabled:bg-coral-60 disabled:text-coral-30',
}

const TAMANOS: Record<TamanoBoton, string> = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-4 py-2 text-sm',
  /** El botón principal de una pantalla (p. ej. el envío del formulario de Soporte). */
  lg: 'px-6 py-3 text-sm',
  /** Botón de acción en pantallas que se usan desde el celular (44px mínimo de alto bajo md; desde md equivale a sm). */
  tactil: 'min-h-11 px-4 py-2 text-sm md:min-h-0 md:px-3 md:py-1.5 md:text-xs',
}

/** Las clases del botón, para quien necesite un `<Link>` con apariencia de botón. */
export function clasesBoton(
  { variante = 'primario', tamano = 'md', className }: {
    variante?: VarianteBoton
    tamano?: TamanoBoton
    className?: string
  } = {},
): string {
  return [BASE, VARIANTES[variante], TAMANOS[tamano], className].filter(Boolean).join(' ')
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBoton
  tamano?: TamanoBoton
  /** Icono a la izquierda del texto. Mientras `cargando`, se cambia por un spinner. */
  icono?: ReactNode
  cargando?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variante, tamano, icono, cargando = false, className, children, disabled, type = 'button', ...resto },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando ? true : undefined}
      className={clasesBoton({ variante, tamano, className })}
      {...resto}
    >
      {cargando
        ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" strokeWidth={2} aria-hidden />
        : icono}
      {children}
    </button>
  )
})
