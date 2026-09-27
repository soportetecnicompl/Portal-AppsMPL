'use client'
import type { DashboardStats, License, ActivityLog } from '@/lib/it-manager/types'
import { licAnnualCost } from '@/lib/it-manager/types'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { fechaCorta, moneda } from '@/lib/formato'
import { estadoRenovacion } from '@/lib/it-manager/fechas'
import {
  Users,
  Laptop,
  KeyRound,
  DollarSign,
  AlertTriangle,
  CircleCheck,
  ClipboardList,
  UserPlus,
  UserMinus,
  Undo2,
  Trash2,
  type LucideIcon,
} from 'lucide-react'

interface Props { stats: DashboardStats; empresas: Empresa[] }

export function DashboardView({ stats, empresas }: Props) {
  return (
    <div className="space-y-6">
      <StatGrid stats={stats} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <UpcomingRenewals renewals={stats.upcomingRenewals} empresas={empresas} />
        <RecentActivity activity={stats.recentActivity} />
      </div>
    </div>
  )
}

// ─── Stat Grid ───────────────────────────────────────────────
function StatGrid({ stats }: { stats: DashboardStats }) {
  const cards: { label: string; value: string | number; sub: string; color: string; bg: string; icon: LucideIcon }[] = [
    {
      label: 'Usuarios Activos',
      value: stats.activeEmployees,
      sub: `${stats.inactiveEmployees} inactivos`,
      color: 'text-brand',
      bg: 'bg-brand-10',
      icon: Users,
    },
    {
      label: 'Equipos Disponibles',
      value: stats.availableAssets,
      sub: `${stats.assignedAssets} asignados`,
      color: 'text-success-150',
      bg: 'bg-success-10',
      icon: Laptop,
    },
    {
      label: 'Licencias',
      value: stats.totalLicenses,
      sub: `${stats.monthlyLicenses} mensuales`,
      color: 'text-warning-150',
      bg: 'bg-warning-10',
      icon: KeyRound,
    },
    {
      label: 'Gasto Anual Licencias',
      value: moneda(stats.annualLicenseCost),
      sub: 'Total suscripciones',
      color: 'text-brand',
      bg: 'bg-brand-10',
      icon: DollarSign,
    },
  ]

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((c) => {
        const Icon = c.icon
        return (
          <div key={c.label} className="bg-ink-0 rounded-md border border-brand-10 shadow-2 p-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-[11px] font-bold text-ink-60 uppercase tracking-[0.6px]">{c.label}</p>
              <span className={`w-8 h-8 rounded-sm ${c.bg} ${c.color} flex items-center justify-center`}>
                <Icon className="w-4 h-4" strokeWidth={2} aria-hidden />
              </span>
            </div>
            <p className={`text-2xl font-extrabold ${c.color}`}>{c.value}</p>
            <p className="text-[11px] text-ink-60 mt-1">{c.sub}</p>
          </div>
        )
      })}
    </div>
  )
}

// ─── Upcoming Renewals ───────────────────────────────────────
function UpcomingRenewals({ renewals, empresas }: { renewals: (License & { daysUntil: number })[]; empresas: Empresa[] }) {
  return (
    <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2">
      <div className="px-5 py-4 border-b border-brand-10">
        <h2 className="flex items-center gap-2 text-sm font-bold text-brand-100">
          <AlertTriangle className="w-4 h-4 text-warning-150" strokeWidth={2} aria-hidden />
          Renovaciones próximas <span className="text-ink-60 font-normal">(90 días)</span>
        </h2>
      </div>
      <div className="p-4 space-y-3">
        {renewals.length === 0 ? (
          <div className="text-center py-10 text-ink-60">
            <CircleCheck className="w-8 h-8 mx-auto mb-2 opacity-40" strokeWidth={1.75} aria-hidden />
            <p className="text-sm">Sin vencimientos próximos</p>
          </div>
        ) : (
          renewals.slice(0, 5).map((l) => <RenewalCard key={l.id} license={l} empresas={empresas} />)
        )}
      </div>
    </div>
  )
}

