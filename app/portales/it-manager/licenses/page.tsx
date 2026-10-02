import { getLicenses, getEmployees } from '@/lib/it-manager/queries'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { LicensesView } from '@/components/it-manager/licenses-view'
import { moneda } from '@/lib/formato'
import { esConsolidado } from '@/lib/empresas/ambito'
import { puedeGoogle } from '@/lib/google/permisos'
import { tenantsDeEmpresas } from '@/lib/google/tenants'
import { asignacionesDeTenant, skusAsignables } from '@/lib/google/licencias'
import { contarPorSku, unirSkus, type ConsumoPorEmpresa, type SkuConocido } from '@/lib/google/consumo'

export default async function LicensesPage() {
  const { perms, ambito, empresas } = await requireITManagerPerms()
  const [licenses, employees] = await Promise.all([getLicenses(ambito), getEmployees(ambito)])
  const total = licenses.reduce(
    (s, l) => s + (l.billing_cycle === 'monthly' ? l.cost_per_unit * 12 : l.cost_per_unit) * l.total_units,
    0
  )

  // El consumo real es un dato accesorio: si Google no contesta, la lista de licencias tiene que
  // seguir en pie y el consumo simplemente no se muestra. Mismo criterio que la ficha del
  // empleado — y al revés que el camino de escritura, donde tragarse el error sería mentir.
  //
  // Se cuenta POR EMPRESA, sobre el tenant de cada una: el mismo SKU puede existir en dos
  // tenants y sumarlos le mostraría a una empresa el consumo de la otra (en consolidado, dos
  // licencias con el mismo SKU cuentan cada una lo suyo).
  //
  // El `viewer` no ve nada de Google, ni siquiera de lectura (§6 del diseño): para él ni se
  // pregunta, no sólo se oculta.
  let consumo: ConsumoPorEmpresa = {}
  let skusConocidos: SkuConocido[] = []
  if (puedeGoogle(perms.role, 'ver')) {
    try {
      const empresaIds = ambito.tipo === 'una' ? [ambito.empresaId] : ambito.empresaIds
      const tenants = await tenantsDeEmpresas(empresaIds)
      for (const tenant of tenants) {
        const asignaciones = await asignacionesDeTenant(tenant)
        consumo[tenant.empresa_id] = Object.fromEntries(contarPorSku(asignaciones))
        skusConocidos = unirSkus(skusConocidos, skusAsignables(asignaciones))
      }
    } catch (e) {
      // Se muestra sin consumo, pero no en silencio: sin este renglón, "Google no contestó" y
      // "nadie tiene licencias" se ven exactamente igual.
      console.error('[google] no se pudo calcular el consumo de licencias', { message: (e as Error).message })
      consumo = {}
      skusConocidos = []
    }
  }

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
