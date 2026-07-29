'use client'
import { useState } from 'react'
import { Search } from 'lucide-react'
import type { ActivityLog, ActivityType } from '@/lib/it-manager/types'
import { ActivityFeed } from './activity-feed'

type FilterGroup = 'all' | 'usuarios' | 'equipos' | 'licencias'

const GRUPO: Record<ActivityType, FilterGroup> = {
  onboarding:     'usuarios',
  offboarding:    'usuarios',
  asset_assign:   'equipos',
  asset_return:   'equipos',
  license_assign: 'licencias',
  license_revoke: 'licencias',
}

const FILTER_LABELS: Record<FilterGroup, string> = {
  all:       'Todos',
  usuarios:  'Usuarios',
  equipos:   'Equipos',
  licencias: 'Licencias',
}

interface Props { logs: ActivityLog[] }

export function ActivityView({ logs }: Props) {
  const [filter, setFilter] = useState<FilterGroup>('all')
  const [q, setQ] = useState('')

  const filtered = logs.filter(log => {
    const matchGroup = filter === 'all' || GRUPO[log.type as ActivityType] === filter
    const matchQ = !q || log.description.toLowerCase().includes(q.toLowerCase()) ||
      (log.employee ? `${log.employee.first_name} ${log.employee.last_name}`.toLowerCase().includes(q.toLowerCase()) : false)
    return matchGroup && matchQ
  })

  const counts: Record<FilterGroup, number> = {
    all:       logs.length,
    usuarios:  logs.filter(l => GRUPO[l.type as ActivityType] === 'usuarios').length,
    equipos:   logs.filter(l => GRUPO[l.type as ActivityType] === 'equipos').length,
    licencias: logs.filter(l => GRUPO[l.type as ActivityType] === 'licencias').length,
  }

  return (
    <div>
      {/* Toolbar */}
      <div className="flex gap-3 mb-5 items-center flex-wrap">
        <div className="flex bg-ink-0 border border-brand-10 rounded-sm overflow-hidden">
          {(Object.keys(FILTER_LABELS) as FilterGroup[]).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-2 text-sm font-medium transition-colors border-r last:border-r-0 border-brand-10 ${
                filter === f ? 'bg-brand-hover text-ink-0' : 'text-ink-60 hover:text-brand-100 hover:bg-page'
              }`}
            >
              {FILTER_LABELS[f]}
              <span className={`ml-1.5 text-xs rounded-full px-1.5 py-0.5 ${filter === f ? 'bg-brand text-ink-0' : 'bg-ink-10 text-ink-60'}`}>
                {counts[f]}
              </span>
            </button>
          ))}
        </div>
        <div className="relative w-56">
          <Search className="w-4 h-4 text-ink-40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={2} aria-hidden />
          <input
            className="border border-brand-10 rounded-sm pl-9 pr-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0 w-full"
            placeholder="Buscar en historial..."
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <span className="ml-auto text-sm text-ink-60">{filtered.length} movimiento{filtered.length !== 1 ? 's' : ''}</span>
      </div>

      <ActivityFeed logs={filtered} />
    </div>
  )
}
