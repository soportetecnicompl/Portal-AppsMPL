import { fechaEnHonduras } from '@/lib/fechas'
import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { getProcesosAbiertosParaIt } from '@/lib/rrhh/procesos-server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { leerConsumoGoogle } from '@/lib/google/consumo-lectura'
import { OnboardingWizard } from '@/components/it-manager/onboarding-wizard'

export default async function OnboardingPage() {
  const { perms, ambito, empresas } = await requireITManagerPerms()
  const hoy = fechaEnHonduras()
  const [employees, assets, licenses, procesos, { consumo }] = await Promise.all([
    getEmployees(ambito),
    getAssets(ambito),
    getLicenses(ambito),
    // Los onboardings que RRHH tiene en curso. Solo el carril de IT: el avance del carril de RRHH
    // no viaja hasta acá.
    getProcesosAbiertosParaIt(ambito, hoy),
    // Cuántos puestos quedan de cada licencia de Google, según Google. Dato accesorio: nunca lanza,
    // y sin él el paso de licencias cae al conteo interno etiquetado, sin bloquear nada.
    leerConsumoGoogle(perms.role, ambito),
  ])
  const availableAssets = assets.filter(a => a.status === 'available')
  const activeEmployees = employees.filter(e => e.status === 'active')

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Onboarding</h1>
        <p className="text-sm text-ink-60 mt-0.5">Incorporar un nuevo usuario al sistema</p>
      </div>
      <OnboardingWizard
        employees={activeEmployees}
        availableAssets={availableAssets}
        licenses={licenses}
        consumo={consumo}
        empresas={empresas}
        procesos={procesos.filter(p => p.tipo === 'onboarding')}
      />
    </div>
  )
}
