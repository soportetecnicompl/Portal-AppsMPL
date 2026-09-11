'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import { falla } from './errores'
import { aplicarAmbito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import {
  empleadoEditarSchema,
  equipoCrearSchema, equipoEditarSchema,
  licenciaCrearSchema, licenciaEditarSchema,
  idSchema, idsSchema, primerError, vincularSchema,
} from './schemas'
import { etiquetaEquipo } from './vinculos'
import type { ActivityType } from './types'

/**
 * Contrato de retorno de las Server Actions: o `error` con un mensaje en
 * español, o `success`. Se declara explícito (en vez de dejar que TypeScript
 * infiera la unión) para que los componentes puedan leer `res.error` sin
 * estrechar el tipo a mano.
 */
export type Resultado = { error?: string; success?: true }
export type ResultadoCon<T> = { error?: string; data?: T }

const PATH = '/portales/it-manager'
/**
 * Se revalidan LOS DOS portales.
 *
 * Desde el Incremento 3 los dos leen los mismos hechos: asignar un equipo o revocar una licencia
 * mueve el semáforo de un proceso de RRHH, porque esas tareas se DERIVAN del inventario. No hay
 * nada que escribirle a RRHH —por eso este cambio es tan chico— pero su pantalla tiene que
 * refrescarse o mostraría un bloqueo que ya no existe.
 */
const revalidate = async () => {
  revalidatePath(PATH, 'layout')
  revalidatePath('/portales/rrhh', 'layout')
  await notifyITManagerChange()
}

const NO_AUTORIZADO = { error: 'No tienes permiso para esta acción' }

// ─── Activity Log ───────────────────────────────────────────
/**
 * Registra un movimiento. `actor` es el correo de la sesión: sin él el
 * historial no dice quién hizo el cambio, que era el hueco más grande de la
 * auditoría 2026-08-21.
 */
async function logActivity(
  actor: string,
  type: ActivityType,
  description: string,
  ids: { employeeId?: string | null; assetId?: string | null; licenseId?: string | null } = {},
) {
  const sb = getSupabase()
  const { error } = await sb.from('activity_log').insert({
    type,
    description,
    employee_id: ids.employeeId ?? null,
    asset_id:    ids.assetId    ?? null,
    license_id:  ids.licenseId  ?? null,
    actor_email: actor,
  })
  // El log es best-effort: no debe tumbar la mutación que ya se hizo, pero
  // tampoco desaparecer en silencio.
  if (error) console.error('[it-manager] no se pudo registrar la actividad', error.message)
}

/*
  ── El alta de empleados NO vive acá ──

  `createEmployee` se eliminó en el Incremento 3. El padrón se escribe en RRHH
  (`lib/rrhh/padron-actions.ts`), que es donde está la fecha de ingreso, la empresa, el puesto y la
  jefatura — y ese era el problema de fondo: el alta la hacía el portal que no tenía el dato.

  No se dejó "por si acaso": una server action sin llamadores sigue siendo un endpoint HTTP que
  crea empleados sin fecha de ingreso ni capa organizacional, o sea la puerta que este cambio vino
  a cerrar. `updateEmployee` y `deleteEmployee` se quedan: lo que cambió es quién da de alta, no
  quién administra.

  `empleadoCrearSchema` se queda en schemas.ts con sus pruebas: el schema no es el endpoint.
*/

// ─── Empleados ──────────────────────────────────────────────
export async function updateEmployee(id: string, input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = empleadoEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  // El esquema valida que `jefe_id` sea un uuid, pero no puede saber de quién es la fila: zod
  // recibe el cuerpo, no el `id` de la ruta. Sin esta línea la fila llega al CHECK
  // `employees_jefe_no_es_si_mismo` y Supabase devuelve un 23514 que `falla()` no traduce, así
  // que al usuario le saldría un error de base de datos en crudo.
  //
  // El ciclo de dos (A jefe de B, B jefe de A) NO se corta acá: haría falta consultar la base en
  // cada guardado. Lo absorbe `lib/rrhh/alcance.ts`, que camina el organigrama con un conjunto
  // de visitados y por construcción no se cuelga con datos así.
  if (parsed.data.jefe_id === id) return { error: 'Un empleado no puede ser su propio jefe.' }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // Leído y acotado ANTES de escribir: sin este corte, un `update` acotado por ámbito que no
  // encuentra su fila devuelve `error: null` (éxito silencioso) y encima loguea "usuario
  // actualizado" para alguien que nunca se tocó. Ver lib/empresas/escritura.ts.
  const { data: antes } = await db.tabla('employees', 'first_name,last_name').eq('id', id).maybeSingle()
  if (!antes) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }

  // Sigue con `.from()` directo a propósito: `falla()` necesita el `.code` del error crudo de
  // Postgres para traducir '23505' a un mensaje propio, y `db.escribir` lo colapsa a un string.
  let qUpdate = sb.from('employees').update(parsed.data).eq('id', id)
  qUpdate = aplicarAmbito(qUpdate, ambito)
  const { error } = await qUpdate
  if (error) return falla(error, { porCodigo: { '23505': 'Ya existe un usuario con ese correo.' } })

  const nombre = `${antes.first_name} ${antes.last_name}`
  const campos = Object.keys(parsed.data).join(', ')
  await logActivity(email, 'employee_update', `Usuario actualizado: ${nombre} (${campos})`, { employeeId: id })
  await revalidate()
  return { success: true }
}

