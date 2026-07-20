'use client'
import { useState } from 'react'
import type { License } from '@/lib/it-manager/types'
import { licAnnualCost } from '@/lib/it-manager/types'

interface LicenseWithDays extends License {
  daysUntil: number
}

interface Props {
  allLicenses: LicenseWithDays[]
}

function urgencyBadge(days: number) {
  if (days < 0) return { label: 'Vencida', cls: 'bg-red-100 text-red-700 border border-red-200', dot: 'bg-red-500' }
  if (days <= 7) return { label: `${days}d`, cls: 'bg-red-50 text-red-600 border border-red-200', dot: 'bg-red-500' }
  if (days <= 30) return { label: `${days}d`, cls: 'bg-amber-50 text-amber-700 border border-amber-200', dot: 'bg-amber-400' }
  if (days <= 90) return { label: `${days}d`, cls: 'bg-blue-50 text-blue-700 border border-blue-200', dot: 'bg-blue-400' }
  return { label: `${days}d`, cls: 'bg-gray-50 text-gray-600 border border-gray-200', dot: 'bg-gray-400' }
}

function SectionHeader({ title, count, accent }: { title: string; count: number; accent: string }) {
  return (
    <div className={`flex items-center gap-2 mb-3 mt-6 first:mt-0`}>
      <span className={`w-2 h-2 rounded-full ${accent}`} />
      <h2 className="text-sm font-bold text-[#1a2035]">{title}</h2>
      <span className="text-xs text-[#6b7a99]">({count})</span>
    </div>
  )
}

function LicenseCard({ lic }: { lic: LicenseWithDays }) {
  const badge = urgencyBadge(lic.daysUntil)
  const annualCost = licAnnualCost(lic) * lic.total_units

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 flex gap-4 hover:shadow-md transition-shadow">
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
            <p className="text-sm font-bold text-[#1a2035]">{lic.name}</p>
            <p className="text-xs text-[#6b7a99] mt-0.5">{lic.provider} · {lic.plan}</p>
          </div>
          <div className="text-right flex-shrink-0">
            <p className="text-sm font-bold text-blue-600 font-mono">${annualCost.toFixed(0)}</p>
            <p className="text-[10px] text-[#6b7a99]">anual · {lic.total_units} seat{lic.total_units > 1 ? 's' : ''}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 mt-3 flex-wrap">
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-blue-50 text-blue-700">
            {lic.company}
          </span>
          <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${lic.billing_cycle === 'monthly' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600'}`}>
            {lic.billing_cycle === 'monthly' ? 'Mensual' : 'Anual'}
          </span>
          {lic.renewal_date && (
            <span className="text-xs text-[#6b7a99]">
              📅 {lic.renewal_date}
            </span>
          )}
          {lic.payment_method && (
            <span className="text-xs text-[#6b7a99]">
              💳 {lic.payment_method}
            </span>
          )}
          {(lic.assigned_count ?? 0) > 0 && (
            <span className="text-xs text-[#6b7a99]">
              👤 {lic.assigned_count} asignados
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

type Filter = 'all' | 'overdue' | '30' | '90' | 'upcoming'

export function RenewalsView({ allLicenses }: Props) {
  const [filter, setFilter] = useState<Filter>('all')
  const [q, setQ] = useState('')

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
    return [l.name, l.provider, l.plan, l.company].some(v => v?.toLowerCase().includes(s))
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
    gray: 'bg-gray-600 text-white',
    red: 'bg-red-600 text-white',
    amber: 'bg-amber-500 text-white',
    blue: 'bg-blue-600 text-white',
    green: 'bg-green-600 text-white',
  }

  return (
    <div>
      {/* Alert banner */}
      {overdue.length > 0 && (
        <div className="mb-4 bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="text-red-500 text-lg">⚠️</span>
          <div>
            <p className="text-sm font-bold text-red-700">
              {overdue.length} licencia{overdue.length > 1 ? 's' : ''} vencida{overdue.length > 1 ? 's' : ''}
            </p>
            <p className="text-xs text-red-600">Revisar y renovar a la brevedad posible.</p>
          </div>
        </div>
      )}

      {/* Cost summary banner */}
      {totalDue90 > 0 && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          <p className="text-sm font-semibold text-amber-800">
            Gasto en renovaciones próximas (90 días):{' '}
            <span className="text-blue-700 font-bold font-mono">${totalDue90.toFixed(2)}</span>
          </p>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <input
          className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-60"
          placeholder="🔍 Buscar servicio..."
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        <div className="flex gap-1.5 flex-wrap ml-auto">
          {FILTERS.map(f => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                filter === f.key
                  ? filterColors[f.color]
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {f.label}
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${filter === f.key ? 'bg-white/30' : 'bg-gray-200 text-gray-600'}`}>
                {f.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Cards */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-[#6b7a99]">
          <div className="text-4xl mb-3 opacity-30">📅</div>
          <p className="text-sm">Sin licencias en este período</p>
        </div>
      ) : filter === 'all' ? (
        <div className="space-y-1">
          {overdue.length > 0 && (
            <>
              <SectionHeader title="Vencidas" count={overdue.length} accent="bg-red-500" />
              <div className="space-y-2">
                {overdue.filter(l => !q || [l.name, l.provider, l.plan, l.company].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} />
                ))}
              </div>
            </>
          )}
          {due30.length > 0 && (
            <>
              <SectionHeader title="Próximos 30 días" count={due30.length} accent="bg-amber-400" />
              <div className="space-y-2">
                {due30.filter(l => !q || [l.name, l.provider, l.plan, l.company].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} />
                ))}
              </div>
            </>
          )}
          {due90.length > 0 && (
            <>
              <SectionHeader title="Próximos 60–90 días" count={due90.length} accent="bg-blue-400" />
              <div className="space-y-2">
                {due90.filter(l => !q || [l.name, l.provider, l.plan, l.company].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} />
                ))}
              </div>
            </>
          )}
          {upcoming.length > 0 && (
            <>
              <SectionHeader title="Más de 90 días" count={upcoming.length} accent="bg-green-400" />
              <div className="space-y-2">
                {upcoming.filter(l => !q || [l.name, l.provider, l.plan, l.company].some(v => v?.toLowerCase().includes(q.toLowerCase()))).map(l => (
                  <LicenseCard key={l.id} lic={l} />
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(l => (
            <LicenseCard key={l.id} lic={l} />
          ))}
        </div>
      )}
    </div>
  )
}
