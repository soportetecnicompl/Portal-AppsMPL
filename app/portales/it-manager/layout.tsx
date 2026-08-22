import { redirect } from 'next/navigation'
import { Lock } from 'lucide-react'
import { ITManagerSidebar } from '@/components/it-manager/sidebar'
import { sidebarColapsado } from '@/lib/sidebar-cookie'
import { RealtimeProvider } from '@/components/it-manager/realtime-provider'
import { PermissionProvider } from '@/components/it-manager/permission-context'
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { ROLE_COLORS } from '@/lib/portal-admin/types'
import type { Perms } from '@/lib/it-manager/permissions'
import type { PortalRoleDB } from '@/lib/portal-admin/types'

export default async function ITManagerLayout({ children }: { children: React.ReactNode }) {
  // Antes este layout reimplementaba la resolución de permisos del guard: dos
  // copias de la misma lógica que podían divergir.
  let perms: Perms
  let rolDB: PortalRoleDB | null
  try {
    const datos = await requireITManagerPerms()
    perms = datos.perms
    rolDB = datos.rolDB
  } catch {
    // Sin sesión lo atajó ya la puerta de `proxy.ts`; aquí el caso real es una
    // sesión válida sin acceso a este portal.
    redirect('/portales?sin_acceso=it-manager')
  }

  const colapsado = await sidebarColapsado()
  const isFullAdmin = perms.canCreate && perms.canEdit && perms.canDelete && perms.canTicket
  const bannerLabel = rolDB?.label ?? perms.role
  const bannerColor = rolDB ? (ROLE_COLORS[rolDB.color] ?? ROLE_COLORS.gray) : ROLE_COLORS.gray
  const bannerDesc = perms.canDelete
    ? 'sin límites de permisos'
    : perms.canCreate
    ? 'sin permisos para eliminar registros'
    : 'solo lectura, sin modificaciones'

  return (
    <PermissionProvider perms={perms}>
      <div className="flex h-screen overflow-hidden bg-page">
        <ITManagerSidebar colapsadoInicial={colapsado} />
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