export async function deleteEmployee(id: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // Mismo corte que updateEmployee: sin él, borrar un id de otra empresa devolvía éxito sin
  // haber borrado nada, y el log decía "usuario eliminado" de alguien que sigue ahí.
  const { data: antes } = await db.tabla('employees', 'first_name,last_name,email')
    .eq('id', id)
    .maybeSingle()
  if (!antes) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }

  // Sigue con `.from()` directo a propósito: `falla()` necesita el error crudo (código incluido)
  // para su traducción por defecto, y `db.borrar` lo colapsa a un string. Ver updateEmployee.
  let qDelete = sb.from('employees').delete().eq('id', id)
  qDelete = aplicarAmbito(qDelete, ambito)
  const { error } = await qDelete
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar el usuario.' })

  // Sin employeeId: la fila ya no existe y la FK es ON DELETE SET NULL.
  const nombre = `${antes.first_name} ${antes.last_name} (${antes.email})`
  await logActivity(email, 'employee_delete', `Usuario eliminado: ${nombre}`)
  await revalidate()
  return { success: true }
}

// ─── Equipos ────────────────────────────────────────────────
export async function createAsset(input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canCreate) return NO_AUTORIZADO

  const parsed = equipoCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: asset, error } = await sb.from('assets').insert(parsed.data).select('id').single()
  if (error) return falla(error, { porDefecto: 'No se pudo crear el equipo.' })

  await logActivity(email, 'asset_create', `Equipo agregado al inventario: ${parsed.data.brand} ${parsed.data.model}`.trimEnd(), { assetId: asset.id })
  await revalidate()
  return { success: true }
}

export async function updateAsset(id: string, input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = equipoEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('assets').select('brand,model').eq('id', id).single()
  const { error } = await sb.from('assets').update(parsed.data).eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo guardar el equipo.' })

  const etiqueta = antes ? `${antes.brand} ${antes.model}`.trimEnd() : 'Equipo'
  await logActivity(email, 'asset_update', `Equipo actualizado: ${etiqueta} (${Object.keys(parsed.data).join(', ')})`, { assetId: id })
  await revalidate()
  return { success: true }
}

export async function deleteAsset(id: string): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('assets').select('brand,model,serie').eq('id', id).single()
  const { error } = await sb.from('assets').delete().eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar el equipo.' })

  const etiqueta = antes ? `${antes.brand} ${antes.model}${antes.serie ? ` · ${antes.serie}` : ''}` : id
  await logActivity(email, 'asset_delete', `Equipo eliminado: ${etiqueta}`)
  await revalidate()
  return { success: true }
}

