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
  admin:   { label: 'Administrador', color: 'text-red-700',  bg: 'bg-red-50 border-red-200'   },
  tecnico: { label: 'Técnico IT',    color: 'text-blue-700', bg: 'bg-blue-50 border-blue-200'  },
  viewer:  { label: 'Solo lectura',  color: 'text-gray-600', bg: 'bg-gray-100 border-gray-200' },
}
