import { getLicenses } from '@/lib/it-manager/queries'
import { RenewalsView } from '@/components/it-manager/renewals-view'

export default async function RenewalsPage() {
  const licenses = await getLicenses()

  const now = new Date()
  const withDays = licenses
    .filter(l => l.renewal_date)
    .map(l => {
      const d = new Date(l.renewal_date + '-01')
      const daysUntil = Math.ceil((d.getTime() - now.getTime()) / 86400000)
      return { ...l, daysUntil }
    })
    .sort((a, b) => a.daysUntil - b.daysUntil)

  const overdue = withDays.filter(l => l.daysUntil < 0)
  const due30 = withDays.filter(l => l.daysUntil >= 0 && l.daysUntil <= 30)
  const due90 = withDays.filter(l => l.daysUntil > 30 && l.daysUntil <= 90)
  const upcoming = withDays.filter(l => l.daysUntil > 90)

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-[#1a2035]">Renovaciones</h1>
        <p className="text-sm text-[#6b7a99] mt-0.5">
          {overdue.length > 0 && <span className="text-red-600 font-semibold">{overdue.length} vencida{overdue.length > 1 ? 's' : ''} · </span>}
          {due30.length} en los próximos 30 días · {due90.length} en los próximos 90 días
        </p>
      </div>
      <RenewalsView allLicenses={withDays as any} />
    </div>
  )
}
