import 'server-only'
import { auth } from '@/auth'
import { getPortalUserByEmail } from './queries'

/**
 * Exige que el llamante sea super administrador del portal. Lanza si no hay
 * sesión o el usuario no es super admin.
 *
 * El layout de /portales/admin solo protege el render; las Server Actions de
 * administración se despachan por ID y NO re-ejecutan el layout, así que cada
 * una debe llamar a este guard para evitar escalada de privilegios.
 */
export async function requireSuperAdmin(): Promise<string> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new Error('No autenticado')

  const portalUser = await getPortalUserByEmail(email)
  // `active` revoca también acá, y acá es lo más delicado: un super admin desactivado que siguiera
  // administrando podría reactivarse a sí mismo. Ver lib/rrhh/guard.ts.
  if (!portalUser?.is_super_admin || !portalUser.active) {
    throw new Error('Requiere super administrador')
  }

  return email
}

/**
 * ¿Es este correo un super administrador ACTIVO? Para decidir qué se pinta en una pantalla (la
 * configuración del calendario de ausencias en Catálogos); las acciones siguen llamando a
 * `requireSuperAdmin`, porque no re-ejecutan la página.
 */
export async function esSuperAdminActivo(email: string): Promise<boolean> {
  const portalUser = await getPortalUserByEmail(email)
  return !!(portalUser?.is_super_admin && portalUser.active)
}
