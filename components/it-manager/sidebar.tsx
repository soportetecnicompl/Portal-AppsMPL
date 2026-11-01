'use client'
import {
  Home, Users, Laptop, KeyRound, UserPlus, UserMinus, Ticket, DollarSign, RefreshCw,
  ClipboardList, Cloud,
} from 'lucide-react'
import { PortalSidebar, type SeccionMenu } from '@/components/portal-sidebar'

/**
 * El menú de IT Manager. Sólo declara sus secciones: el comportamiento —contraer, recordar la
 * preferencia, marcar el activo, volver al catálogo de portales— vive en `PortalSidebar`, que RRHH
 * usa igual. Antes esa lógica estaba acá y RRHH tenía una barra horizontal sin vuelta al portal.
 */
const SECCIONES: SeccionMenu[] = [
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
      { label: 'Google Workspace',  href: '/portales/it-manager/google',    icon: Cloud },
    ],
  },
]

/** `colapsadoInicial` lo lee el layout de la cookie, en el servidor: es lo que evita el parpadeo. */
export function ITManagerSidebar({ colapsadoInicial }: { colapsadoInicial: boolean }) {
  return (
    <PortalSidebar
      titulo="IT Manager"
      secciones={SECCIONES}
      raiz="/portales/it-manager"
      colapsadoInicial={colapsadoInicial}
    />
  )
}
