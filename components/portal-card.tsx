import Link from "next/link"
import { ArrowRight } from "lucide-react"
import type { Portal } from "@/lib/portales"
import { PortalIcon } from "@/components/portal-icon"
import { Insignia } from "@/components/ui/insignia"
import { PuntoNovedad } from "@/components/ui/punto-novedad"

interface PortalCardProps {
  portal: Portal
  /** Cuántas novedades tiene el módulo. El punto del ícono solo se pinta si hay (>0). */
  novedades?: number
  /** El módulo está deshabilitado desde Administración → Módulos: se ve apagado y no abre. */
  deshabilitado?: boolean
}

/**
 * Tarjeta de un módulo al que el usuario SÍ tiene acceso: quien no lo tiene no
 * ve la tarjeta (ver `portalesRaizVisibles` / `portalesDeSegurosVisibles`), así
 * que aquí el único estado apagado es el de un módulo todavía sin construir.
 *
 * El ícono va dentro de un círculo azul claro. El punto de acento sobre su borde NO es adorno: es
 * un aviso de novedades y solo aparece cuando las hay (prop `novedades`).
 */
export function PortalCard({ portal, novedades = 0, deshabilitado = false }: PortalCardProps) {
  const isAvailable = portal.url !== "#" && !deshabilitado

  const content = (
    <>
      <div className="flex items-start justify-between mb-4">
        <span
          className={`relative w-14 h-14 rounded-full grid place-items-center shrink-0 ${
            isAvailable ? "bg-accent-20 text-brand-100" : "bg-brand-10 text-brand-40"
          }`}
        >
          <PortalIcon name={portal.icon} className="w-6 h-6" strokeWidth={1.75} />
          {isAvailable && <PuntoNovedad novedades={novedades} className="top-0 right-0.5 w-3 h-3" />}
        </span>
        {isAvailable ? (
          <Insignia variante="neutro">{portal.categoria}</Insignia>
        ) : (
          <Insignia variante="neutro" className="text-ink-40">{deshabilitado ? "Deshabilitado" : "Próximamente"}</Insignia>
        )}
      </div>

      <h3 className="font-semibold text-base text-brand-100">{portal.nombre}</h3>
      <p className="text-sm mt-1 leading-relaxed flex-1 text-ink-60">{portal.descripcion}</p>

      {isAvailable && (
        <div className="mt-4 flex items-center gap-1.5 text-sm font-semibold text-accent">
          Abrir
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
      className="group flex flex-col bg-ink-0 rounded-md border border-brand-10 hover:border-accent-20 p-6 shadow-2 hover:shadow-8 hover:-translate-y-0.5 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {content}
    </Link>
  )
}
