import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'

interface VolverAProps {
  href: string
  label: string
}

/**
 * Enlace de regreso al nivel de arriba. Regla de la plataforma: cada pantalla
 * vuelve a su padre. Concentrar el markup aquí evita que el estilo se
 * desincronice entre pantallas.
 */
export function VolverA({ href, label }: VolverAProps) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
      <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {label}
    </Link>
  )
}
