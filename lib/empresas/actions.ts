'use server'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { auth } from '@/auth'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { VALOR_CONSOLIDADO } from './ambito'
import { COOKIE_EMPRESA, MAX_EDAD_COOKIE_EMPRESA } from './cookie'
import { getEmpresasDeUsuario } from './queries'

/** Lo que la acción le devuelve al selector. Sin `error` es que la cookie se escribió. */
export type ResultadoCambioEmpresa = { error?: string }

/**
 * Cambia la empresa activa.
 *
 * VALIDA del lado del servidor antes de escribir la cookie, aunque `elegirAmbito` ya ignore una
 * cookie que apunte a una empresa ajena. Son dos barreras a propósito: si esta acción escribiera
 * cualquier valor, la persona vería el selector cambiado y los datos no, y eso se lee como un bug
 * del portal en vez de como un permiso que no tiene.
 *
 * DEVUELVE `{ error }` en vez de lanzar en los casos de permiso (sin sesión, sin acceso a esa
 * empresa, sin consolidado habilitado). No es cosmética la diferencia: en producción Next
 * REEMPLAZA el mensaje de un `throw` de una server action por un genérico con un digest, así que
 * un `throw` acá le pondría al usuario el cartel "An error occurred in the Server Components
 * render" en lugar de decirle que no tiene acceso a esa empresa — que es todo el punto del
 * mensaje. Los fallos de infraestructura (la consulta de accesos caída) sí siguen lanzando: ahí
 * el genérico es lo correcto, no hay nada que el usuario pueda hacer.
 *
 * En el camino feliz no devuelve nada útil: la página se recarga con `revalidatePath`. NADA de
 * estado de empresa en el cliente — si el filtro viviera en React, una pantalla que se olvidara
 * de leerlo mostraría datos de otra empresa con el nombre correcto arriba.
 */
export async function cambiarEmpresaActiva(valor: string): Promise<ResultadoCambioEmpresa> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return { error: 'Tu sesión venció: volvé a iniciar sesión' }

  const portalUser = await getPortalUserByEmail(email)
  if (!portalUser) return { error: 'Tu sesión venció: volvé a iniciar sesión' }

  if (valor === VALOR_CONSOLIDADO) {
    if (!portalUser.puede_ver_consolidado && !portalUser.is_super_admin) {
      return { error: 'No tenés habilitado el consolidado del grupo' }
    }
  } else {
    const empresas = await getEmpresasDeUsuario(portalUser.id, portalUser.is_super_admin)
    if (!empresas.some(e => e.id === valor)) {
      return { error: 'No tenés acceso a esa empresa' }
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
  return {}
}
