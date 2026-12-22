'use server'
import { fechaEnHonduras } from '@/lib/fechas'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireITManagerPerms } from './guard'
import { notifyITManagerChange } from './realtime'
import { falla } from './errores'
import { aplicarAmbito } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { errorDeEscrituraAcotada } from '@/lib/empresas/escritura'
import {
  empleadoEditarSchema,
  equipoCrearSchema, equipoEditarSchema,
  licenciaCrearSchema, licenciaEditarSchema,
  idSchema, idsSchema, primerError, vincularSchema,
} from './schemas'
import { etiquetaEquipo } from './vinculos'
import { logActivity } from './activity'
import {
  solicitarHojaEquipos, anularHojasPendientesDeEquipos, solicitarConstanciaDevolucion,
  type RespuestaHoja, type EquipoDevuelto,
} from '@/lib/firma/hoja-equipos-server'
import type { Ambito } from '@/lib/empresas/ambito'

/**
 * Contrato de retorno de las Server Actions: o `error` con un mensaje en
 * español, o `success`. Se declara explícito (en vez de dejar que TypeScript
 * infiera la unión) para que los componentes puedan leer `res.error` sin
 * estrechar el tipo a mano.
 */
export type Resultado = {
  error?: string
  success?: true
  /** Qué pasó con la hoja de responsabilidad que pidió una asignación. Nunca cambia `success`. */
  descargo?: RespuestaHoja
  /** Qué pasó con la constancia de devolución que pidió una liberación. Campo propio; nunca cambia `success`. */
  devolucion?: RespuestaHoja
}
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

/**
 * Hoja de responsabilidad de equipos (spec 2026-12-04-descargos-equipo §5.7). Se pide DESPUÉS de que
 * la asignación quedó escrita y revalidada: es «mejor esfuerzo» y jamás bloquea ni revierte nada.
 * Los dos módulos de abajo ya no lanzan, pero el try/catch es el cinturón: lo que salga mal aquí
 * se registra y la acción sigue en `success: true`. Son funciones internas, no exports: este
 * archivo es 'use server' y todo export sería un endpoint público.
 */
async function pedirHoja(
  ctx: { email: string; ambito: Ambito }, employeeId: string, assetIds: string[],
): Promise<RespuestaHoja | undefined> {
  try {
    return await solicitarHojaEquipos(ctx, employeeId, assetIds)
  } catch (e) {
    console.error('[it-manager] no se pudo pedir la hoja de responsabilidad:', e instanceof Error ? e.message : e)
    return undefined
  }
}

async function anularHoja(ctx: { email: string; ambito: Ambito }, assetIds: string[]): Promise<void> {
  try {
    await anularHojasPendientesDeEquipos(ctx, assetIds)
  } catch (e) {
    console.error('[it-manager] no se pudieron anular las hojas pendientes:', e instanceof Error ? e.message : e)
  }
}

/**
 * Constancia de devolución de equipos (spec 2026-12-10-devolucion-equipos). Misma política que
 * `pedirHoja`: se pide DESPUÉS de que la liberación quedó escrita y revalidada, es «mejor esfuerzo»
 * y jamás bloquea ni revierte nada. Interna, no export: el archivo es 'use server'.
 */
async function pedirDevolucion(
  ctx: { email: string; ambito: Ambito }, employeeId: string, equipos: EquipoDevuelto[],
): Promise<RespuestaHoja | undefined> {
  try {
    return await solicitarConstanciaDevolucion(ctx, employeeId, equipos)
  } catch (e) {
    console.error('[it-manager] no se pudo pedir la constancia de devolución:', e instanceof Error ? e.message : e)
    return undefined
  }
}

const conDescargo = (descargo: RespuestaHoja | undefined, devolucion?: RespuestaHoja): Resultado => ({
  success: true,
  ...(descargo ? { descargo } : {}),
  ...(devolucion ? { devolucion } : {}),
})

const NO_AUTORIZADO = { error: 'No tienes permiso para esta acción' }

/**
 * El §2 del diseño: NO HAY CRUCES entre empresas, sin excepción por modo de vista.
 *
 * Las validaciones de ámbito no alcanzan para esto. En el consolidado las dos lecturas se filtran
 * con `in(empresa_id, [A,B])`, así que un empleado de A y un equipo de B pasan las DOS y la
 * escritura procede. Lo que hace falta no es "cada uno está en mi ámbito" sino que las dos empresas
 * COINCIDAN, y por eso cada acción con dos lados compara los `empresa_id` que ya leyó.
 *
 * Y es alcanzable con la interfaz normal: el §7 solo prohíbe CREAR en consolidado, no editar, y en
 * "Todas las empresas" el selector lista personas y equipos de todas.
 */
