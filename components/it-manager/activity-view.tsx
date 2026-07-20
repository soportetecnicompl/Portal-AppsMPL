'use client'
import { useState } from 'react'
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
        <div className="flex bg-white border border-gray-200 rounded-lg overflow-hidden">
          {(Object.keys(FILTER_LABELS) as FilterGroup[]).map(f => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-2 text-sm font-medium transition-colors border-r last:border-r-0 border-gray-200 ${
                filter === f ? 'bg-blue-600 text-white' : 'text-[#6b7a99] hover:text-[#1a2035] hover:bg-gray-50'
              }`}
            >
              {FILTER_LABELS[f]}
              <span className={`ml-1.5 text-xs rounded-full px-1.5 py-0.5 ${filter === f ? 'bg-blue-500 text-white' : 'bg-gray-100 text-gray-500'}`}>
                {counts[f]}
              </span>
            </button>
          ))}
        </div>
        <input
          className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-56"
          placeholder="🔍 Buscar en historial..."
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        <span className="ml-auto text-sm text-[#6b7a99]">{filtered.length} movimiento{filtered.length !== 1 ? 's' : ''}</span>
      </div>

      <ActivityFeed logs={filtered} />
    </div>
  )
}
