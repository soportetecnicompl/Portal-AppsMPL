/** Nombre de icono del set lucide-react. Ver components/portal-icon.tsx */
export type PortalIconName =
  | "Users"
  | "Wallet"
  | "Package"
  | "BarChart3"
  | "Laptop"
  | "Handshake"
  | "ClipboardList"
  | "FileText"
  | "FolderKanban"

export interface Portal {
  id: string
  nombre: string
  descripcion: string
  url: string
  icon: PortalIconName
  categoria: string
}

export const portales: Portal[] = [
  {
    id: "rrhh",
    nombre: "Recursos Humanos",
    descripcion: "Gestión de personal, nómina, vacaciones y beneficios",
    url: "#",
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
    id: "reportes",
    nombre: "Reportes",
    descripcion: "Dashboards e informes ejecutivos de gestión",
    url: "#",
    icon: "BarChart3",
    categoria: "Análisis",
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
    id: "crm",
    nombre: "CRM",
    descripcion: "Gestión de clientes y oportunidades de negocio",
    url: "#",
    icon: "Handshake",
    categoria: "Ventas",
  },
  {
    id: "reclamos",
    nombre: "Reclamos",
    descripcion: "Gestión de reclamos de todos los ramos: creación, seguimiento y aprobación",
    url: "/portales/reclamos",
    icon: "ClipboardList",
    categoria: "Operaciones",
  },
  {
    id: "polizas",
    nombre: "Pólizas",
    descripcion: "Consulta y gestión de pólizas, primas y vigencias",
    url: "/portales/polizas",
    icon: "FileText",
    categoria: "Operaciones",
  },
  {
    id: "ordenes-trabajo",
    nombre: "Órdenes de Trabajo",
    descripcion: "Solicitudes de endoso, renovación y póliza nueva — desde la solicitud hasta su aprobación",
    url: "/portales/ordenes-trabajo",
    icon: "FolderKanban",
    categoria: "Operaciones",
  },
]
