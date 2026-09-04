'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import { validarDocumento } from './documentos'
import { BUCKET, verificarObjetoSubido } from './documentos-server'
import { urlDeArchivoDeEmpresa } from './archivos-server'
import {
  VISIBILIDADES, formaValidaDePathEmpresa, rutaArchivoEmpresa, type Visibilidad,
} from './archivos'

const revalidar = () => revalidatePath('/portales/rrhh', 'layout')

type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }

/**
 * Escrituras de los archivos de la empresa.
 *
 * ── Quién puede ──
 * Publicar para los 44 es un acto de RRHH, no de una jefatura: todas las escrituras exigen
 * `canEdit` Y alcance de toda la empresa. Es el mismo par que exige el envío masivo de avisos, y
 * por el mismo motivo — una jefatura con permiso de editar administra a SU equipo, no la
 * documentación de la compañía.
 *
 * ── El flujo del archivo ──
 * El mismo de los documentos del expediente: URL firmada, el navegador sube directo al bucket, y
 * recién entonces se registra la fila, con las dos comprobaciones de siempre (la forma del path y
 * el objeto real). Lo único distinto es el espacio de nombres, que es disjunto por construcción.
 */
async function exigirRrhh() {
  const { email, perms, alcance } = await requireRrhhPerms()
  if (!perms.canEdit) {
    return { ok: false as const, error: 'No tenés permiso para administrar los archivos' }
  }
  if (alcance.tipo !== 'todos') {
    return {
      ok: false as const,
      error: 'Los archivos de la empresa los administra Recursos Humanos',
    }
  }
  return { ok: true as const, email }
}

// ── Carpetas ────────────────────────────────────────────────────────────────────

export async function crearCarpeta(datos: {
  nombre: string
  descripcion?: string
  visiblePara?: Visibilidad
}): Promise<Resultado<{ id: string }>> {
  const permitido = await exigirRrhh()
  if (!permitido.ok) return permitido

  const nombre = datos.nombre.trim()
  if (!nombre) return { ok: false, error: 'La carpeta necesita un nombre' }

  const visible = datos.visiblePara ?? 'todos'
  if (!VISIBILIDADES.includes(visible)) {
    return { ok: false, error: 'Esa visibilidad no existe' }
  }

  const { data, error } = await getSupabase()
    .from('rrhh_carpetas_archivo')
    .insert({ nombre, descripcion: datos.descripcion?.trim() ?? '', visible_para: visible })
    .select('id')
    .maybeSingle()

  if (error) {
    // 23505 es la violación del índice único sobre el nombre normalizado. Se traduce en vez de
    // mostrar el error de Postgres: quien lo lee necesita saber que YA existe esa carpeta, no el
    // nombre del índice.
    return {
      ok: false,
      error: error.code === '23505'
        ? `Ya existe una carpeta que se llama así (los acentos y las mayúsculas no la hacen distinta)`
        : `No se pudo crear la carpeta: ${error.message}`,
    }
  }
  if (!data) return { ok: false, error: 'No se pudo crear la carpeta' }

  revalidar()
  return { ok: true, id: (data as { id: string }).id }
}

