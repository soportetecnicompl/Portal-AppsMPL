import 'server-only'
import { auth } from '@/auth'
import { exigirModuloHabilitado } from '@/lib/portal-admin/modulos-server'
import { getPortalUserByEmail, getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { buildPerms, type Perms, type ReclamosRole } from './permissions'

const PORTAL_ID = 'reclamos'

export async function requireReclamosPerms(): Promise<{ email: string; perms: Perms; esAdmin: boolean }> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new Error('No autenticado')

  // Un módulo deshabilitado desde Administración no abre para nadie. Va antes de resolver permisos.
  await exigirModuloHabilitado(PORTAL_ID)

  const portalUser = await getPortalUserByEmail(email)

  // `active` revoca. Ver el bloque equivalente en lib/rrhh/guard.ts. Este guard se escribió antes
  // que esa decisión y quedó fuera: desactivar a alguien en portal_users no le cerraba Reclamos
  // mientras conservara su fila en user_portal_access. Va ANTES de resolver el rol, igual que en
  // RRHH e IT, para que un super admin desactivado tampoco pase.
  if (portalUser && !portalUser.active) throw new Error('Tu usuario del portal está desactivado')

  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const access = portalUser?.access?.find(a => a.portal_id === PORTAL_ID)
  if (!isSuperAdmin && !access) throw new Error('Sin acceso al portal de Reclamos')

  const roleKey = (isSuperAdmin ? 'admin' : (access?.role ?? 'viewer')) as ReclamosRole
  const dbRole = await getPortalRoleByKey(PORTAL_ID, roleKey)
  const perms: Perms = dbRole
    ? { role: roleKey, canCreate: dbRole.can_create, canEdit: dbRole.can_edit, canDelete: dbRole.can_delete }
    : buildPerms(roleKey)

  const esAdmin = isSuperAdmin || roleKey === 'admin'
  return { email, perms, esAdmin }
}
