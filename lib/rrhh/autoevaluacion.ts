import { ESCALA_MIN, type Competencia, type Respuesta } from './desempeno'

/**
 * La autoevaluación: la versión del colaborador, al lado de la de su jefatura.
 *
 * ── Qué faltaba ──
 * Una evaluación tenía una sola versión de los hechos. El colaborador escribía un comentario al
 * firmar y nada más — o sea que opinaba DESPUÉS de ver la nota, sobre algo que ya no podía cambiar.
 * Acá califica las mismas competencias, con la misma escala, antes de que la evaluación se envíe.
 *
 * ── Las dos decisiones son de MPL, no del código ──
 * Si se pide la autoevaluación, y si la jefatura la ve mientras escribe la suya o sólo después,
 * tienen argumentos reales de los dos lados y viven en `rrhh_politicas`. Este módulo las recibe.
 *
 * ── Por qué "ver después" no es lo mismo que "ver antes" ──
 * Es el punto entero de que sea configurable. Si la jefatura ve la nota de la persona mientras
 * escribe la suya, la evaluación arranca como una conversación. Pero también queda ANCLADA: quien
 * ve un 5 antes de calificar tiende a acercarse a ese 5, y no hay forma de saber después cuánto
 * influyó. Verla sólo al enviar cuesta espontaneidad y compra independencia. Las dos son
 * defendibles; la que no es defendible es que la elija un archivo.
 *
 * Módulo PURO: sin Supabase y sin `new Date()`.
 */

export const ORIGENES = ['evaluador', 'colaborador'] as const
export type OrigenRespuesta = (typeof ORIGENES)[number]

/**
 * Una respuesta con su origen y su comentario.
 *
 * `Respuesta` en `desempeno.ts` es el mínimo que necesita el cálculo del promedio —nombre,
 * calificación, peso— y se deja así a propósito: cuanto más chico es ese tipo, más fácil es armar
 * un caso de prueba. Acá hacen falta dos campos más y se agregan como OPCIONALES, para que las
 * filas reales de la base sigan siendo asignables sin ningún cast.
 */
export type RespuestaConOrigen = Respuesta & { origen?: string; comentario?: string }

/** Las dos políticas, ya resueltas a booleano por quien las leyó de la base. */
export interface PoliticaAutoevaluacion {
  /** Si se le pide al colaborador que se autoevalúe. */
  activa: boolean
  /** Si la jefatura ve las notas mientras escribe las suyas, o sólo al enviar la evaluación. */
  visibleAntes: boolean
}

export type MotivoNoAutoevaluable =
  | 'desactivada'
  | 'no_es_el_evaluado'
  | 'ya_enviada'
  | 'evaluacion_cerrada'

export const EXPLICACION_NO_AUTOEVALUABLE: Record<MotivoNoAutoevaluable, string> = {
  desactivada: 'La autoevaluación no está habilitada en esta empresa',
  no_es_el_evaluado: 'Sólo la persona evaluada puede escribir su autoevaluación',
  ya_enviada: 'Ya enviaste tu autoevaluación y no se puede cambiar',
  evaluacion_cerrada:
    'Tu jefatura ya envió la evaluación, así que la autoevaluación se cerró. Podés dejar tu ' +
    'versión en el comentario al firmar.',
}

/**
 * ¿Puede esta persona escribir su autoevaluación ahora?
 *
 * ── Las dos puertas que la cierran, y por qué ──
 * `ya_enviada`: una vez enviada no se cambia. Sin eso, alguien podría ver la nota de su jefe y
 * reescribir la suya para que coincida —o para que no—, y dejaría de ser su versión.
 *
 * `evaluacion_cerrada`: cuando la jefatura envía, la ventana se cierra aunque la persona no haya
 * escrito nada. Autoevaluarse conociendo la nota del jefe no es autoevaluarse.
 *
 * Como en `firmarEvaluacion`, quién es "el evaluado" NO lo decide un permiso: lo decide la
 * identidad. Un administrador alcanza a todos y no puede autoevaluar a nadie.
 */
export function puedeAutoevaluarse(entrada: {
  politica: PoliticaAutoevaluacion
  esElEvaluado: boolean
  estadoEvaluacion: 'borrador' | 'enviada' | 'firmada'
  autoevaluacionEnviada: boolean
}): { ok: true } | { ok: false; motivo: MotivoNoAutoevaluable; explicacion: string } {
  const no = (motivo: MotivoNoAutoevaluable) =>
    ({ ok: false as const, motivo, explicacion: EXPLICACION_NO_AUTOEVALUABLE[motivo] })

  if (!entrada.politica.activa) return no('desactivada')
  if (!entrada.esElEvaluado) return no('no_es_el_evaluado')
  if (entrada.autoevaluacionEnviada) return no('ya_enviada')
  if (entrada.estadoEvaluacion !== 'borrador') return no('evaluacion_cerrada')
  return { ok: true }
}

