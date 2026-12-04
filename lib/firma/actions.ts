'use server'
import { createHash, randomUUID } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { enviarCorreo } from '@/lib/correo'
import { empresaParaEscribir, motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA } from '@/lib/rrhh/alcance'
import { empresaDelColaborador } from '@/lib/rrhh/empresa-del-colaborador'
import { requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { validarCorreoPersonal } from '@/lib/rrhh/correo-personal'
import { armarCorreoFirma } from './correo'
import { BUCKET_FIRMAS, enlaceDeFirma, urlBaseFirma } from './server'
import { caducaEl, estadoEfectivo, type EstadoSolicitud } from './solicitud'
import { generarToken } from './token'

const revalidar = () => revalidatePath('/portales/rrhh', 'layout')

/**
 * Acciones de RRHH del módulo de firma: plantillas, solicitudes (crear, reenviar, anular).
 *
 * La bandeja NO está acá a propósito: recibe el ámbito y el alcance como parámetros y, siendo un
 * archivo `'use server'`, esos los elegiría el cliente. Vive en `./server`.
 *
 * ── El token ──
 * El token en claro nace en `emitir`, viaja en el correo y en la memoria de esa llamada, y nada
 * más: no se inserta (solo su SHA-256), no se devuelve, no se registra. Los errores que se
 * devuelven tampoco lo llevan: se arman con el texto del servicio de correo, no con el enlace.
 *
 * ── Qué pasa si el correo falla ──
 * La solicitud ya está creada: se queda y la acción devuelve el error del correo. Reenviar emite
 * un token nuevo y anula la solicitud anterior, así que no hay que reparar nada a mano.
 *
 * ── La unicidad ──
 * Hay un índice único parcial: una `pendiente` por persona y tarea (o por persona y documento si no
 * hay tarea). Una pendiente VENCIDA por fecha sigue siendo `pendiente` en la base y lo bloquearía,
 * así que antes de insertar se la pasa a `vencida` (y en un reenvío la vigente a `anulada`). Si aun
 * así otra petición se adelanta, el insert devuelve 23505 y se traduce a un mensaje amable.
 */

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

const FUERA = 'Ese colaborador está fuera de tu alcance'
const SIN_PERMISO = 'No tienes permiso para gestionar firmas'
const YA_HAY_PENDIENTE =
  'Ya hay una solicitud pendiente de ese documento para esa persona. Anúlala, o espera a que venza, antes de pedir otra.'

type Contexto = Pick<ContextoRrhh, 'email' | 'ambito' | 'alcance'>

/** El primer corte, el barato: el permiso. Va antes de leer nada. */
async function exigirPermiso(): Promise<{ ok: true; ctx: ContextoRrhh } | { ok: false; error: string }> {
  const ctx = await requireRrhhPerms()
  if (!ctx.perms.canEdit) return { ok: false, error: SIN_PERMISO }
  return { ok: true, ctx }
}

/**
 * Alcance y ÁMBITO sobre una persona: el alcance recorta de qué PERSONAS y no de qué EMPRESAS, así
 * que además se resuelve la persona leyendo `employees` por el ámbito (molde de `documentos-actions`).
 * Devuelve la empresa de la PERSONA: es con la que nace la solicitud. Un mismo mensaje para «fuera
 * de alcance» y «de otra empresa»: distinguirlos confirmaría que la persona existe.
 */
async function exigirPersona(
  ctx: Contexto,
  employeeId: string,
): Promise<{ ok: true; empresaId: string } | { ok: false; error: string }> {
  if (!alcanzaA(ctx.alcance, employeeId)) return { ok: false, error: FUERA }
  const empresa = await empresaDelColaborador(clienteConAmbito(ctx.ambito), employeeId)
  if (!empresa.ok) return { ok: false, error: FUERA }
  return { ok: true, empresaId: empresa.empresaId }
}

// ───────────────────────────── plantillas ─────────────────────────────

const MAX_PDF = 10 * 1024 * 1024
const MAX_NOMBRE = 120
const MAX_RUTA = 300
const FIRMA_PDF = '%PDF-'

/** La forma de la ruta que sugirió el navegador. NO se usa para guardar: solo se descartan las raras. */
function formaValidaDeRuta(ruta: unknown): ruta is string {
  return (
    typeof ruta === 'string' &&
    ruta.length > 0 &&
    ruta.length <= MAX_RUTA &&
    !/[\u0000-\u001f\\]/.test(ruta) &&
    !ruta.startsWith('/') &&
    !ruta.split('/').some(p => p === '..' || p === '')
  )
}

function aBytes(entrada: unknown): Uint8Array | null {
  if (entrada instanceof Uint8Array) return entrada
  if (entrada instanceof ArrayBuffer) return new Uint8Array(entrada)
  return null
}

/**
 * Sube una plantilla de PDF y la deja como la versión activa de su nombre.
 *
 * ── Por qué recibe los bytes y no usa el flujo de URL firmada de `documentos-actions` ──
 * El brief fija la firma `(nombre, storagePath, bytes, sha256)`. Recibir los bytes deja al SERVIDOR
 * ver el archivo completo antes de guardarlo: comprueba que es un PDF que `pdf-lib` abre, calcula
 * él mismo el hash y decide la ruta. Con el flujo de tres pasos el navegador sube directo al bucket
 * y el servidor solo podría verificar tamaño y tipo declarados, no el contenido. El precio es el
 * límite de cuerpo de una server action (1 MB por defecto en Next): ver el informe de la tarea.
 *
 * `storagePath` es lo que sugiere el cliente: se comprueba su forma y se IGNORA. La ruta real la
 * decide el servidor (`plantillas/<empresa>/<uuid>.pdf`); el `sha256` del cliente solo sirve para
 * detectar un archivo que se corrompió en el camino, nunca se guarda.
 *
 * ── El orden ──
 * 1. Se sube el objeto (ruta nueva, `upsert: false`). 2. Se inserta la versión nueva ACTIVA.
 * 3. Recién entonces se desactivan las anteriores: si algo falla en medio, nunca queda el nombre
 * sin una versión activa. Si el insert falla, el objeto se borra.
 */
export async function crearPlantillaFirma(
  nombre: string,
  storagePath: string,
  bytes: Uint8Array | ArrayBuffer,
  sha256: string,
): Promise<Resultado<{ id: string; version: number; aviso?: string }>> {
  const permiso = await exigirPermiso()
  if (!permiso.ok) return permiso
  const { ctx } = permiso

  // Administrar plantillas es de quien ve toda la empresa (igual que los Archivos de la empresa).
  if (ctx.alcance.tipo !== 'todos') {
    return { ok: false, error: 'Administrar las plantillas de firma requiere alcance sobre toda la empresa' }
  }
  const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const empresaId = empresaParaEscribir(ctx.ambito)

  const nombreLimpio = typeof nombre === 'string' ? nombre.trim() : ''
  if (!nombreLimpio) return { ok: false, error: 'Falta el nombre de la plantilla' }
  if (nombreLimpio.length > MAX_NOMBRE) {
    return { ok: false, error: `El nombre de la plantilla no puede pasar de ${MAX_NOMBRE} caracteres` }
  }
  if (!formaValidaDeRuta(storagePath)) return { ok: false, error: 'La ruta del archivo no tiene una forma válida' }

  const contenido = aBytes(bytes)
  if (!contenido || contenido.length === 0) return { ok: false, error: 'No llegó el archivo' }
  if (contenido.length > MAX_PDF) return { ok: false, error: 'El PDF no puede pesar más de 10 MB' }
  if (new TextDecoder('latin1').decode(contenido.subarray(0, FIRMA_PDF.length)) !== FIRMA_PDF) {
    return { ok: false, error: 'El archivo no es un PDF' }
  }

  const hash = createHash('sha256').update(contenido).digest('hex')
  if (typeof sha256 !== 'string' || sha256.trim().toLowerCase() !== hash) {
    return { ok: false, error: 'El archivo cambió durante la subida: vuelve a intentarlo' }
  }

  try {
    const pdf = await PDFDocument.load(contenido, { updateMetadata: false })
    if (pdf.getPageCount() === 0) return { ok: false, error: 'El PDF no tiene páginas' }
  } catch {
    return { ok: false, error: 'El PDF está dañado, protegido con contraseña o no se puede abrir' }
  }

  const db = clienteConAmbito(ctx.ambito)
  const { data: previas, error: errorLectura } = await db
    .tabla('rrhh_plantillas_firma', 'id,version,activa')
    .eq('nombre', nombreLimpio)
  if (errorLectura) return { ok: false, error: `No se pudieron leer las versiones anteriores: ${errorLectura.message}` }
  const anteriores = (previas ?? []) as { id: string; version: number; activa?: boolean }[]
  const version = anteriores.reduce((mayor, f) => Math.max(mayor, f.version), 0) + 1

  const ruta = `plantillas/${empresaId}/${randomUUID()}.pdf`
  const sb = getSupabase()
  const { error: errorSubida } = await sb.storage
    .from(BUCKET_FIRMAS)
    .upload(ruta, contenido, { contentType: 'application/pdf', upsert: false })
  if (errorSubida) return { ok: false, error: `No se pudo guardar el archivo: ${errorSubida.message}` }

  const alta = await db.insertarEnEmpresa('rrhh_plantillas_firma', empresaId, {
    nombre: nombreLimpio, storage_path: ruta, sha256: hash, version, activa: true,
  })
  const creada = alta.data[0] as { id: string } | undefined
  if (alta.error || !creada) {
    // Sin fila no hay quién apunte al objeto: se borra en vez de dejar un huérfano.
    const { error: errorBorrado } = await sb.storage.from(BUCKET_FIRMAS).remove([ruta])
    if (errorBorrado) console.error('[firma] plantilla no registrada y objeto sin borrar:', errorBorrado.message)
    if (alta.codigo === '23505') {
      return { ok: false, error: 'Otra persona subió esa plantilla al mismo tiempo: vuelve a intentarlo' }
    }
    return { ok: false, error: `No se pudo registrar la plantilla: ${alta.error ?? 'sin datos'}` }
  }

  let fallidas = 0
  for (const previa of anteriores.filter(f => f.activa !== false)) {
    const error = await db.escribir('rrhh_plantillas_firma', previa.id, { activa: false }, 'Esa plantilla')
    if (error) {
      fallidas += 1
      console.error('[firma] no se pudo desactivar una versión anterior:', error)
    }
  }
  revalidar()
  return {
    ok: true,
    id: creada.id,
    version,
    ...(fallidas > 0
      ? { aviso: 'La plantilla se guardó, pero una versión anterior sigue activa: desactívala a mano.' }
      : {}),
  }
}

// ───────────────────────────── solicitudes ─────────────────────────────

interface Persona {
  correo: string
  nombre: string
}

/** El correo personal de la persona (validado) y su nombre, leídos POR el ámbito. */
async function leerPersona(
  db: ClienteConAmbito,
  employeeId: string,
): Promise<{ ok: true; persona: Persona } | { ok: false; error: string }> {
  const { data, error } = await db
    .tabla('employees', 'correo_personal,email,first_name')
    .eq('id', employeeId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer al colaborador: ${error.message}` }
  const fila = data as { correo_personal: string | null; email: string; first_name: string } | null
  if (!fila) return { ok: false, error: FUERA }
  const correo = validarCorreoPersonal(fila.correo_personal ?? '', fila.email ?? '')
  if (!correo.ok) return { ok: false, error: correo.error }
  return { ok: true, persona: { correo: correo.correo, nombre: fila.first_name ?? '' } }
}

interface CopiaPlantilla {
  nombre: string
  path: string
  sha256: string
  version: number
}

/**
 * Inserta la solicitud nueva con un token nuevo y manda el correo.
 *
 * Quien llama ya dejó libre el índice único (marcó o anuló lo anterior). Si el insert aun así choca
 * (otra petición se adelantó) devuelve el error amable. Si el correo falla, la fila se queda.
 */
async function emitir(
  ctx: Contexto,
  empresaId: string,
  employeeId: string,
  persona: Persona,
  copia: CopiaPlantilla,
  procesoTareaId: string | null,
  base: string,
): Promise<Resultado<{ id: string; enviadoA: string }>> {
  const { token, hash } = generarToken()
  const caduca = caducaEl(new Date())

  const alta = await clienteConAmbito(ctx.ambito).insertarEnEmpresa('rrhh_solicitudes_firma', empresaId, {
    employee_id: employeeId,
    plantilla_nombre: copia.nombre,
    plantilla_storage_path: copia.path,
    plantilla_sha256: copia.sha256,
    plantilla_version: copia.version,
    token_hash: hash,
    estado: 'pendiente',
    caduca_el: caduca.toISOString(),
    proceso_tarea_id: procesoTareaId,
    creada_por_email: ctx.email,
  })
  const creada = alta.data[0] as { id: string } | undefined
  if (alta.error || !creada) {
    if (alta.codigo === '23505') return { ok: false, error: YA_HAY_PENDIENTE }
    return { ok: false, error: `No se pudo crear la solicitud: ${alta.error ?? 'sin datos'}` }
  }
  revalidar()

  const envio = await enviarCorreo(armarCorreoFirma({
    nombre: persona.nombre,
    documento: copia.nombre,
    enlace: enlaceDeFirma(base, token),
    caduca,
    para: persona.correo,
  }))
  if ('error' in envio) {
    return {
      ok: false,
      error: `La solicitud se creó, pero no se pudo enviar el correo: ${envio.error}. ` +
        'Puedes reenviarla desde la bandeja de firmas.',
    }
  }
  return { ok: true, id: creada.id, enviadoA: persona.correo }
}

/**
 * Pide la firma de una plantilla a una persona y le manda el enlace a su correo personal.
 *
 * Con `procesoTareaId` la solicitud cumple esa tarea: se comprueba que sea de ESTA persona y de
 * clase `firma` (mismo molde que `tareaDeSubida`). La plantilla tiene que estar activa: una versión
 * reemplazada no se vuelve a pedir.
 */
export async function crearSolicitudFirma(
  employeeId: string,
  plantillaId: string,
  procesoTareaId?: string,
): Promise<Resultado<{ id: string; enviadoA: string }>> {
  const permiso = await exigirPermiso()
  if (!permiso.ok) return permiso
  const { ctx } = permiso
  const persona = await exigirPersona(ctx, employeeId)
  if (!persona.ok) return persona

  const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  // La configuración se comprueba ANTES de crear nada: sin base no hay enlace posible.
  const base = urlBaseFirma()
  if (!base.ok) return base

  const db = clienteConAmbito(ctx.ambito)
  const destino = await leerPersona(db, employeeId)
  if (!destino.ok) return destino

  const { data: dp, error: errorPlantilla } = await db
    .tabla('rrhh_plantillas_firma', 'id,nombre,storage_path,sha256,version,activa')
    .eq('id', plantillaId)
    .maybeSingle()
  if (errorPlantilla) return { ok: false, error: `No se pudo leer la plantilla: ${errorPlantilla.message}` }
  const plantilla = dp as { nombre: string; storage_path: string; sha256: string; version: number; activa: boolean } | null
  if (!plantilla) return { ok: false, error: 'Esa plantilla no existe o está fuera de tu ámbito' }
  if (!plantilla.activa) {
    return { ok: false, error: 'Esa plantilla ya fue reemplazada por una versión nueva: usa la versión vigente' }
  }

  if (procesoTareaId) {
    const tarea = await tareaDeFirma(db, employeeId, procesoTareaId)
    if (!tarea.ok) return tarea
  }

  const libre = await liberarPendientes(db, employeeId, plantilla.storage_path, procesoTareaId ?? null)
  if (!libre.ok) return libre

  return emitir(
    ctx, persona.empresaId, employeeId, destino.persona,
    { nombre: plantilla.nombre, path: plantilla.storage_path, sha256: plantilla.sha256, version: plantilla.version },
    procesoTareaId ?? null, base.base,
  )
}

/** La tarea, leída POR el ámbito: de esta persona y de clase `firma`. Un solo mensaje para ambos casos. */
async function tareaDeFirma(
  db: ClienteConAmbito,
  employeeId: string,
  tareaId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await db
    .tabla('rrhh_proceso_tareas', 'clase,proceso:rrhh_procesos(employee_id)')
    .eq('id', tareaId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la tarea: ${error.message}` }
  type Proceso = { employee_id: string }
  const fila = data as { clase: string; proceso: Proceso | Proceso[] | null } | null
  const proceso = Array.isArray(fila?.proceso) ? fila?.proceso[0] : fila?.proceso
  if (!fila || proceso?.employee_id !== employeeId || fila.clase !== 'firma') {
    return { ok: false, error: 'Esa tarea no existe, no es de este colaborador o no pide una firma' }
  }
  return { ok: true }
}

/**
 * Deja libre el índice único de pendientes para (persona, tarea o documento).
 *
 * Una pendiente VIGENTE bloquea (hay que anularla o reenviarla). Una pendiente VENCIDA por fecha se
 * marca `vencida` ahora: en la base seguía `pendiente` y bloquearía el insert. La escritura va
 * acotada a `estado = 'pendiente'`: si entre la lectura y la escritura alguien la firmó, no se pisa
 * y la acción falla en vez de declararla vencida.
 */
async function liberarPendientes(
  db: ClienteConAmbito,
  employeeId: string,
  plantillaPath: string,
  procesoTareaId: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  let q = db
    .tabla('rrhh_solicitudes_firma', 'id,estado,caduca_el')
    .eq('employee_id', employeeId)
    .eq('estado', 'pendiente')
  q = procesoTareaId
    ? q.eq('proceso_tarea_id', procesoTareaId)
    : q.is('proceso_tarea_id', null).eq('plantilla_storage_path', plantillaPath)
  const { data, error } = await q
  if (error) return { ok: false, error: `No se pudieron leer las solicitudes anteriores: ${error.message}` }

  const ahora = new Date()
  const pendientes = (data ?? []) as { id: string; estado: EstadoSolicitud; caduca_el: string }[]
  const vencidas: string[] = []
  for (const p of pendientes) {
    if (estadoEfectivo(p, ahora) === 'pendiente') return { ok: false, error: YA_HAY_PENDIENTE }
    vencidas.push(p.id)
  }
  for (const id of vencidas) {
    const errorEscritura = await db.escribir(
      'rrhh_solicitudes_firma', id, { estado: 'vencida' }, 'Esa solicitud', { estado: 'pendiente' },
    )
    if (errorEscritura) return { ok: false, error: `No se pudo cerrar la solicitud vencida: ${errorEscritura}` }
  }
  return { ok: true }
}

interface FilaSolicitud {
  id: string
  employee_id: string
  estado: EstadoSolicitud
  caduca_el: string
  proceso_tarea_id: string | null
  plantilla_nombre: string
  plantilla_storage_path: string
  plantilla_sha256: string
  plantilla_version: number
}

/** La solicitud, leída POR el ámbito: una de otra empresa no sale. */
async function leerSolicitud(
  db: ClienteConAmbito,
  solicitudId: string,
): Promise<{ ok: true; fila: FilaSolicitud } | { ok: false; error: string }> {
  const { data, error } = await db
    .tabla(
      'rrhh_solicitudes_firma',
      'id,employee_id,estado,caduca_el,proceso_tarea_id,plantilla_nombre,plantilla_storage_path,plantilla_sha256,plantilla_version',
    )
    .eq('id', solicitudId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la solicitud: ${error.message}` }
  if (!data) return { ok: false, error: 'Esa solicitud no existe o está fuera de tu ámbito' }
  return { ok: true, fila: data as FilaSolicitud }
}

/**
 * Emite un enlace NUEVO para una solicitud y deja inservible el anterior.
 *
 * Se reemite una `pendiente` (vigente o ya pasada de fecha) o una ya marcada `vencida`; una
 * `firmada` no se toca nunca y una `anulada` se anuló a propósito (se pide otra con
 * `crearSolicitudFirma`). La vigente se ANULA y la caducada se marca `vencida`, las dos antes del
 * insert por el índice único; el token viejo queda atado a una fila que ya no se puede firmar. La
 * solicitud nueva copia el mismo documento (nombre, ruta, hash, versión) y la misma tarea, y se
 * manda al correo personal ACTUAL de la persona.
 *
 * Todas las comprobaciones que pueden fallar (permiso, ámbito, estado, configuración, correo)
 * van ANTES de anular: un reenvío que no puede salir no deja a la persona sin enlace.
 */
export async function reenviarSolicitudFirma(
  solicitudId: string,
): Promise<Resultado<{ id: string; enviadoA: string }>> {
  const permiso = await exigirPermiso()
  if (!permiso.ok) return permiso
  const { ctx } = permiso

  const db = clienteConAmbito(ctx.ambito)
  const leida = await leerSolicitud(db, solicitudId)
  if (!leida.ok) return leida
  const vieja = leida.fila

  const persona = await exigirPersona(ctx, vieja.employee_id)
  if (!persona.ok) return persona

  const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  if (vieja.estado === 'firmada') return { ok: false, error: 'Esa solicitud ya está firmada' }
  if (vieja.estado === 'anulada') {
    return { ok: false, error: 'Esa solicitud se anuló: crea una nueva en vez de reenviarla' }
  }

  const base = urlBaseFirma()
  if (!base.ok) return base
  const destino = await leerPersona(db, vieja.employee_id)
  if (!destino.ok) return destino

  if (vieja.estado === 'pendiente') {
    // Vigente → anulada; ya pasada de fecha → vencida. Acotado a que siga pendiente.
    const nuevoEstado = estadoEfectivo(vieja, new Date()) === 'pendiente' ? 'anulada' : 'vencida'
    const error = await db.escribir(
      'rrhh_solicitudes_firma', vieja.id, { estado: nuevoEstado }, 'Esa solicitud', { estado: 'pendiente' },
    )
    if (error) return { ok: false, error: `No se pudo cerrar la solicitud anterior: ${error}` }
  }

  return emitir(
    ctx, persona.empresaId, vieja.employee_id, destino.persona,
    {
      nombre: vieja.plantilla_nombre,
      path: vieja.plantilla_storage_path,
      sha256: vieja.plantilla_sha256,
      version: vieja.plantilla_version,
    },
    vieja.proceso_tarea_id, base.base,
  )
}

/** Anula una solicitud `pendiente`: su enlace deja de servir. Las demás no se tocan. */
export async function anularSolicitudFirma(solicitudId: string): Promise<Resultado> {
  const permiso = await exigirPermiso()
  if (!permiso.ok) return permiso
  const { ctx } = permiso

  const db = clienteConAmbito(ctx.ambito)
  const leida = await leerSolicitud(db, solicitudId)
  if (!leida.ok) return leida

  const persona = await exigirPersona(ctx, leida.fila.employee_id)
  if (!persona.ok) return persona

  const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  if (leida.fila.estado !== 'pendiente') {
    return { ok: false, error: 'Solo se puede anular una solicitud pendiente' }
  }
  // Acotado a que SIGA pendiente: si la firmaron mientras tanto, la escritura toca cero filas y falla.
  const error = await db.escribir(
    'rrhh_solicitudes_firma', solicitudId, { estado: 'anulada' }, 'Esa solicitud', { estado: 'pendiente' },
  )
  if (error) return { ok: false, error }
  revalidar()
  return { ok: true }
}
