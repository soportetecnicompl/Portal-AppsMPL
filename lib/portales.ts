/** Nombre de icono del set lucide-react. Ver components/portal-icon.tsx */
export type PortalIconName =
  | "Users"
  | "Wallet"
  | "Package"
  | "Laptop"
  | "ClipboardList"
  | "FileText"
  | "FolderKanban"
  | "Umbrella"

export interface Portal {
  id: string
  nombre: string
  descripcion: string
  url: string
  icon: PortalIconName
  categoria: string
  /**
   * Marca los módulos que se muestran dentro del grupo Seguros y no en la
   * pantalla principal. No afecta a los permisos: cada módulo conserva el suyo.
   */
  grupo?: "seguros"
}

/**
 * Catálogo de módulos con permiso propio. Es la lista que consume el admin
 * (`app/portales/admin/usuarios` y `app/portales/admin/roles`) para asignar
 * accesos y configurar roles, así que un módulo que se retire de aquí también
 * desaparece del admin.
 *
 * La tarjeta del grupo Seguros NO va en esta lista: es solo navegación y no
 * tiene permiso propio (ver GRUPO_SEGUROS).
 */
export const portales: Portal[] = [
  {
    id: "rrhh",
    nombre: "Recursos Humanos",
    // La descripción dice lo que el módulo hace HOY. La anterior prometía nómina, vacaciones y
    // beneficios: nada de eso existe todavía y la tarjeta es lo primero que alguien lee.
    descripcion: "Expediente del personal, departamentos y puestos",
    url: "/portales/rrhh",
    icon: "Users",
    categoria: "Administración",
  },
  {
    id: "nomina",
    nombre: "Nómina",
    descripcion: "Consulta de recibos de pago e historial salarial",
    url: "#",
    icon: "Wallet",
    categoria: "Finanzas",
  },
  {
    id: "inventario",
    nombre: "Inventario",
    descripcion: "Control y gestión de activos e inventario",
    url: "#",
    icon: "Package",
    categoria: "Operaciones",
  },
  {
    id: "it-manager",
    nombre: "IT Manager",
    descripcion: "Gestión de equipos, licencias, usuarios y procesos de TI",
    url: "/portales/it-manager",
    icon: "Laptop",
    categoria: "IT",
  },
  {
    id: "reclamos",
    nombre: "Reclamos",
    descripcion: "Gestión de reclamos de todos los ramos: creación, seguimiento y aprobación",
    url: "/portales/seguros/reclamos",
    icon: "ClipboardList",
    categoria: "Operaciones",
    grupo: "seguros",
  },
  {
    id: "polizas",
    nombre: "Pólizas",
    descripcion: "Consulta y gestión de pólizas, primas y vigencias",
    url: "/portales/seguros/polizas",
    icon: "FileText",
    categoria: "Operaciones",
    grupo: "seguros",
  },
  {
    id: "ordenes-trabajo",
    nombre: "Órdenes de Trabajo",
    descripcion: "Solicitudes de endoso, renovación y póliza nueva — desde la solicitud hasta su aprobación",
    url: "/portales/seguros/ordenes-trabajo",
    icon: "FolderKanban",
    categoria: "Operaciones",
    grupo: "seguros",
  },
]

/**
 * Tarjeta del grupo Seguros. Vive fuera de `portales` a propósito: agrupa la
 * navegación pero no es un módulo asignable, así que no debe aparecer en el
 * admin como algo a lo que dar acceso.
 */
export const GRUPO_SEGUROS: Portal = {
  id: "seguros",
  nombre: "Seguros",
  descripcion: "Reclamos, pólizas y órdenes de trabajo de todos los ramos",
  url: "/portales/seguros",
  icon: "Umbrella",
  categoria: "Operaciones",
}

/** Módulos de la pantalla principal: los que no viven dentro de un grupo. */
export function portalesRaiz(): Portal[] {
  return portales.filter(p => !p.grupo)
}

/** Módulos que se muestran dentro de la pantalla de Seguros. */
export function portalesDeSeguros(): Portal[] {
  return portales.filter(p => p.grupo === "seguros")
}

/**
 * Resuelve un id de módulo a su tarjeta, incluida la del grupo Seguros.
 * El aviso de acceso denegado usa esto para mostrar el nombre en lugar del id
 * crudo que llega en `?sin_acceso=`.
 */
export function buscarPortalPorId(id: string): Portal | undefined {
  if (id === GRUPO_SEGUROS.id) return GRUPO_SEGUROS
  return portales.find(p => p.id === id)
}

/**
 * Puede abrir Seguros quien sea super admin o tenga acceso a al menos uno de
 * los módulos del grupo. Dentro, cada módulo se bloquea por su propio permiso.
 */
export function puedeVerSeguros(accessSet: Set<string>, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true
  return portalesDeSeguros().some(p => accessSet.has(p.id))
}

/**
 * Módulos que se pintan en la pantalla principal para un usuario concreto: los
 * que tiene asignados más la tarjeta del grupo Seguros, si puede ver alguno de
 * sus módulos. Lo que no sale en esta lista no se muestra bloqueado: no se
 * muestra. El acceso real lo sigue comprobando el guard de cada módulo.
 */
export function portalesRaizVisibles(accessSet: Set<string>, isSuperAdmin: boolean): Portal[] {
  const propios = isSuperAdmin ? portalesRaiz() : portalesRaiz().filter(p => accessSet.has(p.id))
  return puedeVerSeguros(accessSet, isSuperAdmin) ? [...propios, GRUPO_SEGUROS] : propios
}

/** Módulos del grupo Seguros que se pintan para un usuario concreto. */
export function portalesDeSegurosVisibles(accessSet: Set<string>, isSuperAdmin: boolean): Portal[] {
  if (isSuperAdmin) return portalesDeSeguros()
  return portalesDeSeguros().filter(p => accessSet.has(p.id))
}
