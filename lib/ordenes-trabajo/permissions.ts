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
  admin:       { label: 'Administrador',        color: 'text-error-150',    bg: 'bg-error-10 border-error-100/30'    },
  aprobador:   { label: 'Aprobador/Supervisor', color: 'text-brand-100', bg: 'bg-brand-10 border-brand-30' },
  gestor:      { label: 'Gestor/Tramitador',    color: 'text-info-150',   bg: 'bg-info-10 border-info-100/30'  },
  solicitante: { label: 'Solicitante',          color: 'text-ink-60',   bg: 'bg-ink-10 border-ink-40/30' },
}
