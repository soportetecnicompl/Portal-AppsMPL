import 'server-only'
import { cookies } from 'next/headers'

/**
 * La cookie de la empresa activa.
 *
 * Se lee en el SERVIDOR. Es lo único que el navegador aporta a la decisión del ámbito, y por eso
 * `elegirAmbito` la valida contra las empresas que el usuario realmente tiene: puede llegar con
 * cualquier contenido, apuntando a una empresa a la que no tiene acceso, o con basura.
 */
export const COOKIE_EMPRESA = 'mpl_empresa'

/** Un año: es una preferencia, no una sesión. */
export const MAX_EDAD_COOKIE_EMPRESA = 60 * 60 * 24 * 365

export async function empresaDeCookie(): Promise<string | undefined> {
  const almacen = await cookies()
  return almacen.get(COOKIE_EMPRESA)?.value
}
