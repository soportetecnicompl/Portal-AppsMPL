import 'server-only'
import { cookies } from 'next/headers'
import { COOKIE_SIDEBAR } from '@/components/portal-sidebar'

/**
 * Si el menú lateral va contraído, según la cookie.
 *
 * Se lee en el SERVIDOR y viaja como prop al sidebar. Es lo que quita el parpadeo de la primera
 * carga: sin esto el servidor renderizaba el menú expandido y el cliente lo corregía después de
 * montar, porque `localStorage` no existe del lado del servidor.
 *
 * Cualquier valor que no sea exactamente '1' cuenta como expandido. Es una cookie que el navegador
 * puede traer con cualquier contenido, y "expandido" es el estado que no esconde nada.
 */
export async function sidebarColapsado(): Promise<boolean> {
  const almacen = await cookies()
  return almacen.get(COOKIE_SIDEBAR)?.value === '1'
}
