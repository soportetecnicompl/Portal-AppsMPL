import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { getProcesosAbiertosParaIt } from '@/lib/rrhh/procesos-server'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { OnboardingWizard } from '@/components/it-manager/onboarding-wizard'

export default async function OnboardingPage() {
  const { ambito } = await requireITManagerPerms()
  const hoy = new Date().toISOString().slice(0, 10)
  const [employees, assets, licenses, procesos] = await Promise.all([
    getEmployees(ambito),
    getAssets(),
    getLicenses(),
    // Los onboardings que RRHH tiene en curso. Solo el carril de IT: el avance del carril de RRHH
    // no viaja hasta acá.
    getProcesosAbiertosParaIt(hoy),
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
        procesos={procesos.filter(p => p.tipo === 'onboarding')}
      />
    </div>
  )
}
