import { getDashboardStats } from '@/lib/it-manager/queries'
import { DashboardView } from '@/components/it-manager/dashboard-view'

export default async function DashboardPage() {
  const stats = await getDashboardStats()
  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Dashboard</h1>
        <p className="text-sm text-ink-60 mt-0.5">Resumen de activos, licencias y personal</p>
      </div>
      <DashboardView stats={stats} />
    </div>
  )
}
