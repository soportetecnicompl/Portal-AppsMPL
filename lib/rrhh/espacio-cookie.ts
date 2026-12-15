import 'server-only'
import { cookies } from 'next/headers'
import { COOKIE_ESPACIO, valorDeEspacio, type Espacio } from './menu-espacios'

/**
 * El último espacio que eligió la persona (Mi espacio o Administrar), según la cookie.
 *
 * Se lee en el SERVIDOR para que el primer render ya salga en el espacio correcto, sin parpadeo; es
 * el mismo criterio que `sidebarColapsado`. Es una preferencia de interfaz, no una credencial: nada
 * de esto concede acceso (el menú de Administrar solo existe si `menuDeAlcance` lo da). Cualquier
 * valor raro de la cookie cuenta como Mi espacio.
 */
export async function leerEspacio(): Promise<Espacio> {
  return valorDeEspacio((await cookies()).get(COOKIE_ESPACIO)?.value)
}
