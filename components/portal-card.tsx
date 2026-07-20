import Link from "next/link"
import type { Portal } from "@/lib/portales"

const colorMap = {
  blue:   { icon: "bg-blue-50",   badge: "bg-blue-100 text-blue-700",    arrow: "text-blue-500",   border: "hover:border-blue-200"   },
  green:  { icon: "bg-green-50",  badge: "bg-green-100 text-green-700",  arrow: "text-green-500",  border: "hover:border-green-200"  },
  orange: { icon: "bg-orange-50", badge: "bg-orange-100 text-orange-700", arrow: "text-orange-500", border: "hover:border-orange-200" },
  purple: { icon: "bg-purple-50", badge: "bg-purple-100 text-purple-700", arrow: "text-purple-500", border: "hover:border-purple-200" },
  red:    { icon: "bg-red-50",    badge: "bg-red-100 text-red-700",      arrow: "text-red-500",    border: "hover:border-red-200"    },
  teal:   { icon: "bg-teal-50",   badge: "bg-teal-100 text-teal-700",    arrow: "text-teal-500",   border: "hover:border-teal-200"   },
  indigo: { icon: "bg-indigo-50", badge: "bg-indigo-100 text-indigo-700", arrow: "text-indigo-500", border: "hover:border-indigo-200" },
  amber:  { icon: "bg-amber-50",  badge: "bg-amber-100 text-amber-700",  arrow: "text-amber-500",  border: "hover:border-amber-200"  },
} satisfies Record<Portal["color"], { icon: string; badge: string; arrow: string; border: string }>

interface PortalCardProps {
  portal: Portal
  locked?: boolean
}

export function PortalCard({ portal, locked = false }: PortalCardProps) {
  const c = colorMap[portal.color]
  const isAvailable = portal.url !== "#"
  const isDisabled  = !isAvailable || locked

  const content = (
    <>
      <div className="flex items-start justify-between mb-4">
        <div className={`w-12 h-12 ${c.icon} rounded-xl flex items-center justify-center text-2xl flex-shrink-0 ${isDisabled ? 'opacity-60' : ''}`}>
          {portal.emoji}
        </div>
        <div className="flex items-center gap-1.5">
          {locked && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200 flex items-center gap-1">
              🔒 Sin acceso
            </span>
          )}
          {!locked && !isAvailable && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">
              Próximamente
            </span>
          )}
          {!locked && isAvailable && (
            <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${c.badge}`}>
              {portal.categoria}
            </span>
          )}
        </div>
      </div>

      <h3 className={`font-semibold text-base ${locked ? 'text-gray-400' : 'text-gray-900'}`}>{portal.nombre}</h3>
      <p className={`text-sm mt-1 leading-relaxed flex-1 ${locked ? 'text-gray-300' : 'text-gray-500'}`}>{portal.descripcion}</p>

      {!isDisabled && (
        <div className={`mt-4 flex items-center gap-1.5 text-sm font-medium ${c.arrow} opacity-0 group-hover:opacity-100 transition-opacity duration-150`}>
          Abrir portal
          <svg className="w-4 h-4 translate-x-0 group-hover:translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 8l4 4m0 0l-4 4m4-4H3" />
          </svg>
        </div>
      )}
    </>
  )

  if (isDisabled) {
    return (
      <div className={`flex flex-col bg-white rounded-2xl border border-gray-100 p-6 ${locked ? 'cursor-not-allowed' : 'opacity-60'}`}>
        {content}
      </div>
    )
  }

  return (
    <Link
      href={portal.url}
      className={`group flex flex-col bg-white rounded-2xl border border-gray-100 ${c.border} p-6 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200`}
    >
      {content}
    </Link>
  )
}
