'use client'
import {
  CalendarDays, CalendarRange, ClipboardList, FolderTree, HeartPulse, Network, UserCheck, Users,
  Workflow,
} from 'lucide-react'
import { PortalSidebar, type SeccionMenu } from '@/components/portal-sidebar'

/**
 * El menú de Recursos Humanos.
 *
 * Reemplaza la barra horizontal que tenía nueve enlaces en fila y ninguna vuelta al catálogo de
 * portales. Agrupadas, las nueve secciones se leen por lo que son: el padrón, el tiempo (vacaciones
 * y ausencias), los procesos de entrada y salida, y el expediente de desempeño.
 *
 * 'Catálogos' apunta a la raíz del portal, así que `PortalSidebar` la marca activa sólo en la raíz
 * exacta — con `startsWith` estaría activa en las nueve pantallas a la vez.
 */
const SECCIONES: SeccionMenu[] = [
  {
    title: 'Personas',
    items: [
      { label: 'Colaboradores', href: '/portales/rrhh/colaboradores', icon: Users },
      { label: 'Organigrama',   href: '/portales/rrhh/organigrama',   icon: Network },
    ],
  },
  {
    title: 'Tiempo',
    items: [
      { label: 'Vacaciones',     href: '/portales/rrhh/vacaciones',            icon: CalendarDays },
      { label: 'Calendario',     href: '/portales/rrhh/vacaciones/calendario', icon: CalendarRange },
      { label: 'Mis vacaciones', href: '/portales/rrhh/mis-vacaciones',        icon: UserCheck },
      { label: 'Incapacidades',  href: '/portales/rrhh/incapacidades',         icon: HeartPulse },
    ],
  },
  {
    title: 'Procesos',
    items: [
      { label: 'Altas y bajas', href: '/portales/rrhh/procesos', icon: Workflow },
    ],
  },
  {
    title: 'Expediente',
    items: [
      { label: 'Desempeño', href: '/portales/rrhh/desempeno', icon: ClipboardList },
      { label: 'Catálogos', href: '/portales/rrhh',           icon: FolderTree },
    ],
  },
]

/** `colapsadoInicial` lo lee el layout de la cookie, en el servidor: es lo que evita el parpadeo. */
export function RrhhSidebar({ colapsadoInicial }: { colapsadoInicial: boolean }) {
  return (
    <PortalSidebar
      titulo="Recursos Humanos"
      secciones={SECCIONES}
      raiz="/portales/rrhh"
      colapsadoInicial={colapsadoInicial}
    />
  )
}
