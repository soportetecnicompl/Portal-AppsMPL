import type { ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronLeft } from 'lucide-react'
import { fechaEnHonduras } from '@/lib/fechas'
import { requireCasos } from '@/lib/rrhh/casos/guard-casos'
import { getVistaAtencion, relacionConCaso, yaDeclaro } from '@/lib/rrhh/casos/casos-server'
import { paraAtender, RUTA_CASOS } from '@/lib/rrhh/casos/tipos'
import { esUuid } from '@/lib/rrhh/tramites/guard-tramites'
import { AtencionCaso, DeclararParaAtender } from '@/components/rrhh/casos/atencion-caso'
import { Migaja } from '@/components/migaja'

export const dynamic = 'force-dynamic'

/**
 * La atención de un caso, solo para quien está designado en él. Cualquier otra relación (receptor,
 * gestor, respaldo, quien reportó), un caso ajeno, de otra empresa o inexistente da el mismo 404, y
 * antes de leer nada del contenido. Sin la declaración (Ruling 8) solo se pide declarar: ni el tipo
 * se muestra.
 *
 * `getVistaAtencion` deja un `abrir` en el rastro: se llama una sola vez por carga. Las acciones de
 * la pantalla revalidan y Next vuelve a pintar esta página en su respuesta, así que cada acción deja
 * también un `abrir` (ver atencion-caso.tsx). A la vista llega solo `paraAtender(vista)`.
 */
export default async function AtenderCasoPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCasos()
  const { id } = await params
  if (!esUuid(id)) notFound()
  const resuelta = await relacionConCaso(ctx, id)
  if (!resuelta || resuelta.relacion !== 'designado') notFound()

  if (!(await yaDeclaro(resuelta.caso.id, ctx.email))) {
    return <Marco><DeclararParaAtender casoId={resuelta.caso.id} /></Marco>
  }
  const vista = await getVistaAtencion(ctx, id)
  if (!vista) notFound()

  return <Marco><AtencionCaso hoy={fechaEnHonduras()} vista={paraAtender(vista)} /></Marco>
}

function Marco({ children }: { children: ReactNode }) {
  return (
    <div className="p-4 sm:p-6 space-y-5">
      <Migaja />
      <header className="space-y-2">
        <Link href={RUTA_CASOS} className="inline-flex items-center gap-1 min-h-11 md:min-h-0 text-sm text-ink-60 hover:text-brand-100 transition-colors">
          <ChevronLeft className="w-4 h-4" strokeWidth={2} aria-hidden />
          Volver a Casos
        </Link>
        <h1 className="text-title text-brand-100">Atender caso</h1>
      </header>
      {children}
    </div>
  )
}
