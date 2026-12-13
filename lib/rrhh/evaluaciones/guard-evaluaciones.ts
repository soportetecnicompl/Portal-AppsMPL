import 'server-only'
import { ErrorRrhh, requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { puedeAdministrarEvaluaciones } from '@/lib/rrhh/permissions'

/**
 * El guard común de las acciones que administran las evaluaciones 360 (banco y ciclos): quién
 * puede, con los motivos del guard traducidos uno por uno. Cualquier otro error (base en pausa,
 * red) se relanza para no disfrazarlo de falta de permiso.
 *
 * No decide nada sobre el ámbito: el banco rechaza el consolidado, y los ciclos lo aceptan solo
 * para elegir empresas al crear. Cada archivo de acciones lo comprueba a su manera.
 */

export type FalloEvaluaciones = { ok: false; error: string }
export const SIN_PERMISO_EVALUACIONES: FalloEvaluaciones = {
  ok: false,
  error: 'Solo RRHH administra las evaluaciones',
}

export async function exigirAdministradorEvaluaciones(): Promise<
  { ok: true; ctx: ContextoRrhh } | FalloEvaluaciones
> {
  let ctx: ContextoRrhh
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    if (!(e instanceof ErrorRrhh)) throw e
    switch (e.motivo) {
      case 'no_autenticado':
        return { ok: false, error: 'Tu sesión expiró: vuelve a iniciar sesión' }
      case 'sin_acceso':
        return SIN_PERMISO_EVALUACIONES
      case 'sin_vinculo':
        return { ok: false, error: 'Tu usuario no está vinculado a un colaborador del padrón' }
      case 'padron_excedido':
      case 'sin_empresas':
        return { ok: false, error: 'No se pudo comprobar tu acceso, inténtalo de nuevo' }
      default: {
        const _exhaustivo: never = e.motivo
        return _exhaustivo
      }
    }
  }
  if (!puedeAdministrarEvaluaciones(ctx.perms.role)) return SIN_PERMISO_EVALUACIONES
  return { ok: true, ctx }
}
