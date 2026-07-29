'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Home,
  Users,
  Laptop,
  KeyRound,
  UserPlus,
  UserMinus,
  Ticket,
  DollarSign,
  RefreshCw,
  ClipboardList,
  ArrowLeft,
  type LucideIcon,
} from 'lucide-react'

interface NavItem {
  label: string
  href: string
  icon: LucideIcon
}

const sections: { title: string; items: NavItem[] }[] = [
  {
    title: 'Principal',
    items: [
      { label: 'Dashboard',  href: '/portales/it-manager',            icon: Home },
      { label: 'Usuarios',   href: '/portales/it-manager/employees',  icon: Users },
      { label: 'Equipos',    href: '/portales/it-manager/assets',     icon: Laptop },
      { label: 'Licencias',  href: '/portales/it-manager/licenses',   icon: KeyRound },
    ],
  },
  {
    title: 'Procesos',
    items: [
      { label: 'Onboarding',   href: '/portales/it-manager/onboarding',   icon: UserPlus },
      { label: 'Offboarding',  href: '/portales/it-manager/offboarding',  icon: UserMinus },
    ],
  },
  {
    title: 'Soporte',
    items: [
      { label: 'Tickets',  href: '/portales/it-manager/tickets',  icon: Ticket },
    ],
  },
  {
    title: 'Reportes',
    items: [
      { label: 'Costo por Usuario', href: '/portales/it-manager/costs',     icon: DollarSign },
      { label: 'Renovaciones',      href: '/portales/it-manager/renewals',  icon: RefreshCw },
      { label: 'Historial',         href: '/portales/it-manager/actividad', icon: ClipboardList },
    ],
  },
]

export function ITManagerSidebar() {
  const pathname = usePathname()

  function isActive(href: string) {
    if (href === '/portales/it-manager') return pathname === href
    return pathname.startsWith(href)
  }

  return (
    <aside className="w-[220px] min-w-[220px] bg-ink-0 border-r border-brand-10 flex flex-col overflow-y-auto">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-4 py-[18px] border-b border-brand-10">
        <div className="w-8 h-8 bg-brand-hover rounded-sm flex items-center justify-center text-ink-0 font-extrabold text-[13px] shrink-0">
          MPL
        </div>
        <div>
          <div className="text-[15px] font-bold text-brand-100 leading-none">IT Manager</div>
          <div className="text-[11px] text-ink-60 mt-0.5">Grupo MPL</div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 py-2">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="px-4 pt-3 pb-1 text-[10px] font-bold text-ink-60 uppercase tracking-widest">
              {section.title}
            </p>
            {section.items.map((item) => {
              const active = isActive(item.href)
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 mx-2 px-3 py-2 rounded-sm text-[13px] font-medium transition-colors ${
                    active
                      ? 'bg-brand-10 text-brand font-semibold'
                      : 'text-ink-60 hover:bg-page hover:text-brand-100'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} aria-hidden />
                  {item.label}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-brand-10">
        <Link
          href="/portales"
          className="flex items-center gap-2 text-[12px] text-ink-60 hover:text-brand transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Volver al portal
        </Link>
      </div>
    </aside>
  )
}
