import { fechaEnHonduras } from '@/lib/fechas'
import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getProcesosAbiertosParaIt } from '@/lib/rrhh/procesos-server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { OffboardingWizard } from '@/components/it-manager/offboarding-wizard'

export default async function OffboardingPage() {
  const { ambito, empresas } = await requireITManagerPerms()
  const hoy = fechaEnHonduras()
  const [employees, assets, licenses, procesos] = await Promise.all([
    getEmployees(ambito),
    getAssets(ambito),
    getLicenses(ambito),
    getProcesosAbiertosParaIt(ambito, hoy),
  ])

  // Todas las asignaciones del ÁMBITO en una consulta, para que el asistente las tenga. Por el
  // cliente con ámbito: sin filtro esto mandaba al navegador los pares (licencia, persona) del
  // grupo entero, y no hay RLS que lo tape.
  const { data: allAssignments } = await clienteConAmbito(ambito)
    .tabla('license_assignments', 'employee_id, license_id')

  const activeEmployees = employees.filter(e => e.status === 'active')

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Offboarding</h1>
        <p className="text-sm text-ink-60 mt-0.5">Dar de baja a un usuario y recuperar sus recursos</p>
      </div>
      <OffboardingWizard
        employees={activeEmployees}
        assets={assets}
        licenses={licenses}
        empresas={empresas}
        allAssignments={allAssignments ?? []}
        procesos={procesos.filter(p => p.tipo === 'offboarding')}
      />
    </div>
  )
}
