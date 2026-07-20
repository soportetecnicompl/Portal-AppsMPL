import { getLicenses } from '@/lib/it-manager/queries'
import { getSupabase } from '@/lib/supabase/server'
import { CostsView } from '@/components/it-manager/costs-view'

export default async function CostsPage() {
  const sb = getSupabase()

  const [licenses, assignRes] = await Promise.all([
    getLicenses(),
    sb.from('license_assignments').select('license_id, employee_id, assigned_date, employee:employees(id,first_name,last_name,email,sede,dept)'),
  ])

  const assignments = assignRes.data ?? []

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Reporte de Costos</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">Distribución de licencias y gasto por empresa, departamento y usuario</p>
      </div>
      <CostsView licenses={licenses} assignments={assignments as any} />
    </div>
  )
}