const CRUCE_EQUIPO =
  'El equipo y la persona son de empresas distintas: no se puede asignar entre empresas.'
const CRUCE_LICENCIA =
  'La licencia y la persona son de empresas distintas: no se puede asignar entre empresas.'

// ─── Activity Log ───────────────────────────────────────────
// `logActivity` vive en `./activity` (con `import 'server-only'`), NO acá:
// todo export de un módulo `'use server'` es una Server Action pública, y el
// escritor del log no valida nada. Ver el comentario de `activity.ts`.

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
  // `empresa_id` viene en el MISMO select: es la empresa del renglón de bitácora de más abajo, y
  // traerla acá no cuesta una consulta más. Ver el docstring de `logActivity`.
  const { data: antes } = await db.tabla('employees', 'empresa_id,first_name,last_name').eq('id', id).maybeSingle()
  if (!antes) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }

  // Sigue con `.from()` directo a propósito: `falla()` necesita el `.code` del error crudo de
  // Postgres para traducir '23505' a un mensaje propio, y `db.escribir` lo colapsa a un string.
  let qUpdate = sb.from('employees').update(parsed.data).eq('id', id)
  qUpdate = aplicarAmbito(qUpdate, ambito)
  const { error } = await qUpdate
  if (error) return falla(error, { porCodigo: { '23505': 'Ya existe un usuario con ese correo.' } })

  const nombre = `${antes.first_name} ${antes.last_name}`
  const campos = Object.keys(parsed.data).join(', ')
  await logActivity(db, antes.empresa_id, email, 'employee_update', `Usuario actualizado: ${nombre} (${campos})`, { employeeId: id })
  await revalidate()
  return { success: true }
}

const MENSAJE_CON_FIRMAS =
  'Este usuario tiene solicitudes o registros de firma de documentos y no se puede eliminar: ' +
  'son evidencia y no se borran. Desactívalo en lugar de eliminarlo.'

export async function deleteEmployee(id: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  // Mismo corte que updateEmployee: sin él, borrar un id de otra empresa devolvía éxito sin
  // haber borrado nada, y el log decía "usuario eliminado" de alguien que sigue ahí.
  const { data: antes } = await db.tabla('employees', 'empresa_id,first_name,last_name,email')
    .eq('id', id)
    .maybeSingle()
  if (!antes) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }

  // Sigue con `.from()` directo a propósito: `falla()` necesita el error crudo (código incluido)
  // para su traducción por defecto, y `db.borrar` lo colapsa a un string. Ver updateEmployee.
  let qDelete = sb.from('employees').delete().eq('id', id)
  qDelete = aplicarAmbito(qDelete, ambito)
  const { error } = await qDelete
  if (error) {
    // Una persona con solicitudes o firmas electrónicas no se borra: `rrhh_solicitudes_firma` y
    // `rrhh_firmas` la referencian con `on delete restrict` para no arrastrar la evidencia. El
    // 23503 se distingue por el nombre de la tabla en el mensaje, porque `porCodigo` solo conoce
    // el código y otras claves foráneas también lo devuelven.
    if (error.code === '23503' && /rrhh_(solicitudes_firma|firmas)/.test(error.message ?? '')) {
      return falla(error, { porCodigo: { '23503': MENSAJE_CON_FIRMAS } })
    }
    return falla(error, { porDefecto: 'No se pudo eliminar el usuario.' })
  }

  // Sin employeeId: la fila ya no existe y la FK es ON DELETE SET NULL. La EMPRESA sí se conserva
  // —se leyó antes de borrar—: el renglón de bitácora es de la empresa de quien se dio de baja.
  const nombre = `${antes.first_name} ${antes.last_name} (${antes.email})`
  await logActivity(db, antes.empresa_id, email, 'employee_delete', `Usuario eliminado: ${nombre}`)
  await revalidate()
  return { success: true }
}

// ─── Equipos ────────────────────────────────────────────────
export async function createAsset(input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canCreate) return NO_AUTORIZADO

  const parsed = equipoCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const db = clienteConAmbito(ambito)
  // `empresa` es la empresa en la que `insertar` escribió: la del equipo recién creado, que es la
  // que va al renglón de bitácora. Acá no puede ser el consolidado —`insertar` lanza antes—, pero
  // se toma del resultado y no de `empresaParaEscribir` para no resolver la empresa dos veces.
  const { data, error, empresa } = await db.insertar('assets', parsed.data)
  if (error) return falla({ message: error }, { porDefecto: 'No se pudo crear el equipo.' })
  const asset = data[0] as { id: string }

  await logActivity(db, empresa, email, 'asset_create', `Equipo agregado al inventario: ${parsed.data.brand} ${parsed.data.model}`.trimEnd(), { assetId: asset.id })
  await revalidate()
  return { success: true }
}

