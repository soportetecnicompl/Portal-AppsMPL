'use client'
import { useState } from 'react'
import { usePathname } from 'next/navigation'
import {
  Activity, BarChart3, Building2, BookUser, CalendarDays, CalendarPlus, CalendarRange, CheckSquare, ClipboardCheck, ClipboardList, FileText, FileType2,
  FolderTree, HeartPulse, Inbox, LayoutDashboard, Library, LifeBuoy, ListChecks, Network, PenLine, Settings, ShieldAlert,
  UserCheck, UserCircle, Users, Workflow, type LucideIcon,
} from 'lucide-react'
import type { SeccionMenu } from '@/components/portal-sidebar'
import { BarraInferiorRrhh } from '@/components/rrhh/barra-inferior'
import { InterruptorEspacio, MenuAcordeonRrhh } from '@/components/rrhh/menu-acordeon'
import { espacioActivo, nombreEspacioAdministrar, organizarMenu, type Espacio } from '@/lib/rrhh/menu-espacios'
import { portadaDe } from '@/lib/rrhh/portada'
import type { TipoAlcance } from '@/lib/rrhh/alcance'

/**
 * El menú de Recursos Humanos: dos espacios (Mi espacio / Administrar RRHH) con grupos en acordeón.
 *
 * Qué entradas existen para cada persona lo decide `lib/rrhh/menu.ts` a partir del ALCANCE y del rol
 * (eso es lo que protege las rutas y tiene tests); `lib/rrhh/menu-espacios.ts` solo las reagrupa y
 * renombra. Acá quedan los iconos, que son componentes de cliente y no pueden vivir en un módulo puro.
 *
 * `?? Users` (en el menú y en la barra): si mañana alguien agrega una entrada y olvida el icono, el
 * menú aparece igual con uno genérico. Quedarse sin menú por un icono sería absurdo.
 */
const ICONOS: Record<string, LucideIcon> = {
  // Entradas (por `clave`)
  inicio: LayoutDashboard,
  'mi-expediente': UserCircle,
  colaboradores: Users,
  organigrama: Network,
  vacaciones: CalendarDays,
  calendario: CalendarRange,
  compensacion: CalendarPlus,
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
  'pasos-proceso': ListChecks,
  casos: ShieldAlert,
  pendientes: CheckSquare,
  // Grupos (por `id`)
  'por-atender': Inbox,
  ausencias: CalendarDays,
  expediente: UserCircle,
  empresa: Building2,
  ayuda: LifeBuoy,
  personas: Users,
  'a-ausencias': CalendarDays,
  ingresos: Workflow,
  documentos: FileText,
  'a-casos': ShieldAlert,
  config: Settings,
}

/**
 * La navegación de RRHH: barra lateral en pantallas medianas y grandes, barra inferior con panel
 * Menú en el celular.
 *
 * El espacio activo vive AQUÍ, en el cliente, y no en el layout: en el App Router el layout no se
 * vuelve a renderizar al navegar, así que un `espacio` calculado en el servidor quedaría viejo
 * después del primer clic. `espacioInicial` (de la cookie) solo fija el primer render, sin parpadeo.
 * La barra lateral y el panel del celular muestran siempre el mismo espacio porque salen de este
 * mismo estado.
 *
 * `colapsadoInicial` lo lee el layout de la cookie, en el servidor. `alcance` también lo resuelve el
 * layout con el guard, y por eso el menú no puede discrepar de lo que las páginas dejan ver.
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
  puedePasosProceso,
  colapsadoInicial,
  espacioInicial,
}: {
  alcance: TipoAlcance
  puedeAnalitica: boolean
  puedePulse: boolean
  puedeTramites: boolean
  puedeMisTramites: boolean
  puedeEvaluaciones: boolean
  puedeFirmas: boolean
  puedePlantillas: boolean
  puedePasosProceso: boolean
  colapsadoInicial: boolean
  espacioInicial: Espacio
}) {
  const pathname = usePathname()
  const menu = organizarMenu(alcance, { analitica: puedeAnalitica, pulse: puedePulse, tramites: puedeTramites, misTramites: puedeMisTramites, evaluaciones: puedeEvaluaciones, firmas: puedeFirmas, plantillas: puedePlantillas, pasosProceso: puedePasosProceso })
  const [preferido, setPreferido] = useState<Espacio>(espacioInicial)
  const espacio = espacioActivo(pathname, menu, preferido)
  const homeAdministrar = portadaDe(puedeAnalitica, alcance)
  const textoAdministrar = nombreEspacioAdministrar(alcance)

  // El panel Menú del celular: las secciones del espacio activo. Inicio y Por atender son enlaces
  // directos y la barra inferior ya los tiene como botones fijos (Inicio y Pendientes).
  const grupos = (espacio === 'administrar' && menu.administrar) ? menu.administrar : menu.miEspacio
  const secciones: SeccionMenu[] = grupos
    .filter(g => g.href === undefined)
    .map(g => ({ title: g.title, items: g.items.map(i => ({ label: i.label, href: i.href, icon: ICONOS[i.clave] ?? Users })) }))

  return (
    <>
      <div className="hidden md:flex">
        <MenuAcordeonRrhh
          menu={menu}
          iconos={ICONOS}
          espacio={espacio}
          onElegirEspacio={setPreferido}
          homeAdministrar={homeAdministrar}
          textoAdministrar={textoAdministrar}
          colapsadoInicial={colapsadoInicial}
        />
      </div>
      <BarraInferiorRrhh
        secciones={secciones}
        inicioHref={homeAdministrar}
        selectorEspacio={menu.administrar !== null
          ? <InterruptorEspacio espacio={espacio} homeAdministrar={homeAdministrar} onElegir={setPreferido} textoAdministrar={textoAdministrar} />
          : undefined}
      />
    </>
  )
}
