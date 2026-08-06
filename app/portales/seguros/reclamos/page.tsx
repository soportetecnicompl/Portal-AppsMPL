import Link from 'next/link'
import { Plus } from 'lucide-react'
import { getReclamos, getReclamoTipos } from '@/lib/reclamos/queries'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { TableroView } from '@/components/reclamos/tablero-view'
import { BuscarEnSalesforce } from '@/components/reclamos/buscar-en-salesforce'
import { VolverA } from '@/components/volver-a'

export default async function ReclamosPage() {
  const [reclamos, tipos, ctx] = await Promise.all([
    getReclamos(),
    getReclamoTipos(),
    requireReclamosPerms(),
  ])

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <VolverA href="/portales/seguros" label="Volver a Seguros" />
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-100">Reclamos</h1>
          <p className="text-ink-60 mt-1 text-sm">Todos los ramos — gastos médicos, autos, incendio, etc.</p>
        </div>
        {ctx.perms.canCreate && (
          <Link
            href="/portales/seguros/reclamos/nuevo"
            className="inline-flex items-center gap-1.5 bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm transition-colors"
          >
            <Plus className="w-4 h-4" strokeWidth={2} aria-hidden />
            Nuevo reclamo
          </Link>
        )}
      </div>

      <BuscarEnSalesforce />

      <TableroView reclamos={reclamos} tipos={tipos} canCreate={ctx.perms.canCreate} />
    </main>
  )
}