export async function updateAsset(id: string, input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = equipoEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const db = clienteConAmbito(ambito)

  // Leído y acotado ANTES de escribir, mismo motivo que updateEmployee: sin este corte el
  // `update` de abajo tocaba cero filas para un id de otra empresa (o inexistente) y `error`
  // salía `null` igual — éxito silencioso con la etiqueta "Equipo" en el log.
  const { data: antes } = await db.tabla('assets', 'empresa_id,brand,model,status,assigned_to_id').eq('id', id).maybeSingle()
  if (!antes) return { error: 'Ese equipo no existe o está fuera de tu ámbito' }

  const error = await db.escribir('assets', id, parsed.data, 'Ese equipo')
  if (error) return { error }

  // Cierre de ciclo: dar de baja el equipo o cambiarle de titular deja sin objeto las hojas
  // pendientes del titular anterior. Con la edición ya escrita; `anularHoja` nunca lanza.
  const datos = parsed.data as { status?: string; assigned_to_id?: string | null }
  const deBaja = datos.status === 'retired'
  const cambioTitular = 'assigned_to_id' in datos && datos.assigned_to_id !== antes.assigned_to_id
  if (deBaja || cambioTitular) await anularHoja({ email, ambito }, [id])

  const etiqueta = `${antes.brand} ${antes.model}`.trimEnd()
  await logActivity(db, antes.empresa_id, email, 'asset_update', `Equipo actualizado: ${etiqueta} (${Object.keys(parsed.data).join(', ')})`, { assetId: id })
  await revalidate()
  return { success: true }
}

const MENSAJE_EQUIPO_CON_HOJAS =
  'Este equipo tiene hojas de responsabilidad o constancias de devolución emitidas o firmadas y no se puede eliminar; dalo de baja en su lugar.'

export async function deleteAsset(id: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const db = clienteConAmbito(ambito)
  const { data: antes } = await db.tabla('assets', 'empresa_id,brand,model,serie').eq('id', id).maybeSingle()
  if (!antes) return { error: 'Ese equipo no existe o está fuera de tu ámbito' }

  // `rrhh_solicitud_equipos.asset_id` es `on delete restrict`: un equipo con hojas emitidas o firmadas
  // no se borra. El 23503 se traduce a una frase en vez de dejar pasar el mensaje crudo de Postgres.
  const { error, codigo } = await db.borrarConCodigo('assets', id, 'Ese equipo')
  if (error) {
    if (codigo === '23503') return { error: MENSAJE_EQUIPO_CON_HOJAS }
    return { error }
  }

  const etiqueta = `${antes.brand} ${antes.model}${antes.serie ? ` · ${antes.serie}` : ''}`
  await logActivity(db, antes.empresa_id, email, 'asset_delete', `Equipo eliminado: ${etiqueta}`)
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

  const db = clienteConAmbito(ambito)

  // `employeeId` SÍ apunta a una fila de `employees` que lleva ámbito desde el Incremento 1. Sin
  // este corte, alguien podía asignar un equipo a una persona de otra empresa con solo conocer su
  // id. Se valida ANTES del update de `assets`.
  let quien: string | null = null
  let empresaEmpleado: string | null = null
  if (employeeId) {
    const { data: emp } = await db.tabla('employees', 'empresa_id,first_name,last_name')
      .eq('id', employeeId)
      .maybeSingle()
    if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }
    quien = `${emp.first_name} ${emp.last_name}`
    empresaEmpleado = emp.empresa_id
  }

  // El mismo cruce mirado del otro lado: `assets` ya lleva `empresa_id` (Task 3), así que un
  // equipo de otra empresa se corta acá aunque el `employeeId` sí estuviera en ámbito.
  const { data: asset } = await db.tabla('assets', 'empresa_id,brand,model,assigned_to_id,assigned_date').eq('id', assetId).maybeSingle()
  if (!asset) return { error: 'El equipo indicado no existe o está fuera de tu ámbito.' }

  // Y la comparación, que es lo único que cierra el cruce EN CONSOLIDADO: con `tipo: 'varias'` los
  // dos cortes de arriba pasan (las dos filas están en el ámbito) y el cruce es real igual. Ver
  // CRUCE_EQUIPO arriba.
  if (empresaEmpleado && empresaEmpleado !== asset.empresa_id) return { error: CRUCE_EQUIPO }

  const update = employeeId
    ? { status: 'assigned', assigned_to_id: employeeId, assigned_date: fechaEnHonduras() }
    : { status: 'available', assigned_to_id: null, assigned_date: null }

  const error = await db.escribir('assets', assetId, update, 'Ese equipo')
  if (error) return { error }

  const label = `${asset.brand} ${asset.model}`.trimEnd()

  if (employeeId) {
    await logActivity(db, asset.empresa_id, email, 'asset_assign', `${label} asignado a ${quien}`, { employeeId, assetId })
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
    await logActivity(db, asset.empresa_id, email, 'asset_return', desc, { employeeId: asset.assigned_to_id, assetId })
  }

  await revalidate()

  const ctx = { email, ambito }
  // Cierre de ciclo: el equipo se libera o cambia de persona, y la hoja pendiente de la anterior
  // ya no describe a quien lo tiene. Las firmadas no se tocan.
  if (!employeeId || (asset.assigned_to_id && asset.assigned_to_id !== employeeId)) {
    await anularHoja(ctx, [assetId])
  }
  if (employeeId) return conDescargo(await pedirHoja(ctx, employeeId, [assetId]))
  // Liberación: `asset` se leyó ANTES del update, así que el titular y la fecha siguen a mano.
  return conDescargo(undefined, asset.assigned_to_id
    ? await pedirDevolucion(ctx, asset.assigned_to_id, [{ id: assetId, asignadoEl: asset.assigned_date ?? null }])
    : undefined)
}

