import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { getReclamo, getReclamoNotas, getReclamoTipos } from '@/lib/reclamos/queries'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { DetalleView } from '@/components/reclamos/detalle-view'

export default async function ReclamoDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [reclamo, ctx] = await Promise.all([getReclamo(id), requireReclamosPerms()])
  if (!reclamo) notFound()

  const [notas, tipos] = await Promise.all([getReclamoNotas(id), getReclamoTipos()])
  const tipo = tipos.find(t => t.id === reclamo.tipo_id) ?? null

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link href="/portales/seguros/reclamos" className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Volver al tablero
      </Link>
      <DetalleView reclamo={reclamo} tipo={tipo} notas={notas} canEdit={ctx.perms.canEdit} esAdmin={ctx.esAdmin} />
    </main>
  )
}
