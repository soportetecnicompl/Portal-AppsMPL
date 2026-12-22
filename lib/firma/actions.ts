'use server'
import { createHash, randomUUID } from 'node:crypto'
import { PDFDocument } from 'pdf-lib'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { empresaParaEscribir, motivoSinEmpresaActiva } from '@/lib/empresas/ambito'
import { clienteConAmbito, type ClienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA } from '@/lib/rrhh/alcance'
import { requireRrhhPerms, type ContextoRrhh } from '@/lib/rrhh/guard'
import { validarCorreoPersonal } from '@/lib/rrhh/correo-personal'
import { generarPdfDeTexto } from '@/lib/plantillas/aplicar-server'
import { emitir, liberarPendientes, type Persona, type Resultado } from './emision'
import { BUCKET_FIRMAS, urlBaseFirma } from './server'
import { CORREO_VALIDO, estadoEfectivo, type EstadoSolicitud } from './solicitud'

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

const FUERA = 'Ese colaborador está fuera de tu alcance'
const SIN_PERMISO = 'No tienes permiso para gestionar firmas'

type Contexto = Pick<ContextoRrhh, 'email' | 'ambito' | 'alcance'>

/** El primer corte, el barato: el permiso. Va antes de leer nada. */
async function exigirPermiso(): Promise<{ ok: true; ctx: ContextoRrhh } | { ok: false; error: string }> {
  const ctx = await requireRrhhPerms()
  if (!ctx.perms.canEdit) return { ok: false, error: SIN_PERMISO }
  return { ok: true, ctx }
}

interface FilaColaborador {
  empresa_id: string | null
  correo_personal: string | null
  email: string
  first_name: string
  last_name: string | null
}

/**
 * Alcance y ÁMBITO sobre una persona: el alcance recorta de qué PERSONAS y no de qué EMPRESAS, así
 * que además se resuelve la persona leyendo `employees` por el ámbito (el mismo corte que
 * `empresaDelColaborador`, pero en UNA lectura que trae también el correo y el nombre: así no hay
 * una segunda lectura que pueda ver otra fila). Devuelve la empresa de la PERSONA: es con la que
 * nace la solicitud. Un mismo mensaje para «fuera de alcance» y «de otra empresa»: distinguirlos
 * confirmaría que la persona existe.
 */
