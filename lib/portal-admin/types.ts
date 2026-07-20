export interface PortalUser {
  id: string
  email: string
  full_name: string
  is_super_admin: boolean
  active: boolean
  created_at: string
  updated_at: string
  access?: UserPortalAccess[]
}

export interface UserPortalAccess {
  id: string
  user_id: string
  portal_id: string
  role: string
  created_at: string
}

export interface PortalRole {
  value: string
  label: string
  desc: string
  color: string
}

export interface PortalRoleDB {
  id: string
  portal_id: string
  key: string
  label: string
  description: string
  color: string
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_ticket: boolean
  created_at: string
  updated_at: string
}

const DEFAULT_ROLES: PortalRole[] = [
  { value: 'admin',  label: 'Administrador', desc: 'Acceso total al portal',          color: 'red'  },
  { value: 'viewer', label: 'Solo lectura',  desc: 'Solo puede consultar información', color: 'gray' },
]

export const PORTAL_ROLES: Record<string, PortalRole[]> = {
  'it-manager': [
    { value: 'admin',   label: 'Administrador', desc: 'Acceso total, puede eliminar registros',             color: 'red'   },
    { value: 'tecnico', label: 'Técnico IT',    desc: 'Gestiona tickets, activos y licencias, sin eliminar', color: 'blue'  },
    { value: 'viewer',  label: 'Solo lectura',  desc: 'Solo puede consultar información, sin modificar',     color: 'gray'  },
  ],
}

export function getPortalRoles(portalId: string): PortalRole[] {
  return PORTAL_ROLES[portalId] ?? DEFAULT_ROLES
}

export const ROLE_COLORS: Record<string, { bg: string; text: string; border: string; dot: string }> = {
  red:    { bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200',    dot: 'bg-red-500'    },
  blue:   { bg: 'bg-blue-50',   text: 'text-blue-700',   border: 'border-blue-200',   dot: 'bg-blue-500'   },
  green:  { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200',  dot: 'bg-green-500'  },
  amber:  { bg: 'bg-amber-50',  text: 'text-amber-700',  border: 'border-amber-200',  dot: 'bg-amber-500'  },
  gray:   { bg: 'bg-gray-100',  text: 'text-gray-600',   border: 'border-gray-200',   dot: 'bg-gray-400'   },
  purple: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200', dot: 'bg-purple-500' },
  orange: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', dot: 'bg-orange-500' },
  pink:   { bg: 'bg-pink-50',   text: 'text-pink-700',   border: 'border-pink-200',   dot: 'bg-pink-500'   },
}
