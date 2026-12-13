'use client'
import {
  Activity, BarChart3, BookUser, CalendarDays, CalendarRange, ClipboardCheck, ClipboardList, FileText, FileType2, FolderTree, HeartPulse, Inbox, LayoutDashboard,
  Library, ListChecks, Network, PenLine, ShieldAlert, UserCheck, UserCircle, Users, Workflow, type LucideIcon,
} from 'lucide-react'
import { PortalSidebar, type SeccionMenu } from '@/components/portal-sidebar'
import { BarraInferiorRrhh } from '@/components/rrhh/barra-inferior'
import { menuDeAlcance } from '@/lib/rrhh/menu'
import { portadaDe } from '@/lib/rrhh/portada'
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
  evaluaciones: ClipboardCheck,
  'mis-evaluaciones': ListChecks,
  'mis-tramites': FileText,
  tramites: Inbox,
  firmas: PenLine,
  plantillas: FileType2,
  casos: ShieldAlert,
}

/**
 * Las secciones del menú de RRHH, ya con iconos. Es la ÚNICA fuente del menú: la barra lateral y el
 * panel Menú del celular salen de acá, así que no pueden discrepar entre sí ni con lo que las
 * páginas dejan ver.
 */
export function seccionesDelMenu(p: {
  alcance: TipoAlcance
  puedeAnalitica: boolean
  puedePulse: boolean
  puedeTramites: boolean
  puedeMisTramites: boolean
  puedeEvaluaciones: boolean
  puedeFirmas: boolean
  puedePlantillas: boolean
}): SeccionMenu[] {
  const { alcance, puedeAnalitica, puedePulse, puedeTramites, puedeMisTramites, puedeEvaluaciones, puedeFirmas, puedePlantillas } = p
  return menuDeAlcance(alcance, { analitica: puedeAnalitica, pulse: puedePulse, tramites: puedeTramites, misTramites: puedeMisTramites, evaluaciones: puedeEvaluaciones, firmas: puedeFirmas, plantillas: puedePlantillas }).map(s => ({
    title: s.title,
    // `?? Users` en vez de `!`: si mañana alguien agrega una entrada al menú y olvida el icono, el
    // menú aparece igual con un icono genérico. Quedarse sin menú por un icono sería absurdo.
    items: s.items.map(i => ({ label: i.label, href: i.href, icon: ICONOS[i.clave] ?? Users })),
  }))
}

/**
 * La navegación de RRHH: barra lateral en pantallas medianas y grandes, barra inferior con panel
 * Menú en el celular.
 *
 * La barra inferior vive acá y no en el layout por dos razones: así el menú tiene una sola fuente
 * (`seccionesDelMenu`), y el layout no cambia los props de este componente, que un test fija.
 *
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
  puedeEvaluaciones,
  puedeFirmas,
  puedePlantillas,
  colapsadoInicial,
}: {
  alcance: TipoAlcance
  puedeAnalitica: boolean
  puedePulse: boolean
  puedeTramites: boolean
  puedeMisTramites: boolean
  puedeEvaluaciones: boolean
  puedeFirmas: boolean
  puedePlantillas: boolean
  colapsadoInicial: boolean
}) {
  const secciones = seccionesDelMenu({ alcance, puedeAnalitica, puedePulse, puedeTramites, puedeMisTramites, puedeEvaluaciones, puedeFirmas, puedePlantillas })

  return (
    <>
      <div className="hidden md:flex">
        <PortalSidebar
          titulo="Recursos Humanos"
          secciones={secciones}
          raiz="/portales/rrhh"
          colapsadoInicial={colapsadoInicial}
        />
      </div>
      <BarraInferiorRrhh secciones={secciones} inicioHref={portadaDe(puedeAnalitica, alcance)} />
    </>
  )
}