/**
 * ¿Se muestran las notas de la autoevaluación a quien está mirando?
 *
 * El evaluado ve las suyas SIEMPRE: son de él, y esconderle lo que acaba de escribir sería
 * absurdo. Para todos los demás manda la política, y sólo mientras la evaluación sigue en
 * borrador: una vez enviada, las dos columnas se leen juntas y esa es la pantalla que hace útil
 * toda esta función.
 */
export function veLaAutoevaluacion(entrada: {
  politica: PoliticaAutoevaluacion
  esElEvaluado: boolean
  estadoEvaluacion: 'borrador' | 'enviada' | 'firmada'
}): boolean {
  if (!entrada.politica.activa) return false
  if (entrada.esElEvaluado) return true
  if (entrada.estadoEvaluacion !== 'borrador') return true
  return entrada.politica.visibleAntes
}

export interface FilaComparada {
  competencia: string
  /** null cuando ese lado no calificó esa competencia. */
  evaluador: number | null
  colaborador: number | null
  comentarioEvaluador: string
  comentarioColaborador: string
  /**
   * `colaborador - evaluador`. Positivo: la persona se puso más nota que su jefatura.
   * null cuando falta alguno de los dos: una diferencia contra un hueco no es una diferencia.
   */
  diferencia: number | null
}

/**
 * Las dos columnas, renglón por renglón.
 *
 * El orden lo manda el CATÁLOGO y no las respuestas: es el orden en que se hicieron las dos
 * evaluaciones, y ordenar por diferencia acá dejaría la lista saltando cada vez que alguien
 * corrige una nota. Las competencias que ya no están en el catálogo —desactivadas después de
 * evaluar— se agregan al final en vez de desaparecer: son respuestas que existieron.
 */
export function compararRespuestas(
  respuestas: readonly RespuestaConOrigen[],
  catalogo: readonly Competencia[],
): FilaComparada[] {
  const de = (origen: OrigenRespuesta) =>
    new Map(
      respuestas
        .filter(r => (r.origen ?? 'evaluador') === origen)
        .map(r => [r.competencia_nombre, r]),
    )

  const delEvaluador = de('evaluador')
  const delColaborador = de('colaborador')

  const nombres = [
    ...catalogo.filter(c => c.activo).map(c => c.nombre),
    ...[...delEvaluador.keys(), ...delColaborador.keys()],
  ]

  const vistas = new Set<string>()
  const filas: FilaComparada[] = []

  for (const nombre of nombres) {
    if (vistas.has(nombre)) continue
    vistas.add(nombre)

    const e = delEvaluador.get(nombre)
    const c = delColaborador.get(nombre)
    if (!e && !c) continue

    filas.push({
      competencia: nombre,
      evaluador: e?.calificacion ?? null,
      colaborador: c?.calificacion ?? null,
      comentarioEvaluador: e?.comentario ?? '',
      comentarioColaborador: c?.comentario ?? '',
      diferencia: e && c ? c.calificacion - e.calificacion : null,
    })
  }

  return filas
}

/**
 * Dónde más difieren las dos versiones.
 *
 * Es lo que vuelve útil la comparación: una lista de doce renglones con dos números cada uno no se
 * lee, y lo que hace productiva la reunión son las dos o tres competencias donde no coinciden.
 *
 * Se ordena por diferencia ABSOLUTA: que la persona se haya puesto tres puntos menos que su
 * jefatura es tan digno de conversar como al revés, y a menudo más.
 */
export function mayoresDiferencias(filas: readonly FilaComparada[], cuantas = 3): FilaComparada[] {
  return filas
    .filter(f => f.diferencia !== null && f.diferencia !== 0)
    .sort((a, b) =>
      Math.abs(b.diferencia!) - Math.abs(a.diferencia!) ||
      a.competencia.localeCompare(b.competencia, 'es'))
    .slice(0, cuantas)
}

/**
 * Cuánto le falta a la autoevaluación para poder enviarse.
 *
 * Mismo criterio que `puedeEnviar` para el evaluador: a medias no se envía. Enviar cierra la
 * ventana, así que enviar con competencias en blanco las deja en blanco para siempre.
 */
export function progresoAutoevaluacion(
  respuestas: readonly RespuestaConOrigen[],
  catalogo: readonly Competencia[],
): { respondidas: number; total: number; faltan: string[] } {
  const activas = catalogo.filter(c => c.activo)
  const mias = new Set(
    respuestas.filter(r => r.origen === 'colaborador').map(r => r.competencia_nombre),
  )
  const faltan = activas.filter(c => !mias.has(c.nombre)).map(c => c.nombre)
  return { respondidas: activas.length - faltan.length, total: activas.length, faltan }
}

/** Una calificación válida de la escala. La escala vive en `desempeno.ts`: no hay una segunda. */
export function calificacionValida(n: number, max: number): boolean {
  return Number.isInteger(n) && n >= ESCALA_MIN && n <= max
}
