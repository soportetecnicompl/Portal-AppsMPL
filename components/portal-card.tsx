import Link from "next/link"
import { ArrowRight, Lock } from "lucide-react"
import type { Portal } from "@/lib/portales"
import { PortalIcon } from "@/components/portal-icon"

interface PortalCardProps {
  portal: Portal
  locked?: boolean
}

export function PortalCard({ portal, locked = false }: PortalCardProps) {
  const isAvailable = portal.url !== "#"
  const isDisabled  = !isAvailable || locked

  const content = (
    <>
      <div className="flex items-start justify-between mb-4">
        {/* Icono: sin fondo, color principal (o atenuado si deshabilitado) */}
        <PortalIcon
          name={portal.icon}
          className={`w-7 h-7 flex-shrink-0 ${isDisabled ? "text-brand-30" : "text-brand"}`}
          strokeWidth={1.75}
        />
        <div className="flex items-center gap-1.5">
          {locked && (
            <span className="text-caption font-semibold px-2 py-0.5 rounded-full bg-ink-10 text-ink-40 flex items-center gap-1">
              <Lock className="w-3 h-3" strokeWidth={2} aria-hidden /> Sin acceso
            </span>
          )}
          {!locked && !isAvailable && (
            <span className="text-caption font-semibold px-2 py-0.5 rounded-full bg-ink-10 text-ink-40">
              Próximamente
            </span>
          )}
          {!locked && isAvailable && (
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-brand-10 text-brand">
              {portal.categoria}
            </span>
          )}
        </div>
      </div>

      <h3 className={`font-semibold text-base ${locked ? "text-ink-40" : "text-brand-100"}`}>{portal.nombre}</h3>
      <p className={`text-sm mt-1 leading-relaxed flex-1 ${locked ? "text-ink-40" : "text-ink-60"}`}>{portal.descripcion}</p>

      {!isDisabled && (
        <div className="mt-4 flex items-center gap-1.5 text-sm font-medium text-brand opacity-0 group-hover:opacity-100 transition-opacity duration-150">
          Abrir portal
          <ArrowRight className="w-4 h-4 translate-x-0 group-hover:translate-x-0.5 transition-transform" strokeWidth={2} aria-hidden />
        </div>
      )}
    </>
  )

  if (isDisabled) {
    return (
      <div className={`flex flex-col bg-ink-0 rounded-md border border-brand-10 p-6 ${locked ? "cursor-not-allowed" : "opacity-60"}`}>
        {content}
      </div>
    )
  }

  return (
    <Link
      href={portal.url}
      className="group flex flex-col bg-ink-0 rounded-md border border-brand-10 hover:border-brand-30 p-6 shadow-2 hover:shadow-8 hover:-translate-y-0.5 transition-all duration-200"
    >
      {content}
    </Link>
  )
}
