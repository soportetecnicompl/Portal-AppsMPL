import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { getModulosDeshabilitados } from '@/lib/portal-admin/modulos-server'
import { Header } from '@/components/header'
import { getPortalUserByEmail, getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { buildPerms, type Perms, type PolizasRole } from '@/lib/polizas/permissions'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { Lock } from 'lucide-react'

const PORTAL_ID = 'polizas'

export default async function PolizasLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user?.email) redirect('/')

  // Deshabilitado desde Administración → Módulos: no abre para nadie, ni super admin.
  if ((await getModulosDeshabilitados()).has(PORTAL_ID)) redirect(`/portales?deshabilitado=${PORTAL_ID}`)

  const portalUser = await getPortalUserByEmail(session.user.email)
  // `active` revoca. Ver lib/rrhh/guard.ts. Este módulo no tiene guard propio —no hay server
  // actions— así que este layout es su ÚNICA puerta: si el chequeo no está acá, no está en ningún
  // lado y desactivar a alguien no le quita nada.
  if (portalUser && !portalUser.active) redirect(`/portales/seguros?sin_acceso=${PORTAL_ID}`)

  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const access = portalUser?.access?.find(a => a.portal_id === PORTAL_ID)

  if (!isSuperAdmin && !access) redirect(`/portales/seguros?sin_acceso=${PORTAL_ID}`)

  const roleKey = isSuperAdmin ? 'admin' : (access?.role ?? 'viewer')

  const dbRole = await getPortalRoleByKey(PORTAL_ID, roleKey)
  const perms: Perms = dbRole
    ? {
        role: roleKey as PolizasRole,
        canCreate: dbRole.can_create,
        canEdit:   dbRole.can_edit,
        canDelete: dbRole.can_delete,
      }
    : buildPerms(roleKey as PolizasRole)

  const bannerLabel = dbRole?.label ?? roleKey
  const bannerColor = dbRole ? (ROLE_COLORS[dbRole.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const isFullAdmin = perms.canCreate && perms.canEdit && perms.canDelete

  return (
    <div className="min-h-screen bg-page">
      <Header />
      {!isFullAdmin && (
        <div className={`flex items-center gap-2 px-5 py-2 text-xs font-medium border-b ${bannerColor.bg} ${bannerColor.text} ${bannerColor.border}`}>
          <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
          <span>Estás viendo Pólizas como <strong>{bannerLabel}</strong>{!perms.canCreate ? ' — solo lectura' : !perms.canDelete ? ' — sin permiso para eliminar' : ''}</span>
        </div>
      )}
      {children}
    </div>
  )
}