function RenewalCard({ license: l, empresas }: { license: License & { daysUntil: number }; empresas: Empresa[] }) {
  const days = l.daysUntil
  const color = days < 30 ? { text: 'text-error-100', bg: 'bg-error-10' }
    : days < 60 ? { text: 'text-warning-150', bg: 'bg-warning-10' }
    : { text: 'text-success-150', bg: 'bg-success-10' }

  const annual = licAnnualCost(l) * l.total_units
  const empresaNombre = nombresDeEmpresa(empresas).get(l.empresa_id) ?? 'Empresa desconocida'

  return (
    <div className="flex items-center gap-3 p-3 rounded-sm border border-brand-10 hover:border-brand-30 transition-colors">
      <div className={`w-12 h-12 rounded-sm ${color.bg} ${color.text} flex flex-col items-center justify-center shrink-0 font-bold`}>
        <span className="text-lg leading-none">{days}</span>
        <span className="text-[9px] uppercase tracking-wide">días</span>
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-brand-100 truncate">{l.name} <span className="font-normal text-ink-60">{l.plan}</span></p>
        <p className="text-[11px] text-ink-60 truncate">
          {empresaNombre} · {l.provider} · Vence: {l.renewal_date}
          {' · '}
          <span className={
            estadoRenovacion(days) === 'urgente' ? 'text-error-150 font-semibold' :
            estadoRenovacion(days) === 'proxima' ? 'text-warning-150 font-medium' :
            'text-ink-60'
          }>
            {days === 0 ? 'último día' : `en ${days} día${days === 1 ? '' : 's'}`}
          </span>
        </p>
      </div>
      <div className="text-right shrink-0">
        <p className="text-sm font-bold text-brand">{moneda(annual)}</p>
        <p className="text-[10px] text-ink-60">/año</p>
      </div>
    </div>
  )
}

// ─── Recent Activity ─────────────────────────────────────────
const ACTIVITY_META: Record<string, { icon: LucideIcon; bg: string; color: string }> = {
  onboarding:      { icon: UserPlus,      bg: 'bg-success-10',  color: 'text-success-150'  },
  offboarding:     { icon: UserMinus,     bg: 'bg-error-10',    color: 'text-error-150'    },
  asset_assign:    { icon: Laptop,        bg: 'bg-info-10',     color: 'text-info-150'     },
  asset_return:    { icon: Undo2,         bg: 'bg-warning-10',  color: 'text-warning-150'  },
  license_assign:  { icon: KeyRound,      bg: 'bg-brand-10',    color: 'text-brand'        },
  license_revoke:  { icon: Trash2,        bg: 'bg-ink-10',      color: 'text-ink-60'       },
}

function RecentActivity({ activity }: { activity: ActivityLog[] }) {
  return (
    <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2">
      <div className="px-5 py-4 border-b border-brand-10">
        <h2 className="flex items-center gap-2 text-sm font-bold text-brand-100">
          <ClipboardList className="w-4 h-4" strokeWidth={2} aria-hidden />
          Actividad reciente
        </h2>
      </div>
      <div className="p-4">
        {activity.length === 0 ? (
          <div className="text-center py-10 text-ink-60">
            <ClipboardList className="w-8 h-8 mx-auto mb-2 opacity-40" strokeWidth={1.75} aria-hidden />
            <p className="text-sm">Sin actividad aún</p>
          </div>
        ) : (
          <div className="space-y-1">
            {activity.slice(0, 8).map((a) => {
              const meta = ACTIVITY_META[a.type] ?? { icon: ClipboardList, bg: 'bg-ink-10', color: 'text-ink-60' }
              const Icon = meta.icon
              const date = fechaCorta(a.created_at)
              return (
                <div key={a.id} className="flex items-start gap-3 py-2 border-b border-brand-10 last:border-0">
                  <div className={`w-8 h-8 rounded-sm ${meta.bg} ${meta.color} flex items-center justify-center shrink-0`}>
                    <Icon className="w-4 h-4" strokeWidth={2} aria-hidden />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] text-brand-100 leading-snug">{a.description}</p>
                    <p className="text-[11px] text-ink-60 mt-0.5">{date}</p>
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
