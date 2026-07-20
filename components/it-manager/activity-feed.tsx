'use client'
import type { ActivityLog, ActivityType } from '@/lib/it-manager/types'

export const META: Record<ActivityType, { icon: string; bg: string; color: string; label: string }> = {
  onboarding:     { icon: '✅', bg: 'bg-green-100',  color: 'text-green-700',  label: 'Onboarding'    },
  offboarding:    { icon: '🚪', bg: 'bg-red-100',    color: 'text-red-700',    label: 'Offboarding'   },
  asset_assign:   { icon: '💻', bg: 'bg-blue-100',   color: 'text-blue-700',   label: 'Asignación'    },
  asset_return:   { icon: '↩️', bg: 'bg-amber-100',  color: 'text-amber-700',  label: 'Devolución'    },
  license_assign: { icon: '🔑', bg: 'bg-purple-100', color: 'text-purple-700', label: 'Lic. asignada' },
  license_revoke: { icon: '🗑️', bg: 'bg-gray-100',   color: 'text-gray-600',   label: 'Lic. revocada' },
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
      <div className="text-center py-12 text-[#6b7a99]">
        <p className="text-3xl mb-2 opacity-30">📋</p>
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
            <div className="h-px flex-1 bg-gray-200" />
            <span className="text-[10px] font-bold text-[#6b7a99] uppercase tracking-wide capitalize whitespace-nowrap">
              {group.label}
            </span>
            <div className="h-px flex-1 bg-gray-200" />
          </div>

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden divide-y divide-gray-50">
            {group.items.map(log => {
              const meta = META[log.type as ActivityType] ?? { icon: '📋', bg: 'bg-gray-100', color: 'text-gray-600', label: log.type }
              const time = new Date(log.created_at).toLocaleTimeString('es-HN', { hour: '2-digit', minute: '2-digit' })
              return (
                <div key={log.id} className={`flex items-start gap-3 hover:bg-gray-50/60 transition-colors ${compact ? 'px-3 py-2.5' : 'px-4 py-3'}`}>
                  <div className={`rounded-lg ${meta.bg} flex items-center justify-center flex-shrink-0 mt-0.5 ${compact ? 'w-7 h-7 text-xs' : 'w-8 h-8 text-sm'}`}>
                    {meta.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-[#1a2035] leading-snug ${compact ? 'text-xs' : 'text-sm'}`}>{log.description}</p>
                    {log.employee && (
                      <p className="text-[10px] text-[#6b7a99] mt-0.5">
                        {log.employee.first_name} {log.employee.last_name}
                      </p>
                    )}
                  </div>
                  <div className="text-right flex-shrink-0 space-y-1">
                    <span className={`inline-block font-semibold px-2 py-0.5 rounded-full ${meta.bg} ${meta.color} ${compact ? 'text-[9px]' : 'text-[10px]'}`}>
                      {meta.label}
                    </span>
                    <p className="text-[10px] text-[#6b7a99]">{time}</p>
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
      <div className="text-center py-10 text-[#6b7a99] text-sm">Cargando historial...</div>
    )
  }

  return <ActivityFeed logs={logs} compact={compact} />
}
