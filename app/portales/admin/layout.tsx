import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import Link from 'next/link'
import Image from 'next/image'
import { signOut } from '@/auth'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user?.email) redirect('/')

  const portalUser = await getPortalUserByEmail(session.user.email)
  if (!portalUser?.is_super_admin) redirect('/portales')

  const { name, email, image } = session.user

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-100 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/portales" className="flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-700 transition-colors">
              <span>←</span> Portal
            </Link>
            <span className="text-gray-200">/</span>
            <span className="text-sm font-semibold text-gray-800">Administración</span>
          </div>
          <div className="flex items-center gap-3">
            {image && <Image src={image} alt={name ?? ''} width={30} height={30} className="rounded-full" />}
            <span className="text-xs text-gray-400 hidden sm:block">{email}</span>
            <form action={async () => { 'use server'; await signOut({ redirectTo: '/' }) }}>
              <button type="submit" className="text-xs text-gray-400 hover:text-gray-700 px-2 py-1 rounded hover:bg-gray-100 transition-colors">
                Salir
              </button>
            </form>
          </div>
        </div>
      </header>

      {/* Sidebar + content */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex gap-6">
        {/* Sidebar */}
        <aside className="w-48 flex-shrink-0">
          <nav className="space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 px-3 pb-1">Administración</p>
            <NavLink href="/portales/admin/usuarios" label="Usuarios y Roles" icon="👥" />
            <NavLink href="/portales/admin/roles" label="Roles por Portal" icon="🛡️" />
          </nav>
        </aside>

        {/* Content */}
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  )
}

function NavLink({ href, label, icon }: { href: string; label: string; icon: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-white hover:text-gray-900 hover:shadow-sm transition-all"
    >
      <span>{icon}</span>{label}
    </Link>
  )
}
