'use client'
import { useState } from 'react'
import { Calendar, CreditCard, User, AlertTriangle, Search } from 'lucide-react'
import type { License } from '@/lib/it-manager/types'
import { licAnnualCost } from '@/lib/it-manager/types'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { estadoRenovacion } from '@/lib/it-manager/fechas'
import { moneda } from '@/lib/formato'
import { generarCsv } from '@/lib/csv'
import { BotonExportar } from '@/components/it-manager/ui'
import { usoDeLicencia, FUENTE_EN_LINEA, type ConsumoPorEmpresa } from '@/lib/google/consumo'

interface LicenseWithDays extends License {
  daysUntil: number
}

interface Props {
  allLicenses: LicenseWithDays[]
  empresas: Empresa[]
  /**
   * Cuántas asignaciones tiene cada SKU en Google, por empresa. Opcional y vacío por defecto: es un
   * dato accesorio, y si Google no contestó (o el rol no ve Google) la tarjeta cae al conteo del
   * portal y lo dice.
   */
  consumo?: ConsumoPorEmpresa
}

/** Sin dato de Google: referencia estable, y nunca un `{}` nuevo por render. */
const SIN_CONSUMO: ConsumoPorEmpresa = {}

function urgencyBadge(days: number) {
  if (days < 0) return { label: 'Vencida', cls: 'bg-error-10 text-error-150 border border-error-100/20', dot: 'bg-error-100' }
  if (days <= 7) return { label: `${days}d`, cls: 'bg-error-10 text-error-100 border border-error-100/20', dot: 'bg-error-100' }
  if (days <= 30) return { label: `${days}d`, cls: 'bg-warning-10 text-warning-150 border border-warning-100/20', dot: 'bg-warning-100' }
  if (days <= 90) return { label: `${days}d`, cls: 'bg-info-10 text-info-150 border border-info-100/20', dot: 'bg-info-100' }
  return { label: `${days}d`, cls: 'bg-page text-ink-60 border border-brand-10', dot: 'bg-ink-40' }
}

function SectionHeader({ title, count, accent }: { title: string; count: number; accent: string }) {
  return (
    <div className={`flex items-center gap-2 mb-3 mt-6 first:mt-0`}>
      <span className={`w-2 h-2 rounded-full ${accent}`} />
      <h2 className="text-sm font-bold text-brand-100">{title}</h2>
      <span className="text-xs text-ink-60">({count})</span>
    </div>
  )
}

