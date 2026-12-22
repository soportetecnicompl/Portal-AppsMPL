'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { motivoSinEmpresaActiva, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA } from './alcance'
import { empresaDelColaborador } from './empresa-del-colaborador'
import { requireRrhhPerms } from './guard'
import {
  TIPO_SOLO_FIRMA, formaValidaDePath, perteneceAlColaborador, rutaDocumento, validarDocumento,
} from './documentos'
import { BUCKET, urlDeDescarga, verificarObjetoSubido } from './documentos-server'

const RUTA = '/portales/rrhh'
const revalidar = () => revalidatePath(RUTA, 'layout')

/**
 * Subida y borrado de documentos del expediente.
 *
 * ── El flujo, y por qué el archivo no pasa por el servidor ──
 * 1. `crearUrlSubida` devuelve una URL firmada de subida para un path que decide el SERVIDOR.
 * 2. El navegador sube el archivo directo al bucket con esa URL.
 * 3. `registrarDocumento` verifica y recién entonces inserta la fila de metadatos.
 *
 * El archivo nunca atraviesa el servidor de Next: eso evita el límite de tamaño del body de una
 * server action y no ocupa memoria del servidor. Es el mismo patrón de reclamos.
 *
 * ── El precio de ese flujo, y las dos defensas que lo pagan ──
 * Como el navegador habla directo con el bucket, en el paso 3 el servidor recibe un path y unos
 * metadatos que el cliente pudo manipular. De ahí las dos comprobaciones, en este orden:
 *
 *   a) el path tiene la forma que produce `rutaDocumento` Y pertenece a este colaborador;
 *   b) el objeto REAL del bucket coincide en tamaño y tipo con lo declarado.
 *
 * Sin (a), alguien podría registrar bajo un colaborador el documento de otro — y el borrado se
 * llevaría después el archivo ajeno. Sin (b), podría declarar 10 KB para un archivo de 2 GB.
 *
 * ── (c) El ámbito, que faltaba, y que no lo daba ninguna consulta (PR 2A) ──
 *
 * Las cuatro acciones reciben el `employeeId` COMO PARÁMETRO: son server actions, o sea endpoints
 * POST, y nadie garantiza que ese id venga de una pantalla. Hasta el PR 2A el único corte sobre él
 * era `alcanzaA`, que recorta de qué PERSONAS y no de qué EMPRESAS: con alcance `'todos'` —el de
 * `admin_rrhh`, `analista_rrhh` y `auditor`— devuelve true para CUALQUIER id del grupo. Era H2 otra
 * vez, por partida doble:
 *
 *   · `obtenerUrlDescarga` entregaba una URL FIRMADA del PDF de alguien de otra empresa a quien
 *     conociera el par (employeeId, documentoId);
 *   · `crearUrlSubida` entregaba una URL firmada de SUBIDA a la carpeta de alguien de otra empresa,
 *     y `registrarDocumento` colgaba la fila del expediente de esa persona.
 *
 * Migrar las consultas no alcanzaba para la segunda mitad: `crearUrlSubida` no consulta ninguna
 * tabla —solo habla con el bucket—, así que no hay consulta donde poner un filtro. Por eso el corte
 * vive en `exigir`, que resuelve la persona con `empresaDelColaborador` (una lectura ACOTADA de
 * `employees`) y devuelve su empresa. De ahí sale además el `empresa_id` con el que nace el
 * documento: la empresa de la PERSONA, no la de la franja activa. Ver `exigir`.
 */

