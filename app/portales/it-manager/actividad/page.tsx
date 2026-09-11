import { getActivityLog } from '@/lib/it-manager/queries'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { ActivityView } from '@/components/it-manager/activity-view'

export default async function ActividadPage() {
  const { ambito } = await requireITManagerPerms()
  const logs = await getActivityLog(ambito, 500)

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Historial de Movimientos</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          Registro de todas las operaciones: equipos, usuarios y licencias
        </p>
      </div>
      <ActivityView logs={logs} />
    </div>
  )
}
