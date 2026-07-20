export interface Portal {
  id: string
  nombre: string
  descripcion: string
  url: string
  emoji: string
  categoria: string
  color: "blue" | "green" | "orange" | "purple" | "red" | "teal" | "indigo" | "amber"
}

export const portales: Portal[] = [
  {
    id: "rrhh",
    nombre: "Recursos Humanos",
    descripcion: "Gestión de personal, nómina, vacaciones y beneficios",
    url: "#",
    emoji: "👥",
    categoria: "Administración",
    color: "blue",
  },
  {
    id: "nomina",
    nombre: "Nómina",
    descripcion: "Consulta de recibos de pago e historial salarial",
    url: "#",
    emoji: "💰",
    categoria: "Finanzas",
    color: "green",
  },
  {
    id: "inventario",
    nombre: "Inventario",
    descripcion: "Control y gestión de activos e inventario",
    url: "#",
    emoji: "📦",
    categoria: "Operaciones",
    color: "orange",
  },
  {
    id: "reportes",
    nombre: "Reportes",
    descripcion: "Dashboards e informes ejecutivos de gestión",
    url: "#",
    emoji: "📊",
    categoria: "Análisis",
    color: "purple",
  },
  {
    id: "it-manager",
    nombre: "IT Manager",
    descripcion: "Gestión de equipos, licencias, usuarios y procesos de TI",
    url: "/portales/it-manager",
    emoji: "💻",
    categoria: "IT",
    color: "red",
  },
  {
    id: "crm",
    nombre: "CRM",
    descripcion: "Gestión de clientes y oportunidades de negocio",
    url: "#",
    emoji: "🤝",
    categoria: "Ventas",
    color: "teal",
  },
  {
    id: "reclamos",
    nombre: "Reclamos",
    descripcion: "Gestión de reclamos de todos los ramos: creación, seguimiento y aprobación",
    url: "/portales/reclamos",
    emoji: "📋",
    categoria: "Operaciones",
    color: "indigo",
  },
  {
    id: "polizas",
    nombre: "Pólizas",
    descripcion: "Consulta y gestión de pólizas, primas y vigencias",
    url: "/portales/polizas",
    emoji: "📄",
    categoria: "Operaciones",
    color: "green",
  },
  {
    id: "ordenes-trabajo",
    nombre: "Órdenes de Trabajo",
    descripcion: "Solicitudes de endoso, renovación y póliza nueva — desde la solicitud hasta su aprobación",
    url: "/portales/ordenes-trabajo",
    emoji: "🗂️",
    categoria: "Operaciones",
    color: "amber",
  },
]