async function exigirPersona(
  ctx: Contexto,
  employeeId: string,
): Promise<{ ok: true; empresaId: string; colaborador: FilaColaborador } | { ok: false; error: string }> {
  if (!alcanzaA(ctx.alcance, employeeId)) return { ok: false, error: FUERA }
  const { data, error } = await clienteConAmbito(ctx.ambito)
    .tabla('employees', 'empresa_id,correo_personal,email,first_name,last_name')
    .eq('id', employeeId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer al colaborador: ${error.message}` }
  const fila = data as FilaColaborador | null
  if (!fila?.empresa_id) return { ok: false, error: FUERA }
  return { ok: true, empresaId: fila.empresa_id, colaborador: fila }
}

// ───────────────────────────── plantillas ─────────────────────────────

const MAX_PDF = 10 * 1024 * 1024
const MAX_NOMBRE = 120
const FIRMA_PDF = '%PDF-'

/**
 * Lo común a las dos acciones de plantillas: permiso, alcance sobre toda la empresa (igual que los
 * Archivos de la empresa), empresa activa y nombre. Devuelve la empresa donde se escribe.
 */
async function exigirAdminPlantillas(nombre: unknown): Promise<
  { ok: false; error: string } | { ok: true; ctx: ContextoRrhh; empresaId: string; nombre: string }
> {
  const permiso = await exigirPermiso()
  if (!permiso.ok) return permiso
  const { ctx } = permiso
  if (ctx.alcance.tipo !== 'todos') {
    return { ok: false, error: 'Administrar las plantillas de firma requiere alcance sobre toda la empresa' }
  }
  const sinEmpresa = motivoSinEmpresaActiva(ctx.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }
  const limpio = typeof nombre === 'string' ? nombre.trim() : ''
  if (!limpio) return { ok: false, error: 'Falta el nombre de la plantilla' }
  if (limpio.length > MAX_NOMBRE) {
    return { ok: false, error: `El nombre de la plantilla no puede pasar de ${MAX_NOMBRE} caracteres` }
  }
  return { ok: true, ctx, empresaId: empresaParaEscribir(ctx.ambito), nombre: limpio }
}

/** La ruta que produce `crearUrlSubidaPlantilla`, y solo esa, dentro de la carpeta de ESTA empresa. */
function rutaDePlantillaValida(ruta: unknown, empresaId: string): ruta is string {
  if (typeof ruta !== 'string') return false
  const [raiz, empresa, archivo, sobra] = ruta.split('/')
  return (
    sobra === undefined &&
    raiz === 'plantillas' &&
    empresa === empresaId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/.test(archivo ?? '')
  )
}

/**
 * Paso 1 de la subida de una plantilla: una URL firmada de subida para una ruta que decide el
 * SERVIDOR (`plantillas/<empresa>/<uuid>.pdf`, en el bucket `rrhh-firmas`).
 *
 * ── Por qué el flujo de tres pasos y no recibir los bytes ──
 * Como en `documentos-actions`: el archivo no atraviesa el servidor de Next, así que no hay límite
 * de cuerpo de una server action (1 MB en Next, ~4,5 MB en Vercel) y los 10 MB del bucket se
 * pueden alcanzar. El precio: el servidor recibe después una ruta que el cliente pudo manipular, y
 * `registrarPlantillaFirma` no se fía del objeto hasta haberlo descargado y mirado.
 */
export async function crearUrlSubidaPlantilla(
  nombre: string,
): Promise<Resultado<{ path: string; url: string; token: string }>> {
  const exigido = await exigirAdminPlantillas(nombre)
  if (!exigido.ok) return exigido

  const path = `plantillas/${exigido.empresaId}/${randomUUID()}.pdf`
  const { data, error } = await getSupabase().storage.from(BUCKET_FIRMAS).createSignedUploadUrl(path)
  if (error || !data) {
    return { ok: false, error: `No se pudo preparar la subida: ${error?.message ?? 'sin datos'}` }
  }
  return { ok: true, path, url: data.signedUrl, token: data.token }
}

/**
 * Paso 3: registra la plantilla subida y la deja como la versión activa de su nombre.
 *
 * Nada de lo que declara el cliente cuenta salvo el path, y ese se re-valida: tiene que ser EXACTAMENTE
 * la forma que produce `crearUrlSubidaPlantilla` y colgar de la carpeta de ESTA empresa (otra empresa
 * o una ruta rara se rechaza SIN tocar el bucket: no es un objeto nuestro). Después el servidor baja el
 * objeto y lo mira él: tamaño, firma `%PDF-`, que `pdf-lib` lo abra y tenga páginas, y calcula el
 * sha256 con los bytes que bajó. Cualquier fallo borra el objeto subido.
 *
 * Un path que ya tiene fila se rechaza antes de bajar nada y SIN borrar: ese objeto es una plantilla
 * registrada, y borrarlo por un segundo intento dejaría una plantilla sin archivo.
 *
 * ── El orden ──
 * Se inserta la versión nueva ACTIVA y recién entonces se desactivan las anteriores: si algo falla en
 * medio, nunca queda el nombre sin una versión activa.
 */
export async function registrarPlantillaFirma(
  nombre: string,
  path: string,
): Promise<Resultado<{ id: string; version: number; aviso?: string }>> {
  const exigido = await exigirAdminPlantillas(nombre)
  if (!exigido.ok) return exigido
  const { ctx, empresaId } = exigido

  if (!rutaDePlantillaValida(path, empresaId)) {
    return { ok: false, error: 'La ruta del archivo no es una de las que preparó el sistema para esta empresa' }
  }

  const db = clienteConAmbito(ctx.ambito)
  const sb = getSupabase()
  // Desde acá el objeto es nuestro y se borra si algo sale mal.
  const descartar = async () => {
    const { error } = await sb.storage.from(BUCKET_FIRMAS).remove([path])
    if (error) console.error('[firma] plantilla no registrada y objeto sin borrar:', error.message)
  }

  const { data: yaRegistrada, error: errorRuta } = await db
    .tabla('rrhh_plantillas_firma', 'id')
    .eq('storage_path', path)
    .maybeSingle()
  if (errorRuta) return { ok: false, error: `No se pudo comprobar la ruta: ${errorRuta.message}` }
  if (yaRegistrada) return { ok: false, error: 'Ese archivo ya está registrado como plantilla' }

  const bajada = await sb.storage.from(BUCKET_FIRMAS).download(path)
  if (bajada.error || !bajada.data) {
    return { ok: false, error: 'No se encontró el archivo subido: vuelve a intentarlo' }
  }
  if (bajada.data.size === 0 || bajada.data.size > MAX_PDF) {
    await descartar()
    return { ok: false, error: bajada.data.size === 0 ? 'El archivo está vacío' : 'El PDF no puede pesar más de 10 MB' }
  }
  const contenido = new Uint8Array(await bajada.data.arrayBuffer())
  if (new TextDecoder('latin1').decode(contenido.subarray(0, FIRMA_PDF.length)) !== FIRMA_PDF) {
    await descartar()
    return { ok: false, error: 'El archivo no es un PDF' }
  }
  try {
    const pdf = await PDFDocument.load(contenido, { updateMetadata: false })
    if (pdf.getPageCount() === 0) {
      await descartar()
      return { ok: false, error: 'El PDF no tiene páginas' }
    }
  } catch {
    await descartar()
    return { ok: false, error: 'El PDF está dañado, protegido con contraseña o no se puede abrir' }
  }
  // El hash lo calcula el servidor con lo que bajó: es el que después se estampa como «original».
  const hash = createHash('sha256').update(contenido).digest('hex')

  const { data: previas, error: errorLectura } = await db
    .tabla('rrhh_plantillas_firma', 'id,version,activa')
    .eq('nombre', exigido.nombre)
  if (errorLectura) {
    await descartar()
    return { ok: false, error: `No se pudieron leer las versiones anteriores: ${errorLectura.message}` }
  }
  const anteriores = (previas ?? []) as { id: string; version: number; activa?: boolean }[]
  const version = anteriores.reduce((mayor, f) => Math.max(mayor, f.version), 0) + 1

  const alta = await db.insertarEnEmpresa('rrhh_plantillas_firma', empresaId, {
    nombre: exigido.nombre, storage_path: path, sha256: hash, version, activa: true,
  })
  const creada = alta.data[0] as { id: string } | undefined
  if (alta.error || !creada) {
    if (alta.codigo === '23505') {
      // Otra petición registró ese path o esa versión a la vez: el objeto puede ser el de ELLA.
      return { ok: false, error: 'Otra persona subió esa plantilla al mismo tiempo: vuelve a intentarlo' }
    }
    await descartar()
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

/** El correo personal de la persona, validado (sin él no se pide la firma), y su nombre. */
function destinatario(
  fila: FilaColaborador,
): { ok: true; persona: Persona } | { ok: false; error: string } {
  const correo = validarCorreoPersonal(fila.correo_personal ?? '', fila.email ?? '')
  if (!correo.ok) return { ok: false, error: correo.error }
  return { ok: true, persona: { correo: correo.correo, nombre: fila.first_name ?? '' } }
}

/**
 * Pide la firma de una plantilla a una persona y le manda el enlace a su correo personal.
 *
 * Con `procesoTareaId` la solicitud cumple esa tarea: se comprueba que sea de ESTA persona y de
 * clase `firma`, y el NOMBRE de la tarea (`plantilla_firma_nombre`, o a falta de él el nombre de la
 * plantilla en `plantilla_firma_id`) decide el documento: se pide la versión ACTIVA de ese nombre
 * en la empresa de la persona y `plantillaId` se ignora. Sin tarea, la plantilla pedida tiene que
 * estar activa: una versión reemplazada no se vuelve a pedir.
 *
 * Una tarea de TEXTO (`plantilla_firma_tipo = 'texto'`) no tiene PDF fijo: se genera uno para esta
 * persona con la versión activa del código en SU empresa (`generarPdfDeTexto`), y esa copia (nombre,
 * ruta, hash, versión) queda congelada en la solicitud. Ver `pedirTareaDeTexto`.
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
  const destino = destinatario(persona.colaborador)
  if (!destino.ok) return destino

  let plantilla: FilaPlantilla
  if (procesoTareaId) {
    const tarea = await tareaDeFirma(db, employeeId, procesoTareaId)
    if (!tarea.ok) return tarea
    const firmada = await tareaYaFirmada(db, procesoTareaId)
    if (!firmada.ok) return firmada
    if (tarea.documento.tipo === 'texto') {
      return pedirTareaDeTexto(
        ctx, db, persona.empresaId, employeeId, persona.colaborador, destino.persona,
        tarea.documento.codigo, procesoTareaId, base.base,
      )
    }
    // La checklist es GLOBAL y las plantillas son POR EMPRESA: la tarea guarda el NOMBRE del documento
    // y el documento se resuelve por ese nombre DENTRO de la empresa de la persona. El `plantillaId`
    // que llega se ignora: la tarea manda.
    const nombre = tarea.documento.nombre
    const vigente = await leerPlantilla(db, { nombreActivo: nombre })
    if (!vigente.ok) {
      return { ok: false, error: `No hay una plantilla de firma «${nombre}» en esta empresa` }
    }
    plantilla = vigente.plantilla
  } else {
    const pedida = await leerPlantilla(db, { id: plantillaId })
    if (!pedida.ok) return pedida
    plantilla = pedida.plantilla
  }
  if (!plantilla.activa) {
    return { ok: false, error: 'Esa plantilla ya fue reemplazada por una versión nueva: usa la versión vigente' }
  }

  const libre = await liberarPendientes(db, employeeId, plantilla.storage_path, procesoTareaId ?? null)
  if (!libre.ok) return libre

  return emitir(
    ctx, persona.empresaId, employeeId, destino.persona,
    { nombre: plantilla.nombre, path: plantilla.storage_path, sha256: plantilla.sha256, version: plantilla.version },
    procesoTareaId ?? null, base.base,
  )
}

/**
 * La firma de una tarea de TEXTO: genera el PDF de esta persona (versión activa del código en SU
 * empresa), deja libre el índice de pendientes de la tarea y emite con esa copia. Quien llama ya
 * comprobó permiso, persona, correo personal y que la tarea no esté firmada: nada se genera antes.
 *
 * El PDF recién subido es huérfano mientras no haya solicitud que lo use: si `liberarPendientes`
 * falla (o lanza) o `emitir` vuelve sin solicitud, se borra. Una vez que `emitir` creó la fila (aunque
 * el correo falle), el PDF es el documento de esa solicitud y se queda.
 */
async function pedirTareaDeTexto(
  ctx: ContextoRrhh,
  db: ClienteConAmbito,
  empresaId: string,
  employeeId: string,
  colaborador: FilaColaborador,
  destino: Persona,
  codigo: string,
  procesoTareaId: string,
  base: string,
): Promise<Resultado<{ id: string; enviadoA: string }>> {
  const generado = await generarPdfDeTexto(ctx, empresaId, codigo, {
    first_name: colaborador.first_name ?? null, last_name: colaborador.last_name ?? null,
  })
  if (!generado.ok) return generado
  const { path } = generado
  const descartar = async () => {
    try {
      const { error } = await getSupabase().storage.from(BUCKET_FIRMAS).remove([path])
      if (error) console.error('[firma] tarea de texto: PDF huérfano sin borrar:', error.message)
    } catch (e) {
      console.error('[firma] tarea de texto: PDF huérfano sin borrar:', e instanceof Error ? e.message : e)
    }
  }

  let libre: Awaited<ReturnType<typeof liberarPendientes>>
  try {
    libre = await liberarPendientes(db, employeeId, path, procesoTareaId)
  } catch (e) {
    await descartar()
    throw e
  }
  if (!libre.ok) {
    await descartar()
    return libre
  }

  const r = await emitir(
    ctx, empresaId, employeeId, destino,
    { nombre: generado.nombre, path, sha256: generado.sha256, version: generado.version },
    procesoTareaId, base,
  )
  if (!(r.ok ? r.id : r.solicitudId)) await descartar()
  return r
}

interface FilaPlantilla {
  id: string
  nombre: string
  storage_path: string
  sha256: string
  version: number
  activa: boolean
}

/** Una plantilla leída POR el ámbito: por id, o la versión ACTIVA más nueva de un nombre. */
async function leerPlantilla(
  db: ClienteConAmbito,
  cual: { id: string } | { nombreActivo: string },
): Promise<{ ok: true; plantilla: FilaPlantilla } | { ok: false; error: string }> {
  const base = db.tabla('rrhh_plantillas_firma', 'id,nombre,storage_path,sha256,version,activa')
  const q = 'id' in cual
    ? base.eq('id', cual.id)
    : base.eq('nombre', cual.nombreActivo).eq('activa', true).order('version', { ascending: false }).limit(1)
  const { data, error } = await q.maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la plantilla: ${error.message}` }
  if (!data) return { ok: false, error: 'Esa plantilla no existe o está fuera de tu ámbito' }
  return { ok: true, plantilla: data as FilaPlantilla }
}

