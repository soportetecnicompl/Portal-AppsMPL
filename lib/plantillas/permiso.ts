import type { RrhhRole } from '@/lib/rrhh/permissions'

/**
 * Los únicos roles de RRHH que pueden ser gestores de plantillas (además de `admin_rrhh`, que
 * siempre puede). `colaborador` y `auditor` no: uno no administra nada y el otro es de solo lectura.
 */
export const ROLES_GESTORES_POSIBLES: readonly RrhhRole[] = ['analista_rrhh', 'jefatura']

export const SOLO_ANALISTAS_Y_JEFATURAS = 'Solo analistas y jefaturas de RRHH pueden gestionar plantillas'

/**
 * ¿Puede este usuario editar y aplicar los textos de plantillas de su empresa?
 *
 * `admin_rrhh` siempre: nadie puede dejarlo fuera y no necesita fila de gestor. El resto, solo si
 * un administrador lo habilitó en su empresa (`rrhh_plantillas_gestores.habilitado`). Pura, sin
 * `server-only`: la usan tanto el servidor como la pantalla para mostrar u ocultar botones (la
 * barrera real es `exigirGestorPlantillas`).
 */
export function puedeGestionarPlantillas(role: RrhhRole, gestorHabilitado: boolean): boolean {
  if (role === 'admin_rrhh') return true
  // Una fila habilitada de un rol que no puede ser gestor (p. ej. de cuando tenía otro rol) no cuenta.
  return gestorHabilitado && ROLES_GESTORES_POSIBLES.includes(role)
}