// `T = unknown` porque `{ ok: true } & unknown` se reduce a `{ ok: true }`: así el caso sin
// payload no necesita un tipo aparte. `Record<string, never>` no sirve: su índice choca con `ok`.
type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Permiso, alcance y ÁMBITO. Los tres, en ese orden, antes de tocar el bucket o la base.
 *
 * El tercero es el que faltaba y el que no da ninguna consulta de `rrhh_documentos`: la persona se
 * resuelve con `empresaDelColaborador`, que lee `employees` POR el ámbito. Un `employeeId` de otra
 * empresa muere acá, y de paso queda su `empresaId` —la empresa de la PERSONA— que es con la que
 * nace el documento. Es el mismo molde que `exigir` de `lib/rrhh/expediente-actions.ts`.
 *
 * El mensaje es el mismo que el del alcance a propósito: distinguir «no es de tu empresa» de «no es
 * de tu equipo» confirma que esa persona existe.
 *
 * NO llama a `motivoSinEmpresaActiva`: lo hacen las tres acciones que ESCRIBEN, cada una por su
 * cuenta. Ponerlo acá rompería `obtenerUrlDescarga`, que es una lectura y en consolidado tiene que
 * seguir funcionando: la franja dice «solo lectura», no «nada».
 */
async function exigir(employeeId: string, borrado = false): Promise<
  { ok: false; error: string } | { ok: true; email: string; ambito: Ambito; empresaId: string }
> {
  const { email, perms, alcance, ambito } = await requireRrhhPerms()
  if (borrado ? !perms.canDelete : !perms.canEdit) {
    return { ok: false as const, error: 'No tienes permiso para modificar documentos' }
  }
  if (!alcanzaA(alcance, employeeId)) {
    return { ok: false as const, error: 'Ese colaborador está fuera de tu alcance' }
  }
  const empresa = await empresaDelColaborador(clienteConAmbito(ambito), employeeId)
  if (!empresa.ok) return { ok: false as const, error: 'Ese colaborador está fuera de tu alcance' }
  return { ok: true as const, email, ambito, empresaId: empresa.empresaId }
}

