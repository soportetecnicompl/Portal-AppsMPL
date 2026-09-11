'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { dominioDe, normalizarCorreo } from '@/lib/auth/acceso'
import { getPortalUsers, countUsersWithRole, getPortalUserById, getAllPortalRoles } from './queries'
import { quitariaElUltimoSuperAdmin, MENSAJE_ULTIMO_SUPER_ADMIN } from './super-admin'
import { requireSuperAdmin } from './guard'
import { modulosAsignados, construirBienvenida, razonParaNoEnviar, resolverUrlBase } from './bienvenida'
import { portales } from '@/lib/portales'
import { enviarCorreo } from '@/lib/correo'

const revalidate = () => revalidatePath('/portales', 'layout')

// ── Usuarios ────────────────────────────────────────────────────

export async function createPortalUser(email: string, full_name: string) {
  await requireSuperAdmin()
  // Se aceptan otros dominios: las empresas del grupo no están todas en @mpl.hn. Para alguien de
  // fuera del dominio propio, ESTA fila es lo único que lo deja iniciar sesión — y desactivarla se
  // lo quita. Ver lib/auth/acceso.ts.
  const correo = normalizarCorreo(email)
  if (!dominioDe(correo)) return { error: 'Escribe un correo válido' }
  const sb = getSupabase()
  const { error } = await sb.from('portal_users').insert({
    email: correo,
    full_name: full_name.trim(),
  })
  if (error) return { error: error.code === '23505' ? 'Este correo ya existe' : error.message }
  revalidate()
  return { success: true }
}

