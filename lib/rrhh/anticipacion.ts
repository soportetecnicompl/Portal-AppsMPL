import { esHabil } from './habiles'

/** La clave de la política de anticipación en `rrhh_politicas` (sin `server-only`: la usa la pantalla). */
export const CLAVE_ANTICIPACION = 'vacaciones.anticipacion_minima'

/**
 * La anticipación mínima para pedir vacaciones.
 *
 * ── Qué problema resuelve ──
 * Hoy no hay ninguna validación: se puede pedir hoy para hoy y el sistema lo acepta. En la reunión
 * del 3 de septiembre se acordó un mínimo "de 2 a 3 días" para que la jefatura pueda organizar la
 * cobertura.
 *
 * ── Las dos preguntas que quedaron abiertas, y cómo se contestan ──
 * La reunión dejó sin decidir si los días eran hábiles o corridos, y si RRHH podía saltarse el
 * mínimo en una urgencia. Ninguna de las dos se contesta acá adentro:
 *
 *   1. Hábiles o corridos es la UNIDAD de la política, que se elige desde la pantalla. Elegir por
 *      MPL habría sido inventar una regla y esconderla en un archivo.
 *   2. La excepción existe, la puede dar quien aprueba solicitudes, y exige escribir el motivo.
 *      Sin esa salida, la primera urgencia legítima obliga a registrar las vacaciones por fuera
 *      del sistema — y a partir de ahí el sistema deja de reflejar la realidad, que es peor que no
 *      tener el mínimo.
 *
 * ── Sólo vacaciones ──
 * Un permiso por un velorio es inherentemente de hoy para hoy. Aplicarle un mínimo rompería el
 * sistema justo en su uso más urgente, así que la política se limita a las vacaciones. Si MPL
 * quiere un mínimo para permisos, es una clave nueva y una decisión suya, no una que se hereda de
 * ésta por descuido.
 *
 * Módulo PURO: sin Supabase y sin `new Date()`. El "hoy" entra por parámetro.
 */

const MS_DIA = 86_400_000

export type UnidadAnticipacion = 'dias_habiles' | 'dias_calendario'

export interface PoliticaAnticipacion {
  /**
   * Días mínimos de aviso. `null` es "sin configurar" y NO se valida — es lo que permite instalar
   * esto sin imponerle a nadie un número que no acordó. Cero es lo mismo, dicho explícitamente.
   */
  dias: number | null
  unidad: UnidadAnticipacion
}

/**
 * Los tipos de solicitud a los que se les exige anticipación.
 *
 * Escrito como lista y no como "todos menos los permisos": una lista negra haría que un tipo nuevo
 * naciera con el mínimo puesto sin que nadie lo decidiera.
 */
export const TIPOS_CON_ANTICIPACION = ['vacaciones'] as const

export function exigeAnticipacion(tipo: string): boolean {
  return (TIPOS_CON_ANTICIPACION as readonly string[]).includes(tipo)
}

function aUtc(fecha: string): number {
  return Date.parse(`${fecha}T00:00:00Z`)
}

function aIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * Con cuántos días de aviso se está pidiendo: el intervalo `[hoy, desde)`.
 *
 * Se cuenta desde hoy INCLUIDO y hasta el primer día de ausencia EXCLUIDO, que es como lo diría
 * una persona: "hoy y mañana los tengo para organizar la cobertura, y el miércoles te vas" son dos
 * días de anticipación. Pedir para hoy da cero, que es exactamente el "hoy para hoy" que se quiso
 * evitar.
 *
 * Una fecha ya pasada da cero y no un negativo: registrar una ausencia después de que ocurrió es
 * legítimo —alguien faltó y RRHH lo asienta— y un negativo se leería como una anticipación peor
 * que la de hoy para hoy, cuando en realidad es el mismo caso: hace falta la excepción.
 */
