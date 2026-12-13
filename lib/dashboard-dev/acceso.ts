import { auth } from '@/auth'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'

/**
 * Quién puede llamar a las APIs del dashboard de desarrollo: solo un super admin con sesión.
 *
 * `proxy.ts` deja pasar `/api/*` sin mirar la sesión, y el layout de `/portales/admin` solo protege
 * las páginas, no estas rutas. Sin este chequeo, cualquiera que adivinara la URL podría gastar el
 * `GITHUB_TOKEN` y el crédito del LLM del portal.
 *
 * Es la misma regla que aplica `app/portales/admin/layout.tsx` a las páginas.
 */
export type ResultadoAcceso = { ok: true } | { ok: false; status: 401 | 403; error: string }

export async function exigirSuperAdmin(): Promise<ResultadoAcceso> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) return { ok: false, status: 401, error: 'No autorizado' }

  let esSuperAdmin = false
  try {
    esSuperAdmin = Boolean((await getPortalUserByEmail(email))?.is_super_admin)
  } catch {
    // Si no se puede consultar quién es, no se deja pasar.
    return { ok: false, status: 403, error: 'No autorizado' }
  }
  if (!esSuperAdmin) return { ok: false, status: 403, error: 'No autorizado' }
  return { ok: true }
}
