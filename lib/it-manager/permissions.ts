export type ITManagerRole = 'admin' | 'tecnico' | 'viewer'

export interface Perms {
  role:      ITManagerRole
  canCreate: boolean  // crear registros
  canEdit:   boolean  // editar + asignar
  canDelete: boolean  // eliminar (solo admin)
  canTicket: boolean  // crear/gestionar tickets (admin + tecnico)
}

export function buildPerms(role: ITManagerRole): Perms {
  return {
    role,
    canCreate: role !== 'viewer',
    canEdit:   role !== 'viewer',
    canDelete: role === 'admin',
    canTicket: role !== 'viewer',
  }
}

export const ROLE_LABELS: Record<ITManagerRole, { label: string; color: string; bg: string }> = {
  admin:   { label: 'Administrador', color: 'text-error-150',  bg: 'bg-error-10 border-error-100/30'   },
  tecnico: { label: 'Técnico IT',    color: 'text-info-150', bg: 'bg-info-10 border-info-100/30'  },
  viewer:  { label: 'Solo lectura',  color: 'text-ink-60', bg: 'bg-ink-10 border-ink-40/30' },
}
