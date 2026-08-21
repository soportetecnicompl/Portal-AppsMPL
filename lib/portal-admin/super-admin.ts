import type { PortalUser } from './types'

export type UsuarioMinimo = Pick<PortalUser, 'id' | 'is_super_admin' | 'active'>

export type CambioUsuario = {
  is_super_admin?: boolean
  active?: boolean
  eliminar?: boolean
}

export const MENSAJE_ULTIMO_SUPER_ADMIN =
  'Debe quedar al menos un super administrador activo. Otorga super admin a otro usuario antes de quitarlo aquí.'

function esSuperAdminActivo(u: UsuarioMinimo): boolean {
  return u.is_super_admin && u.active
}

/**
 * ¿El cambio dejaría el portal sin ningún super administrador activo?
 *
 * Solo devuelve true cuando la fila afectada ERA un super admin activo y deja
 * de serlo, y no queda ningún otro. Un portal que ya está en cero super admins
 * no bloquea ediciones ajenas: si no, el sistema quedaría trabado sin salida.
 */
export function quitariaElUltimoSuperAdmin(
  usuarios: UsuarioMinimo[],
  userId: string,
  cambio: CambioUsuario,
): boolean {
  const objetivo = usuarios.find(u => u.id === userId)
  if (!objetivo || !esSuperAdminActivo(objetivo)) return false

  const seguiraSiendoSuperAdmin = cambio.eliminar
    ? false
    : (cambio.is_super_admin ?? objetivo.is_super_admin) && (cambio.active ?? objetivo.active)
  if (seguiraSiendoSuperAdmin) return false

  const otros = usuarios.filter(u => u.id !== userId && esSuperAdminActivo(u))
  return otros.length === 0
}

/** ¿Es este usuario el único super administrador activo que queda? */
export function esUltimoSuperAdminActivo(usuarios: UsuarioMinimo[], userId: string): boolean {
  return quitariaElUltimoSuperAdmin(usuarios, userId, { is_super_admin: false })
}
