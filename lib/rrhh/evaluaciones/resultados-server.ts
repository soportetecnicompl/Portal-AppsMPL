import 'server-only'
import { alcanzaAEmpresa, ambitoUna, type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { getFilasCiclos, type FilaCiclo } from './ciclos-server'
import { UUID, leerPersonas, leerPreguntasDelCiclo, preguntasDelTipo, quienConsulta } from './mis-evaluaciones-server'
import { MINIMO_RESPUESTAS, agregarResultadosLider, type RespuestaAnonima, type ResultadoLider } from './resultados-lider'

/**
 * Las lecturas de los resultados anónimos de la evaluación al líder: lo que el equipo dijo de un
 * líder en un ciclo cerrado, para el propio líder y para RRHH.
 *
 * ── Titularidad ──
 * El líder ve solo los resultados donde ÉL es el `evaluado_id`: la persona y su empresa salen de la
 * sesión (`quienConsulta`), nunca de una entrada. RRHH llega con el ámbito del guard de
 * administración. En los dos casos el ciclo se busca en el ámbito y TODO lo demás se lee con el
 * ámbito de la empresa de la fila del ciclo (`ambitoUna(ciclo.empresa_id)`), también en el
 * consolidado. Ciclo inexistente, ajeno o líder fuera de esa empresa: `null`.
 *
 * ── Anonimato (vinculante) ──
 * - Resultados solo con el ciclo `cerrado`. Si no, se devuelve el aviso SIN leer asignaciones `lider`
 *   ni respuestas, y sin ningún conteo.
 * - Las asignaciones `lider` se leen SOLO con `COLUMNAS_ASIGNACION_LIDER` (nada de quién evaluó ni
 *   cuándo) y las respuestas SOLO con `COLUMNAS_RESPUESTA_ANONIMA` (nada que las vuelva a agrupar por
 *   persona). Un test de ejecución y otro de código fuente lo fijan.
 * - Con menos de `MINIMO_RESPUESTAS` asignaciones enviadas no se leen respuestas y no sale ningún
 *   número; la lista de RRHH solo dice si hay resultados, nunca cuántas respuestas.
 * - Este archivo no usa las lecturas de asignaciones ni de respuestas de las otras partes (traen
 *   columnas de autoría): tiene las suyas.
 */

export interface ResultadosVista {
  ciclo: { id: string; nombre: string; estado: 'borrador' | 'abierto' | 'cerrado' }
  lider: { id: string; nombre: string }
  resultado: ResultadoLider | { disponible: false; mensaje: string }
}

export interface LideresDelCiclo {
  ciclo: ResultadosVista['ciclo']
  lideres: { id: string; nombre: string; conResultados: boolean }[]
}

export const AVISO_CICLO_NO_CERRADO = 'Los resultados se publican cuando el ciclo se cierra'

const COLUMNAS_ASIGNACION_LIDER = 'id, evaluado_id, ciclo_id, estado'
const COLUMNAS_RESPUESTA_ANONIMA = 'ciclo_pregunta_id, valor, sin_info, comentario'
const PAGINA = 1000
/** Ids por `.in()`: no desbordar la URL de PostgREST. */
const TROZO = 80

/** Lo único que se sabe de una asignación `lider`: a quién evalúa, de qué ciclo y si se envió. */
interface FilaAsignacionLider {
  id: string
  evaluado_id: string
  ciclo_id: string
  estado: string
}

interface FilaRespuestaAnonima {
  ciclo_pregunta_id: string
  valor: number | null
  sin_info: boolean
  comentario: string | null
}

type Pagina = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>

async function leerTodo<T>(que: string, pagina: (desde: number, hasta: number) => Pagina): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await pagina(desde, desde + PAGINA - 1)
    if (error) throw new Error(`No se pudieron leer ${que}: ${error.message}`)
    const lote = (data ?? []) as T[]
    filas.push(...lote)
    if (lote.length < PAGINA) return filas
  }
}

const cicloVista = (c: FilaCiclo): ResultadosVista['ciclo'] => ({ id: c.id, nombre: c.nombre, estado: c.estado })

/** El ciclo pedido dentro del ámbito (y, si se indica, de esa empresa), o `null`. */
async function cicloEnAmbito(ambito: Ambito, cicloId: string, empresaId?: string): Promise<FilaCiclo | null> {
  if (typeof cicloId !== 'string' || !UUID.test(cicloId)) return null
  return (await getFilasCiclos(ambito)).find(c =>
    c.id === cicloId && alcanzaAEmpresa(ambito, c.empresa_id) && (!empresaId || c.empresa_id === empresaId)) ?? null
}

/**
 * Las asignaciones `lider` de un ciclo (solo con `ciclo.estado = 'cerrado'`, lo comprueba quien
 * llama). Con `evaluadoId`, solo las ENVIADAS de ese líder: los filtros van a la base y se vuelven a
 * comprobar en memoria. Sin él, todas las del ciclo (para la lista de RRHH, que no muestra conteos).
 */