export async function assignAsset(assetId: string, employeeId: string | null): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const assetOk = idSchema.safeParse(assetId)
  if (!assetOk.success) return { error: primerError(assetOk) }
  if (employeeId !== null) {
    const empOk = idSchema.safeParse(employeeId)
    if (!empOk.success) return { error: primerError(empOk) }
  }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // `assets` no tiene empresa_id todavía (lo migra el Incremento 2), pero `employeeId` SÍ apunta
  // a una fila de `employees` que sí lo tiene. Sin este corte, alguien podía asignar un equipo a
  // una persona de otra empresa con solo conocer su id. Se valida ANTES del update de `assets`.
  let quien: string | null = null
  if (employeeId) {
    const { data: emp } = await db.tabla('employees', 'first_name,last_name')
      .eq('id', employeeId)
      .maybeSingle()
    if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }
    quien = `${emp.first_name} ${emp.last_name}`
  }

  const { data: asset } = await sb.from('assets').select('brand,model,assigned_to_id').eq('id', assetId).single()
  if (!asset) return { error: 'El equipo indicado no existe.' }

  const update = employeeId
    ? { status: 'assigned', assigned_to_id: employeeId, assigned_date: new Date().toISOString().slice(0, 10) }
    : { status: 'available', assigned_to_id: null, assigned_date: null }

  const { error } = await sb.from('assets').update(update).eq('id', assetId)
  if (error) return falla(error, { porDefecto: 'No se pudo asignar el equipo.' })

  const label = `${asset.brand} ${asset.model}`.trimEnd()

  if (employeeId) {
    await logActivity(email, 'asset_assign', `${label} asignado a ${quien}`, { employeeId, assetId })
  } else if (asset.assigned_to_id) {
    // Esta lectura es solo informativa (a quién se le devuelve el equipo): si esa persona ya no
    // está en tu ámbito no hay nada que bloquear, así que degrada al mensaje genérico en vez de
    // cortar la liberación del equipo.
    const { data: prev } = await db.tabla('employees', 'first_name,last_name')
      .eq('id', asset.assigned_to_id)
      .maybeSingle()
    const desc = prev
      ? `${label} devuelto por ${prev.first_name} ${prev.last_name}`
      : `${label} liberado al inventario`
    await logActivity(email, 'asset_return', desc, { employeeId: asset.assigned_to_id, assetId })
  }

  await revalidate()
  return { success: true }
}

// ─── Licencias ──────────────────────────────────────────────
export async function createLicense(input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canCreate) return NO_AUTORIZADO

  const parsed = licenciaCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: lic, error } = await sb.from('licenses').insert(parsed.data).select('id').single()
  if (error) return falla(error, { porDefecto: 'No se pudo crear la licencia.' })

  await logActivity(email, 'license_create', `Licencia creada: ${parsed.data.name} (${parsed.data.total_units} unidad(es))`, { licenseId: lic.id })
  await revalidate()
  return { success: true }
}

export async function updateLicense(id: string, input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = licenciaEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('licenses').select('name').eq('id', id).single()
  const { error } = await sb.from('licenses').update(parsed.data).eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo guardar la licencia.' })

  await logActivity(email, 'license_update', `Licencia actualizada: ${antes?.name ?? id} (${Object.keys(parsed.data).join(', ')})`, { licenseId: id })
  await revalidate()
  return { success: true }
}

export async function deleteLicense(id: string): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: antes } = await sb.from('licenses').select('name').eq('id', id).single()
  const { error } = await sb.from('licenses').delete().eq('id', id)
  if (error) return falla(error, { porDefecto: 'No se pudo eliminar la licencia.' })

  await logActivity(email, 'license_delete', `Licencia eliminada: ${antes?.name ?? id}`)
  await revalidate()
  return { success: true }
}

// ─── Asignaciones de licencias ──────────────────────────────
export async function assignLicense(licenseId: string, employeeId: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const licOk = idSchema.safeParse(licenseId)
  if (!licOk.success) return { error: primerError(licOk) }
  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // `license_assignments` no tiene empresa_id todavía, pero `employeeId` sí apunta a una fila de
  // `employees` que la tiene: sin este corte, se podía asignar una licencia a alguien de otra
  // empresa con solo conocer su id. Se valida ANTES del insert.
  const { data: emp } = await db.tabla('employees', 'first_name,last_name').eq('id', employeeId).maybeSingle()
  if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }

  // El cupo lo garantiza el trigger `license_assignments_cupo`; esto es para
  // dar un mensaje mejor sin esperar el error de Postgres.
  const [{ data: lic }, { count: usados }] = await Promise.all([
    sb.from('licenses').select('name,total_units').eq('id', licenseId).single(),
    sb.from('license_assignments').select('*', { count: 'exact', head: true }).eq('license_id', licenseId),
  ])
  if (!lic) return { error: 'La licencia indicada no existe.' }
  if ((usados ?? 0) >= lic.total_units) {
    return { error: `La licencia ${lic.name} no tiene cupo disponible (${usados} de ${lic.total_units} asignadas). Aumenta las unidades o libera una.` }
  }

  const { error } = await sb.from('license_assignments').insert({
    license_id: licenseId,
    employee_id: employeeId,
    assigned_date: new Date().toISOString().slice(0, 10),
  })
  if (error) {
    return falla(error, { porCodigo: { '23505': `${lic.name} ya está asignada a esa persona.` } })
  }

  const quien = `${emp.first_name} ${emp.last_name}`
  await logActivity(email, 'license_assign', `Licencia ${lic.name} asignada a ${quien}`, { employeeId, licenseId })

  await revalidate()
  return { success: true }
}

