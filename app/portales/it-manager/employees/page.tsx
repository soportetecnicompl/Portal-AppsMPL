import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { leerConsumoGoogle } from '@/lib/google/consumo-lectura'
import { EmployeesView } from '@/components/it-manager/employees-view'

export default async function EmployeesPage() {
  // El ámbito ya viaja en el contexto de IT Manager desde la Task 10 del multiempresa: esta
  // página consume el catálogo `getDepartamentos` de RRHH, que también lo exige.
  const { perms, ambito } = await requireITManagerPerms()

  const [employees, assets, licenses, assignRes, departamentos, { consumo }] = await Promise.all([
    getEmployees(ambito),
    getAssets(ambito),
    getLicenses(ambito),
    // Por el cliente con ámbito: `license_assignments` tiene `empresa_id` desde la Task 3, y sin
    // filtro esta consulta mandaba al navegador TODOS los pares (licencia, persona) del grupo. No
    // hay RLS —todo consulta con la service role key—, así que el filtro es este y nada más.
    clienteConAmbito(ambito).tabla('license_assignments', 'license_id, employee_id'),
    // El catálogo de RRHH. El campo de departamento dejó de ser texto libre: un trigger
    // desnormaliza el nombre del catálogo a employees.dept, así que lo que se teclee a mano se
    // pierde en el mismo guardado.
    getDepartamentos(ambito),
    // Cuántos puestos quedan de cada licencia de Google, según Google. Dato accesorio: nunca lanza,
    // y sin él «Asignar licencia» cae al conteo interno etiquetado, sin esconder nada.
    leerConsumoGoogle(perms.role, ambito),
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
        consumo={consumo}
        departamentos={departamentos}
      />
    </div>
  )
}
