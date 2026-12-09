import type { RrhhRole } from '@/lib/rrhh/permissions'

/**
 * ¿Puede este usuario editar y aplicar los textos de plantillas de su empresa?
 *
 * `admin_rrhh` siempre: nadie puede dejarlo fuera y no necesita fila de gestor. El resto, solo si
 * un administrador lo habilitó en su empresa (`rrhh_plantillas_gestores.habilitado`). Pura, sin
 * `server-only`: la usan tanto el servidor como la pantalla para mostrar u ocultar botones (la
 * barrera real es `exigirGestorPlantillas`).
 */
export function puedeGestionarPlantillas(role: RrhhRole, gestorHabilitado: boolean): boolean {
  return role === 'admin_rrhh' || gestorHabilitado
}