export async function revokeLicense(licenseId: string, employeeId: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const licOk = idSchema.safeParse(licenseId)
  if (!licOk.success) return { error: primerError(licOk) }
  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // Mismo corte que assignLicense: revocar una asignación de alguien de otra empresa es una
  // mutación cruzada igual que asignarla, aunque `license_assignments` tampoco tenga empresa_id.
  const [{ data: emp }, { data: lic }] = await Promise.all([
    db.tabla('employees', 'first_name,last_name').eq('id', employeeId).maybeSingle(),
    sb.from('licenses').select('name').eq('id', licenseId).single(),
  ])
  if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }

  const { error } = await sb
    .from('license_assignments')
    .delete()
    .eq('license_id', licenseId)
    .eq('employee_id', employeeId)
  if (error) return falla(error, { porDefecto: 'No se pudo revocar la licencia.' })

  const quien = `${emp.first_name} ${emp.last_name}`
  const cual = lic?.name ?? 'desconocida'
  await logActivity(email, 'license_revoke', `Licencia ${cual} revocada de ${quien}`, { employeeId, licenseId })

  await revalidate()
  return { success: true }
}

// ─── Equipos vinculados ─────────────────────────────────────
export async function vincularEquipos(input: unknown): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const parsed = vincularSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }
  const { padre_id, hijos } = parsed.data

  if (hijos.includes(padre_id)) return { error: 'Un equipo no puede colgar de sí mismo.' }

  const sb = getSupabase()
  const { data: padre } = await sb.from('assets').select('brand,model,serie').eq('id', padre_id).single()
  if (!padre) return { error: 'El equipo principal indicado no existe.' }

  const { data: aVincular } = await sb.from('assets').select('id,brand,model,serie').in('id', hijos)

  // La regla de un solo nivel la garantiza el trigger `assets_un_solo_nivel`;
  // su mensaje ya viene en español y `falla` lo propaga tal cual.
  const { error } = await sb.from('assets').update({ parent_id: padre_id }).in('id', hijos)
  if (error) return falla(error, { porDefecto: 'No se pudieron vincular los equipos.' })

  const etiquetaPadre = etiquetaEquipo(padre)
  for (const h of aVincular ?? []) {
    await logActivity(email, 'asset_link', `${etiquetaEquipo(h)} vinculado a ${etiquetaPadre}`, { assetId: h.id })
  }

  await revalidate()
  return { success: true }
}

export async function desvincularEquipo(hijoId: string): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(hijoId)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const { data: hijo } = await sb
    .from('assets')
    .select('brand,model,serie,parent_id')
    .eq('id', hijoId)
    .single()
  if (!hijo) return { error: 'El equipo indicado no existe.' }
  if (!hijo.parent_id) return { error: 'Ese equipo no está vinculado a ninguno.' }

  const { error } = await sb.from('assets').update({ parent_id: null }).eq('id', hijoId)
  if (error) return falla(error, { porDefecto: 'No se pudo desvincular el equipo.' })

  await logActivity(email, 'asset_unlink', `${etiquetaEquipo(hijo)} desvinculado`, { assetId: hijoId })

  await revalidate()
  return { success: true }
}

/**
 * Asigna o libera un equipo Y los que cuelgan de él, en una sola escritura.
 *
 * `assignAsset` sigue existiendo y moviendo un solo equipo: la cascada es una
 * action aparte a propósito, para que no se dispare sin querer y para que se
 * pueda mover un hijo solo sin desvincularlo.
 *
 * La confirmación la pide la vista ANTES de llamar acá, con las frases de
 * `consecuenciasAlAsignar` / `consecuenciasAlLiberar`.
 */
