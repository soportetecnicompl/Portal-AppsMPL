'use client'
import Link from 'next/link'
import { Insignia } from '@/components/ui/insignia'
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
/**
 * Los cuatro indicadores. TODOS del mismo color (marino, con el círculo de la marca): el color de
 * estado se guarda para lo que sí es estado —los días que faltan, abajo—. Antes cada tarjeta tenía
 * el suyo (azul, verde, amarillo) sin que el color dijera nada.
 */
function StatGrid({ stats }: { stats: DashboardStats }) {
  const cards: { label: string; value: string | number; sub: string; icon: LucideIcon }[] = [
    { label: 'Usuarios activos',     value: stats.activeEmployees,            sub: `${stats.inactiveEmployees} inactivos`,  icon: Users },
    { label: 'Equipos disponibles',  value: stats.availableAssets,            sub: `${stats.assignedAssets} asignados`,    icon: Laptop },
    { label: 'Licencias',            value: stats.totalLicenses,              sub: `${stats.monthlyLicenses} mensuales`,   icon: KeyRound },
    { label: 'Gasto anual licencias', value: moneda(stats.annualLicenseCost), sub: 'Total suscripciones',                       icon: DollarSign },
  ]

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((c) => {
        const Icon = c.icon
        return (
          <div key={c.label} className="bg-ink-0 rounded-md border border-brand-10 shadow-2 p-4 flex flex-col gap-1">
            <span className="relative w-9 h-9 rounded-full bg-accent-20 text-brand-100 grid place-items-center mb-1">
              <Icon className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden />
              <span aria-hidden className="absolute top-0 right-0 w-2 h-2 rounded-full bg-accent" />
            </span>
            <p className="text-xs font-semibold text-ink-60">{c.label}</p>
            <p className="text-2xl font-bold text-brand-100 leading-tight">{c.value}</p>
            <p className="text-xs text-ink-60">{c.sub}</p>
          </div>
        )
      })}
    </div>
  )
}

// ─── Upcoming Renewals ───────────────────────────────────────
/** El estado de una renovación, con el mismo criterio de días que Licencias y Renovaciones. */
const VARIANTE_RENOVACION = {
  vencida: 'error', urgente: 'error', proxima: 'aviso', lejana: 'exito',
} as const

function UpcomingRenewals({ renewals, empresas }: { renewals: (License & { daysUntil: number })[]; empresas: Empresa[] }) {
  const nombres = nombresDeEmpresa(empresas)
  return (
    <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 overflow-hidden">
      <div className="px-5 py-4 border-b border-brand-10 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-brand-100">
          <AlertTriangle className="w-4 h-4 text-warning-150" strokeWidth={2} aria-hidden />
          Renovaciones próximas <span className="text-ink-60 font-normal">(90 días)</span>
        </h2>
        <Link href="/portales/it-manager/renewals" className="text-xs font-semibold text-accent hover:underline shrink-0">
          Ver todas →
        </Link>
      </div>
      {renewals.length === 0 ? (
        <div className="text-center py-10 text-ink-60">
          <CircleCheck className="w-8 h-8 mx-auto mb-2 opacity-40" strokeWidth={1.75} aria-hidden />
          <p className="text-sm">Sin vencimientos próximos</p>
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-accent-10 text-brand-100 text-[11px] font-bold uppercase tracking-wide">
              <th scope="col" className="text-left px-4 py-2.5">Licencia</th>
              <th scope="col" className="text-left px-4 py-2.5">Vence</th>
              <th scope="col" className="text-left px-4 py-2.5">Quedan</th>
              <th scope="col" className="text-right px-4 py-2.5">Costo/año</th>
            </tr>
          </thead>
          <tbody>
            {renewals.slice(0, 5).map((l) => {
              const days = l.daysUntil
              const annual = licAnnualCost(l) * l.total_units
              return (
                <tr key={l.id} className="border-t border-brand-10 hover:bg-accent-10/60 transition-colors">
                  <td className="px-4 py-2.5 min-w-0">
                    <p className="font-semibold text-brand-100 truncate">{l.name} <span className="font-normal text-ink-60">{l.plan}</span></p>
                    <p className="text-[11px] text-ink-60 truncate">{nombres.get(l.empresa_id) ?? 'Empresa desconocida'} · {l.provider}</p>
                  </td>
                  <td className="px-4 py-2.5 text-ink-60 whitespace-nowrap tabular-nums">{l.renewal_date}</td>
                  <td className="px-4 py-2.5">
                    <Insignia variante={VARIANTE_RENOVACION[estadoRenovacion(days)]}>
                      {days === 0 ? 'último día' : `${days} día${days === 1 ? '' : 's'}`}
                    </Insignia>
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold text-brand-100 whitespace-nowrap tabular-nums">{moneda(annual)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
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
      <div className="px-5 py-4 border-b border-brand-10 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-brand-100">
          <ClipboardList className="w-4 h-4" strokeWidth={2} aria-hidden />
          Actividad reciente
        </h2>
        <Link href="/portales/it-manager/actividad" className="text-xs font-semibold text-accent hover:underline shrink-0">
          Historial →
        </Link>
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
