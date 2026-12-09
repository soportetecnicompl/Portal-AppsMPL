'use server'
import { revalidatePath } from 'next/cache'
import { empresaParaEscribir, motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getPortalUserByEmail } from '@/lib/portal-admin/queries'
import { normalizarEmail } from '@/lib/rrhh/alcance'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import type { Resultado } from '@/lib/firma/emision'
import { ROLES_GESTORES_POSIBLES, SOLO_ANALISTAS_Y_JEFATURAS } from './permiso'
import { TABLA_GESTORES } from './gestores-server'

/**
 * Habilita o deshabilita a un gestor de plantillas de la empresa activa. Solo `admin_rrhh`.
 *
 * La empresa sale del ámbito del guard, nunca de un parámetro. No hay trigger de `updated_at`: cada
 * escritura lo pone acá. El correo se busca en minúsculas contra el índice único
 * `(empresa_id, lower(email))`: se lee y se actualiza o se inserta; si otra petición se adelanta, el
 * insert devuelve 23505 y se traduce a un mensaje amable.
 */
export async function habilitarGestor(email: string, habilitado: boolean): Promise<Resultado> {
  const ctx = await requireRrhhPerms()
  if (ctx.perms.role !== 'admin_rrhh') {
    return { ok: false, error: 'Solo el administrador de RRHH puede habilitar gestores de plantillas' }
  }
  const motivo = motivoSinEmpresaActiva(ctx.ambito)
  if (motivo) return { ok: false, error: motivo }
  const empresaId = empresaParaEscribir(ctx.ambito)

  const correo = normalizarEmail(String(email ?? ''))
  if (!correo) return { ok: false, error: 'Falta el correo del gestor' }

  let usuario: Awaited<ReturnType<typeof getPortalUserByEmail>>
  try {
    usuario = await getPortalUserByEmail(correo)
  } catch (e) {
    return { ok: false, error: `No se pudo comprobar al usuario: ${e instanceof Error ? e.message : 'error desconocido'}` }
  }
  if (!usuario || !usuario.access.some(a => a.portal_id === 'rrhh')) {
    return { ok: false, error: 'Ese correo no pertenece a un usuario con acceso al portal de RRHH' }
  }

  // Habilitar solo a analistas y jefaturas. Deshabilitar sí se permite a cualquiera con fila vieja.
  if (habilitado && !usuario.access.some(a => a.portal_id === 'rrhh' && (ROLES_GESTORES_POSIBLES as readonly string[]).includes(a.role))) {
    return { ok: false, error: SOLO_ANALISTAS_Y_JEFATURAS }
  }

  const db = clienteConAmbito(ctx.ambito)
  const { data, error } = await db.tabla(TABLA_GESTORES, 'id,email')
  if (error) return { ok: false, error: `No se pudo leer los gestores de plantillas: ${error.message}` }
  const existente = ((data ?? []) as { id: string; email: string }[]).find(f => normalizarEmail(f.email) === correo)
  const ahora = new Date().toISOString()

  if (existente) {
    const falla = await db.escribir(TABLA_GESTORES, existente.id, { habilitado, updated_at: ahora }, 'el gestor')
    if (falla) return { ok: false, error: `No se pudo guardar el gestor: ${falla}` }
  } else if (habilitado) {
    const r = await db.insertarEnEmpresa(TABLA_GESTORES, empresaId, {
      email: correo, habilitado: true, creado_por: ctx.email, updated_at: ahora,
    })
    if (r.codigo === '23505') {
      return { ok: false, error: 'Otra persona acaba de cambiar a este gestor; inténtalo de nuevo' }
    }
    if (r.error) return { ok: false, error: `No se pudo guardar el gestor: ${r.error}` }
  }
  // Deshabilitar a quien nunca tuvo fila no cambia nada: ya no puede.

  revalidatePath('/portales/rrhh', 'layout')
  return { ok: true }
}