export function diasDeAnticipacion(
  hoy: string,
  desde: string,
  unidad: UnidadAnticipacion,
  feriados: ReadonlySet<string>,
): number {
  const inicio = aUtc(hoy)
  const fin = aUtc(desde)
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin <= inicio) return 0

  if (unidad === 'dias_calendario') return Math.round((fin - inicio) / MS_DIA)

  let habiles = 0
  for (let ms = inicio; ms < fin; ms += MS_DIA) {
    if (esHabil(aIso(ms), feriados)) habiles++
  }
  return habiles
}

/**
 * La primera fecha que cumpliría la política.
 *
 * Se devuelve para poder decirlo en el error: "el primer día que podés pedir es el 10 de
 * septiembre" es accionable; "faltan días de anticipación" obliga a adivinar cuántos.
 *
 * `limite` corta la búsqueda de días hábiles. Con feriados mal cargados —un año entero marcado
 * como feriado— el bucle no terminaría nunca, y una pantalla colgada es peor que un mensaje
 * aproximado.
 */
export function primeraFechaValida(
  hoy: string,
  politica: PoliticaAnticipacion,
  feriados: ReadonlySet<string>,
  limite = 365,
): string {
  const minimo = politica.dias ?? 0
  if (minimo <= 0) return hoy

  if (politica.unidad === 'dias_calendario') return aIso(aUtc(hoy) + minimo * MS_DIA)

  let habiles = 0
  let ms = aUtc(hoy)
  for (let i = 0; i < limite && habiles < minimo; i++) {
    if (esHabil(aIso(ms), feriados)) habiles++
    ms += MS_DIA
  }
  return aIso(ms)
}

export const ETIQUETA_UNIDAD: Record<UnidadAnticipacion, string> = {
  dias_habiles: 'días hábiles',
  dias_calendario: 'días corridos',
}

export type ResultadoAnticipacion =
  | { ok: true; excepcion: string }
  | { ok: false; error: string }

/**
 * ¿Se puede pedir esto con esta anticipación?
 *
 * Devuelve la `excepcion` que hay que guardar en la solicitud: vacía cuando la política se cumplió
 * por las buenas, y el motivo escrito cuando se autorizó saltarla. Que el resultado LLEVE el texto
 * a guardar —en vez de que quien llama lo componga aparte— es lo que impide que una solicitud
 * quede aprobada por excepción sin que la excepción figure en ningún lado.
 *
 * `puedeExceptuar` es `canApprove`: quien puede aprobar la solicitud es quien puede autorizar que
 * llegue tarde. Un colaborador nunca se exceptúa a sí mismo — si pudiera, el mínimo sería una
 * sugerencia.
 */
export function validarAnticipacion(entrada: {
  tipo: string
  desde: string
  hoy: string
  politica: PoliticaAnticipacion
  feriados: ReadonlySet<string>
  puedeExceptuar: boolean
  justificacion?: string
}): ResultadoAnticipacion {
  const { tipo, desde, hoy, politica, feriados, puedeExceptuar } = entrada
  const justificacion = (entrada.justificacion ?? '').trim()

  const minimo = politica.dias ?? 0
  if (!exigeAnticipacion(tipo) || minimo <= 0) return { ok: true, excepcion: '' }

  const dias = diasDeAnticipacion(hoy, desde, politica.unidad, feriados)
  if (dias >= minimo) return { ok: true, excepcion: '' }

  const unidad = ETIQUETA_UNIDAD[politica.unidad]
  const regla = `Las vacaciones se piden con al menos ${minimo} ${unidad} de anticipación`
  const tenes = dias === 0
    ? 'y ésta se está pidiendo para hoy o para una fecha ya pasada'
    : `y ésta tiene ${dias}`
  const desdeCuando = `El primer día que podés pedir es el ${primeraFechaValida(hoy, politica, feriados)}.`

  if (!puedeExceptuar) {
    return { ok: false, error: `${regla} ${tenes}. ${desdeCuando}` }
  }
  if (!justificacion) {
    return {
      ok: false,
      error: `${regla} ${tenes}. ${desdeCuando} Podés autorizar la excepción, pero escribí el ` +
        `motivo: queda guardado en la solicitud para quien la apruebe.`,
    }
  }
  return { ok: true, excepcion: justificacion }
}
