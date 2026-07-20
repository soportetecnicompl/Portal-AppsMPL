import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { EmployeesView } from '@/components/it-manager/employees-view'

export default async function EmployeesPage() {
  const [employees, assets, licenses, assignRes] = await Promise.all([
    getEmployees(),
    getAssets(),
    getLicenses(),
    getSupabase().from('license_assignments').select('license_id, employee_id'),
  ])

  const allAssignments = assignRes.data ?? []

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Usuarios</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">
          {employees.filter(e => e.status === 'active').length} activos ·{' '}
          {employees.filter(e => e.status === 'inactive').length} inactivos
        </p>
      </div>
      <EmployeesView
        employees={employees}
        assets={assets}
        licenses={licenses}
        allAssignments={allAssignments}
      />
    </div>
  )
}
