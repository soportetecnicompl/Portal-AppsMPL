import { getAssets, getEmployees } from '@/lib/it-manager/queries'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { AssetsView } from '@/components/it-manager/assets-view'
import { esConsolidado } from '@/lib/empresas/ambito'

export default async function AssetsPage() {
  const { ambito, empresas } = await requireITManagerPerms()
  const [assets, employees] = await Promise.all([getAssets(ambito), getEmployees(ambito)])

  const available = assets.filter(a => a.status === 'available').length
  const assigned = assets.filter(a => a.status === 'assigned').length
  const maintenance = assets.filter(a => a.status === 'maintenance').length

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Equipos</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          {assets.length} total · {assigned} asignados · {available} disponibles
          {maintenance > 0 && ` · ${maintenance} en mantenimiento`}
        </p>
      </div>
      <AssetsView
        assets={assets}
        employees={employees}
        empresas={empresas}
        consolidado={esConsolidado(ambito)}
      />
    </div>
  )
}
