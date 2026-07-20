import { getEmployees, getAssets, getLicenses, getEmpLicenseAssignments, getEmpAssets } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { OffboardingWizard } from '@/components/it-manager/offboarding-wizard'

export default async function OffboardingPage() {
  const [employees, assets, licenses] = await Promise.all([
    getEmployees(),
    getAssets(),
    getLicenses(),
  ])

  // Fetch all license_assignments in one query so the wizard has them
  const { data: allAssignments } = await getSupabase()
    .from('license_assignments')
    .select('employee_id, license_id')

  const activeEmployees = employees.filter(e => e.status === 'active')

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Offboarding</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">Dar de baja a un usuario y recuperar sus recursos</p>
      </div>
      <OffboardingWizard
        employees={activeEmployees}
        assets={assets}
        licenses={licenses}
        allAssignments={allAssignments ?? []}
      />
    </div>
  )
}
