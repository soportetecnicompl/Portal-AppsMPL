import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { TenantGoogle } from './tipos'

const COLUMNAS = 'id,empresa_id,dominio,admin_subject,ou_por_defecto,activo'

/**
 * El tenant de una empresa, o `null`.
 *
 * `null` NO es un error: es "esta empresa no tiene Workspace conectado", que es el estado inicial
 * de todas. Quien llama decide qué mostrar; acá no se lanza.
 */
export async function tenantDeEmpresa(empresaId: string): Promise<TenantGoogle | null> {
  const db = getSupabase()
  const { data } = await db
    .from('google_tenants')
    .select(COLUMNAS)
    .eq('empresa_id', empresaId)
    .eq('activo', true)
    .maybeSingle()
  return (data as TenantGoogle | null) ?? null
}

/** Los tenants de un conjunto de empresas, para el panel de huérfanos en consolidado. */
export async function tenantsDeEmpresas(empresaIds: string[]): Promise<TenantGoogle[]> {
  if (empresaIds.length === 0) return []
  const db = getSupabase()
  const { data } = await db
    .from('google_tenants')
    .select(COLUMNAS)
    .in('empresa_id', empresaIds)
    .eq('activo', true)
  return (data as TenantGoogle[] | null) ?? []
}
