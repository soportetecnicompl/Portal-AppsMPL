'use client'
import { type LucideIcon, UserPlus, UserMinus, Laptop, RotateCcw, KeyRound, Trash2, ClipboardList } from 'lucide-react'
import type { ActivityLog, ActivityType } from '@/lib/it-manager/types'

export const META: Partial<Record<ActivityType, { icon: LucideIcon; bg: string; color: string; label: string }>> = {
  onboarding:     { icon: UserPlus,      bg: 'bg-success-10', color: 'text-success-150', label: 'Onboarding'    },
  offboarding:    { icon: UserMinus,     bg: 'bg-error-10',   color: 'text-error-150',   label: 'Offboarding'   },
  asset_assign:   { icon: Laptop,        bg: 'bg-info-10',    color: 'text-info-150',    label: 'Asignación'    },
  asset_return:   { icon: RotateCcw,     bg: 'bg-warning-10', color: 'text-warning-150', label: 'Devolución'    },
  license_assign: { icon: KeyRound,      bg: 'bg-brand-10',   color: 'text-brand',       label: 'Lic. asignada' },
  license_revoke: { icon: Trash2,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Lic. revocada' },
}

function groupByDate(logs: ActivityLog[]) {
  const groups: { label: string; items: ActivityLog[] }[] = []
  let currentLabel = ''
  for (const log of logs) {
    const label = new Date(log.created_at).toLocaleDateString('es-HN', {
      weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
    })
    if (label !== currentLabel) {
      currentLabel = label
      groups.push({ label, items: [] })
    }
    groups[groups.length - 1].items.push(log)
  }
  return groups
}

interface Props {
  logs: ActivityLog[]
  compact?: boolean
}

export function ActivityFeed({ logs, compact = false }: Props) {
  if (logs.length === 0) {
    return (
      <div className="text-center py-12 text-ink-60">
        <ClipboardList className="w-8 h-8 mx-auto mb-2 opacity-30" strokeWidth={1.75} aria-hidden />
        <p className="text-sm">Sin movimientos registrados</p>
      </div>
    )
  }

  const groups = groupByDate(logs)

  return (
    <div className="space-y-4">
      {groups.map(group => (
        <div key={group.label}>
          <div className="flex items-center gap-3 mb-2">
            <div className="h-px flex-1 bg-brand-10" />
            <span className="text-[10px] font-bold text-ink-60 uppercase tracking-wide capitalize whitespace-nowrap">
              {group.label}
            </span>
            <div className="h-px flex-1 bg-brand-10" />
          </div>

          <div className="bg-ink-0 rounded-md border border-brand-10 shadow-2 overflow-hidden divide-y divide-brand-10">
            {group.items.map(log => {
              const meta = META[log.type as ActivityType] ?? { icon: ClipboardList, bg: 'bg-ink-10', color: 'text-ink-60', label: log.type }
              const Icon = meta.icon
              const time = new Date(log.created_at).toLocaleTimeString('es-HN', { hour: '2-digit', minute: '2-digit' })
              return (
                <div key={log.id} className={`flex items-start gap-3 hover:bg-page/60 transition-colors ${compact ? 'px-3 py-2.5' : 'px-4 py-3'}`}>
                  <div className={`rounded-sm ${meta.bg} ${meta.color} flex items-center justify-center flex-shrink-0 mt-0.5 ${compact ? 'w-7 h-7 text-xs' : 'w-8 h-8 text-sm'}`}>
                    <Icon className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} strokeWidth={2} aria-hidden />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-brand-100 leading-snug ${compact ? 'text-xs' : 'text-sm'}`}>{log.description}</p>
                    {log.employee && (
                      <p className="text-[10px] text-ink-60 mt-0.5">
                        {log.employee.first_name} {log.employee.last_name}
                      </p>
                    )}
                  </div>
                  <div className="text-right flex-shrink-0 space-y-1">
                    <span className={`inline-block font-semibold px-2 py-0.5 rounded-full ${meta.bg} ${meta.color} ${compact ? 'text-[9px]' : 'text-[10px]'}`}>
                      {meta.label}
                    </span>
                    <p className="text-[10px] text-ink-60">{time}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

interface AsyncFeedProps {
  url: string
  compact?: boolean
}

export function AsyncActivityFeed({ url, compact }: AsyncFeedProps) {
  return <_Loader url={url} compact={compact} />
}

import { useState, useEffect } from 'react'

function _Loader({ url, compact }: AsyncFeedProps) {
  const [logs, setLogs] = useState<ActivityLog[] | null>(null)

  useEffect(() => {
    setLogs(null)
    fetch(url).then(r => r.json()).then(setLogs).catch(() => setLogs([]))
  }, [url])

  if (logs === null) {
    return (
      <div className="text-center py-10 text-ink-60 text-sm">Cargando historial...</div>
    )
  }

  return <ActivityFeed logs={logs} compact={compact} />
}