// ─── Licencias ──────────────────────────────────────────────
export async function createLicense(input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canCreate) return NO_AUTORIZADO

  const parsed = licenciaCrearSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const db = clienteConAmbito(ambito)
  // `empresa`, igual que en `createAsset`: la empresa de la licencia recién creada.
  const { data, error, empresa } = await db.insertar('licenses', parsed.data)
  if (error) return falla({ message: error }, { porDefecto: 'No se pudo crear la licencia.' })
  const lic = data[0] as { id: string }

  await logActivity(db, empresa, email, 'license_create', `Licencia creada: ${parsed.data.name} (${parsed.data.total_units} unidad(es))`, { licenseId: lic.id })
  await revalidate()
  return { success: true }
}

export async function updateLicense(id: string, input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }
  const parsed = licenciaEditarSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }

  const db = clienteConAmbito(ambito)
  const { data: antes } = await db.tabla('licenses', 'empresa_id,name').eq('id', id).maybeSingle()
  if (!antes) return { error: 'Esa licencia no existe o está fuera de tu ámbito' }

  const error = await db.escribir('licenses', id, parsed.data, 'Esa licencia')
  if (error) return { error }

  await logActivity(db, antes.empresa_id, email, 'license_update', `Licencia actualizada: ${antes.name} (${Object.keys(parsed.data).join(', ')})`, { licenseId: id })
  await revalidate()
  return { success: true }
}

