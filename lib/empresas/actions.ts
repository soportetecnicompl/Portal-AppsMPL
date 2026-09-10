'use server'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { auth } from '@/auth'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { VALOR_CONSOLIDADO } from './ambito'
import { COOKIE_EMPRESA, MAX_EDAD_COOKIE_EMPRESA } from './cookie'
import { getEmpresasDeUsuario } from './queries'

/**
 * Cambia la empresa activa.
 *
 * VALIDA del lado del servidor antes de escribir la cookie, aunque `elegirAmbito` ya ignore una
 * cookie que apunte a una empresa ajena. Son dos barreras a propósito: si esta acción escribiera
 * cualquier valor, la persona vería el selector cambiado y los datos no, y eso se lee como un bug
 * del portal en vez de como un permiso que no tiene.
 *
 * No devuelve nada: la página se recarga con `revalidatePath`. NADA de estado de empresa en el
 * cliente — si el filtro viviera en React, una pantalla que se olvidara de leerlo mostraría datos
 * de otra empresa con el nombre correcto arriba.
 */
export async function cambiarEmpresaActiva(valor: string): Promise<void> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new Error('No autenticado')

  const portalUser = await getPortalUserByEmail(email)
  if (!portalUser) throw new Error('No autenticado')

  if (valor === VALOR_CONSOLIDADO) {
    if (!portalUser.puede_ver_consolidado && !portalUser.is_super_admin) {
      throw new Error('No tenés habilitado el consolidado del grupo')
    }
  } else {
    const empresas = await getEmpresasDeUsuario(portalUser.id, portalUser.is_super_admin)
    if (!empresas.some(e => e.id === valor)) {
      throw new Error('No tenés acceso a esa empresa')
    }
  }

  const almacen = await cookies()
  almacen.set(COOKIE_EMPRESA, valor, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_EDAD_COOKIE_EMPRESA,
  })

  revalidatePath('/portales', 'layout')
}
