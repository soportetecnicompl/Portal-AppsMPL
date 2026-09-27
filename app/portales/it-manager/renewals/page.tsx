import { getLicenses } from '@/lib/it-manager/queries'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { RenewalsView } from '@/components/it-manager/renewals-view'
import { diasHastaRenovacion } from '@/lib/it-manager/fechas'

export default async function RenewalsPage() {
  const { ambito, empresas } = await requireITManagerPerms()
  const licenses = await getLicenses(ambito)

  // La renovación es el último día del mes indicado (ver lib/it-manager/fechas).
  // El cálculo anterior vivía aquí duplicado y daba por vencida toda licencia
  // que renovara este mes desde el día 2.
  const withDays = licenses
    .map(l => ({ ...l, daysUntil: diasHastaRenovacion(l.renewal_date) }))
    .filter((l): l is typeof l & { daysUntil: number } => l.daysUntil !== null)
    .sort((a, b) => a.daysUntil - b.daysUntil)

  const overdue = withDays.filter(l => l.daysUntil < 0)
  const due30   = withDays.filter(l => l.daysUntil >= 0 && l.daysUntil <= 30)
  const due90   = withDays.filter(l => l.daysUntil > 30 && l.daysUntil <= 90)

  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-brand-100">Renovaciones</h1>
        <p className="text-sm text-ink-60 mt-0.5">
          {overdue.length > 0 && <span className="text-error-100 font-semibold">{overdue.length} vencida{overdue.length > 1 ? 's' : ''} · </span>}
          {due30.length} en los próximos 30 días · {due90.length} en los próximos 90 días
        </p>
      </div>
      <RenewalsView allLicenses={withDays} empresas={empresas} />
    </div>
  )
}
