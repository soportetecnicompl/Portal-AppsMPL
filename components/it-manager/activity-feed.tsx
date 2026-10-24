'use client'
import { useState, useEffect } from 'react'
import { type LucideIcon, UserPlus, UserMinus, Laptop, RotateCcw, KeyRound, Trash2, ClipboardList, Pencil, Ticket, MessageCircle, Link2, Unlink, CalendarDays } from 'lucide-react'
import type { ActivityLog, ActivityType } from '@/lib/it-manager/types'
import { diaCompleto, hora } from '@/lib/formato'

export const META: Record<ActivityType, { icon: LucideIcon; bg: string; color: string; label: string }> = {
  onboarding:      { icon: UserPlus,      bg: 'bg-success-10', color: 'text-success-150', label: 'Onboarding'     },
  offboarding:     { icon: UserMinus,     bg: 'bg-error-10',   color: 'text-error-150',   label: 'Offboarding'    },
  asset_assign:    { icon: Laptop,        bg: 'bg-info-10',    color: 'text-info-150',    label: 'Asignación'     },
  asset_return:    { icon: RotateCcw,     bg: 'bg-warning-10', color: 'text-warning-150', label: 'Devolución'     },
  license_assign:  { icon: KeyRound,      bg: 'bg-brand-10',   color: 'text-brand',       label: 'Lic. asignada'  },
  license_revoke:  { icon: Trash2,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Lic. revocada'  },
  employee_create: { icon: UserPlus,      bg: 'bg-success-10', color: 'text-success-150', label: 'Usuario nuevo'  },
  employee_update: { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Usuario edit.'  },
  employee_delete: { icon: UserMinus,     bg: 'bg-error-10',   color: 'text-error-150',   label: 'Usuario elim.'  },
  asset_create:    { icon: Laptop,        bg: 'bg-success-10', color: 'text-success-150', label: 'Equipo nuevo'   },
  asset_update:    { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Equipo edit.'   },
  asset_delete:    { icon: Trash2,        bg: 'bg-error-10',   color: 'text-error-150',   label: 'Equipo elim.'   },
  asset_link:      { icon: Link2,         bg: 'bg-info-10',    color: 'text-info-150',    label: 'Vinculado'      },
  asset_unlink:    { icon: Unlink,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Desvinculado'   },
  license_create:  { icon: KeyRound,      bg: 'bg-success-10', color: 'text-success-150', label: 'Lic. nueva'     },
  license_update:  { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Lic. editada'   },
  license_delete:  { icon: Trash2,        bg: 'bg-error-10',   color: 'text-error-150',   label: 'Lic. eliminada' },
  ticket_create:   { icon: Ticket,        bg: 'bg-info-10',    color: 'text-info-150',    label: 'Ticket nuevo'   },
  ticket_update:   { icon: Pencil,        bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Ticket edit.'   },
  ticket_delete:   { icon: Trash2,        bg: 'bg-error-10',   color: 'text-error-150',   label: 'Ticket elim.'   },
  ticket_comment:  { icon: MessageCircle, bg: 'bg-brand-10',   color: 'text-brand',       label: 'Comentario'     },
  // Incremento 1 de Google Workspace (lib/google/): estas seis se registran desde
  // los módulos que sí llaman al Admin SDK, no desde acá.
  google_user_create:    { icon: UserPlus,  bg: 'bg-success-10', color: 'text-success-150', label: 'Alta en Google'      },
  google_user_suspend:   { icon: UserMinus, bg: 'bg-error-10',   color: 'text-error-150',   label: 'Susp. en Google'     },
  google_user_restore:   { icon: RotateCcw, bg: 'bg-warning-10', color: 'text-warning-150', label: 'React. en Google'    },
  google_password_reset: { icon: KeyRound,  bg: 'bg-brand-10',   color: 'text-brand',       label: 'Reseteo contraseña'  },
  google_codes_generate: { icon: ClipboardList, bg: 'bg-info-10', color: 'text-info-150',   label: 'Códigos generados'   },
  google_signout:        { icon: Unlink,    bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Cierre de sesiones'  },
  google_license_assign: { icon: KeyRound,  bg: 'bg-success-10', color: 'text-success-150', label: 'Lic. Google asignada' },
  google_license_revoke: { icon: Trash2,    bg: 'bg-ink-10',     color: 'text-ink-60',      label: 'Lic. Google quitada'  },
  // El calendario compartido de ausencias de una empresa (RRHH, permisos guiados): configuración,
  // no la cuenta de nadie.
  google_calendar_config: { icon: CalendarDays, bg: 'bg-info-10', color: 'text-info-150', label: 'Calendario de ausencias' },
}

function groupByDate(logs: ActivityLog[]) {
  const groups: { label: string; items: ActivityLog[] }[] = []
  let currentLabel = ''
  for (const log of logs) {
    const label = diaCompleto(log.created_at)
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
  /**
   * Cómo se llama la empresa de un movimiento. SOLO se pasa en el consolidado (§7: «una columna
   * de empresa en cada tabla»); en una empresa sola queda `undefined` y no se pinta nada, porque
   * repetir el mismo nombre en cada renglón no dice nada que la franja de arriba no diga ya.
   *
   * Llega como función y no como lista de empresas para que el feed siga sin saber de
   * `lib/empresas`: quien lo usa ya resolvió el mapa.
   */
  nombreEmpresa?: (log: ActivityLog) => string
}

export function ActivityFeed({ logs, compact = false, nombreEmpresa }: Props) {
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
              const time = hora(log.created_at)
              return (
                <div key={log.id} className={`flex items-start gap-3 hover:bg-page/60 transition-colors ${compact ? 'px-3 py-2.5' : 'px-4 py-3'}`}>
                  <div className={`rounded-sm ${meta.bg} ${meta.color} flex items-center justify-center flex-shrink-0 mt-0.5 ${compact ? 'w-7 h-7 text-xs' : 'w-8 h-8 text-sm'}`}>
                    <Icon className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} strokeWidth={2} aria-hidden />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className={`text-brand-100 leading-snug ${compact ? 'text-xs' : 'text-sm'}`}>{log.description}</p>
                    {(log.employee || log.actor_email || nombreEmpresa) && (
                      <p className="text-[10px] text-ink-60 mt-0.5">
                        {nombreEmpresa && (
                          <span className="font-semibold text-brand mr-1.5">{nombreEmpresa(log)}</span>
                        )}
                        {log.employee && <>{log.employee.first_name} {log.employee.last_name}</>}
                        {log.employee && log.actor_email && ' · '}
                        {log.actor_email && <>por {log.actor_email}</>}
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
  // Los datos se guardan CON la url de la que salieron. Antes el efecto hacía `setLogs(null)` de
  // forma sincrónica para limpiar la pantalla al cambiar de url — un render en cascada. Guardando la
  // url junto a los datos, "todavía no hay datos de ESTA url" se deriva y el reseteo desaparece.
  //
  // De paso refuerza el AbortController: una respuesta vieja que llegue tarde queda etiquetada con
  // su url, así que no puede mostrarse bajo otra.
  const [datos, setDatos] = useState<{ url: string; logs: ActivityLog[] } | null>(null)

  useEffect(() => {
    const controlador = new AbortController()
    fetch(url, { signal: controlador.signal })
      .then(r => r.json())
      .then((logs: ActivityLog[]) => setDatos({ url, logs }))
      .catch((e: Error) => { if (e.name !== 'AbortError') setDatos({ url, logs: [] }) })
    return () => controlador.abort()
  }, [url])

  const logs = datos?.url === url ? datos.logs : null

  if (logs === null) {
    return (
      <div className="text-center py-10 text-ink-60 text-sm">Cargando historial...</div>
    )
  }

  return <ActivityFeed logs={logs} compact={compact} />
}
