import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { ReclamoBusqueda } from './types'

/**
 * Registra una búsqueda. Upsert por (usuario_email, identidad): buscar diez
 * veces al mismo cliente deja una sola fila y refresca su fecha, así el
 * historial no se llena de repetidos.
 *
 * No lanza: si el registro del historial falla, la búsqueda ya funcionó y no
 * tiene sentido arruinarle la operación al usuario por una comodidad.
 */
export async function registrarBusqueda(
  email: string,
  identidad: string,
  nombreTitular: string,
  polizas: number,
): Promise<void> {
  const { error } = await getSupabase()
    .from('reclamo_busquedas')
    .upsert(
      {
        usuario_email: email,
        identidad,
        nombre_titular: nombreTitular,
        polizas,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'usuario_email,identidad' },
    )
  if (error) console.error('[reclamos] no se pudo registrar la búsqueda:', error.message)
}

export async function getBusquedasRecientes(email: string, limite = 8): Promise<ReclamoBusqueda[]> {
  const { data } = await getSupabase()
    .from('reclamo_busquedas')
    .select('*')
    .eq('usuario_email', email)
    .order('created_at', { ascending: false })
    .limit(limite)
  return (data ?? []) as ReclamoBusqueda[]
}
