import Link from "next/link"
import { ArrowRight } from "lucide-react"
import type { Portal } from "@/lib/portales"
import { PortalIcon } from "@/components/portal-icon"

interface PortalCardProps {
  portal: Portal
}

/**
 * Tarjeta de un módulo al que el usuario SÍ tiene acceso: quien no lo tiene no
 * ve la tarjeta (ver `portalesRaizVisibles` / `portalesDeSegurosVisibles`), así
 * que aquí el único estado apagado es el de un módulo todavía sin construir.
 */
export function PortalCard({ portal }: PortalCardProps) {
  const isAvailable = portal.url !== "#"

  const content = (
    <>
      <div className="flex items-start justify-between mb-4">
        {/* Icono: sin fondo, color principal (o atenuado si aún no está disponible) */}
        <PortalIcon
          name={portal.icon}
          className={`w-7 h-7 flex-shrink-0 ${isAvailable ? "text-brand" : "text-brand-30"}`}
          strokeWidth={1.75}
        />
        <div className="flex items-center gap-1.5">
          {isAvailable ? (
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-brand-10 text-brand">
              {portal.categoria}
            </span>
          ) : (
            <span className="text-caption font-semibold px-2 py-0.5 rounded-full bg-ink-10 text-ink-40">
              Próximamente
            </span>
          )}
        </div>
      </div>

      <h3 className="font-semibold text-base text-brand-100">{portal.nombre}</h3>
      <p className="text-sm mt-1 leading-relaxed flex-1 text-ink-60">{portal.descripcion}</p>

      {isAvailable && (
        <div className="mt-4 flex items-center gap-1.5 text-sm font-medium text-brand opacity-0 group-hover:opacity-100 transition-opacity duration-150">
          Abrir portal
          <ArrowRight className="w-4 h-4 translate-x-0 group-hover:translate-x-0.5 transition-transform" strokeWidth={2} aria-hidden />
        </div>
      )}
    </>
  )

  if (!isAvailable) {
    return (
      <div className="flex flex-col bg-ink-0 rounded-md border border-brand-10 p-6 opacity-60">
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