/**
 * El nombre de una plantilla por su id, SIN ámbito: la tarea de la checklist global apunta al id de la
 * plantilla de UNA empresa y la persona puede ser de otra. Solo sale el nombre; la plantilla que se usa
 * se lee después por nombre y por el ámbito.
 */
async function nombreDePlantilla(
  id: string,
): Promise<{ ok: true; nombre: string } | { ok: false; error: string }> {
  const { data, error } = await getSupabase().from('rrhh_plantillas_firma').select('nombre').eq('id', id).maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la plantilla: ${error.message}` }
  const nombre = (data as { nombre: string } | null)?.nombre
  if (!nombre) return { ok: false, error: 'Esa plantilla no existe' }
  return { ok: true, nombre }
}

/** Una tarea cuya solicitud ya se firmó no se vuelve a pedir: la nueva fila la regresaría a pendiente. */
async function tareaYaFirmada(
  db: ClienteConAmbito,
  tareaId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await db
    .tabla('rrhh_solicitudes_firma', 'id,estado')
    .eq('proceso_tarea_id', tareaId)
    .eq('estado', 'firmada')
  if (error) return { ok: false, error: `No se pudieron leer las solicitudes de la tarea: ${error.message}` }
  if (((data ?? []) as { estado: string }[]).some(s => s.estado === 'firmada')) {
    return { ok: false, error: 'Esa tarea ya está firmada' }
  }
  return { ok: true }
}

/** Lo que pide firmar una tarea: un PDF (por nombre) o una plantilla de texto (por código). */
type DocumentoDeTarea = { tipo: 'pdf'; nombre: string } | { tipo: 'texto'; codigo: string }

/** La tarea, leída POR el ámbito: de esta persona y de clase `firma`. Un solo mensaje para ambos casos. */
async function tareaDeFirma(
  db: ClienteConAmbito,
  employeeId: string,
  tareaId: string,
): Promise<{ ok: true; documento: DocumentoDeTarea } | { ok: false; error: string }> {
  const { data, error } = await db
    .tabla(
      'rrhh_proceso_tareas',
      'clase,plantilla_firma_id,plantilla_firma_nombre,plantilla_firma_tipo,plantilla_firma_codigo,proceso:rrhh_procesos(employee_id)',
    )
    .eq('id', tareaId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la tarea: ${error.message}` }
  type Proceso = { employee_id: string }
  const fila = data as {
    clase: string; plantilla_firma_id: string | null; plantilla_firma_nombre: string | null
    plantilla_firma_tipo?: string | null; plantilla_firma_codigo?: string | null
    proceso: Proceso | Proceso[] | null
  } | null
  const proceso = Array.isArray(fila?.proceso) ? fila?.proceso[0] : fila?.proceso
  const noSirve = { ok: false as const, error: 'Esa tarea no existe, no es de este colaborador o no pide una firma' }
  if (!fila || proceso?.employee_id !== employeeId || fila.clase !== 'firma') return noSirve
  // Sin tipo (filas de antes de la columna) es PDF.
  if (fila.plantilla_firma_tipo === 'texto') {
    const codigo = (fila.plantilla_firma_codigo ?? '').trim()
    return codigo ? { ok: true, documento: { tipo: 'texto', codigo } } : noSirve
  }
  if (fila.plantilla_firma_nombre) return { ok: true, documento: { tipo: 'pdf', nombre: fila.plantilla_firma_nombre } }
  // Relleno para tareas creadas por código viejo: solo tienen el id de la plantilla.
  if (!fila.plantilla_firma_id) return noSirve
  const deId = await nombreDePlantilla(fila.plantilla_firma_id)
  return deId.ok ? { ok: true, documento: { tipo: 'pdf', nombre: deId.nombre } } : deId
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

  if (vieja.proceso_tarea_id) {
    const firmada = await tareaYaFirmada(db, vieja.proceso_tarea_id)
    if (!firmada.ok) return firmada
  }

  const base = urlBaseFirma()
  if (!base.ok) return base

  // Documento de equipos: la solicitud tiene filas en `rrhh_solicitud_equipos`, todas del mismo `tipo`.
  // La hoja de responsabilidad va SIEMPRE al correo corporativo (es un asunto de trabajo, lo pide
  // Tecnología). La constancia de devolución va SIEMPRE al correo personal (quien devuelve suele
  // irse) y nunca al corporativo. Una solicitud sin esas filas conserva el comportamiento de siempre.
  const eq = await db.tabla('rrhh_solicitud_equipos', 'asset_id,datos,tipo').eq('solicitud_id', vieja.id)
  if (eq.error) return { ok: false, error: `No se pudieron leer los equipos de la solicitud: ${eq.error.message}` }
  const equipos = (eq.data ?? []) as { asset_id: string; datos: unknown; tipo?: string | null }[]
  const esEquipos = equipos.length > 0
  const esDevolucion = esEquipos && equipos.some(e => e.tipo === 'devolucion')
  const tipoEquipos = esDevolucion ? 'devolucion' : 'hoja'

  let destino: { ok: true; persona: Persona } | { ok: false; error: string }
  if (esDevolucion) {
    const personal = validarCorreoPersonal(persona.colaborador.correo_personal ?? '', persona.colaborador.email ?? '')
    destino = personal.ok
      ? { ok: true, persona: { correo: personal.correo, nombre: persona.colaborador.first_name ?? '' } }
      : { ok: false, error: 'La persona no tiene correo personal válido: no se puede reenviar la constancia' }
  } else if (esEquipos) {
    const corporativo = (persona.colaborador.email ?? '').trim()
    destino = CORREO_VALIDO.test(corporativo)
      ? { ok: true, persona: { correo: corporativo, nombre: persona.colaborador.first_name ?? '' } }
      : { ok: false, error: 'La persona no tiene correo corporativo: no se puede reenviar la hoja' }
  } else {
    destino = destinatario(persona.colaborador)
  }
  if (!destino.ok) return destino

  let cerroAnterior = false
  if (vieja.estado === 'pendiente') {
    // Vigente → anulada; ya pasada de fecha → vencida. Acotado a que siga pendiente.
    const nuevoEstado = estadoEfectivo(vieja, new Date()) === 'pendiente' ? 'anulada' : 'vencida'
    const error = await db.escribir(
      'rrhh_solicitudes_firma', vieja.id, { estado: nuevoEstado }, 'Esa solicitud', { estado: 'pendiente' },
    )
    if (error) return { ok: false, error: `No se pudo cerrar la solicitud anterior: ${error}` }
    cerroAnterior = true
  }

  const emision = await emitir(
    ctx, persona.empresaId, vieja.employee_id, destino.persona,
    {
      nombre: vieja.plantilla_nombre,
      path: vieja.plantilla_storage_path,
      sha256: vieja.plantilla_sha256,
      version: vieja.plantilla_version,
    },
    vieja.proceso_tarea_id, base.base, cerroAnterior,
    esEquipos ? 'Tecnología (IT)' : undefined,
  )

  // La hoja nueva cubre los mismos equipos que la anterior (con su foto, y en la empresa de la
  // persona). Una hoja viva SIN vínculos es peor que ninguna: el siguiente reenvío iría al correo
  // personal y un «Pedir» manual emitiría una duplicada. Por eso se reintenta una vez y, si aun así
  // falla, se anula la nueva (acotado a `pendiente`, mejor esfuerzo) y se devuelve un error visible.
  // Vale también si el correo falló pero la fila se creó.
  const nuevaId = emision.ok ? emision.id : emision.solicitudId
  if (esEquipos && nuevaId) {
    const filas = equipos.map(e => ({ solicitud_id: nuevaId, asset_id: e.asset_id, tipo: tipoEquipos, datos: e.datos }))
    const vincular = () => db.upsertarEnEmpresa(
      'rrhh_solicitud_equipos', persona.empresaId, filas,
      { onConflict: 'solicitud_id,asset_id', ignoreDuplicates: true },
    )
    let fallo = await vincular()
    if (fallo) fallo = await vincular()
    if (fallo) {
      const doc = esDevolucion ? 'constancia' : 'hoja'
      console.error(`[firma] reenvío de ${doc}: no se pudieron vincular los equipos:`, fallo)
      const anular = await db.escribir(
        'rrhh_solicitudes_firma', nuevaId, { estado: 'anulada' }, 'Esa solicitud', { estado: 'pendiente' },
      )
      if (anular) console.error(`[firma] reenvío de ${doc}: no se pudo anular la ${doc} sin vínculos:`, anular)
      revalidar()
      return { ok: false, error: `No se pudo vincular los equipos a la nueva ${doc}; vuelve a pedirla.` }
    }
  }
  return emision
}

