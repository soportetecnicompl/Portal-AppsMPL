import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * El bloque "no hay nada que mostrar". Mismo molde que el aviso de `inicio/page.tsx`: tarjeta con
 * borde `brand-10`, icono gris, título y texto de apoyo. Solo presentación: no consulta nada ni
 * decide cuándo mostrarse, eso lo decide cada vista.
 */
export function EstadoVacio({
  icono: Icono, titulo, texto, accion, className,
}: {
  icono: LucideIcon
  titulo: string
  texto?: string
  accion?: ReactNode
  className?: string
}) {
  return (
    <div className={['bg-ink-0 border border-brand-10 rounded-md p-10 text-center', className].filter(Boolean).join(' ')}>
      <Icono className="w-6 h-6 text-ink-40 mx-auto mb-3" strokeWidth={1.5} aria-hidden />
      <p className="text-sm text-ink-100 font-medium">{titulo}</p>
      {texto && <p className="text-sm text-ink-60 mt-1.5 max-w-md mx-auto leading-relaxed">{texto}</p>}
      {accion && <div data-accion className="mt-4 flex justify-center">{accion}</div>}
    </div>
  )
}
