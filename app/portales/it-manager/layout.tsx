import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { ITManagerSidebar } from '@/components/it-manager/sidebar'
import { RealtimeProvider } from '@/components/it-manager/realtime-provider'
import { PermissionProvider } from '@/components/it-manager/permission-context'
import { buildPerms, type Perms } from '@/lib/it-manager/permissions'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import { Lock } from 'lucide-react'

export default async function ITManagerLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user?.email) redirect('/')

  const portalUser = await getPortalUserByEmail(session.user.email)
  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const access = portalUser?.access?.find(a => a.portal_id === 'it-manager')

  if (!isSuperAdmin && !access) redirect('/portales?sin_acceso=it-manager')

  const roleKey = isSuperAdmin ? 'admin' : (access?.role ?? 'viewer')

  // Resolve permissions: DB-driven first, fall back to hardcoded
  const dbRole = await getPortalRoleByKey('it-manager', roleKey)
  const perms: Perms = dbRole
    ? {
        role: roleKey as Perms['role'],
        canCreate: dbRole.can_create,
        canEdit:   dbRole.can_edit,
        canDelete: dbRole.can_delete,
        canTicket: dbRole.can_ticket,
      }
    : buildPerms(roleKey as Perms['role'])

  const isFullAdmin = perms.canCreate && perms.canEdit && perms.canDelete && perms.canTicket
  const bannerLabel = dbRole?.label ?? roleKey
  const bannerColor = dbRole ? (ROLE_COLORS[dbRole.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const bannerDesc = perms.canDelete
    ? 'sin límites de permisos'
    : perms.canCreate
    ? 'sin permisos para eliminar registros'
    : 'solo lectura, sin modificaciones'

  return (
    <PermissionProvider perms={perms}>
      <div className="flex h-screen overflow-hidden bg-page">
        <ITManagerSidebar />
        <RealtimeProvider>
          <main className="flex-1 overflow-y-auto flex flex-col">
            {!isFullAdmin && (
              <div className={`flex-shrink-0 flex items-center gap-2 px-5 py-2 text-xs font-medium border-b ${bannerColor.bg} ${bannerColor.text} ${bannerColor.border}`}>
                <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
                <span>Estás viendo IT Manager como <strong>{bannerLabel}</strong> — {bannerDesc}</span>
              </div>
            )}
            {children}
          </main>
        </RealtimeProvider>
      </div>
    </PermissionProvider>
  )
}
