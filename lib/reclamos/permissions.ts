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
  admin:  { label: 'Administrador', color: 'text-red-700',  bg: 'bg-red-50 border-red-200'   },
  agente: { label: 'Agente',        color: 'text-blue-700', bg: 'bg-blue-50 border-blue-200'  },
  viewer: { label: 'Solo lectura',  color: 'text-gray-600', bg: 'bg-gray-100 border-gray-200' },
}
