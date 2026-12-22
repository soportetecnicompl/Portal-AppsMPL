'use server'
import { revalidatePath } from 'next/cache'
import type { Resultado } from '@/lib/firma/emision'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { claveDesdeTitulo, validarTareaFirma, type EntradaTareaFirma } from './checklist-firmas'
import type { Empresa } from '@/lib/empresas/types'
import { getCatalogoNombres, getCatalogoTextos } from './checklist-firmas-server'

/**
 * Edición de las tareas de firma de la checklist. Solo `admin_rrhh`.
 *
 * `rrhh_plantilla_tareas` es un catálogo GLOBAL (sin empresa_id): se escribe con `getSupabase()`, no con
 * el cliente con ámbito. `updated_at` lo pone el trigger `set_updated_at`: nunca se escribe a mano.
 * Las acciones solo tocan filas de `clase = 'firma'`; las demás tareas de la checklist no se editan acá.
 */

const SOLO_ADMIN = 'Solo el administrador de RRHH puede editar la checklist'
const SIN_PLANTILLA = 'No hay ninguna plantilla PDF activa con ese nombre'
const SIN_TEXTO = 'No hay ninguna plantilla de texto activa con ese código'
const TITULO_REPETIDO = 'Ya hay una tarea con un título parecido en este proceso: cámbiale el título'
const NO_EXISTE = 'Esa tarea no existe o no es de firma'

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Comprueba que el nombre exista entre las plantillas activas. `null` si está bien. */
async function errorDeNombre(nombre: string, empresas: Empresa[]): Promise<string | null> {
  const cat = await getCatalogoNombres(empresas)
  if (!cat.ok) return cat.error
  return cat.nombres.some(n => n.nombre === nombre) ? null : SIN_PLANTILLA
}

/** Valida el documento según el tipo y devuelve las columnas a guardar. */
async function columnasDeDocumento(
  e: EntradaTareaFirma,
  empresas: Empresa[],
): Promise<
  | { ok: true; cols: { plantilla_firma_tipo: string; plantilla_firma_id: null; plantilla_firma_codigo: string | null; plantilla_firma_nombre: string | null } }
  | { ok: false; error: string }
> {
  if (e.plantillaTipo === 'texto') {
    const cat = await getCatalogoTextos(empresas)
    if (!cat.ok) return { ok: false, error: cat.error }
    if (!cat.textos.some(t => t.codigo === e.plantillaCodigo)) return { ok: false, error: SIN_TEXTO }
    return { ok: true, cols: { plantilla_firma_tipo: 'texto', plantilla_firma_id: null, plantilla_firma_codigo: e.plantillaCodigo, plantilla_firma_nombre: null } }
  }
  const falloNombre = await errorDeNombre(e.plantillaNombre, empresas)
  if (falloNombre) return { ok: false, error: falloNombre }
  return { ok: true, cols: { plantilla_firma_tipo: 'pdf', plantilla_firma_id: null, plantilla_firma_codigo: null, plantilla_firma_nombre: e.plantillaNombre } }
}

/** Lee la fila y confirma que es de firma. `null` si está bien. */
async function errorDeFila(id: string): Promise<string | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_plantilla_tareas')
    .select('id,clase')
    .eq('id', id)
    .maybeSingle()
  if (error) return `No se pudo leer la tarea: ${error.message}`
  const fila = data as { clase?: string } | null
  return fila && fila.clase === 'firma' ? null : NO_EXISTE
}

export async function crearTareaFirma(entrada: unknown): Promise<Resultado<{ id: string }>> {
  const ctx = await requireRrhhPerms()
  if (ctx.perms.role !== 'admin_rrhh') return { ok: false, error: SOLO_ADMIN }
  try {
    const v = validarTareaFirma(entrada)
    if (!v.ok) return v
    const e: EntradaTareaFirma = v.valor

    const clave = claveDesdeTitulo(e.titulo)
    if (!clave) return { ok: false, error: 'El título debe tener al menos una letra o un número.' }

    const doc = await columnasDeDocumento(e, ctx.empresas)
    if (!doc.ok) return { ok: false, error: doc.error }

    const { data, error } = await getSupabase()
      .from('rrhh_plantilla_tareas')
      .insert({
        tipo_proceso: e.tipo,
        carril: e.carril,
        clase: 'firma',
        clave,
        titulo: e.titulo,
        descripcion: e.descripcion,
        orden: e.orden,
        obligatoria: e.obligatoria,
        bloquea_cierre: e.bloqueaCierre,
        ticket_type: '',
        tipo_documento: '',
        ...doc.cols,
        activo: true,
      })
      .select('id')
      .maybeSingle()
    if (error) {
      if ((error as { code?: string }).code === '23505') return { ok: false, error: TITULO_REPETIDO }
      return { ok: false, error: `No se pudo crear la tarea: ${error.message}` }
    }
    const id = (data as { id?: string } | null)?.id
    if (!id) return { ok: false, error: 'No se pudo crear la tarea.' }

    revalidatePath('/portales/rrhh', 'layout')
    return { ok: true, id }
  } catch (e) {
    return { ok: false, error: mensaje(e) }
  }
}

/**
 * `clave` y `tipo_proceso` no cambian nunca: el `tipo` de la entrada se valida pero se ignora, y el
 * título puede cambiar sin tocar la clave (las solicitudes y el verificador la usan como identidad).
 */
export async function actualizarTareaFirma(id: string, entrada: unknown): Promise<Resultado> {
  const ctx = await requireRrhhPerms()
  if (ctx.perms.role !== 'admin_rrhh') return { ok: false, error: SOLO_ADMIN }
  try {
    if (typeof id !== 'string' || !id) return { ok: false, error: NO_EXISTE }
    const v = validarTareaFirma(entrada)
    if (!v.ok) return v
    const e = v.valor

    const falloFila = await errorDeFila(id)
    if (falloFila) return { ok: false, error: falloFila }
    const doc = await columnasDeDocumento(e, ctx.empresas)
    if (!doc.ok) return { ok: false, error: doc.error }

    const { error } = await getSupabase()
      .from('rrhh_plantilla_tareas')
      .update({
        carril: e.carril,
        titulo: e.titulo,
        descripcion: e.descripcion,
        orden: e.orden,
        obligatoria: e.obligatoria,
        bloquea_cierre: e.bloqueaCierre,
        ...doc.cols,
      })
      .eq('id', id)
      .eq('clase', 'firma')
    if (error) return { ok: false, error: `No se pudo guardar la tarea: ${error.message}` }

    revalidatePath('/portales/rrhh', 'layout')
    return { ok: true }
  } catch (e) {
    return { ok: false, error: mensaje(e) }
  }
}

export async function cambiarActivaTareaFirma(id: string, activo: boolean): Promise<Resultado> {
  const ctx = await requireRrhhPerms()
  if (ctx.perms.role !== 'admin_rrhh') return { ok: false, error: SOLO_ADMIN }
  try {
    if (typeof id !== 'string' || !id) return { ok: false, error: NO_EXISTE }
    if (typeof activo !== 'boolean') return { ok: false, error: 'Valor inválido.' }

    const falloFila = await errorDeFila(id)
    if (falloFila) return { ok: false, error: falloFila }

    const { error } = await getSupabase()
      .from('rrhh_plantilla_tareas')
      .update({ activo })
      .eq('id', id)
      .eq('clase', 'firma')
    if (error) return { ok: false, error: `No se pudo guardar la tarea: ${error.message}` }

    revalidatePath('/portales/rrhh', 'layout')
    return { ok: true }
  } catch (e) {
    return { ok: false, error: mensaje(e) }
  }
}
