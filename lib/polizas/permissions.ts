export type PolizasRole = 'admin' | 'agente' | 'viewer'

export interface Perms {
  role: PolizasRole
  canCreate: boolean  // registrar pólizas
  canEdit:   boolean  // editar datos de póliza
  canDelete: boolean  // eliminar (solo admin)
}

export function buildPerms(role: PolizasRole): Perms {
  return {
    role,
    canCreate: role !== 'viewer',
    canEdit:   role !== 'viewer',
    canDelete: role === 'admin',
  }
}

export const ROLE_LABELS: Record<PolizasRole, { label: string; color: string; bg: string }> = {
  admin:  { label: 'Administrador', color: 'text-red-700',   bg: 'bg-red-50 border-red-200'   },
  agente: { label: 'Agente',        color: 'text-green-700', bg: 'bg-green-50 border-green-200' },
  viewer: { label: 'Solo lectura',  color: 'text-gray-600',  bg: 'bg-gray-100 border-gray-200' },
}
