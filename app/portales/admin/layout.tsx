import { auth } from '@/auth'
import { redirect } from 'next/navigation'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import Link from 'next/link'
import Image from 'next/image'
import { signOut } from '@/auth'
import { ArrowLeft, Building2, Users, Shield, Activity, Gauge, type LucideIcon } from 'lucide-react'

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth()
  if (!session?.user?.email) redirect('/')

  const portalUser = await getPortalUserByEmail(session.user.email)
  if (!portalUser?.is_super_admin) redirect('/portales')

  const { name, email, image } = session.user

  return (
    <div className="min-h-screen bg-page">
      {/* Header */}
      <header className="bg-ink-0 border-b border-brand-10 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link href="/portales" className="flex items-center gap-1.5 text-sm text-ink-40 hover:text-brand-100 transition-colors">
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Portal
            </Link>
            <span className="text-brand-20">/</span>
            <span className="text-sm font-semibold text-ink-100">Administración</span>
          </div>
          <div className="flex items-center gap-3">
            {image && <Image src={image} alt={name ?? ''} width={30} height={30} className="rounded-full" />}
            <span className="text-xs text-ink-40 hidden sm:block">{email}</span>
            <form action={async () => { 'use server'; await signOut({ redirectTo: '/' }) }}>
              <button type="submit" className="text-xs text-ink-40 hover:text-brand-100 px-2 py-1 rounded-sm hover:bg-brand-10 transition-colors">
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
            <p className="text-[10px] font-bold uppercase tracking-widest text-ink-40 px-3 pb-1">Administración</p>
            <NavLink href="/portales/admin/usuarios" label="Usuarios y Roles" icon={Users} />
            <NavLink href="/portales/admin/roles" label="Roles por Portal" icon={Shield} />
            <NavLink href="/portales/admin/empresas" label="Empresas" icon={Building2} />
            <NavLink href="/portales/admin/salud" label="Salud de la configuración" icon={Activity} />
            <NavLink href="/portales/admin/dashboard" label="Dashboard de desarrollo" icon={Gauge} />
          </nav>
        </aside>

        {/* Content */}
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  )
}

function NavLink({ href, label, icon: Icon }: { href: string; label: string; icon: LucideIcon }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 px-3 py-2 rounded-sm text-sm text-ink-60 hover:bg-ink-0 hover:text-brand-100 hover:shadow-2 transition-all"
    >
      <Icon className="w-4 h-4" strokeWidth={2} aria-hidden />{label}
    </Link>
  )
}
