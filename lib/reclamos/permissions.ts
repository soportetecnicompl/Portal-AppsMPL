export type ReclamosRole = 'admin' | 'agente' | 'viewer'

export interface Perms {
  role: ReclamosRole
  canCreate: boolean  // crear reclamos
  canEdit:   boolean  // editar / cambiar estado
  canDelete: boolean  // eliminar (solo admin)
}

export function buildPerms(role: ReclamosRole): Perms {
  return {
    role,
    canCreate: role !== 'viewer',
    canEdit:   role !== 'viewer',
    canDelete: role === 'admin',
  }
}

export const ROLE_LABELS: Record<ReclamosRole, { label: string; color: string; bg: string }> = {
  admin:  { label: 'Administrador', color: 'text-error-150',  bg: 'bg-error-10 border-error-100/30'   },
  agente: { label: 'Agente',        color: 'text-info-150', bg: 'bg-info-10 border-info-100/30'  },
  viewer: { label: 'Solo lectura',  color: 'text-ink-60', bg: 'bg-ink-10 border-ink-40/30' },
}
