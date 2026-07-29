import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { NuevoWizard } from '@/components/reclamos/nuevo-wizard'

export default async function NuevoReclamoPage() {
  const { perms } = await requireReclamosPerms()
  if (!perms.canCreate) redirect('/portales/seguros/reclamos')

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link href="/portales/seguros/reclamos" className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Volver al tablero
      </Link>
      <h1 className="text-2xl font-bold text-brand-100 mt-2 mb-6">Nuevo reclamo — Gastos Médicos</h1>
      <NuevoWizard />
    </main>
  )
}
