import { redirect } from 'next/navigation'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { NuevoWizard } from '@/components/reclamos/nuevo-wizard'
import { VolverA } from '@/components/volver-a'

export default async function NuevoReclamoPage() {
  const { perms } = await requireReclamosPerms()
  if (!perms.canCreate) redirect('/portales/seguros/reclamos')

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <VolverA href="/portales/seguros/reclamos" label="Volver al tablero" />
      <h1 className="text-2xl font-bold text-brand-100 mt-2 mb-6">Nuevo reclamo — Gastos Médicos</h1>
      <NuevoWizard />
    </main>
  )
}
