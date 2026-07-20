import { getLicenses, getEmployees } from '@/lib/it-manager/queries'
import { LicensesView } from '@/components/it-manager/licenses-view'

export default async function LicensesPage() {
  const [licenses, employees] = await Promise.all([getLicenses(), getEmployees()])
  const total = licenses.reduce(
    (s, l) => s + (l.billing_cycle === 'monthly' ? l.cost_per_unit * 12 : l.cost_per_unit) * l.total_units,
    0
  )
  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Licencias</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">
          {licenses.length} servicios · Gasto anual total:{' '}
          <span className="font-semibold text-blue-600">${Math.round(total).toLocaleString()}</span>
        </p>
      </div>
      <LicensesView licenses={licenses} employees={employees} />
    </div>
  )
}
