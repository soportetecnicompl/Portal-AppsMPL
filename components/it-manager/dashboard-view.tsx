'use client'
import type { DashboardStats, License, ActivityLog } from '@/lib/it-manager/types'
import { licAnnualCost } from '@/lib/it-manager/types'

interface Props { stats: DashboardStats }

export function DashboardView({ stats }: Props) {
  return (
    <div className="space-y-6">
      <StatGrid stats={stats} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <UpcomingRenewals renewals={stats.upcomingRenewals} />
        <RecentActivity activity={stats.recentActivity} />
      </div>
    </div>
  )
}

// ─── Stat Grid ───────────────────────────────────────────────
function StatGrid({ stats }: { stats: DashboardStats }) {
  const cards = [
    {
      label: 'Usuarios Activos',
      value: stats.activeEmployees,
      sub: `${stats.inactiveEmployees} inactivos`,
      color: 'text-blue-600',
      bg: 'bg-blue-50',
      icon: '👥',
    },
    {
      label: 'Equipos Disponibles',
      value: stats.availableAssets,
      sub: `${stats.assignedAssets} asignados`,
      color: 'text-green-600',
      bg: 'bg-green-50',
      icon: '💻',
    },
    {
      label: 'Licencias',
      value: stats.totalLicenses,
      sub: `${stats.monthlyLicenses} mensuales`,
      color: 'text-amber-600',
      bg: 'bg-amber-50',
      icon: '🔑',
    },
    {
      label: 'Gasto Anual Licencias',
      value: `$${Math.round(stats.annualLicenseCost).toLocaleString('en-US')}`,
      sub: 'Total suscripciones',
      color: 'text-purple-600',
      bg: 'bg-purple-50',
      icon: '💰',
    },
  ]

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((c) => (
        <div key={c.label} className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[11px] font-bold text-[#6b7a99] uppercase tracking-[0.6px]">{c.label}</p>
            <span className={`w-8 h-8 rounded-lg ${c.bg} flex items-center justify-center text-base`}>{c.icon}</span>
          </div>
          <p className={`text-2xl font-extrabold ${c.color}`}>{c.value}</p>
          <p className="text-[11px] text-[#6b7a99] mt-1">{c.sub}</p>
        </div>
      ))}
    </div>
  )
}

// ─── Upcoming Renewals ───────────────────────────────────────
function UpcomingRenewals({ renewals }: { renewals: (License & { daysUntil: number })[] }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
      <div className="px-5 py-4 border-b border-gray-100">
        <h2 className="text-sm font-bold text-[#1a2035]">⚠️ Renovaciones próximas <span className="text-[#6b7a99] font-normal">(90 días)</span></h2>
      </div>
      <div className="p-4 space-y-3">
        {renewals.length === 0 ? (
          <div className="text-center py-10 text-[#6b7a99]">
            <p className="text-3xl mb-2 opacity-40">✅</p>
            <p className="text-sm">Sin vencimientos próximos</p>
          </div>
        ) : (
          renewals.slice(0, 5).map((l) => <RenewalCard key={l.id} license={l} />)
        )}
      </div>
    </div>
  )
}

function RenewalCard({ license: l }: { license: License & { daysUntil: number } }) {
  const days = l.daysUntil
  const color = days < 30 ? { text: 'text-red-600', bg: 'bg-red-50' }
    : days < 60 ? { text: 'text-amber-600', bg: 'bg-amber-50' }
    : { text: 'text-green-600', bg: 'bg-green-50' }

  const annual = licAnnualCost(l) * l.total_units

  return (
    <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-100 hover:border-gray-200 transition-colors">
      <div className={`w-12 h-12 rounded-lg ${color.bg} ${color.text} flex flex-col items-center justify-center shrink-0 font-bold`}>
        <span className="text-lg leading-none">{days}</span>
        <span className="text-[9px] uppercase tracking-wide">días</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#1a2035] truncate">{l.name} <span className="font-normal text-[#6b7a99]">{l.plan}</span></p>
        <p className="text-[11px] text-[#6b7a99] truncate">{l.company} · {l.provider} · Vence: {l.renewal_date}</p>
      </div>
      <div className="text-right shrink-0">
        <p className="text-sm font-bold text-blue-600">${annual.toLocaleString('en-US', { maximumFractionDigits: 0 })}</p>
        <p className="text-[10px] text-[#6b7a99]">/año</p>
      </div>
    </div>
  )
}

// ─── Recent Activity ─────────────────────────────────────────
const ACTIVITY_META: Record<string, { icon: string; bg: string; color: string }> = {
  onboarding:      { icon: '✅', bg: 'bg-green-50',  color: 'text-green-700'  },
  offboarding:     { icon: '🚪', bg: 'bg-red-50',    color: 'text-red-700'    },
  asset_assign:    { icon: '💻', bg: 'bg-blue-50',   color: 'text-blue-700'   },
  asset_return:    { icon: '↩️', bg: 'bg-amber-50',  color: 'text-amber-700'  },
  license_assign:  { icon: '🔑', bg: 'bg-purple-50', color: 'text-purple-700' },
  license_revoke:  { icon: '🗑️', bg: 'bg-gray-100',  color: 'text-gray-600'   },
}

function RecentActivity({ activity }: { activity: ActivityLog[] }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
      <div className="px-5 py-4 border-b border-gray-100">
        <h2 className="text-sm font-bold text-[#1a2035]">📋 Actividad reciente</h2>
      </div>
      <div className="p-4">
        {activity.length === 0 ? (
          <div className="text-center py-10 text-[#6b7a99]">
            <p className="text-3xl mb-2 opacity-40">📋</p>
            <p className="text-sm">Sin actividad aún</p>
          </div>
        ) : (
          <div className="space-y-1">
            {activity.slice(0, 8).map((a) => {
              const meta = ACTIVITY_META[a.type] ?? { icon: '📋', bg: 'bg-gray-100', color: 'text-gray-600' }
              const date = new Date(a.created_at).toLocaleDateString('es-HN', {
                day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
              })
              return (
                <div key={a.id} className="flex items-start gap-3 py-2 border-b border-gray-50 last:border-0">
                  <div className={`w-8 h-8 rounded-lg ${meta.bg} ${meta.color} flex items-center justify-center text-sm shrink-0`}>
                    {meta.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-[#1a2035] leading-snug">{a.description}</p>
                    <p className="text-[11px] text-[#6b7a99] mt-0.5">{date}</p>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
