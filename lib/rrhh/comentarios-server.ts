import 'server-only'
import { getSupabase } from '@/lib/supabase/server'

/**
 * Los hilos de comentarios de solicitudes, incapacidades y trámites.
 *
 * ── Sobre el alcance ──
 * Estas funciones NO reciben un `Alcance` y no filtran por él, a propósito: se llaman con ids que
 * quien llama ya comprobó. La solicitud llegó de `getSolicitudes(ambito, alcance)` y la incapacidad de
 * `getIncapacidades(alcance)`, así que el filtro de filas ya ocurrió una vez.
 *
 * Es la misma forma que `getIncapacidadesDe`, y por el mismo motivo: volver a filtrar acá pediría
 * un join con employees en cada lectura del hilo para averiguar de quién es la solicitud —dato que
 * quien llama ya tiene— y abriría la puerta a que las dos comprobaciones discrepen.
 *
 * La consecuencia es una regla que hay que respetar: NUNCA llamar a estas funciones con un id que
 * no vino de una consulta con alcance.
 */

export interface Comentario {
  id: string
  autor_email: string
  texto: string
  created_at: string
}

const COLUMNAS = 'id,autor_email,texto,created_at'

/**
 * Techo de comentarios por hilo. Como en el resto del módulo, es para FALLAR FUERTE en vez de
 * truncar: un hilo recortado en silencio se lee igual que uno completo, y la última respuesta
 * —la que decide— es justo la que se perdería.
 */
const LIMITE = 500

/** De quién cuelga el hilo. Ver el check `rrhh_comentarios_un_solo_dueno`. */
type ColumnaDueno = 'solicitud_id' | 'incapacidad_id' | 'tramite_id'

async function leer(columna: ColumnaDueno, id: string): Promise<Comentario[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_comentarios')
    .select(COLUMNAS)
    .eq(columna, id)
    .order('created_at')
    .limit(LIMITE)

  if (error) throw new Error(`No se pudieron leer los comentarios: ${error.message}`)
  const filas = (data ?? []) as unknown as Comentario[]
  if (filas.length >= LIMITE) {
    throw new Error(`El hilo pasa los ${LIMITE} comentarios y quedaría incompleto sin decirlo.`)
  }
  return filas
}

export const getComentariosDeSolicitud = (id: string) => leer('solicitud_id', id)
export const getComentariosDeIncapacidad = (id: string) => leer('incapacidad_id', id)
/** El hilo de UN trámite, con el mismo techo que falla fuerte. Solo con un id ya leído con ámbito. */
export const getComentariosDeTramite = (id: string) => leer('tramite_id', id)

/**
 * Los hilos de VARIAS filas de una vez, agrupados por id.
 *
 * Existe para no hacer N consultas al pintar una bandeja de 40 solicitudes. Un id sin comentarios
 * simplemente no aparece en el Map — quien llama usa `?? []`, que es lo mismo que un hilo vacío.
 */
async function leerVarios(
  columna: ColumnaDueno,
  ids: readonly string[],
): Promise<Map<string, Comentario[]>> {
  const porId = new Map<string, Comentario[]>()
  if (ids.length === 0) return porId

  const { data, error } = await getSupabase()
    .from('rrhh_comentarios')
    .select(`${COLUMNAS},${columna}`)
    .in(columna, [...ids])
    .order('created_at')
    .limit(LIMITE * 10)

  if (error) throw new Error(`No se pudieron leer los comentarios: ${error.message}`)

  for (const fila of (data ?? []) as unknown as (Comentario & Record<string, string | null>)[]) {
    const dueno = fila[columna]
    if (!dueno) continue
    const { [columna]: _, ...comentario } = fila
    const lista = porId.get(dueno)
    if (lista) lista.push(comentario as Comentario)
    else porId.set(dueno, [comentario as Comentario])
  }
  return porId
}

export const getComentariosDeSolicitudes = (ids: readonly string[]) => leerVarios('solicitud_id', ids)
export const getComentariosDeIncapacidades = (ids: readonly string[]) => leerVarios('incapacidad_id', ids)
/**
 * Los hilos de varios trámites. Mismo contrato: solo con ids de trámites ya leídos con ámbito, y
 * solo para quien `puedeVerTramite` (la dueña o RRHH; la jefatura no). Esa comprobación la hace quien
 * llama: ver `getHiloDeTramite` y `getHilosYAdjuntos` en lib/rrhh/tramites/tramites-server.ts.
 * `leerVarios` NO falla al llegar al `max_rows` de PostgREST (1000): `getHilosYAdjuntos` cuenta las
 * filas de cada trozo y falla fuerte ahí.
 */
export const getComentariosDeTramites = (ids: readonly string[]) => leerVarios('tramite_id', ids)

/**
 * Cuántos comentarios tiene cada hilo, para una lista.
 *
 * Existe para no hacer N consultas al pintar una bandeja de 40 solicitudes. Devuelve un Map en vez
 * de una lista porque quien llama pregunta por id.
 */
async function contar(
  columna: ColumnaDueno,
  ids: readonly string[],
): Promise<Map<string, number>> {
  const cuenta = new Map<string, number>()
  if (ids.length === 0) return cuenta

  const { data, error } = await getSupabase()
    .from('rrhh_comentarios')
    .select(columna)
    .in(columna, [...ids])
    .limit(LIMITE * 10)

  if (error) throw new Error(`No se pudieron contar los comentarios: ${error.message}`)
  for (const fila of (data ?? []) as unknown as Record<string, string | null>[]) {
    const id = fila[columna]
    if (id) cuenta.set(id, (cuenta.get(id) ?? 0) + 1)
  }
  return cuenta
}

export const contarComentariosDeSolicitudes = (ids: readonly string[]) => contar('solicitud_id', ids)
export const contarComentariosDeIncapacidades = (ids: readonly string[]) => contar('incapacidad_id', ids)
