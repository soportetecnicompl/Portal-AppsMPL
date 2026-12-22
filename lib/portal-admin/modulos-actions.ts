'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireSuperAdmin } from './guard'
import { esModuloConmutable } from './modulos'

/**
 * Habilita o deshabilita un módulo para todo el portal. Solo super administrador.
 *
 * Un id que no es un módulo conmutable (Administración, o uno inventado) no escribe nada. Deshabilitar
 * no toca los datos del módulo ni los accesos de las personas.
 */
export async function setModuloHabilitado(portalId: string, habilitado: boolean): Promise<{ error?: string; success?: true }> {
  const email = await requireSuperAdmin()
  if (!esModuloConmutable(portalId)) return { error: 'Ese módulo no se puede habilitar ni deshabilitar' }

  const { error } = await getSupabase()
    .from('portal_modulos')
    .upsert(
      { portal_id: portalId, habilitado, actualizado_por: email, actualizado_el: new Date().toISOString() },
      { onConflict: 'portal_id' },
    )
  if (error) return { error: 'No se pudo guardar el cambio. Intente de nuevo.' }

  revalidatePath('/portales', 'layout')
  return { success: true }
}
