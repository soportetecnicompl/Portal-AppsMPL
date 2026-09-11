import { getLicenses } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { alcanzaAEmpresa } from '@/lib/empresas/ambito'
import { CostsView, type Assignment } from '@/components/it-manager/costs-view'

/** Lo que el select anidado trae del padrón. `empresa_id` es para filtrar, no para pintar. */
type EmpleadoAnidado = NonNullable<Assignment['employee']> & { empresa_id: string | null }

export default async function CostsPage() {
  // El ámbito, igual que en las ocho páginas hermanas de IT Manager. Esta pantalla consulta el
  // padrón por un join embebido (`employee:employees(...)`) y trae nombre, correo, sede y
  // departamento: sin este filtro, un usuario de AISA lee el padrón entero del grupo.
  const { ambito, empresas } = await requireITManagerPerms()

  const sb = getSupabase()

  const [licenses, assignRes] = await Promise.all([
    getLicenses(ambito),
    // `license_assignments` NO tiene `empresa_id` — se la agrega el Incremento 2 —, así que el
    // ámbito NO se puede aplicar a la tabla: el filtro va por el empleado embebido. Se pide
    // `empresa_id` en el select anidado y se descarta en memoria con `alcanzaAEmpresa` en vez de
    // filtrar con `employees!inner(...)` + `eq('employee.empresa_id', …)`: `aplicarAmbito` —el
    // único lugar del sistema que decide de qué empresas son las filas— trabaja sobre una columna
    // de la tabla consultada, no sobre una anidada, y escribir el filtro embebido a mano acá
    // sería una segunda implementación del ámbito fuera de ese único lugar.
    sb
      .from('license_assignments')
      .select(
        'license_id, employee_id, assigned_date, employee:employees(id,first_name,last_name,email,sede,dept,empresa_id)',
      ),
  ])

  const assignments: Assignment[] = []
  for (const fila of assignRes.data ?? []) {
    // supabase-js tipa la relación anidada como arreglo aunque `employee_id` sea una FK a-uno y
    // en runtime llegue un objeto. Antes esto se tapaba con un `as any`; aquí se normaliza a la
    // forma que declara `Assignment`.
    const bruto = fila.employee as unknown
    const emp = (Array.isArray(bruto) ? bruto[0] ?? null : bruto) as EmpleadoAnidado | null

    // `employee_id` es NOT NULL con FK en cascada (20240101000000_init.sql:63), así que el
    // empleado embebido siempre resuelve: un `emp` nulo solo puede venir de un select que falló,
    // y ahí descartar es lo correcto — no se puede probar que la fila esté dentro del ámbito.
    if (!emp?.empresa_id || !alcanzaAEmpresa(ambito, emp.empresa_id)) continue

    assignments.push({
      license_id:    fila.license_id,
      employee_id:   fila.employee_id,
      assigned_date: fila.assigned_date,
      employee: {
        id:         emp.id,
        first_name: emp.first_name,
        last_name:  emp.last_name,
        email:      emp.email,
        sede:       emp.sede,
        dept:       emp.dept,
      },
    })
  }

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Reporte de Costos</h1>
        <p className="text-sm text-ink-60 mt-0.5">Distribución de licencias y gasto por empresa, departamento y usuario</p>
      </div>
      <CostsView licenses={licenses} assignments={assignments} empresas={empresas} />
    </div>
  )
}
