'use client'
import { useState } from 'react'
import { Search } from 'lucide-react'
import type { ActivityLog, ActivityType } from '@/lib/it-manager/types'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'
import { ActivityFeed } from './activity-feed'

type FilterGroup = 'all' | 'usuarios' | 'equipos' | 'licencias' | 'tickets'

// Record completo a propósito: si se añade un ActivityType, TypeScript obliga a
// decidir en qué grupo del filtro cae.
const GRUPO: Record<ActivityType, FilterGroup> = {
  onboarding:      'usuarios',
  offboarding:     'usuarios',
  employee_create: 'usuarios',
  employee_update: 'usuarios',
  employee_delete: 'usuarios',
  asset_assign:    'equipos',
  asset_return:    'equipos',
  asset_create:    'equipos',
  asset_update:    'equipos',
  asset_delete:    'equipos',
  asset_link:      'equipos',
  asset_unlink:    'equipos',
  license_assign:  'licencias',
  license_revoke:  'licencias',
  license_create:  'licencias',
  license_update:  'licencias',
  license_delete:  'licencias',
  ticket_create:   'tickets',
  ticket_update:   'tickets',
  ticket_delete:   'tickets',
  ticket_comment:  'tickets',
  // Incremento 1 de Google Workspace: las seis son acciones sobre la cuenta de
  // un empleado, así que caen en el mismo grupo que onboarding/offboarding.
  google_user_create:    'usuarios',
  google_user_suspend:   'usuarios',
  google_user_restore:   'usuarios',
  google_password_reset: 'usuarios',
  google_codes_generate: 'usuarios',
  google_signout:        'usuarios',
  // Son licencias aunque vivan en la cuenta de Google: quien filtra por "Licencias" las busca ahí.
  google_license_assign: 'licencias',
  google_license_revoke: 'licencias',
  // No hay un grupo de configuración: cae con lo demás de Google Workspace.
  google_calendar_config: 'usuarios',
}

const FILTER_LABELS: Record<FilterGroup, string> = {
  all:       'Todos',
  usuarios:  'Usuarios',
  equipos:   'Equipos',
  licencias: 'Licencias',
  tickets:   'Tickets',
}

interface Props {
  logs: ActivityLog[]
  /** Para resolver el nombre de la empresa de cada movimiento en el consolidado (§7). */
  empresas: Empresa[]
  /** `esConsolidado(ambito)`, resuelto en el servidor. Enciende la empresa por renglón. */
  consolidado: boolean
}

export function ActivityView({ logs, empresas, consolidado }: Props) {
  const [filter, setFilter] = useState<FilterGroup>('all')
  const [q, setQ] = useState('')

  const nombresEmpresa = nombresDeEmpresa(empresas)
  // En consolidado cada renglón dice de qué empresa es, y la búsqueda la alcanza: si la columna
  // se ve pero no se puede buscar, con tres empresas mezcladas el filtro sirve la mitad.
  const nombreEmpresa = consolidado
    ? (log: ActivityLog) => nombresEmpresa.get(log.empresa_id) ?? 'Empresa desconocida'
    : undefined

  const qNorm = q.trim().toLowerCase()

  const filtered = logs.filter(log => {
    const matchGroup = filter === 'all' || GRUPO[log.type as ActivityType] === filter
    const matchQ = !qNorm || [
      log.description,
      log.actor_email,
      log.employee ? `${log.employee.first_name} ${log.employee.last_name}` : '',
      nombreEmpresa ? nombreEmpresa(log) : '',
    ].some(v => v.toLowerCase().includes(qNorm))
    return matchGroup && matchQ
  })

  const counts: Record<FilterGroup, number> = {
    all:       logs.length,
    usuarios:  logs.filter(l => GRUPO[l.type as ActivityType] === 'usuarios').length,
    equipos:   logs.filter(l => GRUPO[l.type as ActivityType] === 'equipos').length,
    licencias: logs.filter(l => GRUPO[l.type as ActivityType] === 'licencias').length,
    tickets:   logs.filter(l => GRUPO[l.type as ActivityType] === 'tickets').length,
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
            placeholder={consolidado
              ? 'Buscar en historial (descripción, persona, quién, empresa)...'
              : 'Buscar en historial (descripción, persona, quién)...'}
            value={q}
            onChange={e => setQ(e.target.value)}
          />
        </div>
        <span className="ml-auto text-sm text-ink-60">{filtered.length} movimiento{filtered.length !== 1 ? 's' : ''}</span>
      </div>

      <ActivityFeed logs={filtered} nombreEmpresa={nombreEmpresa} />
    </div>
  )
}