export async function crearUrlSubida(
  employeeId: string,
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<Resultado<{ path: string; url: string; token: string }>> {
  const permitido = await exigir(employeeId)
  if (!permitido.ok) return permitido

  // No toca tablas, pero firma una URL de Storage: si el consolidado la dejara pasar, la persona
  // subiría el archivo y recién fallaría al registrarlo, dejando un objeto huérfano en el bucket.
  // Mismo razonamiento —y mismo comentario— que `crearUrlSubidaBoleta`.
  const sinEmpresa = motivoSinEmpresaActiva(permitido.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const valido = validarDocumento(nombre, tipoMime, bytes)
  if (!valido.ok) return { ok: false, error: valido.error }

  // El path lo decide el SERVIDOR, no el cliente. Es la primera mitad de la defensa (a): si el
  // cliente propusiera el path, la comprobación de pertenencia sería teatro.
  const path = rutaDocumento(employeeId, nombre, randomUUID())

  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) {
    return { ok: false, error: `No se pudo preparar la subida: ${error?.message ?? 'sin datos'}` }
  }
  return { ok: true, path, url: data.signedUrl, token: data.token }
}

/**
 * La tarea a la que se quiere colgar un documento, comprobada. Se lee POR el ámbito (una tarea de
 * otra empresa no sale) y se exige que su proceso sea de `employeeId` y que la tarea sea `subida`.
 * Un mismo mensaje para «no existe» y «es de otro»: distinguirlos confirmaría que existe.
 */
async function tareaDeSubida(
  ambito: Ambito,
  employeeId: string,
  tareaId: string,
): Promise<{ ok: true; tipoDocumento: string; datoRequerido: CampoAfiliacion | '' } | { ok: false; error: string }> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_proceso_tareas', 'clase,tipo_documento,dato_requerido,proceso:rrhh_procesos(employee_id)')
    .eq('id', tareaId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la tarea: ${error.message}` }

  type Proceso = { employee_id: string }
  const fila = data as unknown as {
    clase: string; tipo_documento: string | null; dato_requerido?: string | null
    proceso: Proceso | Proceso[] | null
  } | null
  const proceso = Array.isArray(fila?.proceso) ? fila?.proceso[0] : fila?.proceso
  if (!fila || proceso?.employee_id !== employeeId) {
    return { ok: false, error: 'Esa tarea no existe o no es de este colaborador' }
  }
  if (fila.clase !== 'subida' || !fila.tipo_documento) {
    return { ok: false, error: 'Esa tarea no pide un documento' }
  }
  const dato = fila.dato_requerido
  return {
    ok: true,
    tipoDocumento: fila.tipo_documento,
    datoRequerido: dato === 'num_ihss' || dato === 'num_rap' ? dato : '',
  }
}

/** Los números de afiliación que una tarea de subida puede exigir; viven en `rrhh_expediente`. */
type CampoAfiliacion = 'num_ihss' | 'num_rap'
const MAX_AFILIACION = 30

/**
 * El número que acompaña al documento, comprobado contra lo que la TAREA pide (el cliente no decide
 * qué campo se escribe). Recortado, no vacío y de a lo sumo 30 caracteres.
 */
function validarAfiliacion(
  pedido: CampoAfiliacion,
  dato: { campo: CampoAfiliacion; valor: string } | undefined,
): { ok: true; valor: string } | { ok: false; error: string } {
  const valor = typeof dato?.valor === 'string' ? dato.valor.trim() : ''
  if (!valor) return { ok: false, error: 'Escribe el número de afiliación' }
  if (dato?.campo !== pedido) return { ok: false, error: 'El número de afiliación no corresponde a esta tarea' }
  if (valor.length > MAX_AFILIACION) {
    return { ok: false, error: `El número de afiliación no puede pasar de ${MAX_AFILIACION} caracteres` }
  }
  return { ok: true, valor }
}

export async function registrarDocumento(
  employeeId: string,
  datos: {
    storagePath: string
    nombreOriginal: string
    tipoMime: string
    bytes: number
    tipo: string
    fechaEmision?: string | null
    fechaVencimiento?: string | null
    notas?: string
    /** La tarea de subida de un proceso que este documento cumple. Ver `tareaDeSubida`. */
    procesoTareaId?: string
    /**
     * El número que pide la tarea (IHSS o RAP). Solo cuenta si la TAREA lo exige: el servidor decide
     * qué campo se escribe y lo guarda en `rrhh_expediente` antes de crear el documento.
     */
    datoRequerido?: { campo: CampoAfiliacion; valor: string }
  },
): Promise<Resultado<{ id: string }>> {
  const permitido = await exigir(employeeId)
  if (!permitido.ok) return permitido

  // En consolidado no se escribe, y va antes de preguntarle nada al bucket.
  const sinEmpresa = motivoSinEmpresaActiva(permitido.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  // (a) La forma del path y su pertenencia. Se comprueba ANTES de tocar Storage: no tiene
  // sentido pedirle al bucket información sobre un path que ya sabemos que no es válido.
  if (!formaValidaDePath(datos.storagePath)) {
    return { ok: false, error: 'La ruta del archivo no tiene una forma válida' }
  }
  if (!perteneceAlColaborador(datos.storagePath, employeeId)) {
    return { ok: false, error: 'La ruta del archivo no pertenece a este colaborador' }
  }

  // Si el documento cumple una tarea de un proceso, el servidor comprueba que la tarea es de ESTE
  // colaborador y de clase `subida`, y de ella toma el tipo: el que mande el cliente no cuenta.
  let tipo = datos.tipo
  let procesoTareaId: string | null = null
  let afiliacion: { campo: CampoAfiliacion; valor: string } | null = null
  if (datos.procesoTareaId) {
    const tarea = await tareaDeSubida(permitido.ambito, employeeId, datos.procesoTareaId)
    if (!tarea.ok) return tarea
    tipo = tarea.tipoDocumento
    procesoTareaId = datos.procesoTareaId
    // Si la tarea exige un número, se valida ANTES de tocar el bucket o la base.
    if (tarea.datoRequerido) {
      const v = validarAfiliacion(tarea.datoRequerido, datos.datoRequerido)
      if (!v.ok) return v
      afiliacion = { campo: tarea.datoRequerido, valor: v.valor }
    }
  }

  // El tipo de los documentos firmados electrónicamente lo pone solo el flujo de firma.
  if (tipo === TIPO_SOLO_FIRMA) {
    return { ok: false, error: 'Ese tipo de documento lo crea la firma electrónica y no se puede subir a mano' }
  }

  const valido = validarDocumento(datos.nombreOriginal, datos.tipoMime, datos.bytes)
  if (!valido.ok) return { ok: false, error: valido.error }

  // (b) El objeto real del bucket, no lo que dijo el navegador.
  const verificado = await verificarObjetoSubido(datos.storagePath, datos.bytes, datos.tipoMime)
  if (!verificado.ok) return { ok: false, error: verificado.error }

  // El número va ANTES que el documento: si el expediente falla se avisa y no queda un documento
  // colgado que cierre la tarea sin su número. Si el que falla después es el documento, el número ya
  // guardado es un dato válido de la persona y la subida se puede repetir sin perder nada.
  // `rrhh_expediente` no tiene `empresa_id`: la persona ya pasó por el ámbito en `exigir`.
  if (afiliacion) {
    const { error: errorExpediente } = await getSupabase()
      .from('rrhh_expediente')
      .upsert(
        { employee_id: employeeId, [afiliacion.campo]: afiliacion.valor, actualizado_por_email: permitido.email },
        { onConflict: 'employee_id' },
      )
    if (errorExpediente) {
      return { ok: false, error: `No se pudo guardar el número de afiliación: ${errorExpediente.message}` }
    }
  }

  // La empresa del documento es la de la PERSONA —la que resolvió `exigir` leyendo `employees` con
  // ámbito—, NO la activa de la franja. No es un matiz: el chequeo 4 del verificador de la
  // migración exige que `rrhh_documentos.empresa_id` sea el de su `employee_id`, y nada en la base
  // lo sostiene (no hay clave foránea compuesta). Con `insertar` —que pone la empresa activa— una
  // franja en AISA sobre una persona de MPL dejaría una fila que MPL no ve ni puede borrar y que
  // AISA sí: invisible para quien le toca y visible para quien no.
  const { error, data } = await clienteConAmbito(permitido.ambito)
    .insertarEnEmpresa('rrhh_documentos', permitido.empresaId, {
      employee_id: employeeId,
      tipo,
      ...(procesoTareaId ? { proceso_tarea_id: procesoTareaId } : {}),
      storage_path: datos.storagePath,
      nombre_original: datos.nombreOriginal,
      tipo_mime: datos.tipoMime,
      tamano_bytes: datos.bytes,
      fecha_emision: datos.fechaEmision ?? null,
      fecha_vencimiento: datos.fechaVencimiento ?? null,
      subido_por_email: permitido.email,
      notas: datos.notas ?? '',
    })

  const creado = data[0] as { id: string } | undefined
  if (error || !creado) {
    return { ok: false, error: `No se pudo registrar el documento: ${error ?? 'sin datos'}` }
  }
  revalidar()
  return { ok: true, id: creado.id }
}

/**
 * Borra el documento: primero la fila, después el objeto.
 *
 * Ese orden importa. Si se borrara primero el objeto y fallara la fila, quedaría un registro
 * apuntando a un archivo inexistente — y la interfaz mostraría un documento que no se puede
 * abrir. Al revés, si falla el borrado del objeto queda un huérfano en el bucket: invisible,
 * inofensivo y recuperable. Entre las dos inconsistencias posibles, se elige la que no miente al
 * usuario.
 */
export async function eliminarDocumento(
  employeeId: string,
  documentoId: string,
): Promise<Resultado> {
  const permitido = await exigir(employeeId, true)
  if (!permitido.ok) return permitido

  // Borrar es escribir: en consolidado tampoco.
  const sinEmpresa = motivoSinEmpresaActiva(permitido.ambito)
  if (sinEmpresa) return { ok: false, error: sinEmpresa }

  const sb = getSupabase()
  const db = clienteConAmbito(permitido.ambito)

  // Se relee el path de la BASE en vez de recibirlo del cliente: así el borrado nunca puede
  // apuntar a un objeto que el cliente eligió. Y se relee CON ámbito: un documento de otra empresa
  // no llega ni a leerse, así que su `storage_path` no puede acabar en un `storage.remove`.
  const { data, error: errorLectura } = await db
    .tabla('rrhh_documentos', 'storage_path,employee_id,tramite_id')
    .eq('id', documentoId)
    .maybeSingle()
  if (errorLectura) return { ok: false, error: errorLectura.message }
  if (!data) return { ok: false, error: 'El documento ya no existe' }

  const fila = data as { storage_path: string; employee_id: string; tramite_id?: string | null }
  if (fila.employee_id !== employeeId) {
    return { ok: false, error: 'El documento no pertenece a ese colaborador' }
  }
  // Un documento de un trámite (la constancia emitida, el adjunto de una solicitud) es su registro:
  // no se borra desde la ficha, esté el trámite como esté. Va ANTES del delete para que un 23503 de
  // un trámite no se traduzca abajo como la constancia de una amonestación.
  if (fila.tramite_id) {
    return { ok: false, error: 'Ese documento es de un trámite: se gestiona desde Trámites' }
  }

  // `borrarConCodigo` y no `borrar`: el 23503 de abajo se pierde si el SQLSTATE se colapsa a un
  // mensaje. El delete va acotado por id Y por empresa, y cuenta las filas tocadas.
  const { error: errorBorrado, codigo } = await db
    .borrarConCodigo('rrhh_documentos', documentoId, 'Ese documento')
  if (errorBorrado) {
    // ── Un documento puede ser la EVIDENCIA de otra cosa ──
    // La constancia de una amonestación escrita o de una suspensión se referencia con
    // `on delete restrict` a propósito: sin ella la amonestación no sostiene nada, y en Honduras es
    // el documento el que sostiene un despido con causa justificada. Postgres devuelve 23503
    // (violación de clave foránea) y sin esta traducción el usuario vería el nombre de un
    // constraint en vez de una frase.
    if (codigo === '23503') {
      return {
        ok: false,
        error: 'Ese documento es la constancia de una amonestación y no se puede borrar. Si la ' +
          'amonestación se registró por error, hay que corregirla primero.',
      }
    }
    return { ok: false, error: errorBorrado }
  }

  const { error: errorObjeto } = await sb.storage.from(BUCKET).remove([fila.storage_path])
  if (errorObjeto) {
    // El registro ya no está, así que para el usuario el documento se fue. Se avisa por consola
    // porque el huérfano en el bucket es trabajo de limpieza, no un error que deba interrumpir.
    console.error(`[rrhh] documento ${documentoId} borrado en BD pero no en el bucket:`, errorObjeto.message)
  }
  revalidar()
  return { ok: true }
}

/** URL firmada para abrir un documento. Vive 60 segundos: el bucket es privado. */
export async function obtenerUrlDescarga(
  employeeId: string,
  documentoId: string,
): Promise<Resultado<{ url: string }>> {
  const { perms, alcance, ambito } = await requireRrhhPerms()
  void perms
  if (!alcanzaA(alcance, employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  // Acá el ámbito NO pasa por `exigir`: esta acción no exige permiso de edición (bajar un documento
  // que ya se puede ver no es modificar nada) y no necesita resolver la persona, porque el
  // documento lleva su propia empresa. El corte está donde tiene que estar —en la consulta—, así
  // que el `storage_path` de otra empresa no sale de la base y no hay URL que firmar.
  //
  // Es la mitad de H2 que vivía acá: `alcanzaA(alcance, employeeId)` con alcance 'todos' pasa para
  // cualquier id, así que quien conociera el par (employeeId, documentoId) de otra empresa se
  // llevaba un enlace firmado del PDF. No era una lista que se pudiera recorrer; los uuid de
  // documentos sí circulan en la ficha.
  const { data } = await clienteConAmbito(ambito)
    .tabla('rrhh_documentos', 'storage_path,employee_id,tramite_id')
    .eq('id', documentoId)
    .maybeSingle()
  const fila = data as { storage_path: string; employee_id: string; tramite_id?: string | null } | null
  // Uno de un trámite se baja desde Trámites, donde se comprueba quién lo pidió y el sueldo.
  if (!fila || fila.employee_id !== employeeId || fila.tramite_id) {
    return { ok: false, error: 'El documento no existe' }
  }

  const url = await urlDeDescarga(fila.storage_path)
  if (!url) return { ok: false, error: 'No se pudo generar el enlace de descarga' }
  return { ok: true, url }
}
