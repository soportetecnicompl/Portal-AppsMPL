import { getPortalUsers, getAllPortalRoles } from '@/lib/portal-admin/queries'
import { getEmpresas } from '@/lib/empresas/queries'
import { portales } from '@/lib/portales'
import { UsersPortalView } from '@/components/portal-admin/users-view'

export default async function AdminUsuariosPage() {
  const [users, allRoles, empresas] = await Promise.all([
    getPortalUsers(),
    getAllPortalRoles(),
    getEmpresas({ incluirInactivas: true }),
  ])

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
        <h1 className="text-xl font-bold text-brand-100">Usuarios y Roles</h1>
        <p className="text-sm text-ink-40 mt-0.5">
          {users.length} usuario{users.length !== 1 ? 's' : ''} registrado{users.length !== 1 ? 's' : ''} ·{' '}
          {users.filter(u => u.active).length} activo{users.filter(u => u.active).length !== 1 ? 's' : ''}
        </p>
      </div>
      <UsersPortalView users={users} portals={portales} rolesByPortal={rolesByPortal} empresas={empresas} />
    </div>
  )
}
