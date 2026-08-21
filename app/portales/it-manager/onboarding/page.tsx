import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { getDepartamentos } from '@/lib/rrhh/catalogos'
import { OnboardingWizard } from '@/components/it-manager/onboarding-wizard'

export default async function OnboardingPage() {
  const [employees, assets, licenses, departamentos] = await Promise.all([
    getEmployees(),
    getAssets(),
    getLicenses(),
    getDepartamentos(),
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
        departamentos={departamentos}
      />
    </div>
  )
}
