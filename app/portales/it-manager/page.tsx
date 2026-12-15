import { getDashboardStats } from '@/lib/it-manager/queries'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { DashboardView } from '@/components/it-manager/dashboard-view'
import { esConsolidado } from '@/lib/empresas/ambito'
import Link from 'next/link'
import { Plus } from 'lucide-react'

export default async function DashboardPage() {
  const { ambito, empresas, perms } = await requireITManagerPerms()
  const stats = await getDashboardStats(ambito)
  return (
    <div className="p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-brand-100">Dashboard</h1>
          <p className="text-sm text-ink-60 mt-0.5">Resumen de activos, licencias y personal</p>
        </div>
        {/* Como el mockup: la acción principal a la vista. Sin permiso, o en el consolidado (que es de solo lectura), no se ofrece. */}
        {perms.canTicket && !esConsolidado(ambito) && (
          <Link
            href="/portales/it-manager/tickets?nuevo=1"
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-pill bg-accent text-ink-0 text-sm font-semibold hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} aria-hidden />
            Nuevo ticket
          </Link>
        )}
      </div>
      <DashboardView stats={stats} empresas={empresas} />
    </div>
  )
}
