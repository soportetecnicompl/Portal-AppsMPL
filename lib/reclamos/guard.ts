import 'server-only'
import { auth } from '@/auth'
import { getPortalUserByEmail, getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { buildPerms, type Perms, type ReclamosRole } from './permissions'

const PORTAL_ID = 'reclamos'

export async function requireReclamosPerms(): Promise<{ email: string; perms: Perms; esAdmin: boolean }> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new Error('No autenticado')

  const portalUser = await getPortalUserByEmail(email)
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
