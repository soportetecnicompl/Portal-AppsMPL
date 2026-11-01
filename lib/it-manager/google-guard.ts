import 'server-only'
import { requireITManagerPerms } from './guard'
import { puedeGoogle } from '@/lib/google/permisos'
import type { AccionGoogle } from '@/lib/google/tipos'

/**
 * Autorización de una acción sobre Google. Se apoya en el guard del portal —que ya resuelve
 * sesión, rol y ámbito— y le suma la tabla de §6.
 *
 * Igual que `requireITManagerPerms`, hay que invocarlo al inicio de CADA Server Action. Lo que el
 * cliente muestre u oculte es cosmético.
 */
export async function requireAccionGoogle(accion: AccionGoogle) {
  const contexto = await requireITManagerPerms()
  if (!puedeGoogle(contexto.perms.role, accion)) {
    throw new Error('No tienes permiso para esta acción sobre Google Workspace')
  }
  return contexto
}
