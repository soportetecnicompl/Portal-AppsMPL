import { getActivityLog } from '@/lib/it-manager/queries'
import { ActivityView } from '@/components/it-manager/activity-view'

export default async function ActividadPage() {
  const logs = await getActivityLog(500)

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Historial de Movimientos</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">
          Registro de todas las operaciones: equipos, usuarios y licencias
        </p>
      </div>
      <ActivityView logs={logs} />
    </div>
  )
}
