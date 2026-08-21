'use client'

import { Ticket as TicketIcon, UserCog } from 'lucide-react'
import { STATUS_META, PRIORITY_META, TYPE_META, timeAgo } from '@/components/it-manager/tickets/meta'
import type { Ticket } from '@/lib/it-manager/types'

/**
 * Seguimiento para quien reportó el ticket: solo lectura, sin acciones de IT.
 * Antes la única pista era "guarda este número" en la pantalla de envío.
 */
export function MisTicketsView({ tickets }: { tickets: Ticket[] }) {
  if (tickets.length === 0) {
    return (
      <div className="text-center py-16 text-ink-60 bg-ink-0 border border-brand-10 rounded-md">
        <TicketIcon className="w-10 h-10 mx-auto mb-3 opacity-30" strokeWidth={1.75} aria-hidden />
        <p className="text-sm">Cuando reportes una solicitud, aparecerá aquí con su estado.</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {tickets.map(t => {
        const sm = STATUS_META[t.status]
        const pm = PRIORITY_META[t.priority]
        const tm = TYPE_META[t.type]
        return (
          <div key={t.id} className="bg-ink-0 border border-brand-10 rounded-md px-4 py-3.5 shadow-2">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="text-xs font-mono font-semibold text-ink-60">#{t.number}</span>
              <span className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sm.bg} ${sm.color}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${sm.dot}`} />{sm.label}
              </span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${pm.bg} ${pm.color}`}>{pm.label}</span>
              <span className="text-xs text-ink-60">{tm.icon} {tm.label}</span>
            </div>

            <p className="font-semibold text-brand-100 text-sm leading-snug">{t.title}</p>
            {t.description && (
              <p className="text-xs text-ink-60 mt-1 whitespace-pre-wrap">{t.description}</p>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-2 text-xs text-ink-60">
              <span>Reportado {timeAgo(t.created_at)}</span>
              {t.assigned_to && (
                <span className="inline-flex items-center gap-1">
                  <UserCog className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
                  Atiende {t.assigned_to}
                </span>
              )}
              {t.resolved_at && (
                <span className="text-success-150 font-medium">
                  Resuelto {timeAgo(t.resolved_at)}
                </span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
