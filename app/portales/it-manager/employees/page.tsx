import { auth } from '@/auth'
import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { resolverContextoEmpresa } from '@/lib/empresas/guard'
import { EmployeesView } from '@/components/it-manager/employees-view'

export default async function EmployeesPage() {
  // El ámbito todavía no viaja en el contexto de IT Manager (eso lo agrega la Task 10 del
  // multiempresa): esta página consume el catálogo `getDepartamentos` de RRHH, que ya lo exige, así
  // que se resuelve acá con el mismo `resolverContextoEmpresa` que usan los guards de cada módulo.
  const session = await auth()
  const { ambito } = await resolverContextoEmpresa(session!.user!.email!)

  const [employees, assets, licenses, assignRes, departamentos] = await Promise.all([
    getEmployees(),
    getAssets(),
    getLicenses(),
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
