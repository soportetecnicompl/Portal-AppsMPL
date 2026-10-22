import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { requireCasos } from '@/lib/rrhh/casos/guard-casos'
import { RUTA_CASOS } from '@/lib/rrhh/casos/tipos'
import { SeguimientoPorCodigo } from '@/components/rrhh/casos/seguimiento-por-codigo'
import { Migaja } from '@/components/migaja'

/**
 * Seguir un caso anónimo con su código. La puerta es `requireCasos`, como en toda página de casos.
 * La página no recibe el código por ningún lado (ni searchParams ni params): se escribe en la
 * pantalla y viaja solo en el cuerpo de las acciones. Dinámica a la fuerza (aunque ya lo es por la
 * sesión): Next la sirve con `Cache-Control: private, no-cache, no-store`.
 */
export const dynamic = 'force-dynamic'

export default async function SeguimientoPage() {
  await requireCasos()

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-2xl">
      <Migaja />
      <header className="space-y-2">
        <Link href={RUTA_CASOS} className="inline-flex items-center gap-1 min-h-11 md:min-h-0 text-sm text-ink-60 hover:text-brand-100 transition-colors">
          <ChevronLeft className="w-4 h-4" strokeWidth={2} aria-hidden />
          Volver a Casos
        </Link>
        <h1 className="text-title text-brand-100">Seguir un caso con su código</h1>
        <p className="text-sm text-ink-60">
          Escribe el código de tu reporte anónimo para ver cómo va y responder a Recursos Humanos.
        </p>
      </header>
      <SeguimientoPorCodigo />
    </div>
  )
}