function LicenseCard({ lic, nombresEmpresa, consumo }: { lic: LicenseWithDays; nombresEmpresa: ReadonlyMap<string, string>; consumo: ConsumoPorEmpresa }) {
  const badge = urgencyBadge(lic.daysUntil)
  const annualCost = licAnnualCost(lic) * lic.total_units
  const empresaNombre = nombresEmpresa.get(lic.empresa_id) ?? 'Empresa desconocida'
  // UNA cifra con su fuente, la misma regla que el módulo de Licencias (`usoDeLicencia`): con dato
  // de Google manda Google; sin él, el registro del portal y la tarjeta lo dice.
  const { usadas, fuente } = usoDeLicencia(lic, consumo)
  const fuenteEnLinea = FUENTE_EN_LINEA[fuente]

  return (
    <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 p-4 flex gap-4 hover:shadow-4 transition-shadow">
      {/* Urgency indicator */}
      <div className="flex flex-col items-center justify-center w-14 flex-shrink-0">
        <div className={`w-2 h-2 rounded-full ${badge.dot} mb-1`} />
        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${badge.cls} whitespace-nowrap`}>
          {badge.label}
        </span>
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-brand-100">{lic.name}</p>
            <p className="text-xs text-ink-60 mt-0.5">{lic.provider} · {lic.plan}</p>
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-sm font-bold text-brand font-mono">{moneda(annualCost)}</p>
            <p className="text-[10px] text-ink-60">anual · {lic.total_units} seat{lic.total_units > 1 ? 's' : ''}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 mt-3 flex-wrap">
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-brand-10 text-brand">
            {empresaNombre}
          </span>
          <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${lic.billing_cycle === 'monthly' ? 'bg-warning-10 text-warning-150' : 'bg-ink-10 text-ink-60'}`}>
            {lic.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
          </span>
          {lic.renewal_date && (
            <span className="inline-flex items-center gap-1 text-xs text-ink-60">
              <Calendar className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
              {lic.renewal_date}
            </span>
          )}
          {lic.payment_method && (
            <span className="inline-flex items-center gap-1 text-xs text-ink-60">
              <CreditCard className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
              {lic.payment_method}
            </span>
          )}
          {usadas > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-ink-60">
              <User className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
              {usadas} asignados{fuenteEnLinea ? ` ${fuenteEnLinea}` : ''}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

type Filter = 'all' | 'overdue' | '30' | '90' | 'upcoming'

export function RenewalsView({ allLicenses, empresas, consumo = SIN_CONSUMO }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')
  const nombresEmpresa = nombresDeEmpresa(empresas)
  const empresaNombre = (l: LicenseWithDays) => nombresEmpresa.get(l.empresa_id) ?? 'Empresa desconocida'

  const overdue = allLicenses.filter(l => l.daysUntil < 0)
  const due30 = allLicenses.filter(l => l.daysUntil >= 0 && l.daysUntil <= 30)
  const due90 = allLicenses.filter(l => l.daysUntil > 30 && l.daysUntil <= 90)
  const upcoming = allLicenses.filter(l => l.daysUntil > 90)

  const base = filter === 'overdue' ? overdue
    : filter === '30' ? due30
    : filter === '90' ? due90
    : filter === 'upcoming' ? upcoming
    : allLicenses

  const filtered = base.filter(l => {
    if (!q) return true
    const s = q.toLowerCase()
    return [l.name, l.provider, l.plan, empresaNombre(l)].some(v => v?.toLowerCase().includes(s))
  })

  const totalDue90 = [...overdue, ...due30, ...due90].reduce((s, l) => s + licAnnualCost(l) * l.total_units, 0)

  const FILTERS: { key: Filter; label: string; count: number; color: string }[] = [
    { key: 'all', label: 'Todas', count: allLicenses.length, color: 'gray' },
    { key: 'overdue', label: 'Vencidas', count: overdue.length, color: 'red' },
    { key: '30', label: '30 días', count: due30.length, color: 'amber' },
    { key: '90', label: '90 días', count: due90.length, color: 'blue' },
    { key: 'upcoming', label: 'Próximas', count: upcoming.length, color: 'green' },
  ]

  const filterColors: Record<string, string> = {
    gray: 'bg-ink-100 text-ink-0',
    red: 'bg-error-150 text-ink-0',
    amber: 'bg-warning-150 text-ink-0',
    blue: 'bg-info-150 text-ink-0',
    green: 'bg-success-150 text-ink-0',
  }

  return (
    <div>
      {/* Alert banner */}
      {overdue.length > 0 && (
        <div className="mb-4 bg-error-10 border border-error-100/20 rounded-md px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-error-100 flex-shrink-0" strokeWidth={2} aria-hidden />
          <div>
            <p className="text-sm font-bold text-error-150">
              {overdue.length} licencia{overdue.length > 1 ? 's' : ''} vencida{overdue.length > 1 ? 's' : ''}
            </p>
            <p className="text-xs text-error-100">Revisar y renovar a la brevedad posible.</p>
          </div>
        </div>
      )}

      {/* Cost summary banner */}
      {totalDue90 > 0 && (
        <div className="mb-4 bg-warning-10 border border-warning-100/20 rounded-md px-4 py-3">
          <p className="text-sm font-semibold text-warning-150">
            Gasto en renovaciones próximas (90 días):{' '}
            <span className="text-brand font-bold font-mono">{moneda(totalDue90, { decimales: 2 })}</span>
          </p>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <div className="relative w-60">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-40" strokeWidth={2} aria-hidden />
          <input
            className="border border-brand-10 rounded-sm pl-9 pr-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-full"
            placeholder="Buscar servicio..."
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <BotonExportar
          nombreArchivo="renovaciones"
          deshabilitado={allLicenses.length === 0}
          onGenerar={() => generarCsv(allLicenses, [
            { encabezado: 'Licencia',          valor: l => l.name },
            { encabezado: 'Empresa',           valor: l => empresaNombre(l) },
            { encabezado: 'Proveedor',         valor: l => l.provider },
            { encabezado: 'Renovación',        valor: l => l.renewal_date },
            { encabezado: 'Días',              valor: l => l.daysUntil },
            { encabezado: 'Estado',            valor: l => estadoRenovacion(l.daysUntil) },
            { encabezado: 'Unidades',          valor: l => l.total_units },
            { encabezado: 'Costo anual total', valor: l => licAnnualCost(l) * l.total_units },
            { encabezado: 'Forma de pago',     valor: l => l.payment_method },
          ])}
        />
        <div className="flex gap-1.5 flex-wrap ml-auto">
          {FILTERS.map(f => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                filter === f.key
                  ? filterColors[f.color]
                  : 'bg-ink-10 text-ink-60 hover:bg-brand-10'
              }`}
            >
              {f.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${filter === f.key ? 'bg-ink-0/30' : 'bg-brand-10 text-ink-60'}`}>
                {f.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Cards */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-ink-60">
          <Calendar className="w-12 h-12 mx-auto mb-3 text-ink-40 opacity-30" strokeWidth={1.75} aria-hidden />
          <p className="text-sm">Sin licencias en este período</p>
        </div>
      ) : filter === 'all' ? (
        <div className="space-y-1">
          {overdue.length > 0 && (
            <>
              <SectionHeader title="Vencidas" count={overdue.length} accent="bg-error-100" />
              <div className="space-y-2">
                {overdue.filter(l => !q || [l.name, l.provider, l.plan, empresaNombre(l)].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} nombresEmpresa={nombresEmpresa} consumo={consumo} />
                ))}
              </div>
            </>
          )}
          {due30.length > 0 && (
            <>
              <SectionHeader title="Próximos 30 días" count={due30.length} accent="bg-warning-100" />
              <div className="space-y-2">
                {due30.filter(l => !q || [l.name, l.provider, l.plan, empresaNombre(l)].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} nombresEmpresa={nombresEmpresa} consumo={consumo} />
                ))}
              </div>
            </>
          )}
          {due90.length > 0 && (
            <>
              <SectionHeader title="Próximos 60–90 días" count={due90.length} accent="bg-info-100" />
              <div className="space-y-2">
                {due90.filter(l => !q || [l.name, l.provider, l.plan, empresaNombre(l)].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} nombresEmpresa={nombresEmpresa} consumo={consumo} />
                ))}
              </div>
            </>
          )}
          {upcoming.length > 0 && (
            <>
              <SectionHeader title="Más de 90 días" count={upcoming.length} accent="bg-success-100" />
              <div className="space-y-2">
                {upcoming.filter(l => !q || [l.name, l.provider, l.plan, empresaNombre(l)].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} nombresEmpresa={nombresEmpresa} consumo={consumo} />
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(l => (
            <LicenseCard key={l.id} lic={l} nombresEmpresa={nombresEmpresa} consumo={consumo} />
          ))}
        </div>
      )}
    </div>
  )
}
