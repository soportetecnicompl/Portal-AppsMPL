import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { EmployeesView } from '@/components/it-manager/employees-view'

export default async function EmployeesPage() {
  // El ámbito ya viaja en el contexto de IT Manager desde la Task 10 del multiempresa: esta
  // página consume el catálogo `getDepartamentos` de RRHH, que también lo exige.
  const { ambito } = await requireITManagerPerms()

  const [employees, assets, licenses, assignRes, departamentos] = await Promise.all([
    getEmployees(ambito),
    getAssets(ambito),
    getLicenses(ambito),
    getSupabase().from('license_assignments').select('license_id, employee_id'),
    // El catálogo de RRHH. El campo de departamento dejó de ser texto libre: un trigger
    // desnormaliza el nombre del catálogo a employees.dept, así que lo que se teclee a mano se
    // pierde en el mismo guardado.
    getDepartamentos(ambito),
  ])

  const allAssignments = assignRes.data ?? []

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Usuarios</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          {employees.filter(e => e.status === 'active').length} activos ·{' '}
          {employees.filter(e => e.status === 'inactive').length} inactivos
        </p>
      </div>
      <EmployeesView
        employees={employees}
        assets={assets}
        licenses={licenses}
        allAssignments={allAssignments}
        departamentos={departamentos}
      />
    </div>
  )
}
