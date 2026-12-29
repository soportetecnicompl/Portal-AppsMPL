import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { CLAVE_ALERTA_JEFATURA } from './alerta-jefatura'
import { CLAVE_ANTICIPACION, type PoliticaAnticipacion, type UnidadAnticipacion } from './anticipacion'
import type { PoliticaAutoevaluacion } from './autoevaluacion'

/**
 * Las políticas internas de MPL: lo que decide la gerencia, no lo que manda la ley.
 *
 * Viven en `rrhh_politicas`, aparte de `rrhh_parametros_legales`. La migración explica por qué la
 * separación importa; en dos líneas: los parámetros legales salen de un decreto y hay que poder
 * recalcular un período viejo con los de SU época, mientras que una política se aplica al pedir y
 * la gerencia la cambia cuando quiera. Mezclarlas haría que la columna `fuente` mienta en la mitad
 * de las filas.
 *
 * No reciben `Alcance` y es deliberado: una política no es la fila de nadie. Quién puede CAMBIARLA
 * lo decide `politicas-actions.ts`, que exige el mismo permiso que los demás catálogos.
 */

export { CLAVE_ANTICIPACION }
export const CLAVE_AUTOEVALUACION = 'desempeno.autoevaluacion'
export const CLAVE_AUTOEVALUACION_VISIBLE = 'desempeno.autoevaluacion_visible_antes'

export interface Politica {
  clave: string
  /** null = sin configurar. El código NO aplica una política en null: no supone un número. */
  valor: number | null
  unidad: 'dias_habiles' | 'dias_calendario' | 'ninguna'
  etiqueta: string
  descripcion: string
  actualizado_por_email: string
  updated_at: string
}

const COLUMNAS = 'clave,valor,unidad,etiqueta,descripcion,actualizado_por_email,updated_at'

export async function getPoliticas(): Promise<Politica[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_politicas')
    .select(COLUMNAS)
    .order('clave')

  if (error) throw new Error(`No se pudieron leer las políticas: ${error.message}`)
  return ((data ?? []) as unknown as Politica[]).map(p => ({
    ...p,
    valor: p.valor === null ? null : Number(p.valor),
  }))
}

/**
 * La política de anticipación, lista para el motor.
 *
 * ── Falla ABIERTO, y hay que decirlo ──
 * Si la fila no existe —la migración no corrió todavía— devuelve `dias: null`, o sea que no se
 * exige anticipación. Es lo contrario de lo que hace el resto del módulo, donde la duda cierra la
 * puerta, así que conviene el porqué: esta política no protege ningún dato, ordena la
 * planificación. Fallar cerrado significaría que un despliegue a medio migrar deja a 44 personas
 * sin poder pedir vacaciones — una caída de servicio para prevenir un pedido con poca antelación.
 *
 * Una `unidad` que no sea de tiempo ('ninguna', o cualquier valor futuro) cae a días hábiles: es
 * la lectura más estricta de las dos, así que un dato raro no afloja la regla.
 */
export async function getPoliticaAnticipacion(): Promise<PoliticaAnticipacion> {
  const { data, error } = await getSupabase()
    .from('rrhh_politicas')
    .select('valor,unidad')
    .eq('clave', CLAVE_ANTICIPACION)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer la política de anticipación: ${error.message}`)

  const fila = data as { valor: number | string | null; unidad: string } | null
  if (!fila || fila.valor === null) return { dias: null, unidad: 'dias_habiles' }

  const unidad: UnidadAnticipacion =
    fila.unidad === 'dias_calendario' ? 'dias_calendario' : 'dias_habiles'
  return { dias: Number(fila.valor), unidad }
}

/**
 * Con cuántos días disponibles se le avisa a la jefatura, o null si está apagada (sin la fila, vacía o
 * en cero). Nace apagada: el número lo pone Recursos Humanos.
 */
export async function getUmbralAlertaJefatura(): Promise<number | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_politicas')
    .select('valor')
    .eq('clave', CLAVE_ALERTA_JEFATURA)
    .maybeSingle()
  if (error) throw new Error(`No se pudo leer la política de alerta a la jefatura: ${error.message}`)
  const valor = Number((data as { valor: number | string | null } | null)?.valor ?? 0)
  return Number.isFinite(valor) && valor > 0 ? valor : null
}

/**
 * Las dos políticas de la autoevaluación, resueltas a booleano.
 *
 * ── Falla CERRADO, al revés que la anticipación ──
 * Sin las filas —la migración no corrió todavía— devuelve las dos en false. La comparación con la
 * otra política es el punto: la anticipación falla abierto porque cerrarla dejaría a 44 personas
 * sin poder pedir vacaciones, y esa política sólo ordena la planificación. Ésta decide QUIÉN VE la
 * nota que alguien se puso a sí mismo. Ante la duda, no se muestra: una autoevaluación que no se
 * pidió no molesta a nadie, y una que se muestra sin que MPL lo haya decidido no se puede deshacer.
 */
export async function getPoliticaAutoevaluacion(): Promise<PoliticaAutoevaluacion> {
  const { data, error } = await getSupabase()
    .from('rrhh_politicas')
    .select('clave,valor')
    .in('clave', [CLAVE_AUTOEVALUACION, CLAVE_AUTOEVALUACION_VISIBLE])

  if (error) throw new Error(`No se pudo leer la política de autoevaluación: ${error.message}`)

  const filas = (data ?? []) as unknown as { clave: string; valor: number | string | null }[]
  const encendida = (clave: string) => {
    const f = filas.find(x => x.clave === clave)
    return f?.valor !== null && f?.valor !== undefined && Number(f.valor) !== 0
  }

  return {
    activa: encendida(CLAVE_AUTOEVALUACION),
    visibleAntes: encendida(CLAVE_AUTOEVALUACION_VISIBLE),
  }
}
