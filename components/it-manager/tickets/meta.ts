import type { TicketStatus, TicketPriority, TicketType } from '@/lib/it-manager/types'

// Metadatos y etiquetas de los tickets. Vivían dentro de tickets-view.tsx, que
// eran 901 líneas con cuatro componentes; ahora los comparten la vista, los dos
// modales y la vista de "mis solicitudes" del portal de Soporte.

export const STATUS_META: Record<TicketStatus, { label: string; color: string; bg: string; dot: string }> = {
  abierto:     { label: 'Abierto',      color: 'text-info-150',    bg: 'bg-info-10 border-info-150/20',       dot: 'bg-info-100'    },
  en_progreso: { label: 'En progreso',  color: 'text-warning-150', bg: 'bg-warning-10 border-warning-150/20', dot: 'bg-warning-100' },
  pendiente:   { label: 'Pendiente',    color: 'text-warning-150', bg: 'bg-warning-10 border-warning-150/20', dot: 'bg-warning-100' },
  resuelto:    { label: 'Resuelto',     color: 'text-success-150', bg: 'bg-success-10 border-success-150/20', dot: 'bg-success-100' },
  cancelado:   { label: 'Cancelado',    color: 'text-ink-60',      bg: 'bg-ink-10 border-brand-10',           dot: 'bg-ink-40'      },
  escalado:    { label: 'Escalado',     color: 'text-error-150',   bg: 'bg-error-10 border-error-100/20',     dot: 'bg-error-100'   },
}

export const PRIORITY_META: Record<TicketPriority, { label: string; color: string; bg: string }> = {
  baja:    { label: 'Baja',    color: 'text-ink-60',      bg: 'bg-ink-10'      },
  media:   { label: 'Media',   color: 'text-info-150',    bg: 'bg-info-10'     },
  alta:    { label: 'Alta',    color: 'text-warning-150', bg: 'bg-warning-10'  },
  critica: { label: 'Crítica', color: 'text-error-150',   bg: 'bg-error-10'    },
}

export const TYPE_META: Record<TicketType, { label: string; icon: string }> = {
  soporte:   { label: 'Soporte técnico',    icon: '🔧' },
  acceso:    { label: 'Solicitud de acceso', icon: '🔑' },
  equipo:    { label: 'Solicitud de equipo', icon: '💻' },
  incidente: { label: 'Incidente',           icon: '⚠️' },
}

export const STATUS_FLOW: Record<TicketStatus, { label: string; next: TicketStatus; variant: 'primary' | 'success' | 'danger' | 'warn' }[]> = {
  abierto:     [
    { label: 'Asumir',    next: 'en_progreso', variant: 'primary'  },
    { label: 'Escalar',   next: 'escalado',    variant: 'warn'     },
    { label: 'Cancelar',  next: 'cancelado',   variant: 'danger'   },
  ],
  en_progreso: [
    { label: 'Resolver',  next: 'resuelto',    variant: 'success'  },
    { label: 'Pendiente', next: 'pendiente',   variant: 'warn'     },
    { label: 'Escalar',   next: 'escalado',    variant: 'danger'   },
  ],
  pendiente:   [
    { label: 'Reanudar',  next: 'en_progreso', variant: 'primary'  },
    { label: 'Resolver',  next: 'resuelto',    variant: 'success'  },
    { label: 'Cancelar',  next: 'cancelado',   variant: 'danger'   },
  ],
  escalado:    [
    { label: 'Asumir',    next: 'en_progreso', variant: 'primary'  },
    { label: 'Resolver',  next: 'resuelto',    variant: 'success'  },
  ],
  resuelto:    [
    { label: 'Reabrir',   next: 'abierto',     variant: 'warn'     },
  ],
  cancelado:   [
    { label: 'Reabrir',   next: 'abierto',     variant: 'warn'     },
  ],
}

export const VARIANT_CLASS = {
  primary: 'bg-accent hover:bg-accent-hover text-ink-0',
  success: 'bg-success-150 hover:bg-success-200 text-ink-0',
  danger:  'bg-error-10 hover:bg-error-100/10 text-error-150 border border-error-100/20',
  warn:    'bg-warning-10 hover:bg-warning-100/10 text-warning-150 border border-warning-150/20',
}

export function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1)  return 'ahora mismo'
  if (m < 60) return `hace ${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `hace ${h}h`
  const d = Math.floor(h / 24)
  return `hace ${d}d`
}
