'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

interface NavItem {
  label: string
  href: string
  icon: string
}

const sections: { title: string; items: NavItem[] }[] = [
  {
    title: 'Principal',
    items: [
      { label: 'Dashboard',  href: '/portales/it-manager',            icon: '🏠' },
      { label: 'Usuarios',   href: '/portales/it-manager/employees',  icon: '👥' },
      { label: 'Equipos',    href: '/portales/it-manager/assets',     icon: '💻' },
      { label: 'Licencias',  href: '/portales/it-manager/licenses',   icon: '🔑' },
    ],
  },
  {
    title: 'Procesos',
    items: [
      { label: 'Onboarding',   href: '/portales/it-manager/onboarding',   icon: '✅' },
      { label: 'Offboarding',  href: '/portales/it-manager/offboarding',  icon: '🚪' },
    ],
  },
  {
    title: 'Soporte',
    items: [
      { label: 'Tickets',  href: '/portales/it-manager/tickets',  icon: '🎫' },
    ],
  },
  {
    title: 'Reportes',
    items: [
      { label: 'Costo por Usuario', href: '/portales/it-manager/costs',     icon: '💰' },
      { label: 'Renovaciones',      href: '/portales/it-manager/renewals',  icon: '🔄' },
      { label: 'Historial',         href: '/portales/it-manager/actividad', icon: '📋' },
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
    <aside className="w-[220px] min-w-[220px] bg-white border-r border-gray-200 flex flex-col overflow-y-auto">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-4 py-[18px] border-b border-gray-200">
        <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white font-extrabold text-[13px] shrink-0">
          MPL
        </div>
        <div>
          <div className="text-[15px] font-bold text-[#1a2035] leading-none">IT Manager</div>
          <div className="text-[11px] text-[#6b7a99] mt-0.5">Grupo MPL</div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 py-2">
        {sections.map((section) => (
          <div key={section.title}>
            <p className="px-4 pt-3 pb-1 text-[10px] font-bold text-[#6b7a99] uppercase tracking-widest">
              {section.title}
            </p>
            {section.items.map((item) => {
              const active = isActive(item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 mx-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                    active
                      ? 'bg-blue-50 text-blue-600 font-semibold'
                      : 'text-[#6b7a99] hover:bg-gray-50 hover:text-[#1a2035]'
                  }`}
                >
                  <span className="w-[18px] text-center shrink-0">{item.icon}</span>
                  {item.label}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-gray-100">
        <Link
          href="/portales"
          className="flex items-center gap-2 text-[12px] text-[#6b7a99] hover:text-blue-600 transition-colors"
        >
          <span>←</span> Volver al portal
        </Link>
      </div>
    </aside>
  )
}
