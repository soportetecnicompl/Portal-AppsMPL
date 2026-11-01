import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { BUCKET, verificarObjetoSubido } from '@/lib/rrhh/documentos-server'
import { saneadoDeNombre } from '@/lib/rrhh/documentos'
import { esUuid } from '@/lib/rrhh/tramites/guard-tramites'
import { adjuntoSchema, type Adjunto } from './esquemas'
import { registrarFallo } from './registro'
import { MAX_ADJUNTOS } from './tipos'

/**
 * Los adjuntos de un caso en Storage y en `rrhh_caso_documentos`.
 *
 * ── Anonimato (Ruling 13) ──
 * El objeto es `casos/<uuid>` para TODOS: el uuid lo pone el servidor (`randomUUID()`), sin el
 * nombre del archivo, sin extensión y sin metadata en la URL de subida. El nombre original se guarda
 * solo en un caso con nombre (saneado); en uno anónimo la fila dice `Adjunto N`. La hora de la fila
 * no la escribe la app: `creado_dia` es el default de la base (solo el día).
 *
 * ── Sin huérfanos ──
 * El navegador sube ANTES de reportar. Lo que al final no se registra se borra del bucket, salvo
 * que ya sea de una fila (entonces es de otro caso y jamás se toca) o que no se sepa: si no se pudo
 * leer qué está registrado, o si el INSERT falló (pudo haber quedado), no se borra nada.
 *
 * ── Errores ──
 * Nada de esto lanza ni devuelve el texto de la base o de Storage: cada falla cuenta como un
 * adjunto no guardado y, si fue inesperada, deja solo la etapa en el registro.
 */

const PATH_ADJUNTO = /^casos\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
/**
 * Topes propios: los paths pueden venir del navegador (un reporte fallido, un documento de RRHH), así
 * que el tope no depende de quien llama. Se descartan como mucho 10 objetos y se registran como mucho
 * `MAX_ADJUNTOS` por llamada; lo que pasa del tope cuenta como no guardado.
 */
const MAX_A_DESCARTAR = 10

/** El objeto de un adjunto: `casos/<uuid v4>`. Lanza con cualquier otra cosa. */
export function rutaAdjuntoCaso(uuid: string): string {
  if (!UUID_V4.test(uuid)) throw new Error('El nombre del objeto tiene que ser un uuid v4')
  return `casos/${uuid}`
}

/**
 * De esos paths, los que ya están en `rrhh_caso_documentos`. Lanza (con un mensaje propio) si no se
 * pudo leer: sin saberlo no se registra ni se borra nada. Por rpc (`rrhh_caso_documentos_registrados`,
 * un POST): los paths van en el cuerpo, nunca en una URL que quede en los registros (I2).
 */
async function registrados(paths: readonly string[]): Promise<Set<string>> {
  // Solo se pregunta por pertenencia: una fila de más no cambia nada.
  const { data, error } = await getSupabase().rpc('rrhh_caso_documentos_registrados', { p_paths: [...new Set(paths)] })
  if (error || !Array.isArray(data)) throw new Error('No se pudieron leer los documentos de casos')
  return new Set((data as { storage_path?: unknown }[]).flatMap(f => (typeof f?.storage_path === 'string' ? [f.storage_path] : [])))
}

async function borrar(paths: readonly string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await getSupabase().storage.from(BUCKET).remove([...paths])
  if (error) registrarFallo('adjuntar')
}

/**
 * Borra del bucket esos objetos de adjunto si NINGUNA fila los registra (los de un reporte que no
 * se creó). Solo paths con forma de adjunto; si no se sabe qué está registrado, no borra nada.
 */
export async function descartarAdjuntos(paths: readonly string[]): Promise<void> {
  try {
    const validos = [...new Set(paths.slice(0, MAX_A_DESCARTAR).filter(p => PATH_ADJUNTO.test(p)))]
    if (validos.length === 0) return
    const ya = await registrados(validos)
    await borrar(validos.filter(p => !ya.has(p)))
  } catch {
    registrarFallo('adjuntar')
  }
}

/**
 * Registra los adjuntos ya subidos de un caso. Cada uno tiene que tener forma de adjunto, estar de
 * verdad en el bucket con el tamaño y el tipo declarados, y no estar registrado ya. Lo que sube
 * quien reporta va sin autor; lo que sube RRHH, con el suyo (el CHECK de la base dice lo mismo).
 */
export async function registrarAdjuntos(
  casoId: string,
  adjuntos: readonly Adjunto[],
  subidoPor: 'quien_reporta' | 'rrhh',
  opciones: { conNombre: boolean; autor: string | null },
): Promise<{ guardados: number; fallidos: number }> {
  let guardados = 0
  const total = adjuntos.length
  const autorValido = subidoPor === 'quien_reporta' ? opciones.autor === null : esUuid(opciones.autor)
  if (!esUuid(casoId) || !autorValido) return { guardados, fallidos: total }
  try {
    // adjuntoSchema ya aplica MAX_BYTES y TIPOS_PERMITIDOS (los de validarDocumento), con mensajes
    // que no repiten el nombre del archivo.
    const formados = adjuntos.slice(0, MAX_ADJUNTOS).map(a => {
      const p = adjuntoSchema.safeParse(a)
      return p.success ? p.data : null
    })
    const paths = formados.flatMap(a => (a ? [a.path] : []))
    if (paths.length === 0) return { guardados, fallidos: total }
    const ya = await registrados(paths)

    const vistos = new Set<string>()
    const aBorrar: string[] = []
    for (const [i, a] of formados.entries()) {
      if (!a || vistos.has(a.path) || ya.has(a.path)) continue
      vistos.add(a.path)
      const v = await verificarObjetoSubido(a.path, a.bytes, a.tipoMime)
      if (!v.ok) {
        aBorrar.push(a.path)
        continue
      }
      const { error } = await getSupabase().from('rrhh_caso_documentos').insert({
        caso_id: casoId.toLowerCase(),
        storage_path: a.path,
        nombre: opciones.conNombre ? saneadoDeNombre(a.nombre) : `Adjunto ${i + 1}`,
        tipo_mime: a.tipoMime,
        tamano_bytes: a.bytes,
        subido_por: subidoPor,
        autor_employee_id: opciones.autor === null ? null : opciones.autor.toLowerCase(),
      })
      if (error) registrarFallo('adjuntar')
      else guardados += 1
    }
    await borrar(aBorrar)
  } catch {
    registrarFallo('adjuntar')
  }
  return { guardados, fallidos: total - guardados }
}
