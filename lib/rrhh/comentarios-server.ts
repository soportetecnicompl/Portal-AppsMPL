import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'

/**
 * Los hilos de comentarios de solicitudes, incapacidades y trámites.
 *
 * ── Sobre la empresa y sobre el alcance: son dos filtros distintos ──
 * Todas reciben el `Ambito` y filtran por `empresa_id`, que `rrhh_comentarios` lleva en su propia
 * columna (como el resto de las tablas de tenant). Es el filtro que impide el cruce entre empresas,
 * y va SIEMPRE: pedir el hilo de una solicitud de otra empresa devuelve [], aunque se sepa su id.
 *
 * El filtro por padre (`solicitud_id`, `incapacidad_id`, `tramite_id`) se queda ADEMÁS: dice de qué
 * hilo es cada comentario. Uno no reemplaza al otro. La tabla es polimórfica —el padre real es el
 * que venga con valor—, y resolver el padre en cada consulta para saber la empresa era el camino
 * especial que este diseño ya aprendió a evitar: por eso la empresa es una columna, no un JOIN.
 *
 * Lo que estas funciones NO reciben es un `Alcance` (qué PERSONAS puede ver quien llama): se llaman
 * con ids que quien llama ya comprobó. La solicitud llegó de `getSolicitudes(ambito, alcance)` y la
 * incapacidad de `getIncapacidades(ambito, alcance)`, así que el filtro de filas por persona ya
 * ocurrió una vez. Volver a filtrarlo acá pediría un join con employees en cada lectura del hilo
 * para averiguar de quién es la solicitud —dato que quien llama ya tiene— y abriría la puerta a que
 * las dos comprobaciones discrepen.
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

async function leer(ambito: Ambito, columna: ColumnaDueno, id: string): Promise<Comentario[]> {
  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_comentarios', COLUMNAS)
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

export const getComentariosDeSolicitud = (ambito: Ambito, id: string) => leer(ambito, 'solicitud_id', id)
export const getComentariosDeIncapacidad = (ambito: Ambito, id: string) => leer(ambito, 'incapacidad_id', id)
/** El hilo de UN trámite, con el mismo techo que falla fuerte. Solo con un id ya leído con ámbito. */
export const getComentariosDeTramite = (ambito: Ambito, id: string) => leer(ambito, 'tramite_id', id)

/**
 * Los hilos de VARIAS filas de una vez, agrupados por id.
 *
 * Existe para no hacer N consultas al pintar una bandeja de 40 solicitudes. Un id sin comentarios
 * simplemente no aparece en el Map — quien llama usa `?? []`, que es lo mismo que un hilo vacío.
 */
async function leerVarios(
  ambito: Ambito,
  columna: ColumnaDueno,
  ids: readonly string[],
): Promise<Map<string, Comentario[]>> {
  const porId = new Map<string, Comentario[]>()
  if (ids.length === 0) return porId

  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_comentarios', `${COLUMNAS},${columna}`)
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

export const getComentariosDeSolicitudes = (ambito: Ambito, ids: readonly string[]) =>
  leerVarios(ambito, 'solicitud_id', ids)
export const getComentariosDeIncapacidades = (ambito: Ambito, ids: readonly string[]) =>
  leerVarios(ambito, 'incapacidad_id', ids)
/**
 * Los hilos de varios trámites. Mismo contrato: solo con ids de trámites ya leídos con ámbito, y
 * solo para quien `puedeVerTramite` (la dueña o RRHH; la jefatura no). Esa comprobación la hace quien
 * llama: ver `getHiloDeTramite` y `getHilosYAdjuntos` en lib/rrhh/tramites/tramites-server.ts.
 * `leerVarios` NO falla al llegar al `max_rows` de PostgREST (1000): `getHilosYAdjuntos` cuenta las
 * filas de cada trozo y falla fuerte ahí.
 */
export const getComentariosDeTramites = (ambito: Ambito, ids: readonly string[]) =>
  leerVarios(ambito, 'tramite_id', ids)

/**
 * Cuántos comentarios tiene cada hilo, para una lista.
 *
 * Existe para no hacer N consultas al pintar una bandeja de 40 solicitudes. Devuelve un Map en vez
 * de una lista porque quien llama pregunta por id.
 */
async function contar(
  ambito: Ambito,
  columna: ColumnaDueno,
  ids: readonly string[],
): Promise<Map<string, number>> {
  const cuenta = new Map<string, number>()
  if (ids.length === 0) return cuenta

  const { data, error } = await clienteConAmbito(ambito)
    .tabla('rrhh_comentarios', columna)
    .in(columna, [...ids])
    .limit(LIMITE * 10)

  if (error) throw new Error(`No se pudieron contar los comentarios: ${error.message}`)
  for (const fila of (data ?? []) as unknown as Record<string, string | null>[]) {
    const id = fila[columna]
    if (id) cuenta.set(id, (cuenta.get(id) ?? 0) + 1)
  }
  return cuenta
}

export const contarComentariosDeSolicitudes = (ambito: Ambito, ids: readonly string[]) =>
  contar(ambito, 'solicitud_id', ids)
export const contarComentariosDeIncapacidades = (ambito: Ambito, ids: readonly string[]) =>
  contar(ambito, 'incapacidad_id', ids)
