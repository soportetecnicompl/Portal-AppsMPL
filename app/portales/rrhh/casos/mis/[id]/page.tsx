import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { requireCasos } from '@/lib/rrhh/casos/guard-casos'
import { getMiCaso } from '@/lib/rrhh/casos/casos-server'
import { RUTA_CASOS } from '@/lib/rrhh/casos/tipos'
import { esUuid } from '@/lib/rrhh/tramites/guard-tramites'
import { ConversacionCaso } from '@/components/rrhh/casos/conversacion-caso'
import { Migaja } from '@/components/migaja'

/**
 * Un caso que la sesión reportó con su nombre. Ajeno, anónimo, inexistente o de otra empresa dan el
 * mismo 404 (`getMiCaso` devuelve null en todos): la pantalla no dice cuál fue. A la vista llega solo
 * `CasoParaReportante` y el id que ya está en la URL.
 */
export default async function MiCasoPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCasos()
  const { id } = await params
  if (!esUuid(id)) notFound()
  const caso = await getMiCaso(ctx, id)
  if (!caso) notFound()

  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header className="space-y-2">
        <Link href={RUTA_CASOS} className="inline-flex items-center gap-1 min-h-11 md:min-h-0 text-sm text-ink-60 hover:text-brand-100 transition-colors">
          <ChevronLeft className="w-4 h-4" strokeWidth={2} aria-hidden />
          Volver a Casos
        </Link>
        <h1 className="text-title text-brand-100">Mi caso</h1>
      </header>
      <ConversacionCaso caso={caso} modo={{ tipo: 'con_nombre', casoId: id.toLowerCase() }} />
    </div>
  )
}
