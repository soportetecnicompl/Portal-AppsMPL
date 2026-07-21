import 'server-only'
import { getSupabase } from '@/lib/supabase/server'

export async function logAudit(
  usuario_email: string,
  accion: string,
  registro_ref: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  const { error } = await getSupabase().from('audit_log').insert({
    usuario_email,
    modulo: 'reclamos',
    accion,
    registro_ref,
    metadata: metadata ?? null,
  })
  if (error) console.error(`[reclamos] auditoría no registrada (${accion} ${registro_ref}):`, error.message)
}
