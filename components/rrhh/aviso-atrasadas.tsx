import Link from 'next/link'
import { TriangleAlert } from 'lucide-react'
import { UMBRAL_ATRASO_DIAS } from '@/lib/rrhh/grupos-solicitudes'

/**
 * Arriba de «Por atender»: cuántas solicitudes llevan más de 3 días con una jefatura. Lleva directo
 * al grupo «Con jefatura» de la bandeja, donde cada una trae su botón de recordar. Sin atrasadas, o
 * si no se pudo contar, no pinta nada (callar es mejor que afirmar un número que no se comprobó).
 */
export function AvisoAtrasadas({ cantidad }: { cantidad: number | null }) {
  if (!cantidad) return null
  return (
    <Link
      href="/portales/rrhh/vacaciones?grupo=jefatura"
      className="flex items-start gap-2 bg-error-10 border border-error-150/25 rounded-md px-4 py-3 text-sm text-ink-100 hover:bg-error-10/70 transition-colors"
    >
      <TriangleAlert className="w-4 h-4 text-error-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
      <span>
        <strong>{cantidad} {cantidad === 1 ? 'solicitud atrasada' : 'solicitudes atrasadas'}</strong>
        {' '}con la jefatura (más de {UMBRAL_ATRASO_DIAS} días). Ver y recordarles →
      </span>
    </Link>
  )
}