export async function deleteLicense(id: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canDelete) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(id)
  if (!idOk.success) return { error: primerError(idOk) }

  const db = clienteConAmbito(ambito)
  const { data: antes } = await db.tabla('licenses', 'empresa_id,name').eq('id', id).maybeSingle()
  if (!antes) return { error: 'Esa licencia no existe o está fuera de tu ámbito' }

  const error = await db.borrar('licenses', id, 'Esa licencia')
  if (error) return { error }

  await logActivity(db, antes.empresa_id, email, 'license_delete', `Licencia eliminada: ${antes.name}`)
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

  // `employeeId` apunta a una fila de `employees` con ámbito desde el Incremento 1: sin este
  // corte, se podía asignar una licencia a alguien de otra empresa con solo conocer su id.
  // Se valida ANTES del insert.
  const { data: emp } = await db.tabla('employees', 'empresa_id,first_name,last_name').eq('id', employeeId).maybeSingle()
  if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }

  // El cupo lo garantiza el trigger `license_assignments_cupo`; esto es para dar un mensaje mejor
  // sin esperar el error de Postgres. Y con `licenses` migrada (Task 3), esta MISMA lectura cierra
  // el cruce del otro lado: una licencia de otra empresa no aparece acá.
  const [{ data: lic }, { count: usados }] = await Promise.all([
    db.tabla('licenses', 'empresa_id,name,total_units').eq('id', licenseId).maybeSingle(),
    db.tabla('license_assignments', '*', { count: 'exact', head: true }).eq('license_id', licenseId),
  ])
  if (!lic) return { error: 'La licencia indicada no existe o está fuera de tu ámbito.' }
  // En consolidado los dos cortes anteriores pasan y el cruce es real igual: la igualdad es lo
  // único que lo cierra. Ver CRUCE_LICENCIA arriba.
  if (lic.empresa_id !== emp.empresa_id) return { error: CRUCE_LICENCIA }
  if ((usados ?? 0) >= lic.total_units) {
    return { error: `La licencia ${lic.name} no tiene cupo disponible (${usados} de ${lic.total_units} asignadas). Aumenta las unidades o libera una.` }
  }

  // Sigue con `.from()` directo a propósito: `falla()` necesita el `.code` crudo ('23505', la
  // pareja license_id+employee_id repetida) para su mensaje propio, y `db.insertar` lo colapsa a
  // un string.
  //
  // El `empresa_id` sale de la LICENCIA (que acá es también la del empleado, por la igualdad de
  // arriba) y no de `empresaParaEscribir(ambito)`: esa función LANZA en consolidado, así que
  // asignar una licencia desde "Todas las empresas" reventaba con una excepción cruda antes de
  // insertar nada. La asignación pertenece a la empresa de la licencia, no a la vista activa.
  const { error } = await sb.from('license_assignments').insert({
    license_id: licenseId,
    employee_id: employeeId,
    assigned_date: fechaEnHonduras(),
    empresa_id: lic.empresa_id,
  })
  if (error) {
    return falla(error, { porCodigo: { '23505': `${lic.name} ya está asignada a esa persona.` } })
  }

  const quien = `${emp.first_name} ${emp.last_name}`
  await logActivity(db, lic.empresa_id, email, 'license_assign', `Licencia ${lic.name} asignada a ${quien}`, { employeeId, licenseId })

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

  // Mismo corte que assignLicense, ahora también sobre la licencia: revocar una asignación de
  // alguien de otra empresa, o de una licencia de otra empresa, es la misma mutación cruzada
  // mirada de los dos lados.
  const [{ data: emp }, { data: lic }] = await Promise.all([
    db.tabla('employees', 'empresa_id,first_name,last_name').eq('id', employeeId).maybeSingle(),
    db.tabla('licenses', 'empresa_id,name').eq('id', licenseId).maybeSingle(),
  ])
  if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }
  if (!lic) return { error: 'La licencia indicada no existe o está fuera de tu ámbito.' }
  // Y la igualdad, que es el único corte que vale en consolidado. Ver CRUCE_LICENCIA arriba.
  if (lic.empresa_id !== emp.empresa_id) return { error: CRUCE_LICENCIA }

  // El delete es por la pareja (license_id, employee_id), no por un `id` único: `db.borrar` solo
  // acota por UN id, así que esto sigue con `.from()` + `aplicarAmbito` directo.
  let qDelete = sb
    .from('license_assignments')
    .delete()
    .eq('license_id', licenseId)
    .eq('employee_id', employeeId)
  qDelete = aplicarAmbito(qDelete, ambito)

  // El `.select('id')` es lo único que distingue "revoqué la asignación" de "la pareja no existía":
  // sin él PostgREST devuelve `error: null` en los dos casos, la acción contestaba éxito y la
  // bitácora quedaba con un "Licencia X revocada de Y" sobre algo que nunca pasó. El conteo es el
  // mismo de `db.escribir`/`db.borrar`, prestado desde lib/empresas/escritura.ts porque esta
  // consulta no puede pasar por el cliente (la clave es compuesta).
  const revocadas = await qDelete.select('id')
  if (revocadas.error) return falla(revocadas.error, { porDefecto: 'No se pudo revocar la licencia.' })
  const sinRevocar = errorDeEscrituraAcotada(revocadas, 'Esa asignación de licencia')
  if (sinRevocar) return { error: sinRevocar }

  const quien = `${emp.first_name} ${emp.last_name}`
  await logActivity(db, lic.empresa_id, email, 'license_revoke', `Licencia ${lic.name} revocada de ${quien}`, { employeeId, licenseId })

  await revalidate()
  return { success: true }
}

