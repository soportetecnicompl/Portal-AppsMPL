import { getLicenses } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { CostsView, type Assignment } from '@/components/it-manager/costs-view'

export default async function CostsPage() {
  const sb = getSupabase()

  const [licenses, assignRes] = await Promise.all([
    getLicenses(),
    sb.from('license_assignments').select('license_id, employee_id, assigned_date, employee:employees(id,first_name,last_name,email,sede,dept)'),
  ])

  // supabase-js tipa la relación anidada como arreglo aunque `employee_id` sea
  // una FK a-uno y en runtime llegue un objeto. Antes esto se tapaba con un
  // `as any`; aquí se normaliza a la forma que declara `Assignment`.
  const assignments: Assignment[] = (assignRes.data ?? []).map(a => ({
    license_id:    a.license_id,
    employee_id:   a.employee_id,
    assigned_date: a.assigned_date,
    employee:      Array.isArray(a.employee) ? (a.employee[0] ?? null) : a.employee,
  }))

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Reporte de Costos</h1>
        <p className="text-sm text-ink-60 mt-0.5">Distribución de licencias y gasto por empresa, departamento y usuario</p>
      </div>
      <CostsView licenses={licenses} assignments={assignments} />
    </div>
  )
}
