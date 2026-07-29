import {
  Users,
  Wallet,
  Package,
  BarChart3,
  Laptop,
  Handshake,
  ClipboardList,
  FileText,
  FolderKanban,
  type LucideIcon,
} from "lucide-react"
import type { PortalIconName } from "@/lib/portales"

/**
 * Iconografía de la plataforma (Merlin): SVG monocromático, sin fondo,
 * hereda el color principal vía `currentColor`. Envolver en un elemento
 * con `text-brand` para el azul de marca.
 */
const ICONS: Record<PortalIconName, LucideIcon> = {
  Users,
  Wallet,
  Package,
  BarChart3,
  Laptop,
  Handshake,
  ClipboardList,
  FileText,
  FolderKanban,
}

interface PortalIconProps {
  name: PortalIconName
  className?: string
  strokeWidth?: number
}

export function PortalIcon({ name, className = "w-6 h-6", strokeWidth = 2 }: PortalIconProps) {
  const Icon = ICONS[name]
  return <Icon className={className} strokeWidth={strokeWidth} aria-hidden />
}
