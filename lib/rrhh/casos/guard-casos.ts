import 'server-only'
import { ErrorRrhh, miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { ambitoVarias, type Ambito } from '@/lib/empresas/ambito'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { falloDelGuard, type Fallo } from '@/lib/rrhh/tramites/guard-tramites'
import type { QuienMira } from './visibilidad'

/**
 * La puerta propia de Casos. NO decide quién ve un caso (eso es `relacionCon`, en visibilidad.ts):
 * arma lo que hace falta para preguntárselo.
 *
 * Diferencias con el contexto de RRHH, a propósito:
 *  - El ámbito son TODAS las empresas elegibles de la persona, no la franja (Ruling 12): la empresa
 *    de un caso es la de la ficha de quien lo reporta, y la franja no cambia qué casos te tocan.
 *  - El rol de RRHH no da visibilidad. Lo único del rol que importa es si la persona tiene una fila
 *    EXPLÍCITA `admin_rrhh` en `user_portal_access` (Ruling 6): el admin_rrhh derivado de
 *    `is_super_admin` no cuenta, ni para ser respaldo.
 */
export interface ContextoCasos {
  /** Normalizado (minúsculas y sin espacios). */
  email: string
  /** La ficha de la sesión en el padrón; null si no tiene. */
  employeeId: string | null
  ambito: Ambito
  empresas: string[]
  adminRrhhExplicito: boolean
}

/** El mismo error para un caso ajeno, inexistente, de otra empresa o sin relación. */
export const CASO_NO_EXISTE: Fallo = { ok: false, error: 'Ese caso no existe' }

/** Lanza `ErrorRrhh` como `requireRrhhPerms` (sesión, acceso al portal, usuario activo). */
export async function requireCasos(): Promise<ContextoCasos> {
  const rrhh = await requireRrhhPerms()
  const empresas = rrhh.empresas.map(e => e.id)
  if (empresas.length === 0) {
    throw new ErrorRrhh('sin_empresas', 'El usuario no tiene empresas asignadas')
  }
  const [employeeId, usuario] = await Promise.all([
    miColaboradorId(rrhh.email),
    getPortalUserByEmail(rrhh.email),
  ])
  const adminRrhhExplicito = !!usuario
    && usuario.active === true
    && usuario.access.some(a => a.portal_id === 'rrhh' && a.role === 'admin_rrhh')
  return {
    email: normalizarEmail(rrhh.email),
    employeeId,
    ambito: ambitoVarias(empresas),
    empresas,
    adminRrhhExplicito,
  }
}

/** Traduce el guard; un error que no es del guard se relanza (ver `falloDelGuard`). */
export function falloCasos(e: unknown): Fallo {
  return falloDelGuard(e, 'No tienes acceso a Recursos Humanos')
}

export function quienMira(ctx: ContextoCasos): QuienMira {
  return {
    email: ctx.email,
    employeeId: ctx.employeeId,
    adminRrhhExplicito: ctx.adminRrhhExplicito,
    empresas: ctx.empresas,
  }
}
