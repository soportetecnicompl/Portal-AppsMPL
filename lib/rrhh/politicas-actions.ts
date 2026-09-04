'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireRrhhPerms } from './guard'

/**
 * Cambiar una política interna.
 *
 * ── Quién ──
 * `canEdit` **y** alcance 'todos', el mismo par que exigen los demás catálogos. Una política no es
 * la fila de nadie: aplica a las 44 personas, así que no tiene sentido que la cambie alguien que
 * sólo alcanza a su equipo. Con `alcanzaA` no alcanzaría — no hay `employee_id` que comprobar—,
 * por eso la condición es sobre el tipo de alcance.
 *
 * ── Qué se puede cambiar y qué no ──
 * Sólo `valor` y `unidad`. La clave, la etiqueta y la descripción son el CATÁLOGO de políticas que
 * el código conoce por nombre: dejar renombrar una clave desde la pantalla rompería el `eq(clave)`
 * que la lee, en silencio y sin que nada avise.
 */

const RUTA = '/portales/rrhh'
type Resultado = { error: string } | { ok: true }

const UNIDADES = ['dias_habiles', 'dias_calendario', 'ninguna'] as const

export async function guardarPolitica(
  clave: string,
  datos: { valor: number | null; unidad: string },
): Promise<Resultado> {
  const { email, perms, alcance } = await requireRrhhPerms()

  if (!perms.canEdit || alcance.tipo !== 'todos') {
    return { error: 'No tenés permiso para cambiar las políticas' }
  }

  if (!(UNIDADES as readonly string[]).includes(datos.unidad)) {
    return { error: 'Esa unidad no existe' }
  }

  // Un mínimo negativo no significa nada y un número gigante equivale a apagar las vacaciones sin
  // decirlo. El tope es holgado a propósito: no pretende ser una regla, sólo atajar un tecleo.
  const valor = datos.valor
  if (valor !== null && (!Number.isFinite(valor) || valor < 0 || valor > 365)) {
    return { error: 'El valor tiene que ser un número entre 0 y 365, o quedar vacío' }
  }

  // update y no upsert: la fila la siembra la migración. Un upsert crearía una política con una
  // clave inventada desde la pantalla, que nadie leería nunca.
  const { data, error } = await getSupabase()
    .from('rrhh_politicas')
    .update({ valor, unidad: datos.unidad, actualizado_por_email: email })
    .eq('clave', clave)
    .select('clave')
    .maybeSingle()

  if (error) return { error: error.message }
  if (!data) return { error: `No existe la política "${clave}"` }

  revalidatePath(RUTA, 'layout')
  return { ok: true }
}