export async function actualizarCarpeta(
  id: string,
  datos: { nombre?: string; descripcion?: string; visiblePara?: Visibilidad; activo?: boolean },
): Promise<Resultado> {
  const permitido = await exigirRrhh()
  if (!permitido.ok) return permitido

  if (datos.visiblePara !== undefined && !VISIBILIDADES.includes(datos.visiblePara)) {
    return { ok: false, error: 'Esa visibilidad no existe' }
  }
  if (datos.nombre !== undefined && !datos.nombre.trim()) {
    return { ok: false, error: 'La carpeta necesita un nombre' }
  }

  const { error } = await getSupabase()
    .from('rrhh_carpetas_archivo')
    .update({
      ...(datos.nombre !== undefined ? { nombre: datos.nombre.trim() } : {}),
      ...(datos.descripcion !== undefined ? { descripcion: datos.descripcion.trim() } : {}),
      ...(datos.visiblePara !== undefined ? { visible_para: datos.visiblePara } : {}),
      ...(datos.activo !== undefined ? { activo: datos.activo } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)

  if (error) {
    return {
      ok: false,
      error: error.code === '23505'
        ? 'Ya existe otra carpeta con ese nombre'
        : `No se pudo actualizar la carpeta: ${error.message}`,
    }
  }
  revalidar()
  return { ok: true }
}

/**
 * Borra una carpeta VACÍA.
 *
 * La clave foránea es `restrict`, así que la base rechaza borrar una con archivos adentro. Se
 * traduce el código 23503 a una frase: sin eso, quien intente borrarla ve un error de constraint
 * que no dice qué hacer. Para archivarla sin perder nada está `activo: false`.
 */
export async function eliminarCarpeta(id: string): Promise<Resultado> {
  const { perms, alcance } = await requireRrhhPerms()
  if (!perms.canDelete) return { ok: false, error: 'No tenés permiso para eliminar carpetas' }
  if (alcance.tipo !== 'todos') {
    return { ok: false, error: 'Los archivos de la empresa los administra Recursos Humanos' }
  }

  const { error } = await getSupabase().from('rrhh_carpetas_archivo').delete().eq('id', id)
  if (error) {
    return {
      ok: false,
      error: error.code === '23503'
        ? 'Esa carpeta todavía tiene archivos. Borralos primero, o desactivala para esconderla ' +
          'sin perder nada.'
        : `No se pudo eliminar la carpeta: ${error.message}`,
    }
  }
  revalidar()
  return { ok: true }
}

// ── Archivos ────────────────────────────────────────────────────────────────────

export async function crearUrlSubidaDeEmpresa(
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<Resultado<{ path: string; url: string; token: string }>> {
  const permitido = await exigirRrhh()
  if (!permitido.ok) return permitido

  const valido = validarDocumento(nombre, tipoMime, bytes)
  if (!valido.ok) return { ok: false, error: valido.error }

  // El path lo decide el SERVIDOR. Si lo propusiera el cliente, comprobar su forma sería teatro.
  const path = rutaArchivoEmpresa(nombre, randomUUID())

  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) {
    return { ok: false, error: `No se pudo preparar la subida: ${error?.message ?? 'sin datos'}` }
  }
  return { ok: true, path, url: data.signedUrl, token: data.token }
}

export async function registrarArchivoDeEmpresa(datos: {
  carpetaId: string
  storagePath: string
  nombreOriginal: string
  tipoMime: string
  bytes: number
  descripcion?: string
}): Promise<Resultado<{ id: string }>> {
  const permitido = await exigirRrhh()
  if (!permitido.ok) return permitido

  // (a) La forma del path. Con el prefijo literal `empresa/`, una ruta del expediente de una
  // persona no pasa de acá — y por lo tanto este camino no puede escribir en su carpeta.
  if (!formaValidaDePathEmpresa(datos.storagePath)) {
    return { ok: false, error: 'La ruta del archivo no tiene una forma válida' }
  }

  const valido = validarDocumento(datos.nombreOriginal, datos.tipoMime, datos.bytes)
  if (!valido.ok) return { ok: false, error: valido.error }

  // (b) El objeto real del bucket, no lo que declaró el navegador.
  const verificado = await verificarObjetoSubido(datos.storagePath, datos.bytes, datos.tipoMime)
  if (!verificado.ok) return { ok: false, error: verificado.error }

  const { data, error } = await getSupabase()
    .from('rrhh_archivos')
    .insert({
      carpeta_id: datos.carpetaId,
      storage_path: datos.storagePath,
      nombre_original: datos.nombreOriginal,
      tipo_mime: datos.tipoMime,
      tamano_bytes: datos.bytes,
      descripcion: datos.descripcion?.trim() ?? '',
      subido_por_email: permitido.email,
    })
    .select('id')
    .maybeSingle()

  if (error || !data) {
    return { ok: false, error: `No se pudo registrar el archivo: ${error?.message ?? 'sin datos'}` }
  }
  revalidar()
  return { ok: true, id: (data as { id: string }).id }
}

/**
 * Borra el archivo: primero la fila, después el objeto.
 *
 * Mismo orden y mismo motivo que `eliminarDocumento`. Si se borrara primero el objeto y fallara la
 * fila, quedaría un registro apuntando a un archivo que no existe y la pantalla mostraría algo que
 * no se puede abrir. Al revés queda un huérfano en el bucket: invisible, inofensivo y recuperable.
 */
export async function eliminarArchivoDeEmpresa(id: string): Promise<Resultado> {
  const { perms, alcance } = await requireRrhhPerms()
  if (!perms.canDelete) return { ok: false, error: 'No tenés permiso para eliminar archivos' }
  if (alcance.tipo !== 'todos') {
    return { ok: false, error: 'Los archivos de la empresa los administra Recursos Humanos' }
  }

  const sb = getSupabase()
  const { data } = await sb.from('rrhh_archivos').select('storage_path').eq('id', id).maybeSingle()
  const path = (data as { storage_path: string } | null)?.storage_path ?? null

  const { error } = await sb.from('rrhh_archivos').delete().eq('id', id)
  if (error) return { ok: false, error: `No se pudo eliminar el archivo: ${error.message}` }

  if (path) await sb.storage.from(BUCKET).remove([path])

  revalidar()
  return { ok: true }
}

/** El enlace para abrir un archivo. Vuelve a comprobar la visibilidad de su carpeta. */
export async function abrirArchivoDeEmpresa(id: string): Promise<Resultado<{ url: string }>> {
  const { alcance } = await requireRrhhPerms()

  const url = await urlDeArchivoDeEmpresa(alcance.tipo, id)
  if (!url) {
    return { ok: false, error: 'Ese archivo no existe o no está en una carpeta que puedas ver' }
  }
  return { ok: true, url }
}
