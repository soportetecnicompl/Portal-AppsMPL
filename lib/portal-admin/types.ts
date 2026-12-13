export interface PortalUser {
  id: string
  email: string
  full_name: string
  is_super_admin: boolean
  /**
   * Si ve la opción "Todas las empresas". Se CONCEDE, no se hereda de ningún rol.
   *
   * `is_super_admin` la implica en el guard (`resolverContextoEmpresa`) y no acá: el super admin
   * ya ve todas las empresas, así que negarle el consolidado sería teatro.
   */
  puede_ver_consolidado: boolean
  active: boolean
  /**
   * Cuándo se le mandó el correo de bienvenida, o null si nunca. Solo sirve para
   * distinguir un envío de un reenvío en la UI: no es un permiso ni bloquea nada.
   */
  welcome_sent_at: string | null
  created_at: string
  updated_at: string
  access?: UserPortalAccess[]
  /**
   * Ids de las empresas que este usuario puede ver (`user_empresa_access`).
   *
   * Opcional como `access`: no todas las consultas la traen. Para el super admin viene igual con
   * lo que diga la tabla, aunque el guard le dé todas las activas — así la pantalla de
   * administración muestra lo que hay guardado y no una ficción.
   */
  empresas?: string[]
}

export interface UserPortalAccess {
  id: string
  user_id: string
  portal_id: string
  role: string
  created_at: string
}

export interface PortalRole {
  value: string
  label: string
  desc: string
  color: string
}

export interface PortalRoleDB {
  id: string
  portal_id: string
  key: string
  label: string
  description: string
  color: string
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_ticket: boolean
  /**
   * Las tres se declaran OPCIONALES a propósito, a diferencia de las cuatro de arriba.
   * Las migraciones de este repo se aplican a mano en el SQL Editor y `PENDIENTES.md` dice que
   * la de Fase 0 puede no haber corrido en la nube: declararlas `boolean` requerido haría que
   * TypeScript prometa un booleano donde en runtime llega `undefined`. Opcionales, cada
   * consumidor está obligado a decidir su fallback.
   */
  can_approve?: boolean
  can_payroll?: boolean
  can_see_compensation?: boolean
  created_at: string
  updated_at: string
}

/**
 * Fuente de verdad de las columnas de permiso de `portal_roles`.
 *
 * Existe porque agregar un permiso son seis puntos de edición repartidos en tres archivos
 * (la migración, este tipo, las dos firmas de `actions.ts` y los tres arrays de
 * `roles-view.tsx`), y olvidar cualquiera produce un fallo silencioso distinto. Eso ya pasó:
 * `can_approve` vivió en la base sin estar en el tipo ni en la pantalla, así que solo se podía
 * fijar por SQL crudo.
 *
 * El chequeo de que esta lista cubre todas las claves `can_*` del tipo lo hace el compilador
 * (ver `_COLUMNAS_PERMISO_COMPLETAS`). Que cada columna llegue a la UI y a las server actions
 * lo verifica `permisos.test.ts`, porque eso el compilador no lo ve.
 */
export const COLUMNAS_PERMISO = [
  'can_create',
  'can_edit',
  'can_delete',
  'can_ticket',
  'can_approve',
  'can_payroll',
  'can_see_compensation',
] as const

export type ColumnaPermiso = (typeof COLUMNAS_PERMISO)[number]

/**
 * Claves `can_*` declaradas en PortalRoleDB.
 *
 * El `-?` no es decorativo: tres de las columnas son opcionales, y un mapped type que preserva
 * la opcionalidad mete `undefined` en la unión resultante, con lo que el Exclude de abajo nunca
 * llega a `never` y la guarda falla siempre.
 */
type ClavePermisoDelTipo = {
  [K in keyof PortalRoleDB]-?: K extends `can_${string}` ? K : never
}[keyof PortalRoleDB]

/**
 * Rompe la compilación si se agrega una columna `can_*` a `PortalRoleDB` y no se suma a
 * `COLUMNAS_PERMISO`. No tiene efecto en runtime.
 */
type _COLUMNAS_PERMISO_COMPLETAS =
  Exclude<ClavePermisoDelTipo, ColumnaPermiso> extends never ? true : never
const _COLUMNAS_PERMISO_COMPLETAS: _COLUMNAS_PERMISO_COMPLETAS = true
void _COLUMNAS_PERMISO_COMPLETAS

const DEFAULT_ROLES: PortalRole[] = [
  { value: 'admin',  label: 'Administrador', desc: 'Acceso total al portal',          color: 'red'  },
  { value: 'viewer', label: 'Solo lectura',  desc: 'Solo puede consultar información', color: 'gray' },
]

export const PORTAL_ROLES: Record<string, PortalRole[]> = {
  'it-manager': [
    { value: 'admin',   label: 'Administrador', desc: 'Acceso total, puede eliminar registros',             color: 'red'   },
    { value: 'tecnico', label: 'Técnico IT',    desc: 'Gestiona tickets, activos y licencias, sin eliminar', color: 'blue'  },
    { value: 'viewer',  label: 'Solo lectura',  desc: 'Solo puede consultar información, sin modificar',     color: 'gray'  },
  ],
}

export function getPortalRoles(portalId: string): PortalRole[] {
  return PORTAL_ROLES[portalId] ?? DEFAULT_ROLES
}

export const ROLE_COLORS: Record<string, { bg: string; text: string; border: string; dot: string }> = {
  red:    { bg: 'bg-error-10',   text: 'text-error-150',   border: 'border-error-100/30',   dot: 'bg-error-100'   },
  blue:   { bg: 'bg-info-10',    text: 'text-info-150',    border: 'border-info-100/30',    dot: 'bg-info-100'    },
  green:  { bg: 'bg-success-10', text: 'text-success-150', border: 'border-success-100/30', dot: 'bg-success-100' },
  amber:  { bg: 'bg-warning-10', text: 'text-warning-150', border: 'border-warning-100/30', dot: 'bg-warning-100' },
  gray:   { bg: 'bg-ink-10',     text: 'text-ink-60',      border: 'border-ink-40/30',         dot: 'bg-ink-40'      },
  purple: { bg: 'bg-brand-10',   text: 'text-brand-100',   border: 'border-brand-30',       dot: 'bg-brand'       },
  orange: { bg: 'bg-warning-10', text: 'text-warning-200', border: 'border-warning-200/30', dot: 'bg-warning-200' },
  pink:   { bg: 'bg-accent-10',  text: 'text-accent',      border: 'border-accent-20',      dot: 'bg-accent'      },
}
