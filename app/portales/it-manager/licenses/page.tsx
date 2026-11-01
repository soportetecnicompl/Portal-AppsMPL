import { getLicenses, getEmployees } from '@/lib/it-manager/queries'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { LicensesView } from '@/components/it-manager/licenses-view'
import { moneda } from '@/lib/formato'
import { esConsolidado } from '@/lib/empresas/ambito'
import { leerConsumoGoogle } from '@/lib/google/consumo-lectura'

export default async function LicensesPage() {
  const { perms, ambito, empresas } = await requireITManagerPerms()
  const [licenses, employees] = await Promise.all([getLicenses(ambito), getEmployees(ambito)])
  const total = licenses.reduce(
    (s, l) => s + (l.billing_cycle === 'monthly' ? l.cost_per_unit * 12 : l.cost_per_unit) * l.total_units,
    0
  )

  // El consumo real es un dato accesorio: si Google no contesta, la lista de licencias sigue en pie
  // y el consumo simplemente no se muestra (ver `leerConsumoGoogle`: lectura tolerante, por empresa
  // y sin preguntarle nada al `viewer`).
  const { consumo, skusConocidos } = await leerConsumoGoogle(perms.role, ambito)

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
        consumo={consumo}
        skusConocidos={skusConocidos}
      />
    </div>
  )
}
