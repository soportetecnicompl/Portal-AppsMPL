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
  admin:  { label: 'Administrador', color: 'text-error-150',   bg: 'bg-error-10 border-error-100/30'   },
  agente: { label: 'Agente',        color: 'text-success-150', bg: 'bg-success-10 border-success-100/30' },
  viewer: { label: 'Solo lectura',  color: 'text-ink-60',  bg: 'bg-ink-10 border-ink-40/30' },
}
