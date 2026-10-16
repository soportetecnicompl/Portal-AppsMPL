'use client'
import {
  Activity, BarChart3, BookUser, CalendarDays, CalendarRange, ClipboardList, FileText, FolderTree, HeartPulse, Inbox, LayoutDashboard,
  Library, Network, UserCheck, UserCircle, Users, Workflow, type LucideIcon,
} from 'lucide-react'
import { PortalSidebar, type SeccionMenu } from '@/components/portal-sidebar'
import { menuDeAlcance } from '@/lib/rrhh/menu'
import type { TipoAlcance } from '@/lib/rrhh/alcance'

/**
 * El menú de Recursos Humanos.
 *
 * Ya no es una constante con las nueve entradas para todos: las entradas las decide
 * `lib/rrhh/menu.ts` a partir del ALCANCE, que es lo que tiene tests. Acá sólo quedan los iconos,
 * que son componentes de cliente y por eso no pueden vivir en un módulo puro.
 *
 * Para el alcance 'propio' no existen ni 'Catálogos' ni 'Analítica'; si la ruta actual no tiene
 * ítem, `PortalSidebar` ya lo tiene cubierto (ninguna entrada marcada, en vez de la primera por
 * descarte).
 */
const ICONOS: Record<string, LucideIcon> = {
  inicio: LayoutDashboard,
  'mi-expediente': UserCircle,
  colaboradores: Users,
  organigrama: Network,
  vacaciones: CalendarDays,
  calendario: CalendarRange,
  'mis-vacaciones': UserCheck,
  incapacidades: HeartPulse,
  procesos: Workflow,
  desempeno: ClipboardList,
  catalogos: FolderTree,
  directorio: BookUser,
  archivos: Library,
  analitica: BarChart3,
  pulse: Activity,
  'mis-tramites': FileText,
  tramites: Inbox,
}

/**
 * `colapsadoInicial` lo lee el layout de la cookie, en el servidor: es lo que evita el parpadeo.
 * `alcance` también lo resuelve el layout, con el guard, y por eso el menú no puede discrepar de
 * lo que las páginas dejan ver.
 */
export function RrhhSidebar({
  alcance,
  puedeAnalitica,
  puedePulse,
  puedeTramites,
  puedeMisTramites,
  colapsadoInicial,
}: {
  alcance: TipoAlcance
  puedeAnalitica: boolean
  puedePulse: boolean
  puedeTramites: boolean
  puedeMisTramites: boolean
  colapsadoInicial: boolean
}) {
  const secciones: SeccionMenu[] = menuDeAlcance(alcance, { analitica: puedeAnalitica, pulse: puedePulse, tramites: puedeTramites, misTramites: puedeMisTramites }).map(s => ({
    title: s.title,
    // `?? Users` en vez de `!`: si mañana alguien agrega una entrada al menú y olvida el icono, el
    // menú aparece igual con un icono genérico. Quedarse sin menú por un icono sería absurdo.
    items: s.items.map(i => ({ label: i.label, href: i.href, icon: ICONOS[i.clave] ?? Users })),
  }))

  return (
    <PortalSidebar
      titulo="Recursos Humanos"
      secciones={secciones}
      raiz="/portales/rrhh"
      colapsadoInicial={colapsadoInicial}
    />
  )
}
