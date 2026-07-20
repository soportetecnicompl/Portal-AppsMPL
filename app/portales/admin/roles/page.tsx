import { getAllPortalRoles } from '@/lib/portal-admin/queries'
import { portales } from '@/lib/portales'
import { RolesPortalView } from '@/components/portal-admin/roles-view'

export default async function AdminRolesPage() {
  const roles = await getAllPortalRoles()

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Roles por Portal</h1>
        <p className="text-sm text-gray-400 mt-0.5">
          Define qué puede hacer cada rol en cada portal
        </p>
      </div>
      <RolesPortalView roles={roles} portals={portales} />
    </div>
  )
}
