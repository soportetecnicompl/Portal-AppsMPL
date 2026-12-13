// `EstadoLaboral` NO se espeja como `Sede`: es una lista cerrada que la base impone con un CHECK
// (employees_estado_laboral_valido), y dos copias de una lista así es justo lo que ya se había
// desincronizado. Vive en lib/rrhh/types.ts, que es de donde sale el vocabulario.
import type { EstadoLaboral } from '@/lib/rrhh/types'
import type { Condicion } from '@/lib/firma/hoja-equipos'

export type Sede = 'TGU' | 'SPS' | 'OS' | 'CHL' | ''
export type TicketType     = 'soporte' | 'acceso' | 'equipo' | 'incidente'
export type TicketStatus   = 'abierto' | 'en_progreso' | 'pendiente' | 'resuelto' | 'cancelado' | 'escalado'
export type TicketPriority = 'baja' | 'media' | 'alta' | 'critica'
export type EmployeeStatus = 'active' | 'inactive'
export type AssetStatus = 'available' | 'assigned' | 'maintenance' | 'retired'
export type AssetType = 'laptop' | 'desktop' | 'monitor' | 'phone' | 'accessory' | 'other'
export type BillingCycle = 'monthly' | 'annual'
export type ActivityType =
  | 'onboarding'
  | 'offboarding'
  | 'asset_assign'
  | 'asset_return'
  | 'license_assign'
  | 'license_revoke'
  | 'employee_create'
  | 'employee_update'
  | 'employee_delete'
  | 'asset_create'
  | 'asset_update'
  | 'asset_delete'
  | 'asset_link'
  | 'asset_unlink'
  | 'license_create'
  | 'license_update'
  | 'license_delete'
  | 'ticket_create'
  | 'ticket_update'
  | 'ticket_delete'
  | 'ticket_comment'
  | 'google_user_create'
  | 'google_user_suspend'
  | 'google_user_restore'
  | 'google_password_reset'
  | 'google_codes_generate'
  | 'google_signout'
  | 'google_license_assign'
  | 'google_license_revoke'
  | 'google_calendar_config'

export interface Employee {
  id: string
  first_name: string
  last_name: string
  email: string
  sede: Sede
  dept: string
  status: EmployeeStatus
  start_date: string | null
  end_date: string | null
  id_usuario: string
  notes: string
  /**
   * Capa organizacional que aporta el Incremento 0 de RRHH. Se declaran REQUERIDAS a
   * propósito, aunque en la base sean nulables: así el compilador marca los sitios que crean
   * empleados y obliga a decidir el valor. Sin eso, el único formulario que TypeScript
   * defiende (el literal de onboarding-wizard.tsx) las omitiría en silencio.
   *
   * `status` se conserva intacto y NO se deriva de `estado_laboral`: el <select> de
   * employees-view.tsx lo escribe directo, y dos escritores sobre la misma columna se pisan.
   * `estado_laboral` es el estado fino de RRHH y convive con él.
   *
   * Nada de compensación vive aquí: lib/it-manager/queries.ts hace select('*') sobre esta
   * tabla, así que el salario y lo sensible van en tablas satélite del Incremento 1.
   */
  empresa_id: string | null
  departamento_id: string | null
  puesto_id: string | null
  jefe_id: string | null
  tipo_contrato: string
  estado_laboral: EstadoLaboral
  created_at: string
  updated_at: string
}

export interface Asset {
  id: string
  /**
   * De qué empresa es este equipo. NOT NULL en la base desde
   * 20260911000000_multiempresa_it_manager.sql, y la columna por la que filtra `clienteConAmbito`.
   * Se declara acá —igual que en `License`— para que el consolidado pueda decir de quién es cada
   * renglón (§7): para el nombre, `nombresDeEmpresa(empresas)` de `lib/empresas/ambito.ts`.
   */
  empresa_id: string
  type: AssetType
  brand: string
  model: string
  serie: string
  purchase_date: string | null
  purchase_price: number
  status: AssetStatus
  assigned_to_id: string | null
  assigned_date: string | null
  /** Equipo principal del que cuelga este (monitor, teclado, dock…). NULL = independiente. */
  parent_id: string | null
  anydesk: string
  it_tag: string
  /** Estado físico del equipo (hoja de responsabilidad). NULL = sin especificar. */
  condicion: Condicion | null
  notes: string
  created_at: string
  updated_at: string
  employee?: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email'>
  parent?: Pick<Asset, 'id' | 'brand' | 'model' | 'serie'> | null
  children?: Pick<Asset, 'id' | 'brand' | 'model' | 'serie' | 'type' | 'status' | 'assigned_to_id'>[]
}

