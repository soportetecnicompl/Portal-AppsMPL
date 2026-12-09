import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getPortalUsers } from '@/lib/portal-admin/queries'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { puedeGestionarPlantillas, ROLES_GESTORES_POSIBLES } from './permiso'

// Lecturas de los gestores de plantillas. NO viven en `gestores-actions.ts` (`'use server'`): estas
// funciones reciben el ámbito como PARÁMETRO y, expuestas como acción, el cliente lo elegiría.

export const TABLA_GESTORES = 'rrhh_plantillas_gestores'
export const SIN_PERMISO_PLANTILLAS = 'No tienes permiso para gestionar plantillas'

export type Gestor = { email: string; nombre: string; habilitado: boolean }

interface FilaGestor {
  empresa_id?: string
  email: string
  habilitado: boolean
}

/**
 * ¿Está habilitado en TODAS las empresas del ámbito? Con una empresa, su fila; en el consolidado,
 * una fila habilitada por cada empresa: quien solo es gestor de A no gana lectura sobre B al
 * cambiar a «todas». La comparación del correo es en minúsculas, como el índice único. Si la
 * lectura falla, NO se concede: ante la duda, no puede.
 */
export async function esGestorDePlantillas(ambito: Ambito, email: string): Promise<boolean> {
  const correo = normalizarEmail(email)
  if (!correo) return false
  const { data, error } = await clienteConAmbito(ambito).tabla(TABLA_GESTORES, 'empresa_id,email,habilitado').eq('habilitado', true)
  if (error) return false
  const empresas = ambito.tipo === 'una' ? [ambito.empresaId] : ambito.empresaIds
  if (empresas.length === 0) return false
  const habilitadas = new Set(
    ((data ?? []) as FilaGestor[]).filter(f => f.habilitado && normalizarEmail(f.email) === correo).map(f => f.empresa_id),
  )
  return empresas.every(id => habilitadas.has(id))
}

/**
 * Los usuarios del portal con rol de RRHH analista o jefatura (`ROLES_GESTORES_POSIBLES`), sin contar
 * a `admin_rrhh` ni al super admin: esos siempre pueden, con si están habilitados. Es la lista de interruptores del admin.
 */
export async function getGestores(
  ambito: Ambito,
): Promise<{ ok: true; gestores: Gestor[] } | { ok: false; error: string }> {
  try {
    const [usuarios, lectura] = await Promise.all([
      getPortalUsers(),
      clienteConAmbito(ambito).tabla(TABLA_GESTORES, 'email,habilitado'),
    ])
    if (lectura.error) return { ok: false, error: `No se pudo leer los gestores de plantillas: ${lectura.error.message}` }
    const habilitados = new Set(
      ((lectura.data ?? []) as FilaGestor[]).filter(f => f.habilitado).map(f => normalizarEmail(f.email)),
    )
    const gestores = usuarios
      .filter(u => {
        if (u.is_super_admin) return false
        const rrhh = (u.access ?? []).filter(a => a.portal_id === 'rrhh')
        return (
          rrhh.some(a => (ROLES_GESTORES_POSIBLES as readonly string[]).includes(a.role)) &&
          !rrhh.some(a => a.role === 'admin_rrhh')
        )
      })
      .map(u => ({
        email: normalizarEmail(u.email),
        nombre: u.full_name,
        habilitado: habilitados.has(normalizarEmail(u.email)),
      }))
    return { ok: true, gestores }
  } catch (e) {
    return { ok: false, error: `No se pudo leer los gestores de plantillas: ${e instanceof Error ? e.message : 'error desconocido'}` }
  }
}

/**
 * El corte de permiso de las acciones de plantillas (Task 5): el guard de RRHH, y después admin o
 * gestor habilitado. Va antes de leer o escribir nada.
 */
export async function exigirGestorPlantillas(): Promise<
  { ok: true; ctx: ContextoRrhh } | { ok: false; error: string }
> {
  const ctx = await requireRrhhPerms()
  const gestor = ctx.perms.role === 'admin_rrhh' ? false : await esGestorDePlantillas(ctx.ambito, ctx.email)
  if (!puedeGestionarPlantillas(ctx.perms.role, gestor)) return { ok: false, error: SIN_PERMISO_PLANTILLAS }
  return { ok: true, ctx }
}
