import { getAssets, getEmployees } from '@/lib/it-manager/queries'
import { AssetsView } from '@/components/it-manager/assets-view'

export default async function AssetsPage() {
  const [assets, employees] = await Promise.all([getAssets(), getEmployees()])

  const available = assets.filter(a => a.status === 'available').length
  const assigned = assets.filter(a => a.status === 'assigned').length
  const maintenance = assets.filter(a => a.status === 'maintenance').length

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Equipos</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">
          {assets.length} total · {assigned} asignados · {available} disponibles
          {maintenance > 0 && ` · ${maintenance} en mantenimiento`}
        </p>
      </div>
      <AssetsView assets={assets} employees={employees} />
    </div>
  )
}
