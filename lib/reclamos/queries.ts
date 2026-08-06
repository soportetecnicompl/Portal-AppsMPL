import { getSupabase } from '@/lib/supabase/server'
import { LIMITE_RECLAMOS } from './filtros'
import type { Reclamo, ReclamoTipo, ReclamoNota } from './types'

export async function getReclamoTipos(soloActivos = false): Promise<ReclamoTipo[]> {
  let q = getSupabase().from('reclamo_tipos').select('*').order('orden')
  if (soloActivos) q = q.eq('activo', true)
  const { data } = await q
  return (data ?? []) as ReclamoTipo[]
}

export async function getReclamos(): Promise<Reclamo[]> {
  const { data } = await getSupabase()
    .from('reclamos')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(LIMITE_RECLAMOS)
  return (data ?? []) as Reclamo[]
}

export async function getReclamo(id: string): Promise<Reclamo | null> {
  const { data } = await getSupabase().from('reclamos').select('*').eq('id', id).maybeSingle()
  return (data as Reclamo) ?? null
}

export async function getReclamoNotas(reclamoId: string): Promise<ReclamoNota[]> {
  const { data } = await getSupabase()
    .from('reclamo_notas')
    .select('*')
    .eq('reclamo_id', reclamoId)
    .order('created_at', { ascending: true })
  return (data ?? []) as ReclamoNota[]
}
