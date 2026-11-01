import { getLicenses, getEmployees } from '@/lib/it-manager/queries'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { LicensesView } from '@/components/it-manager/licenses-view'
import { moneda } from '@/lib/formato'
import { esConsolidado } from '@/lib/empresas/ambito'

export default async function LicensesPage() {
  const { ambito, empresas } = await requireITManagerPerms()
  const [licenses, employees] = await Promise.all([getLicenses(ambito), getEmployees(ambito)])
  const total = licenses.reduce(
    (s, l) => s + (l.billing_cycle === 'monthly' ? l.cost_per_unit * 12 : l.cost_per_unit) * l.total_units,
    0
  )
  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Licencias</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          {licenses.length} servicios · Gasto anual total:{' '}
          <span className="font-semibold text-brand">{moneda(total)}</span>
        </p>
      </div>
      <LicensesView
        licenses={licenses}
        employees={employees}
        empresas={empresas}
        consolidado={esConsolidado(ambito)}
      />
    </div>
  )
}
