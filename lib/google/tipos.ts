/**
 * Largo máximo de la nota de una suspensión. La nota se copia a la bitácora, que es de todos.
 *
 * Vive acá para que el campo del formulario (`maxLength`) y la Server Action usen el MISMO número:
 * el del navegador es una comodidad, el del servidor es el que vale — una Server Action exportada
 * es un endpoint que se invoca por POST sin pasar por el formulario.
 */
export const LARGO_MAXIMO_NOTA = 500

/** Una empresa y su tenant de Google Workspace. Fila de `google_tenants`. */
export interface TenantGoogle {
  id: string
  empresa_id: string
  dominio: string
  admin_subject: string
  ou_por_defecto: string
  activo: boolean
}

/**
 * Un usuario del Admin SDK, recortado a lo que el portal usa.
 *
 * `lastLoginTime` vuelve como '1970-01-01T00:00:00.000Z' cuando la persona nunca inició sesión:
 * nunca se muestra crudo, pasa por `ultimoAccesoReal` (lib/google/cruce.ts).
 */
export interface UsuarioGoogle {
  primaryEmail: string
  name: { givenName: string; familyName: string; fullName?: string }
  suspended: boolean
  isAdmin: boolean
  isDelegatedAdmin: boolean
  isEnrolledIn2Sv: boolean
  lastLoginTime: string
  orgUnitPath: string
  creationTime: string
}

/** Una asignación de licencia del Enterprise License Manager. */
export interface AsignacionLicencia {
  userId: string
  productId: string
  skuId: string
  skuName: string
}

/** Las acciones que el portal puede hacer sobre Google. Ver lib/google/permisos.ts. */
export type AccionGoogle =
  | 'ver'
  | 'alta'
  | 'suspender'
  | 'reactivar'
  | 'resetear'
  | 'codigos'
  | 'cerrar_sesiones'
  | 'asignar_licencia'
  | 'quitar_licencia'
