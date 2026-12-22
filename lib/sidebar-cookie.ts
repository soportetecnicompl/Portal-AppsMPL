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
 * `'1'` es contraído y `'0'` expandido: lo que la persona eligió. SIN cookie (no ha elegido nada) manda
 * `porDefecto`, que cada portal decide: IT Manager arranca contraído, con sus pantallas anchas de
 * listas, y los demás expandidos. Cualquier OTRO valor cuenta como expandido: es una cookie que el
 * navegador puede traer con cualquier contenido, y "expandido" es el estado que no esconde nada.
 */
export async function sidebarColapsado(porDefecto = false): Promise<boolean> {
  const almacen = await cookies()
  const valor = almacen.get(COOKIE_SIDEBAR)?.value
  if (valor === undefined) return porDefecto
  return valor === '1'
}
