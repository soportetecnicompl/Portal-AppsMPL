'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA } from './alcance'
import { requireRrhhPerms } from './guard'
import {
  formaValidaDePath, perteneceAlColaborador, rutaDocumento, validarDocumento,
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
 */

// `T = unknown` porque `{ ok: true } & unknown` se reduce a `{ ok: true }`: así el caso sin
// payload no necesita un tipo aparte. `Record<string, never>` no sirve: su índice choca con `ok`.
type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

async function exigir(employeeId: string, borrado = false) {
  const { email, perms, alcance } = await requireRrhhPerms()
  if (borrado ? !perms.canDelete : !perms.canEdit) {
    return { ok: false as const, error: 'No tienes permiso para modificar documentos' }
  }
  if (!alcanzaA(alcance, employeeId)) {
    return { ok: false as const, error: 'Ese colaborador está fuera de tu alcance' }
  }
  return { ok: true as const, email }
}

export async function crearUrlSubida(
  employeeId: string,
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<Resultado<{ path: string; url: string; token: string }>> {
  const permitido = await exigir(employeeId)
  if (!permitido.ok) return permitido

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
  },
): Promise<Resultado<{ id: string }>> {
  const permitido = await exigir(employeeId)
  if (!permitido.ok) return permitido

  // (a) La forma del path y su pertenencia. Se comprueba ANTES de tocar Storage: no tiene
  // sentido pedirle al bucket información sobre un path que ya sabemos que no es válido.
  if (!formaValidaDePath(datos.storagePath)) {
    return { ok: false, error: 'La ruta del archivo no tiene una forma válida' }
  }
  if (!perteneceAlColaborador(datos.storagePath, employeeId)) {
    return { ok: false, error: 'La ruta del archivo no pertenece a este colaborador' }
  }

  const valido = validarDocumento(datos.nombreOriginal, datos.tipoMime, datos.bytes)
  if (!valido.ok) return { ok: false, error: valido.error }

  // (b) El objeto real del bucket, no lo que dijo el navegador.
  const verificado = await verificarObjetoSubido(datos.storagePath, datos.bytes, datos.tipoMime)
  if (!verificado.ok) return { ok: false, error: verificado.error }

  const { data, error } = await getSupabase()
    .from('rrhh_documentos')
    .insert({
      employee_id: employeeId,
      tipo: datos.tipo,
      storage_path: datos.storagePath,
      nombre_original: datos.nombreOriginal,
      tipo_mime: datos.tipoMime,
      tamano_bytes: datos.bytes,
      fecha_emision: datos.fechaEmision ?? null,
      fecha_vencimiento: datos.fechaVencimiento ?? null,
      subido_por_email: permitido.email,
      notas: datos.notas ?? '',
    })
    .select('id')
    .maybeSingle()

  if (error || !data) {
    return { ok: false, error: `No se pudo registrar el documento: ${error?.message ?? 'sin datos'}` }
  }
  revalidar()
  return { ok: true, id: (data as { id: string }).id }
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

  const sb = getSupabase()

  // Se relee el path de la BASE en vez de recibirlo del cliente: así el borrado nunca puede
  // apuntar a un objeto que el cliente eligió.
  const { data, error: errorLectura } = await sb
    .from('rrhh_documentos')
    .select('storage_path,employee_id,tramite_id')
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

  const { error: errorBorrado } = await sb.from('rrhh_documentos').delete().eq('id', documentoId)
  if (errorBorrado) {
    // ── Un documento puede ser la EVIDENCIA de otra cosa ──
    // La constancia de una amonestación escrita o de una suspensión se referencia con
    // `on delete restrict` a propósito: sin ella la amonestación no sostiene nada, y en Honduras es
    // el documento el que sostiene un despido con causa justificada. Postgres devuelve 23503
    // (violación de clave foránea) y sin esta traducción el usuario vería el nombre de un
    // constraint en vez de una frase.
    if (errorBorrado.code === '23503') {
      return {
        ok: false,
        error: 'Ese documento es la constancia de una amonestación y no se puede borrar. Si la ' +
          'amonestación se registró por error, hay que corregirla primero.',
      }
    }
    return { ok: false, error: errorBorrado.message }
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
  const { perms, alcance } = await requireRrhhPerms()
  void perms
  if (!alcanzaA(alcance, employeeId)) {
    return { ok: false, error: 'Ese colaborador está fuera de tu alcance' }
  }

  const { data } = await getSupabase()
    .from('rrhh_documentos')
    .select('storage_path,employee_id,tramite_id')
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