// ─── Equipos vinculados ─────────────────────────────────────
export async function vincularEquipos(input: unknown): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const parsed = vincularSchema.safeParse(input)
  if (!parsed.success) return { error: primerError(parsed) }
  const { padre_id, hijos } = parsed.data

  if (hijos.includes(padre_id)) return { error: 'Un equipo no puede colgar de sí mismo.' }

  const sb = getSupabase()
  const db = clienteConAmbito(ambito)

  const { data: padre } = await db.tabla('assets', 'empresa_id,brand,model,serie').eq('id', padre_id).maybeSingle()
  if (!padre) return { error: 'El equipo principal indicado no existe o está fuera de tu ámbito.' }

  const { data: aVincular } = await db.tabla('assets', 'id,empresa_id,brand,model,serie').in('id', hijos)
  // Ninguno de los hijos puede quedar fuera de la lectura acotada: si faltara alguno, es que no
  // existe o es de otra empresa, y vincularlo igual sería el mismo cruce que assignAsset cierra
  // del otro lado.
  if ((aVincular?.length ?? 0) !== hijos.length) {
    return { error: 'Alguno de los equipos a vincular no existe o está fuera de tu ámbito.' }
  }
  // En consolidado la lectura de arriba trae los equipos de TODAS tus empresas, así que un hijo de
  // otra empresa pasa el conteo. Un conjunto vinculado se asigna y se libera junto: no puede quedar
  // repartido entre dos empresas.
  if ((aVincular ?? []).some(h => h.empresa_id !== padre.empresa_id)) {
    return { error: 'Los equipos a vincular tienen que ser de la misma empresa que el equipo principal.' }
  }

  // La regla de un solo nivel la garantiza el trigger `assets_un_solo_nivel`; su mensaje ya viene
  // en español y `falla` lo propaga tal cual. Sigue con `.from()` + `aplicarAmbito` directo: el
  // update es en bloque sobre varios equipos (`in`), y `db.escribir` solo acota por UN id.
  let qUpdate = sb.from('assets').update({ parent_id: padre_id }).in('id', hijos)
  qUpdate = aplicarAmbito(qUpdate, ambito)
  const { error } = await qUpdate
  if (error) return falla(error, { porDefecto: 'No se pudieron vincular los equipos.' })

  const etiquetaPadre = etiquetaEquipo(padre)
  for (const h of aVincular ?? []) {
    await logActivity(db, h.empresa_id, email, 'asset_link', `${etiquetaEquipo(h)} vinculado a ${etiquetaPadre}`, { assetId: h.id })
  }

  await revalidate()
  return { success: true }
}

