import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { getProcesosAbiertosParaIt } from '@/lib/rrhh/procesos-server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { OffboardingWizard } from '@/components/it-manager/offboarding-wizard'

export default async function OffboardingPage() {
  const { ambito, empresas } = await requireITManagerPerms()
  const hoy = new Date().toISOString().slice(0, 10)
  const [employees, assets, licenses, procesos] = await Promise.all([
    getEmployees(ambito),
    getAssets(ambito),
    getLicenses(ambito),
    getProcesosAbiertosParaIt(ambito, hoy),
  ])

  // Fetch all license_assignments in one query so the wizard has them
  const { data: allAssignments } = await getSupabase()
    .from('license_assignments')
    .select('employee_id, license_id')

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
