import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { coincideObjetoSubido } from './adjuntos'
import type { ReclamoAdjunto } from './types'

export const BUCKET = 'reclamos-adjuntos'

export async function getAdjuntos(reclamoId: string): Promise<ReclamoAdjunto[]> {
  const { data } = await getSupabase()
    .from('reclamo_adjuntos')
    .select('*')
    .eq('reclamo_id', reclamoId)
    .order('created_at', { ascending: true })
  return (data ?? []) as ReclamoAdjunto[]
}

export async function getAdjunto(id: string): Promise<ReclamoAdjunto | null> {
  const { data } = await getSupabase()
    .from('reclamo_adjuntos')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  return (data as ReclamoAdjunto) ?? null
}

/**
 * Consulta el objeto real en el bucket (no el metadato que reportó el
 * navegador) y compara su tamaño y tipo con lo que se va a registrar.
 * `storage.list` no tiene un "get info" directo, así que se busca por nombre
 * dentro de la carpeta del reclamo y se compara por coincidencia exacta.
 */
export async function verificarObjetoSubido(
  storagePath: string,
  tamanoBytes: number,
  tipoMime: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const barra = storagePath.lastIndexOf('/')
  const carpeta = barra >= 0 ? storagePath.slice(0, barra) : ''
  const nombre = barra >= 0 ? storagePath.slice(barra + 1) : storagePath

  const { data, error } = await getSupabase().storage.from(BUCKET).list(carpeta, { search: nombre })
  if (error) return { ok: false, error: `No se pudo verificar el archivo subido: ${error.message}` }

  const objeto = data?.find(o => o.name === nombre)
  return coincideObjetoSubido(
    { tamano_bytes: tamanoBytes, tipo_mime: tipoMime },
    objeto ? { size: objeto.metadata?.size ?? -1, mimetype: objeto.metadata?.mimetype } : null,
  )
}