export async function desvincularEquipo(hijoId: string): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const idOk = idSchema.safeParse(hijoId)
  if (!idOk.success) return { error: primerError(idOk) }

  const db = clienteConAmbito(ambito)
  const { data: hijo } = await db
    .tabla('assets', 'empresa_id,brand,model,serie,parent_id')
    .eq('id', hijoId)
    .maybeSingle()
  if (!hijo) return { error: 'El equipo indicado no existe o está fuera de tu ámbito.' }
  if (!hijo.parent_id) return { error: 'Ese equipo no está vinculado a ninguno.' }

  const error = await db.escribir('assets', hijoId, { parent_id: null }, 'Ese equipo')
  if (error) return { error }

  await logActivity(db, hijo.empresa_id, email, 'asset_unlink', `${etiquetaEquipo(hijo)} desvinculado`, { assetId: hijoId })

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
  let empresaEmpleado: string | null = null
  if (employeeId) {
    const { data: emp } = await db.tabla('employees', 'empresa_id,first_name,last_name')
      .eq('id', employeeId)
      .maybeSingle()
    if (!emp) return { error: 'Ese usuario no existe o está fuera de tu ámbito' }
    quien = `${emp.first_name} ${emp.last_name}`
    empresaEmpleado = emp.empresa_id
  }

  // Mismo cruce que assignAsset del otro lado: `assets` ya lleva `empresa_id` (Task 3), así que
  // padre e hijos se leen acotados y un equipo de otra empresa nunca llega al `conjunto`.
  const { data: padre } = await db
    .tabla('assets', 'id,empresa_id,brand,model,serie,parent_id,assigned_to_id,assigned_date')
    .eq('id', assetId)
    .maybeSingle()
  if (!padre) return { error: 'El equipo indicado no existe o está fuera de tu ámbito.' }
  // Y la igualdad, que es el único corte que vale en consolidado. Ver CRUCE_EQUIPO arriba.
  if (empresaEmpleado && empresaEmpleado !== padre.empresa_id) return { error: CRUCE_EQUIPO }

  const { data: hijos } = await db
    .tabla('assets', 'id,empresa_id,brand,model,serie,parent_id,assigned_to_id,assigned_date')
    .eq('parent_id', assetId)

  const conjunto = [padre, ...(hijos ?? [])]

  // Un vínculo cruzado entre empresas solo puede venir de datos viejos —`vincularEquipos` ya no lo
  // permite—, y el UPDATE de abajo es en bloque: asignaría el equipo de otra empresa junto con el
  // resto. Se corta en vez de descartarlo en silencio, que dejaría un conjunto asignado a medias.
  if (conjunto.some(a => a.empresa_id !== padre.empresa_id)) {
    return {
      error: 'Alguno de los equipos vinculados es de otra empresa: desvinculalo antes de mover el conjunto.',
    }
  }

  const update = employeeId
    ? { status: 'assigned', assigned_to_id: employeeId, assigned_date: fechaEnHonduras() }
    : { status: 'available', assigned_to_id: null, assigned_date: null }

  // Un solo UPDATE con `in`, acotado por ámbito: es atómico, así que el conjunto nunca queda a
  // medias. Sigue con `.from()` + `aplicarAmbito` directo, como vincularEquipos: el update en
  // bloque no pasa por `db.escribir` (solo acota por UN id).
  let qUpdate = sb.from('assets').update(update).in('id', conjunto.map(a => a.id))
  qUpdate = aplicarAmbito(qUpdate, ambito)
  const { error } = await qUpdate
  if (error) return falla(error, { porDefecto: 'No se pudo asignar el conjunto de equipos.' })

  for (const a of conjunto) {
    const etiqueta = etiquetaEquipo(a)
    if (employeeId) {
      await logActivity(db, a.empresa_id, email, 'asset_assign', `${etiqueta} asignado a ${quien}`, { employeeId, assetId: a.id })
    } else {
      await logActivity(db, a.empresa_id, email, 'asset_return', `${etiqueta} liberado al inventario`, {
        employeeId: a.assigned_to_id, assetId: a.id,
      })
    }
  }

  await revalidate()

  const ctx = { email, ambito }
  const ids = conjunto.map(x => x.id)
  if (!employeeId || conjunto.some(x => x.assigned_to_id && x.assigned_to_id !== employeeId)) {
    await anularHoja(ctx, ids)
  }
  if (employeeId) return conDescargo(await pedirHoja(ctx, employeeId, ids))

  // Liberación del conjunto: una constancia POR titular previo, con los equipos que tenía él (los
  // hijos que eran de otra persona van en la suya). Todo sale de `conjunto`, leído antes del UPDATE.
  const porTitular = new Map<string, EquipoDevuelto[]>()
  for (const a of conjunto) {
    if (!a.assigned_to_id) continue
    const lista = porTitular.get(a.assigned_to_id) ?? []
    lista.push({ id: a.id, asignadoEl: a.assigned_date ?? null })
    porTitular.set(a.assigned_to_id, lista)
  }
  let devolucion: RespuestaHoja | undefined
  for (const [titular, equipos] of porTitular) {
    const r = await pedirDevolucion(ctx, titular, equipos)
    // `devolucion` es un solo campo: si alguna constancia falla, esa es la que se muestra.
    if (r && (!devolucion || r.estado === 'error')) devolucion = r
  }
  return conDescargo(undefined, devolucion)
}

// ─── Onboarding / Offboarding ───────────────────────────────
// Las dos operaciones son atómicas en Postgres (`it_onboarding_confirmar` /
// `it_offboarding_confirmar`). Antes eran 3-4 escrituras sueltas más un SELECT
// por equipo y por licencia dentro de un bucle, y el offboarding ni siquiera
// revisaba el error de dos de esas escrituras: un fallo a mitad dejaba equipos
// asignados a alguien que ya salió, con `success: true` de vuelta.
/**
 * Comprueba, ANTES de llamar al RPC, que la persona y cada equipo/licencia estén en tu ámbito.
 *
 * `it_onboarding_confirmar`/`it_offboarding_confirmar` corren en Postgres con la service role: no
 * filtran por empresa ellos mismos (son de antes del multiempresa). Sin este corte en TypeScript,
 * un onboarding o un offboarding podía tocar el equipo o la licencia de OTRA empresa con solo
 * conocer su id — el mismo cruce que `assignAsset`/`assignLicense` cierran del lado de las
 * asignaciones sueltas, mirado desde estas dos operaciones atómicas.
 *
 * Y comprueba DOS cosas, no una: que cada fila esté en el ámbito (el conteo) y que todas sean de la
 * MISMA empresa que la persona (la igualdad). En el consolidado la primera pasa sola —las filas de
 * las dos empresas están en el ámbito— y el cruce del §2 sigue abierto; la segunda es la que lo
 * cierra. Ver CRUCE_EQUIPO/CRUCE_LICENCIA arriba.
 */
