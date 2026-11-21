import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { registrarFallo } from './registro'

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
  // `error.message` de PostgREST puede traer la fila entera, metadata incluida. Ver registro.ts.
  if (error) registrarFallo('auditoria')
}
