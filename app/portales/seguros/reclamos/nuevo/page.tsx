import { redirect } from 'next/navigation'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { getBusquedasRecientes } from '@/lib/reclamos/busquedas'
import { NuevoWizard } from '@/components/reclamos/nuevo-wizard'
import { VolverA } from '@/components/volver-a'

// El envío al flujo puede arrastrar hasta 100 MB de adjuntos y el flujo
// espera a que Drive responda, con reintentos propios.
export const maxDuration = 300

export default async function NuevoReclamoPage() {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) redirect('/portales/seguros/reclamos')

  const busquedas = await getBusquedasRecientes(email)

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <VolverA href="/portales/seguros/reclamos" label="Volver al tablero" />
      <h1 className="text-2xl font-bold text-brand-100 mt-2 mb-6">Nuevo reclamo — Gastos Médicos</h1>
      <NuevoWizard busquedasIniciales={busquedas} />
    </main>
  )
}