export async function asignarConVinculados(
  assetId: string,
  employeeId: string | null,
): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const assetOk = idSchema.safeParse(assetId)
  if (!assetOk.success) return { error: primerError(assetOk) }
  if (employeeId !== null) {
    const empOk = idSchema.safeParse(employeeId)
    if (!empOk.success) return { error: primerError(empOk) }
  }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // Mismo corte que assignAsset: valida ANTES de tocar `assets` que el destino esté en tu ámbito.
  let quien = 'un usuario'
  if (employeeId) {
    const { data: emp } = await db.tabla('employees', 'first_name,last_name')
      .eq('id', employeeId)
      .maybeSingle()
    if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }
    quien = `${emp.first_name} ${emp.last_name}`
  }

  const { data: padre } = await sb
    .from('assets')
    .select('id,brand,model,serie,parent_id,assigned_to_id')
    .eq('id', assetId)
    .single()
  if (!padre) return { error: 'El equipo indicado no existe.' }

  const { data: hijos } = await sb
    .from('assets')
    .select('id,brand,model,serie,parent_id,assigned_to_id')
    .eq('parent_id', assetId)

  const conjunto = [padre, ...(hijos ?? [])]

  const update = employeeId
    ? { status: 'assigned', assigned_to_id: employeeId, assigned_date: new Date().toISOString().slice(0, 10) }
    : { status: 'available', assigned_to_id: null, assigned_date: null }

  // Un solo UPDATE con `in`: es atómico, así que el conjunto nunca queda a medias.
  const { error } = await sb.from('assets').update(update).in('id', conjunto.map(a => a.id))
  if (error) return falla(error, { porDefecto: 'No se pudo asignar el conjunto de equipos.' })

  for (const a of conjunto) {
    const etiqueta = etiquetaEquipo(a)
    if (employeeId) {
      await logActivity(email, 'asset_assign', `${etiqueta} asignado a ${quien}`, { employeeId, assetId: a.id })
    } else {
      await logActivity(email, 'asset_return', `${etiqueta} liberado al inventario`, {
        employeeId: a.assigned_to_id, assetId: a.id,
      })
    }
  }

  await revalidate()
  return { success: true }
}

// ─── Onboarding / Offboarding ───────────────────────────────
// Las dos operaciones son atómicas en Postgres (`it_onboarding_confirmar` /
// `it_offboarding_confirmar`). Antes eran 3-4 escrituras sueltas más un SELECT
// por equipo y por licencia dentro de un bucle, y el offboarding ni siquiera
// revisaba el error de dos de esas escrituras: un fallo a mitad dejaba equipos
// asignados a alguien que ya salió, con `success: true` de vuelta.
export async function confirmOnboarding(employeeId: string, assetIds: string[], licenseIds: string[]): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }
  const assetsOk = idsSchema.safeParse(assetIds)
  if (!assetsOk.success) return { error: primerError(assetsOk) }
  const licsOk = idsSchema.safeParse(licenseIds)
  if (!licsOk.success) return { error: primerError(licsOk) }

  const { error } = await getSupabase().rpc('it_onboarding_confirmar', {
    p_employee_id: employeeId,
    p_asset_ids:   assetsOk.data,
    p_license_ids: licsOk.data,
    p_actor:       email,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo completar el onboarding.' })

  await revalidate()
  return { success: true }
}

export async function confirmOffboarding(employeeId: string, assetIds: string[], licenseIds: string[]): Promise<Resultado> {
  const { perms, email } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }
  const assetsOk = idsSchema.safeParse(assetIds)
  if (!assetsOk.success) return { error: primerError(assetsOk) }
  const licsOk = idsSchema.safeParse(licenseIds)
  if (!licsOk.success) return { error: primerError(licsOk) }

  const { error } = await getSupabase().rpc('it_offboarding_confirmar', {
    p_employee_id: employeeId,
    p_asset_ids:   assetsOk.data,
    p_license_ids: licsOk.data,
    p_actor:       email,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo completar el offboarding.' })

  await revalidate()
  return { success: true }
}
