// Órdenes de Trabajo (OT): solicitud que se convierte en Endoso, Renovación o Póliza nueva.
// Reclamos (Case) NO pasa por aquí — vive en el módulo /reclamos, es un flujo aparte.

export type OrdenesTrabajoRole = 'admin' | 'aprobador' | 'gestor' | 'solicitante'

export interface Perms {
  role: OrdenesTrabajoRole
  canCreate:  boolean  // crear una OT (todos los roles pueden)
  canEdit:    boolean  // avanzar estado, pedir documentos
  canDelete:  boolean  // eliminar (solo admin)
  canApprove: boolean  // aprobar la conversión final a Endoso/Renovación/Póliza
}

export function buildPerms(role: OrdenesTrabajoRole): Perms {
  return {
    role,
    canCreate:  true,
    canEdit:    role !== 'solicitante',
    canDelete:  role === 'admin',
    canApprove: role === 'admin' || role === 'aprobador',
  }
}

export const ROLE_LABELS: Record<OrdenesTrabajoRole, { label: string; color: string; bg: string }> = {
  admin:       { label: 'Administrador',        color: 'text-red-700',    bg: 'bg-red-50 border-red-200'    },
  aprobador:   { label: 'Aprobador/Supervisor', color: 'text-purple-700', bg: 'bg-purple-50 border-purple-200' },
  gestor:      { label: 'Gestor/Tramitador',    color: 'text-blue-700',   bg: 'bg-blue-50 border-blue-200'  },
  solicitante: { label: 'Solicitante',          color: 'text-gray-600',   bg: 'bg-gray-100 border-gray-200' },
}
