import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { getModulosDeshabilitados } from '@/lib/portal-admin/modulos-server'
import { Header } from '@/components/header'
import { getPortalUserByEmail, getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { buildPerms, type Perms, type ReclamosRole } from '@/lib/reclamos/permissions'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { Lock } from 'lucide-react'

const PORTAL_ID = 'reclamos'

export default async function ReclamosLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user?.email) redirect('/')

  // Deshabilitado desde Administración → Módulos: no abre para nadie, ni super admin.
  if ((await getModulosDeshabilitados()).has(PORTAL_ID)) redirect(`/portales?deshabilitado=${PORTAL_ID}`)

  const portalUser = await getPortalUserByEmail(session.user.email)
  // `active` revoca, igual que en el guard. El layout hace su propio chequeo porque la página se
  // renderiza antes de que cualquier server action llame a requireReclamosPerms, y un redirect se
  // lee mucho mejor que la excepción del guard.
  if (portalUser && !portalUser.active) redirect(`/portales/seguros?sin_acceso=${PORTAL_ID}`)

  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const access = portalUser?.access?.find(a => a.portal_id === PORTAL_ID)

  if (!isSuperAdmin && !access) redirect(`/portales/seguros?sin_acceso=${PORTAL_ID}`)

  const roleKey = isSuperAdmin ? 'admin' : (access?.role ?? 'viewer')

  // Resuelve permisos: primero desde la base de datos (portal_roles), si no existe usa el fallback en código
  const dbRole = await getPortalRoleByKey(PORTAL_ID, roleKey)
  const perms: Perms = dbRole
    ? {
        role: roleKey as ReclamosRole,
        canCreate: dbRole.can_create,
        canEdit:   dbRole.can_edit,
        canDelete: dbRole.can_delete,
      }
    : buildPerms(roleKey as ReclamosRole)

  const bannerLabel = dbRole?.label ?? roleKey
  const bannerColor = dbRole ? (ROLE_COLORS[dbRole.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const isFullAdmin = perms.canCreate && perms.canEdit && perms.canDelete

  return (
    <div className="min-h-screen bg-page">
      <Header />
      {!isFullAdmin && (
        <div className={`flex items-center gap-2 px-5 py-2 text-xs font-medium border-b ${bannerColor.bg} ${bannerColor.text} ${bannerColor.border}`}>
          <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          <span>Estás viendo Reclamos como <strong>{bannerLabel}</strong>{!perms.canCreate ? ' — solo lectura' : !perms.canDelete ? ' — sin permiso para eliminar' : ''}</span>
        </div>
      )}
      {children}
    </div>
  )
}
