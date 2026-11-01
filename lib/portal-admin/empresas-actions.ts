'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireSuperAdmin } from './guard'
import { empresaCrearSchema, empresaEditarSchema } from './empresas-schemas'

const revalidate = () => revalidatePath('/portales', 'layout')

/** Traduce los errores de Postgres que el formulario puede provocar. El resto se muestra crudo. */
function mensajeDe(error: { code?: string; message: string }): string {
  if (error.code === '23505') {
    return 'Ya existe una empresa con ese nombre o ese código'
  }
  if (error.code === '23503') {
    return 'La empresa tiene registros asociados y no se puede quitar'
  }
  return error.message
}

export async function crearEmpresa(datos: unknown) {
  await requireSuperAdmin()
  const parsed = empresaCrearSchema.safeParse(datos)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }

  const { error } = await getSupabase().from('rrhh_empresas').insert(parsed.data)
  if (error) return { error: mensajeDe(error) }
  revalidate()
  return { success: true as const }
}

export async function editarEmpresa(id: string, datos: unknown) {
  await requireSuperAdmin()
  const parsed = empresaEditarSchema.safeParse(datos)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }
  if (Object.keys(parsed.data).length === 0) return { success: true as const }

  const { error } = await getSupabase()
    .from('rrhh_empresas')
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: mensajeDe(error) }
  revalidate()
  return { success: true as const }
}

/**
 * Activa o desactiva una empresa. NO hay borrado, y es deliberado.
 *
 * Las FK apuntan con `on delete restrict`, así que borrar una empresa con un solo empleado ya
 * falla — pero fallaría con un error de Postgres en pantalla. Mejor que la opción no exista:
 * desactivar la saca de los selectores y de las altas nuevas, y deja intacto el histórico. Una
 * empresa del grupo puede cerrar; sus tickets y sus expedientes no dejan de haber existido.
 *
 * La principal no se puede desactivar: es el destino del backfill y la referencia del grupo.
 */
export async function alternarEmpresaActiva(id: string, activo: boolean) {
  await requireSuperAdmin()
  const sb = getSupabase()

  if (!activo) {
    const { data } = await sb
      .from('rrhh_empresas')
      .select('es_principal,nombre')
      .eq('id', id)
      .maybeSingle()
    const fila = data as { es_principal: boolean; nombre: string } | null
    if (fila?.es_principal) {
      return { error: `${fila.nombre} es la empresa principal del grupo y no se puede desactivar` }
    }

    // Avisar en vez de dejar gente encerrada: un usuario cuya única empresa se desactiva deja de
    // entrar a RRHH y a IT Manager, y el mensaje que vería no diría por qué.
    const { count } = await sb
      .from('user_empresa_access')
      .select('*', { count: 'exact', head: true })
      .eq('empresa_id', id)
    if ((count ?? 0) > 0) {
      return {
        error:
          `Hay ${count} usuario(s) con acceso a esta empresa. Quitales el acceso primero, ` +
          `o quedarían sin poder entrar a RRHH ni a IT Manager.`,
      }
    }
  }

  const { error } = await sb
    .from('rrhh_empresas')
    .update({ activo, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: mensajeDe(error) }
  revalidate()
  return { success: true as const }
}