async function leerAsignacionesLider(
  ambitoCiclo: Ambito, cicloId: string, evaluadoId?: string,
): Promise<FilaAsignacionLider[]> {
  const filas = await leerTodo<FilaAsignacionLider>('las evaluaciones al líder', (d, h) => {
    const q = clienteConAmbito(ambitoCiclo).tabla('rrhh_eval_asignaciones', COLUMNAS_ASIGNACION_LIDER)
      .eq('tipo', 'lider')
      .eq('ciclo_id', cicloId)
    return (evaluadoId ? q.eq('evaluado_id', evaluadoId).eq('estado', 'enviada') : q).order('id').range(d, h)
  })
  // Solo se copian las cuatro columnas permitidas, aunque la fila trajera más.
  return filas
    .filter(a => a.ciclo_id === cicloId && (!evaluadoId || (a.evaluado_id === evaluadoId && a.estado === 'enviada')))
    .map(a => ({ id: a.id, evaluado_id: a.evaluado_id, ciclo_id: a.ciclo_id, estado: a.estado }))
}

/** Las respuestas de unas asignaciones `lider` ya verificadas, sin saber de cuál es cada una. */
async function leerRespuestasAnonimas(ambitoCiclo: Ambito, asignaciones: readonly string[]): Promise<RespuestaAnonima[]> {
  const out: RespuestaAnonima[] = []
  for (let i = 0; i < asignaciones.length; i += TROZO) {
    const lote = asignaciones.slice(i, i + TROZO)
    const filas = await leerTodo<FilaRespuestaAnonima>('las respuestas de la evaluación al líder', (d, h) =>
      clienteConAmbito(ambitoCiclo).tabla('rrhh_eval_respuestas', COLUMNAS_RESPUESTA_ANONIMA)
        .in('asignacion_id', lote)
        .order('id')
        .range(d, h))
    for (const f of filas) {
      out.push({ preguntaId: f.ciclo_pregunta_id, valor: f.valor, sinInfo: f.sin_info === true, comentario: f.comentario ?? '' })
    }
  }
  return out
}

/**
 * El constructor común de la vista de resultados de UN líder en UN ciclo ya verificado. El líder se
 * resuelve en el padrón de la empresa del ciclo antes de leer nada de evaluaciones.
 */
async function construirVista(ciclo: FilaCiclo, liderId: string): Promise<ResultadosVista | null> {
  const ambitoCiclo = ambitoUna(ciclo.empresa_id)
  const lider = (await leerPersonas(ambitoCiclo, ciclo.empresa_id, [liderId])).get(liderId)
  if (!lider) return null
  const base = { ciclo: cicloVista(ciclo), lider: { id: liderId, nombre: lider.nombre } }

  if (ciclo.estado !== 'cerrado') return { ...base, resultado: { disponible: false, mensaje: AVISO_CICLO_NO_CERRADO } }

  const ids = (await leerAsignacionesLider(ambitoCiclo, ciclo.id, liderId)).map(a => a.id)
  if (ids.length < MINIMO_RESPUESTAS) return { ...base, resultado: agregarResultadosLider([], [], ids.length) }

  const [todas, respuestas] = await Promise.all([
    leerPreguntasDelCiclo(ambitoCiclo, ciclo.empresa_id, ciclo.id),
    leerRespuestasAnonimas(ambitoCiclo, ids),
  ])
  // Solo las que aplican al líder, con su texto.
  return { ...base, resultado: agregarResultadosLider(preguntasDelTipo(todas, 'lider'), respuestas, ids.length) }
}

/** Los resultados de la persona de la sesión como líder evaluada. `null` si el ciclo no es de su empresa. */
export async function getResultadosDeMiLiderazgo(email: string, cicloId: string): Promise<ResultadosVista | null> {
  const quien = await quienConsulta(email)
  if (!quien) return null
  const ciclo = await cicloEnAmbito(quien.ambito, cicloId, quien.empresaId)
  if (!ciclo) return null
  return construirVista(ciclo, quien.yoId)
}

/** Para RRHH (después del guard de administración): los resultados de un líder en un ciclo de su ámbito. */
export async function getResultadosDeLiderParaRrhh(
  ambito: Ambito, cicloId: string, liderId: string,
): Promise<ResultadosVista | null> {
  if (typeof liderId !== 'string' || !UUID.test(liderId)) return null
  const ciclo = await cicloEnAmbito(ambito, cicloId)
  if (!ciclo) return null
  return construirVista(ciclo, liderId)
}

/**
 * Para RRHH: los líderes que recibieron al menos una evaluación en el ciclo, en orden alfabético, con
 * `conResultados` y nunca el número de respuestas. Con el ciclo sin cerrar, la lista vacía sin leer
 * asignaciones.
 */
export async function getLideresDelCiclo(ambito: Ambito, cicloId: string): Promise<LideresDelCiclo | null> {
  const ciclo = await cicloEnAmbito(ambito, cicloId)
  if (!ciclo) return null
  if (ciclo.estado !== 'cerrado') return { ciclo: cicloVista(ciclo), lideres: [] }

  const ambitoCiclo = ambitoUna(ciclo.empresa_id)
  const enviadasPorLider = new Map<string, number>()
  for (const a of await leerAsignacionesLider(ambitoCiclo, ciclo.id)) {
    enviadasPorLider.set(a.evaluado_id, (enviadasPorLider.get(a.evaluado_id) ?? 0) + (a.estado === 'enviada' ? 1 : 0))
  }
  const personas = await leerPersonas(ambitoCiclo, ciclo.empresa_id, [...enviadasPorLider.keys()])
  const lideres = [...enviadasPorLider.entries()]
    .map(([id, enviadas]) => ({ id, nombre: personas.get(id)?.nombre ?? '', conResultados: enviadas >= MINIMO_RESPUESTAS }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { ciclo: cicloVista(ciclo), lideres }
}