async function fueraDeAmbito(
  db: ClienteConAmbito,
  employeeId: string,
  assetIds: readonly string[],
  licenseIds: readonly string[],
): Promise<string | null> {
  const { data: emp } = await db.tabla('employees', 'id,empresa_id').eq('id', employeeId).maybeSingle()
  if (!emp) return 'Ese usuario no existe o está fuera de tu ámbito'

  if (assetIds.length > 0) {
    const { data: assets } = await db.tabla('assets', 'id,empresa_id').in('id', [...assetIds])
    if ((assets?.length ?? 0) !== assetIds.length) {
      return 'Alguno de los equipos indicados no existe o está fuera de tu ámbito.'
    }
    if ((assets ?? []).some(a => a.empresa_id !== emp.empresa_id)) return CRUCE_EQUIPO
  }
  if (licenseIds.length > 0) {
    const { data: licenses } = await db.tabla('licenses', 'id,empresa_id').in('id', [...licenseIds])
    if ((licenses?.length ?? 0) !== licenseIds.length) {
      return 'Alguna de las licencias indicadas no existe o está fuera de tu ámbito.'
    }
    if ((licenses ?? []).some(l => l.empresa_id !== emp.empresa_id)) return CRUCE_LICENCIA
  }
  return null
}

export async function confirmOnboarding(employeeId: string, assetIds: string[], licenseIds: string[]): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }
  const assetsOk = idsSchema.safeParse(assetIds)
  if (!assetsOk.success) return { error: primerError(assetsOk) }
  const licsOk = idsSchema.safeParse(licenseIds)
  if (!licsOk.success) return { error: primerError(licsOk) }

  const db = clienteConAmbito(ambito)
  const cruce = await fueraDeAmbito(db, employeeId, assetsOk.data, licsOk.data)
  if (cruce) return { error: cruce }

  const { error } = await getSupabase().rpc('it_onboarding_confirmar', {
    p_employee_id: employeeId,
    p_asset_ids:   assetsOk.data,
    p_license_ids: licsOk.data,
    p_actor:       email,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo completar el onboarding.' })

  await revalidate()
  return conDescargo(
    assetsOk.data.length > 0 ? await pedirHoja({ email, ambito }, employeeId, assetsOk.data) : undefined,
  )
}

export async function confirmOffboarding(employeeId: string, assetIds: string[], licenseIds: string[]): Promise<Resultado> {
  const { perms, email, ambito } = await requireITManagerPerms()
  if (!perms.canEdit) return NO_AUTORIZADO

  const empOk = idSchema.safeParse(employeeId)
  if (!empOk.success) return { error: primerError(empOk) }
  const assetsOk = idsSchema.safeParse(assetIds)
  if (!assetsOk.success) return { error: primerError(assetsOk) }
  const licsOk = idsSchema.safeParse(licenseIds)
  if (!licsOk.success) return { error: primerError(licsOk) }

  const db = clienteConAmbito(ambito)
  const cruce = await fueraDeAmbito(db, employeeId, assetsOk.data, licsOk.data)
  if (cruce) return { error: cruce }

  // Los equipos que de verdad tenía esta persona, leídos ANTES de la RPC: después de ella
  // `assigned_to_id` ya es null y no habría de qué dejar constancia.
  let devueltos: EquipoDevuelto[] = []
  if (assetsOk.data.length > 0) {
    const { data: tenidos, error: errTenidos } = await db.tabla('assets', 'id,assigned_date')
      .in('id', [...assetsOk.data])
      .eq('assigned_to_id', employeeId)
    if (errTenidos) console.error('[it-manager] offboarding: no se pudieron leer los equipos devueltos:', errTenidos.message)
    devueltos = (tenidos ?? []).map(a => ({ id: a.id, asignadoEl: a.assigned_date ?? null }))
  }

  const { error } = await getSupabase().rpc('it_offboarding_confirmar', {
    p_employee_id: employeeId,
    p_asset_ids:   assetsOk.data,
    p_license_ids: licsOk.data,
    p_actor:       email,
  })
  if (error) return falla(error, { porDefecto: 'No se pudo completar el offboarding.' })

  await revalidate()
  const ctx = { email, ambito }
  if (assetsOk.data.length > 0) await anularHoja(ctx, assetsOk.data)
  return conDescargo(undefined, devueltos.length > 0 ? await pedirDevolucion(ctx, employeeId, devueltos) : undefined)
}