export interface License {
  id: string
  name: string
  provider: string
  plan: string
  /**
   * De qué empresa es esta licencia. Reemplaza a `company` (texto libre): la Task 3 agregó esta
   * columna y la Task 4 eliminó `company` —del esquema zod, del tipo y de la interfaz, y de la
   * tabla con 20260911000001_multiempresa_drop_licenses_company.sql—. Antes era un campo editable
   * a mano sin relación con ninguna tabla,
   * ahora es la misma columna que filtra `clienteConAmbito` y tiene FK a `rrhh_empresas`. Para
   * mostrar el nombre, resolvé con `nombresDeEmpresa(empresas)` de `lib/empresas/ambito.ts` — el
   * mismo patrón que usa el selector de empresa.
   */
  empresa_id: string
  cost_per_unit: number
  billing_cycle: BillingCycle
  total_units: number
  renewal_date: string
  payment_method: string
  notes: string
  /**
   * SKU de Google al que corresponde esta licencia, o `null`.
   *
   * Es el puente entre lo que el operador declara (cuántos puestos compró, cuánto cuestan) y lo
   * que Google sabe (quién los tiene). Sin él, el módulo de Licencias no puede mostrar consumo
   * real. Ver §7.3 del diseño.
   */
  google_sku_id: string | null
  created_at: string
  updated_at: string
  assigned_count?: number
}

export interface LicenseAssignment {
  id: string
  license_id: string
  employee_id: string
  assigned_date: string
  created_at: string
  license?: License
  employee?: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email'>
}

export interface ActivityLog {
  id: string
  /** De qué empresa es el movimiento. Ver el comentario de `Asset.empresa_id`. */
  empresa_id: string
  type: ActivityType
  description: string
  employee_id: string | null
  asset_id: string | null
  license_id: string | null
  /** Correo del usuario del portal que originó el movimiento. '' en registros anteriores. */
  actor_email: string
  created_at: string
  employee?: Pick<Employee, 'id' | 'first_name' | 'last_name'>
}

export interface Ticket {
  id: string
  /** De qué empresa es el ticket. Ver el comentario de `Asset.empresa_id`. */
  empresa_id: string
  number: number
  title: string
  description: string
  type: TicketType
  status: TicketStatus
  priority: TicketPriority
  employee_id: string | null
  asset_id: string | null
  license_id: string | null
  assigned_to: string
  created_by: string
  /** Correo (de la sesión) de quien reportó el ticket. Permite "mis solicitudes". */
  created_by_email: string
  notes: string
  resolved_at: string | null
  created_at: string
  updated_at: string
  employee?: Pick<Employee, 'id' | 'first_name' | 'last_name' | 'email' | 'sede' | 'dept'>
  asset?: Pick<Asset, 'id' | 'brand' | 'model' | 'type'>
  license?: Pick<License, 'id' | 'name' | 'plan'>
}

export interface TicketComment {
  id: string
  ticket_id: string
  author: string
  message: string
  created_at: string
}

export interface DashboardStats {
  activeEmployees: number
  inactiveEmployees: number
  availableAssets: number
  assignedAssets: number
  totalLicenses: number
  monthlyLicenses: number
  annualLicenseCost: number
  upcomingRenewals: (License & { assigned_count: number; daysUntil: number })[]
  recentActivity: ActivityLog[]
}

export function empName(e: Pick<Employee, 'first_name' | 'last_name'>) {
  return `${e.first_name} ${e.last_name}`
}

export function licAnnualCost(l: Pick<License, 'cost_per_unit' | 'billing_cycle'>) {
  return l.billing_cycle === 'monthly' ? l.cost_per_unit * 12 : l.cost_per_unit
}