export async function updatePortalUser(id: string, data: Partial<{
  full_name: string
  is_super_admin: boolean
  active: boolean
  puede_ver_consolidado: boolean
}>) {
  await requireSuperAdmin()

  // El invariante lo garantiza un trigger en la BD; esto es para que la UI
  // reciba un mensaje claro en vez de un error de Postgres.
  if (data.is_super_admin === false || data.active === false) {
    const usuarios = await getPortalUsers()
    if (quitariaElUltimoSuperAdmin(usuarios, id, data)) {
      return { error: MENSAJE_ULTIMO_SUPER_ADMIN }
    }
  }

  const sb = getSupabase()
  const { error } = await sb
    .from('portal_users')
    .update({ ...data, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}

export async function deletePortalUser(id: string) {
  await requireSuperAdmin()

  const usuarios = await getPortalUsers()
  if (quitariaElUltimoSuperAdmin(usuarios, id, { eliminar: true })) {
    return { error: MENSAJE_ULTIMO_SUPER_ADMIN }
  }

  const sb = getSupabase()
  const { error } = await sb.from('portal_users').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}

export async function grantPortalAccess(user_id: string, portal_id: string, role: string) {
  await requireSuperAdmin()
  const sb = getSupabase()
  const { error } = await sb
    .from('user_portal_access')
    .upsert({ user_id, portal_id, role }, { onConflict: 'user_id,portal_id' })
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}

export async function revokePortalAccess(user_id: string, portal_id: string) {
  await requireSuperAdmin()
  const sb = getSupabase()
  const { error } = await sb
    .from('user_portal_access')
    .delete()
    .eq('user_id', user_id)
    .eq('portal_id', portal_id)
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}

/**
 * Fija EXACTAMENTE las empresas de un usuario: borra las que sobran e inserta las que faltan.
 *
 * Se hace por diferencia y no con "borrar todo e insertar todo" para no perder los `created_at`
 * de los accesos que no cambiaron — es el único rastro de cuándo se le dio acceso a cada empresa.
 *
 * Dejar a alguien con CERO empresas está permitido: es cómo se le quita el acceso a RRHH y a IT
 * Manager sin tocar sus roles. El guard lo traduce a una pantalla que lo explica.
 */
export async function setUserEmpresas(userId: string, empresaIds: string[]) {
  await requireSuperAdmin()
  const sb = getSupabase()

  const { data: actuales, error: errorLectura } = await sb
    .from('user_empresa_access')
    .select('empresa_id')
    .eq('user_id', userId)
  if (errorLectura) return { error: errorLectura.message }

  const antes = new Set((actuales ?? []).map(f => (f as { empresa_id: string }).empresa_id))
  const despues = new Set(empresaIds.filter(Boolean))

  const aBorrar = [...antes].filter(id => !despues.has(id))
  const aInsertar = [...despues].filter(id => !antes.has(id))

  if (aBorrar.length > 0) {
    const { error } = await sb
      .from('user_empresa_access')
      .delete()
      .eq('user_id', userId)
      .in('empresa_id', aBorrar)
    if (error) return { error: error.message }
  }

  if (aInsertar.length > 0) {
    const { error } = await sb
      .from('user_empresa_access')
      .insert(aInsertar.map(empresa_id => ({ user_id: userId, empresa_id })))
    if (error) return { error: error.message }
  }

  revalidate()
  return { success: true as const }
}

/**
 * Manda el correo de bienvenida con el link al portal y los módulos asignados.
 *
 * Es explícito y no automático al crear el usuario a propósito: al momento del
 * alta todavía no tiene ningún módulo, así que el correo no tendría nada que
 * decir. Se manda cuando el administrador ya terminó de marcarle sus accesos.
 *
 * Reenviable: `welcome_sent_at` solo registra el último envío, no lo bloquea.
 */
export async function enviarCorreoBienvenida(userId: string) {
  await requireSuperAdmin()

  // Se nombran una por una y no se pasa `process.env` entero: es lo que Next
  // necesita para inlinearlas en el bundle del servidor.
  const baseUrl = resolverUrlBase({
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  })
  if (!baseUrl) return { error: 'No se pudo resolver la URL del portal: configura NEXTAUTH_URL en el entorno' }

  const user = await getPortalUserById(userId)
  if (!user) return { error: 'El usuario ya no existe' }

  const roles = await getAllPortalRoles()
  const modulos = modulosAsignados(user, portales, roles, baseUrl)

  const razon = razonParaNoEnviar(user, modulos)
  if (razon) return { error: razon }

  const { asunto, html, texto } = construirBienvenida(user, portales, roles, baseUrl)
  const envio = await enviarCorreo({ to: user.email, subject: asunto, html, text: texto })
  // Se reenvía como literal, no `return envio`: así el tipo de retorno queda con
  // la misma forma que el del resto de las actions y la UI puede leer `res.error`.
  if ('error' in envio) return { error: envio.error }

  // El sello va después del envío: si Resend falla, el botón debe seguir
  // ofreciendo "Enviar" y no "Reenviar".
  const sb = getSupabase()
  const ahora = new Date().toISOString()
  const { error } = await sb
    .from('portal_users')
    .update({ welcome_sent_at: ahora, updated_at: ahora })
    .eq('id', userId)
  // El correo ya salió: un fallo al sellar no es motivo para reportar un error
  // al administrador, solo se pierde el "Enviado el ..." de la pantalla.
  if (error) console.error('[portal-admin] no se pudo sellar welcome_sent_at', error)

  revalidate()
  return { success: true }
}

// ── Roles ───────────────────────────────────────────────────────

export async function createPortalRole(data: {
  portal_id: string
  key: string
  label: string
  description: string
  color: string
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_ticket: boolean
  can_approve: boolean
  can_payroll: boolean
  can_see_compensation: boolean
}) {
  await requireSuperAdmin()
  if (!data.key.match(/^[a-z0-9_-]+$/)) return { error: 'El identificador solo puede contener letras minúsculas, números, guiones y guión bajo' }
  if (!data.label.trim()) return { error: 'El nombre del rol es requerido' }
  const sb = getSupabase()
  const { error } = await sb.from('portal_roles').insert({
    ...data,
    label: data.label.trim(),
    description: data.description.trim(),
  })
  if (error) return { error: error.code === '23505' ? 'Ya existe un rol con ese identificador en este portal' : error.message }
  revalidate()
  return { success: true }
}

export async function updatePortalRole(id: string, data: Partial<{
  label: string
  description: string
  color: string
  can_create: boolean
  can_edit: boolean
  can_delete: boolean
  can_ticket: boolean
  can_approve: boolean
  can_payroll: boolean
  can_see_compensation: boolean
}>) {
  await requireSuperAdmin()
  const sb = getSupabase()
  const patch: Record<string, unknown> = { ...data, updated_at: new Date().toISOString() }
  if (data.label !== undefined) patch.label = data.label.trim()
  if (data.description !== undefined) patch.description = data.description.trim()
  const { error } = await sb.from('portal_roles').update(patch).eq('id', id)
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}

export async function deletePortalRole(id: string, portalId: string, roleKey: string) {
  await requireSuperAdmin()
  const inUse = await countUsersWithRole(portalId, roleKey)
  if (inUse > 0) return { error: `${inUse} usuario${inUse !== 1 ? 's tienen' : ' tiene'} este rol asignado. Cambia su rol antes de eliminar.` }
  const sb = getSupabase()
  const { error } = await sb.from('portal_roles').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}
