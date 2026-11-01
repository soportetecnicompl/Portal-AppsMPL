import { getSupabase } from '@/lib/supabase/server'
import { interpretarFila, interpretarLista } from './lectura'
import type { PortalUser, UserPortalAccess, PortalRoleDB } from './types'

export async function getPortalUsers(): Promise<PortalUser[]> {
  const sb = getSupabase()
  const users = interpretarLista<PortalUser>(
    await sb.from('portal_users').select('*').order('full_name'),
  )

  if (!users.length) return []

  const access = interpretarLista<UserPortalAccess>(
    await sb.from('user_portal_access').select('*'),
  )

  const accessByUser = access.reduce<Record<string, UserPortalAccess[]>>((map, a) => {
    ;(map[a.user_id] ??= []).push(a)
    return map
  }, {})

  const empresas = interpretarLista<{ user_id: string; empresa_id: string }>(
    await sb.from('user_empresa_access').select('user_id,empresa_id'),
  )
  const empresasByUser = empresas.reduce<Record<string, string[]>>((map, fila) => {
    ;(map[fila.user_id] ??= []).push(fila.empresa_id)
    return map
  }, {})

  return users.map(u => ({
    ...u,
    access: accessByUser[u.id] ?? [],
    empresas: empresasByUser[u.id] ?? [],
  }))
}

export async function getPortalUserByEmail(email: string): Promise<(PortalUser & { access: UserPortalAccess[] }) | null> {
  const sb = getSupabase()
  const user = interpretarFila<PortalUser>(
    await sb.from('portal_users').select('*').eq('email', email.toLowerCase()).single(),
  )

  // `null` acá significa UNA sola cosa: no hay fila para este correo. Si la base no se hubiera
  // podido consultar, `interpretarFila` ya habría lanzado. Ver el bloque de ./lectura.ts.
  if (!user) return null

  const access = interpretarLista<UserPortalAccess>(
    await sb.from('user_portal_access').select('*').eq('user_id', user.id),
  )

  const empresas = interpretarLista<{ empresa_id: string }>(
    await sb.from('user_empresa_access').select('empresa_id').eq('user_id', user.id),
  )

  return {
    ...user,
    access,
    empresas: empresas.map(e => e.empresa_id),
  }
}

export async function getPortalUserById(id: string): Promise<PortalUser | null> {
  const sb = getSupabase()
  const { data: user } = await sb
    .from('portal_users')
    .select('*')
    .eq('id', id)
    .single()

  if (!user) return null

  const { data: access } = await sb
    .from('user_portal_access')
    .select('*')
    .eq('user_id', user.id)

  const { data: empresas } = await sb
    .from('user_empresa_access')
    .select('empresa_id')
    .eq('user_id', user.id)

  return {
    ...user,
    access: access ?? [],
    empresas: (empresas ?? []).map(e => (e as { empresa_id: string }).empresa_id),
  }
}

export async function getAllPortalRoles(): Promise<PortalRoleDB[]> {
  const sb = getSupabase()
  const { data } = await sb
    .from('portal_roles')
    .select('*')
    .order('portal_id')
    .order('created_at')
  return data ?? []
}

export async function getPortalRolesByPortalId(portalId: string): Promise<PortalRoleDB[]> {
  const sb = getSupabase()
  const { data } = await sb
    .from('portal_roles')
    .select('*')
    .eq('portal_id', portalId)
    .order('created_at')
  return data ?? []
}

export async function getPortalRoleByKey(portalId: string, key: string): Promise<PortalRoleDB | null> {
  const sb = getSupabase()
  const { data } = await sb
    .from('portal_roles')
    .select('*')
    .eq('portal_id', portalId)
    .eq('key', key)
    .single()
  return data ?? null
}

export async function countUsersWithRole(portalId: string, roleKey: string): Promise<number> {
  const sb = getSupabase()
  const { count } = await sb
    .from('user_portal_access')
    .select('*', { count: 'exact', head: true })
    .eq('portal_id', portalId)
    .eq('role', roleKey)
  return count ?? 0
}
