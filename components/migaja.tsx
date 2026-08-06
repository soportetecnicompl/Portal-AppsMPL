'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { rutaAMigaja } from '@/lib/navegacion'

/**
 * Migaja del header. Deriva la ruta de `usePathname()`, así que las pantallas
 * nuevas la heredan sin tocar nada.
 */
export function Migaja() {
  const pathname = usePathname()
  const migas = rutaAMigaja(pathname)
  if (migas.length === 0) return null

  return (
    <nav aria-label="Ubicación" className="hidden md:flex items-center gap-1 text-xs min-w-0">
      {migas.map((m, i) => (
        <span key={`${m.label}-${i}`} className="flex items-center gap-1 min-w-0">
          {i > 0 && <ChevronRight className="w-3 h-3 text-ink-40 flex-shrink-0" strokeWidth={2} aria-hidden />}
          {m.href ? (
            <Link href={m.href} className="text-ink-60 hover:text-brand-100 transition-colors truncate">
              {m.label}
            </Link>
          ) : (
            <span className="text-brand-100 font-semibold truncate" aria-current="page">{m.label}</span>
          )}
        </span>
      ))}
    </nav>
  )
}
