import 'server-only'
import { auth } from '@/auth'
import { exigirModuloHabilitado } from '@/lib/portal-admin/modulos-server'
import { getPortalUserByEmail, getPortalRoleByKey } from '@/lib/portal-admin/queries'
import type { PortalRoleDB } from '@/lib/portal-admin/types'
import { buildPerms, type Perms, type ITManagerRole } from './permissions'
import { resolverContextoEmpresa } from '@/lib/empresas/guard'
import type { Ambito } from '@/lib/empresas/ambito'
import type { Empresa } from '@/lib/empresas/types'

const PORTAL_ID = 'it-manager'

/**
 * Autorización server-side para el portal IT Manager. Resuelve la sesión de
 * NextAuth, comprueba acceso al portal y deriva los permisos desde la BD (con
 * fallback a los permisos por defecto del rol). Lanza si no hay sesión o acceso.
 *
 * Debe invocarse al inicio de CADA Server Action que muta datos de it-manager.
 * Los permisos del cliente (PermissionProvider) son solo cosméticos.
 */
export async function requireITManagerPerms(): Promise<{
  email: string
  perms: Perms
  esAdmin: boolean
  /** Rol tal como está en la BD, para que el layout pinte la etiqueta sin repetir la consulta. */
  rolDB: PortalRoleDB | null
  /** De qué empresas son las filas. Lo único que se le pasa a las consultas de employees. */
  ambito: Ambito
  /** Para el selector y la franja. Ya está leído acá, así que el layout no lo pide de nuevo. */
  empresas: Empresa[]
  puedeVerConsolidado: boolean
}> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new Error('No autenticado')

  // Un módulo deshabilitado desde Administración no abre para nadie. Va antes de resolver permisos.
  await exigirModuloHabilitado(PORTAL_ID)

  const portalUser = await getPortalUserByEmail(email)

  // `active` revoca. Ver el bloque equivalente en lib/rrhh/guard.ts.
  if (portalUser && !portalUser.active) throw new Error('Tu usuario del portal está desactivado')

  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const access = portalUser?.access?.find(a => a.portal_id === PORTAL_ID)
  if (!isSuperAdmin && !access) throw new Error('Sin acceso al portal de IT Manager')

  const roleKey = (isSuperAdmin ? 'admin' : (access?.role ?? 'viewer')) as ITManagerRole
  const dbRole = await getPortalRoleByKey(PORTAL_ID, roleKey)
  const perms: Perms = dbRole
    ? {
        role: roleKey,
        canCreate: dbRole.can_create,
        canEdit: dbRole.can_edit,
        canDelete: dbRole.can_delete,
        canTicket: dbRole.can_ticket,
      }
    : buildPerms(roleKey)

  const esAdmin = isSuperAdmin || roleKey === 'admin'

  // Mismo molde que lib/rrhh/guard.ts. Acá no hay un `ErrorITManager` con motivos, así que el
  // error de 'sin_empresas' viaja tal cual y el layout lo muestra: su mensaje ya dice qué hacer.
  const { ambito, empresas, puedeVerConsolidado } = await resolverContextoEmpresa(email)

  return { email, perms, esAdmin, rolDB: dbRole, ambito, empresas, puedeVerConsolidado }
}

/**
 * Chequeo booleano de acceso al portal, para los route handlers de solo lectura
 * (`/api/it-manager/*`). No distingue rol: cualquier miembro del portal puede leer.
 */
export async function ensureITManagerAccess(): Promise<boolean> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return false
  const portalUser = await getPortalUserByEmail(email)
  if (portalUser && !portalUser.active) return false
  return !!(portalUser?.is_super_admin || portalUser?.access?.some(a => a.portal_id === PORTAL_ID))
}
