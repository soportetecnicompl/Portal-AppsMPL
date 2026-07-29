import { notFound } from 'next/navigation'
import { getReclamo, getReclamoNotas, getReclamoTipos } from '@/lib/reclamos/queries'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { DetalleView } from '@/components/reclamos/detalle-view'
import { VolverA } from '@/components/volver-a'

export default async function ReclamoDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [reclamo, ctx] = await Promise.all([getReclamo(id), requireReclamosPerms()])
  if (!reclamo) notFound()

  const [notas, tipos] = await Promise.all([getReclamoNotas(id), getReclamoTipos()])
  const tipo = tipos.find(t => t.id === reclamo.tipo_id) ?? null

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <VolverA href="/portales/seguros/reclamos" label="Volver al tablero" />
      <DetalleView reclamo={reclamo} tipo={tipo} notas={notas} canEdit={ctx.perms.canEdit} esAdmin={ctx.esAdmin} />
    </main>
  )
}