const SEGUNDOS_DESCARGA = 300

/**
 * Una URL firmada y CORTA del PDF firmado de una solicitud `firmada`, para el botón «Descargar firmado»
 * de la bandeja. Mismos cortes que las demás acciones: `canEdit`, solicitud leída POR el ámbito y
 * persona dentro del alcance. Solo lee (por eso sirve también en el consolidado). La ruta sale de la
 * fila de evidencia `rrhh_firmas`, nunca de lo que mande el cliente: el cliente solo dice el id de la
 * solicitud.
 */
export async function urlDescargaFirmado(solicitudId: string): Promise<Resultado<{ url: string }>> {
  const permiso = await exigirPermiso()
  if (!permiso.ok) return permiso
  const { ctx } = permiso

  const db = clienteConAmbito(ctx.ambito)
  const leida = await leerSolicitud(db, solicitudId)
  if (!leida.ok) return leida
  const persona = await exigirPersona(ctx, leida.fila.employee_id)
  if (!persona.ok) return persona
  if (leida.fila.estado !== 'firmada') {
    return { ok: false, error: 'Esa solicitud todavía no está firmada: no hay documento firmado que descargar' }
  }

  const { data, error } = await db
    .tabla('rrhh_firmas', 'pdf_firmado_path')
    .eq('solicitud_id', solicitudId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la firma: ${error.message}` }
  const ruta = (data as { pdf_firmado_path: string } | null)?.pdf_firmado_path
  if (!ruta) return { ok: false, error: 'No se encontró el documento firmado de esa solicitud' }

  const firmada = await getSupabase().storage.from(BUCKET_FIRMAS).createSignedUrl(ruta, SEGUNDOS_DESCARGA, {
    download: `${leida.fila.plantilla_nombre} (firmado).pdf`,
  })
  if (firmada.error || !firmada.data?.signedUrl) {
    return { ok: false, error: `No se pudo preparar la descarga: ${firmada.error?.message ?? 'sin datos'}` }
  }
  return { ok: true, url: firmada.data.signedUrl }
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
