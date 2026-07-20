import { getEmployees, getAssets, getLicenses } from '@/lib/it-manager/queries'
import { OnboardingWizard } from '@/components/it-manager/onboarding-wizard'

export default async function OnboardingPage() {
  const [employees, assets, licenses] = await Promise.all([
    getEmployees(),
    getAssets(),
    getLicenses(),
  ])
  const availableAssets = assets.filter(a => a.status === 'available')
  const activeEmployees = employees.filter(e => e.status === 'active')

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Onboarding</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">Incorporar un nuevo usuario al sistema</p>
      </div>
      <OnboardingWizard
        employees={activeEmployees}
        availableAssets={availableAssets}
        licenses={licenses}
      />
    </div>
  )
}
