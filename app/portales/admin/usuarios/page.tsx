import { getPortalUsers, getAllPortalRoles } from '@/lib/portal-admin/queries'
import { portales } from '@/lib/portales'
import { UsersPortalView } from '@/components/portal-admin/users-view'

export default async function AdminUsuariosPage() {
  const [users, allRoles] = await Promise.all([getPortalUsers(), getAllPortalRoles()])

  const rolesByPortal: Record<string, { value: string; label: string; desc: string }[]> = {}
  for (const r of allRoles) {
    ;(rolesByPortal[r.portal_id] ??= []).push({
      value: r.key,
      label: r.label,
      desc: r.description,
    })
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Usuarios y Roles</h1>
        <p className="text-sm text-gray-400 mt-0.5">
          {users.length} usuario{users.length !== 1 ? 's' : ''} registrado{users.length !== 1 ? 's' : ''} ·{' '}
          {users.filter(u => u.active).length} activo{users.filter(u => u.active).length !== 1 ? 's' : ''}
        </p>
      </div>
      <UsersPortalView users={users} portals={portales} rolesByPortal={rolesByPortal} />
    </div>
  )
}
