import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { Header } from '@/components/header'
import { AdminSidebar } from '@/components/admin/sidebar'
import { sidebarColapsado } from '@/lib/sidebar-cookie'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user?.email) redirect('/')

  const portalUser = await getPortalUserByEmail(session.user.email)
  if (!portalUser?.is_super_admin) redirect('/portales')

  const colapsado = await sidebarColapsado()

  // El mismo marco que RRHH e IT Manager: barra superior común y menú lateral compartido.
  return (
    <div className="flex flex-col h-dvh overflow-hidden bg-page">
      <Header />
      <div className="flex flex-1 min-h-0">
        <AdminSidebar colapsadoInicial={colapsado} />
        <main className="flex-1 min-w-0 overflow-y-auto">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">{children}</div>
        </main>
      </div>
    </div>
  )
}
