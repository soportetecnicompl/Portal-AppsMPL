import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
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
