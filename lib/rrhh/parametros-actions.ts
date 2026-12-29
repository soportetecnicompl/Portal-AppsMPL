'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'
import { planDeCarga, type EntradaCarga, type Intencion } from './parametros'

/**
 * Cargar un parámetro legal desde el portal.
 *
 * ── Quién ──
 * `canEdit` **y** alcance 'todos', el mismo par que los catálogos y las políticas. Un parámetro
 * legal no es la fila de nadie: rige el reparto de las incapacidades de las 44 personas, así que
 * no lo carga alguien que sólo alcanza a su equipo.
 *
 * Que esto exista NO cambia de dónde salen los números: los sigue diciendo Recursos Humanos, con la
 * norma citada. Lo único que se quita del medio es el SQL Editor.
 *
 * ── La decisión vive en `planDeCarga` ──
 * Esta acción no elige entre corregir y versionar: ejecuta el plan que le devuelve el módulo puro.
 * Si la regla estuviera acá, no se podría probar sin una base y terminaría duplicada en la
 * pantalla, que es donde la gente la lee.
 */

const RUTA = '/portales/rrhh'
type Resultado = { ok: true } | { ok: false; error: string }

export async function cargarParametroLegal(
  clave: string,
  entrada: EntradaCarga,
  intencion: Intencion,
): Promise<Resultado> {
  const { perms, alcance } = await requireRrhhPerms()

  if (!perms.canEdit || alcance.tipo !== 'todos') {
    return { ok: false, error: 'No tenés permiso para cargar parámetros legales' }
  }

  const sb = getSupabase()

  // La vigencia ABIERTA es la única que se puede tocar. Una cerrada ya rigió: cambiarla
  // recalcularía incapacidades que se pagaron con ese número.
  const { data, error: errorLectura } = await sb
    .from('rrhh_parametros_legales')
    .select('id,valor,vigente_desde')
    .eq('clave', clave)
    .is('vigente_hasta', null)
    .maybeSingle()

  if (errorLectura) return { ok: false, error: `No se pudo leer el parámetro: ${errorLectura.message}` }

  const actual = data as { id: string; valor: number | string | null; vigente_desde: string } | null
  if (!actual) {
    return {
      ok: false,
      error: `No hay una vigencia abierta para "${clave}". Es una clave que el sistema no conoce, ` +
        `o alguien cerró la vigencia a mano.`,
    }
  }

  // PostgREST devuelve `numeric` como string: sin convertir, `valor === null` acertaría pero
  // `planDeCarga` compararía un texto con un número y decidiría por el camino equivocado.
  const valorActual = actual.valor === null ? null : Number(actual.valor)

  const plan = planDeCarga(
    { valor: valorActual, vigente_desde: actual.vigente_desde },
    entrada,
    intencion,
  )
  if (!plan.ok) return { ok: false, error: plan.error }

  const campos = {
    valor: entrada.valor,
    unidad: entrada.unidad,
    fuente: entrada.fuente.trim(),
    nota: entrada.nota.trim(),
  }

  if (plan.plan.modo === 'nueva_vigencia') {
    const { cierraEl, desde } = plan.plan

    // ── El orden, y por qué éste ──
    // El índice `rrhh_parametros_una_vigencia_abierta` sólo admite UNA vigencia abierta por clave,
    // así que insertar primero la rechazaría. Hay que cerrar y después abrir, y eso deja una
    // ventana en la que la clave no tiene vigencia abierta: el motor diría "sin_parametro" para
    // las fechas nuevas. Por eso el insert lleva compensación explícita.
    const { error: errorCierre } = await sb
      .from('rrhh_parametros_legales')
      .update({ vigente_hasta: cierraEl })
      .eq('id', actual.id)
    if (errorCierre) {
      return { ok: false, error: `No se pudo cerrar la vigencia anterior: ${errorCierre.message}` }
    }

    const { error: errorAlta } = await sb
      .from('rrhh_parametros_legales')
      .insert({ clave, ...campos, vigente_desde: desde, vigente_hasta: null })

    if (errorAlta) {
      const { error: errorReapertura } = await sb
        .from('rrhh_parametros_legales')
        .update({ vigente_hasta: null })
        .eq('id', actual.id)

      if (errorReapertura) {
        return {
          ok: false,
          error: `No se pudo abrir la vigencia nueva (${errorAlta.message}) y tampoco reabrir la ` +
            `anterior (${errorReapertura.message}). La clave "${clave}" quedó SIN vigencia ` +
            `abierta: hay que corregirlo a mano antes de registrar incapacidades nuevas.`,
        }
      }
      return { ok: false, error: `No se pudo abrir la vigencia nueva: ${errorAlta.message}` }
    }

    revalidatePath(RUTA, 'layout')
    return { ok: true }
  }

  // Primera carga o corrección: la misma escritura, en su lugar y sin tocar `vigente_desde`.
  const { error } = await sb
    .from('rrhh_parametros_legales')
    .update(campos)
    .eq('id', actual.id)

  if (error) return { ok: false, error: `No se pudo guardar el parámetro: ${error.message}` }

  revalidatePath(RUTA, 'layout')
  return { ok: true }
}
