'use client'
import { Building2, Users, Shield, Activity, Gauge, ToggleRight } from 'lucide-react'
import { PortalSidebar, type SeccionMenu } from '@/components/portal-sidebar'

/**
 * El menú de Administración. Sólo declara sus secciones: contraer, recordar la preferencia, marcar
 * el activo y volver al catálogo viven en `PortalSidebar`, igual que en RRHH e IT Manager.
 */
const SECCIONES: SeccionMenu[] = [
  {
    title: 'Administración',
    items: [
      { label: 'Usuarios y Roles',          href: '/portales/admin/usuarios', icon: Users },
      { label: 'Roles por Portal',          href: '/portales/admin/roles',    icon: Shield },
      { label: 'Módulos',                   href: '/portales/admin/modulos',  icon: ToggleRight },
      { label: 'Empresas',                  href: '/portales/admin/empresas', icon: Building2 },
      { label: 'Salud de la configuración', href: '/portales/admin/salud',    icon: Activity },
      { label: 'Dashboard de desarrollo',   href: '/portales/admin/dashboard', icon: Gauge },
    ],
  },
]

export function AdminSidebar({ colapsadoInicial }: { colapsadoInicial: boolean }) {
  return (
    <PortalSidebar
      titulo="Administración"
      secciones={SECCIONES}
      raiz="/portales/admin"
      colapsadoInicial={colapsadoInicial}
    />
  )
}
