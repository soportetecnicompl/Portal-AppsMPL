/**
 * Evaluaciones de desempeño y disciplina.
 *
 * Módulo PURO: nada de esto toca Supabase. Es lo que permite probar entero lo que decide qué queda
 * escrito en el expediente de una persona, sin levantar nada.
 *
 * ── Lo que este archivo NO hace, dos veces ──
 * **No pone etiquetas a una calificación.** Un promedio de 4.2 sobre 5 se muestra como 4.2 sobre 5,
 * no como "Destacado". Un rótulo así es una rúbrica, y MPL no la definió: inventarla sería dejar en
 * el expediente de alguien un veredicto que el sistema se sacó de encima. Es la misma regla que los
 * feriados móviles y los días del IHSS — el sistema no rellena huecos con números plausibles.
 *
 * **No recomienda sanciones.** `historialDisciplinario` devuelve conteos, no "procede despido". La
 * escalada disciplinaria es política de MPL y no está definida; un umbral inventado acá aparecería
 * como recomendación del sistema en un expediente que después va a un juzgado.
 *
 * ── La calificación global se DERIVA ──
 * No es columna. Si lo fuera, alguien corrige la nota de una competencia y la evaluación firmada
 * sigue mostrando un número que ya no sale de sus propias respuestas. Es la misma decisión que el
 * saldo de vacaciones y el avance de un proceso.
 */

import { normalizarEmail } from './alcance'

/** La escala de calificación. Espejo del CHECK de `rrhh_evaluacion_respuestas.calificacion`. */
export const ESCALA_MIN = 1
export const ESCALA_MAX = 5

export type EstadoEvaluacion = 'borrador' | 'enviada' | 'firmada'
export type TipoAmonestacion = 'verbal' | 'escrita' | 'suspension'

export interface Competencia {
  id: string
  nombre: string
  peso: number
  puesto_id: string | null
  activo: boolean
}

/**
 * Una respuesta, con el nombre y el peso COPIADOS de la competencia al momento de evaluar.
 *
 * No se leen del catálogo al mostrar: una evaluación firmada tiene que seguir diciendo lo mismo
 * dentro de tres años, aunque el catálogo cambie o la competencia se borre.
 */
export interface Respuesta {
  competencia_nombre: string
  calificacion: number
  peso: number
}

/**
 * Las competencias que aplican a un puesto: las generales más las de ESE puesto.
 *
 * Puro, y por eso vive acá: la lista de evaluaciones y el detalle de una tienen que medir el progreso
 * contra el MISMO catálogo. Cuando cada uno lo armaba a su manera, la lista sólo ofrecía las
 * generales — así que una competencia de puesto no se podía calificar desde ahí, y el promedio que
 * mostraba salía de menos competencias de las que correspondían.
 *
 * Las inactivas quedan fuera: el catálogo es lo que hay para calificar hoy.
 */
export function aplicablesA(
  puestoId: string | null,
  todas: readonly Competencia[],
): Competencia[] {
  return todas.filter(c => c.activo && (c.puesto_id === null || c.puesto_id === puestoId))
}

export type Global =
  | { ok: true; valor: number; pesoTotal: number }
  | { ok: false; motivo: 'sin_respuestas' }
  | { ok: false; motivo: 'calificacion_fuera_de_escala'; competencia: string; calificacion: number }
  | { ok: false; motivo: 'peso_invalido'; competencia: string; peso: number }

/**
 * El promedio ponderado de las respuestas, redondeado a dos decimales.
 *
 * Devuelve una unión discriminada y no un número por el mismo motivo que el reparto de las
 * incapacidades: "sin respuestas todavía" y "promedio cero" se verían igual, y cero en una escala
 * de 1 a 5 es una calificación pésima, no la ausencia de calificación.
 *
 * Una calificación fuera de escala o un peso inválido invalidan el promedio en vez de contaminarlo.
 * El CHECK de la base ya los impide; esto los impide antes, y sobre todo impide que un promedio
 * salga de datos imposibles si algún día alguien escribe en la tabla por fuera de la aplicación.
 */
export function calificacionGlobal(respuestas: readonly Respuesta[]): Global {
  if (respuestas.length === 0) return { ok: false, motivo: 'sin_respuestas' }

  let suma = 0
  let pesoTotal = 0

  for (const r of respuestas) {
    if (!Number.isInteger(r.calificacion) || r.calificacion < ESCALA_MIN || r.calificacion > ESCALA_MAX) {
      return {
        ok: false,
        motivo: 'calificacion_fuera_de_escala',
        competencia: r.competencia_nombre,
        calificacion: r.calificacion,
      }
    }
    if (!(r.peso > 0)) {
      return { ok: false, motivo: 'peso_invalido', competencia: r.competencia_nombre, peso: r.peso }
    }
    suma += r.calificacion * r.peso
    pesoTotal += r.peso
  }

  // Redondeo a dos decimales para que el número que se muestra sea el número, sin arrastrar la
  // basura binaria de un periódico.
  return { ok: true, valor: Math.round((suma / pesoTotal) * 100) / 100, pesoTotal }
}

/**
 * Cuántas competencias del catálogo están respondidas y cuáles faltan.
 *
 * Solo cuentan las ACTIVAS: si se desactivó una competencia a mitad del período, las evaluaciones en
 * curso no se rompen por eso. Y una respuesta de una competencia que ya no está en el catálogo no
 * estorba — es el caso de la competencia borrada, cuya respuesta sobrevive con su nombre copiado.
 */
export function progresoEvaluacion(
  respuestas: readonly Respuesta[],
  catalogo: readonly Competencia[],
): { respondidas: number; total: number; faltan: string[] } {
  const activas = catalogo.filter(c => c.activo)
  const respondidas = new Set(respuestas.map(r => r.competencia_nombre))
  const faltan = activas.filter(c => !respondidas.has(c.nombre)).map(c => c.nombre)

  return { respondidas: activas.length - faltan.length, total: activas.length, faltan }
}

export type Envio =
  | { ok: true }
  | { ok: false; motivo: 'sin_respuestas' }
  | { ok: false; motivo: 'faltan_competencias'; faltan: string[] }

/**
 * Si la evaluación se puede enviar al colaborador.
 *
 * Una evaluación a medias NO se envía: enviada quiere decir "el colaborador ya la puede firmar", y
 * firmar algo con competencias en blanco es firmar algo que después se completa.
 */
export function puedeEnviar(
  respuestas: readonly Respuesta[],
  catalogo: readonly Competencia[],
): Envio {
  if (respuestas.length === 0) return { ok: false, motivo: 'sin_respuestas' }

  const { faltan } = progresoEvaluacion(respuestas, catalogo)
  if (faltan.length > 0) return { ok: false, motivo: 'faltan_competencias', faltan }

  return { ok: true }
}

export type PermisoEvaluar =
  | { ok: true }
  | { ok: false; motivo: 'no_se_evalua_a_si_mismo' }
  | { ok: false; motivo: 'sin_correo_del_evaluado' }

/**
 * Nadie se evalúa a sí mismo. Es la regla dura de esta tarea y ningún permiso la salta.
 *
 * No es una preferencia: `colaborador` tiene `canCreate` desde el Incremento 2 —para pedir sus
 * vacaciones— con alcance propio, así que exigir sólo "canCreate + alcance" dejaba que alguien se
 * evaluara y firmara su propia evaluación. Es la misma clase de regla que "nadie aprueba su propia
 * solicitud".
 *
 * Sin correo del evaluado devuelve NO, en vez de permitirlo por no poder comparar: un colaborador
 * sin correo en el padrón existe, y dejar pasar ese caso abriría justo el que la regla cierra.
 *
 * Si MPL quiere autoevaluación, va como una casilla aparte y explícita — no como efecto secundario
 * de un permiso que existe para otra cosa.
 */
export function puedeEvaluar(evaluadorEmail: string, evaluadoEmail: string): PermisoEvaluar {
  const evaluado = normalizarEmail(evaluadoEmail)
  if (!evaluado) return { ok: false, motivo: 'sin_correo_del_evaluado' }

  if (normalizarEmail(evaluadorEmail) === evaluado) {
    return { ok: false, motivo: 'no_se_evalua_a_si_mismo' }
  }
  return { ok: true }
}

export type PermisoFirmar =
  | { ok: true }
  | { ok: false; motivo: 'no_es_el_evaluado' }
  | { ok: false; motivo: 'no_esta_enviada' }
  | { ok: false; motivo: 'ya_firmada' }

/**
 * Sólo el evaluado firma, y sólo cuando la evaluación está enviada.
 *
 * Que el evaluador no pueda firmar por el colaborador es lo único que hace que la firma signifique
 * algo. Sin eso, "firmada" sería un campo que el evaluador se pone a sí mismo.
 */
export function puedeFirmar(estado: EstadoEvaluacion, esElEvaluado: boolean): PermisoFirmar {
  if (!esElEvaluado) return { ok: false, motivo: 'no_es_el_evaluado' }
  if (estado === 'firmada') return { ok: false, motivo: 'ya_firmada' }
  if (estado !== 'enviada') return { ok: false, motivo: 'no_esta_enviada' }
  return { ok: true }
}

export type EntradaAmonestacion = {
  tipo: TipoAmonestacion
  fecha: string
  motivo: string
  diasSuspension: number
  documentoId: string | null
}

export type ValidacionAmonestacion =
  | { ok: true }
  | { ok: false; motivo: 'sin_fecha' }
  | { ok: false; motivo: 'sin_motivo' }
  | { ok: false; motivo: 'falta_constancia'; tipo: TipoAmonestacion }
  | { ok: false; motivo: 'suspension_sin_dias' }
  | { ok: false; motivo: 'dias_sin_suspension'; tipo: TipoAmonestacion }

/**
 * Espejo de los CHECK de `rrhh_amonestaciones`. La base es la que MANDA; esto es lo que la persona
 * lee — una frase en vez del nombre de un constraint.
 *
 * La constancia obligatoria para las escritas y las suspensiones no es formalismo: en Honduras es el
 * documento el que sostiene un despido con causa justificada, y una amonestación escrita sin
 * constancia adjunta no sostiene nada.
 */
export function validarAmonestacion(entrada: EntradaAmonestacion): ValidacionAmonestacion {
  if (!entrada.fecha.trim()) return { ok: false, motivo: 'sin_fecha' }
  if (!entrada.motivo.trim()) return { ok: false, motivo: 'sin_motivo' }

  if (entrada.tipo !== 'verbal' && !entrada.documentoId) {
    return { ok: false, motivo: 'falta_constancia', tipo: entrada.tipo }
  }

  if (entrada.tipo === 'suspension' && entrada.diasSuspension <= 0) {
    return { ok: false, motivo: 'suspension_sin_dias' }
  }
  if (entrada.tipo !== 'suspension' && entrada.diasSuspension !== 0) {
    return { ok: false, motivo: 'dias_sin_suspension', tipo: entrada.tipo }
  }

  return { ok: true }
}

export interface Amonestacion {
  tipo: TipoAmonestacion
  fecha: string
  dias_suspension: number
}

export interface Conteo {
  verbal: number
  escrita: number
  suspension: number
  total: number
  diasSuspension: number
}

/**
 * El historial disciplinario: los conteos de una ventana reciente y los históricos.
 *
 * Se devuelven los DOS a propósito. Sólo la ventana esconde el antecedente viejo; sólo el histórico
 * hace que algo de hace seis años pese igual que lo de ayer. Quien decide necesita ver las dos cosas.
 *
 * `ventanaMeses` es un parámetro y no una constante escondida acá: cuánto tiempo "cuenta" un
 * antecedente es política de MPL.
 *
 * NO devuelve una recomendación. Ver el bloque de cabecera.
 */
export function historialDisciplinario(
  amonestaciones: readonly Amonestacion[],
  hoy: string,
  ventanaMeses: number,
): { ventanaMeses: number; desde: string; enVentana: Conteo; historico: Conteo } {
  // La fecha de corte se calcula en UTC sobre el texto ISO, igual que en el resto del módulo: el
  // orden alfabético de `YYYY-MM-DD` es el cronológico y no hay zona horaria que corra un día.
  const corte = new Date(`${hoy}T00:00:00Z`)
  corte.setUTCMonth(corte.getUTCMonth() - ventanaMeses)
  const desde = corte.toISOString().slice(0, 10)

  const vacio = (): Conteo => ({ verbal: 0, escrita: 0, suspension: 0, total: 0, diasSuspension: 0 })
  const enVentana = vacio()
  const historico = vacio()

  const sumar = (c: Conteo, a: Amonestacion) => {
    c[a.tipo]++
    c.total++
    c.diasSuspension += a.dias_suspension
  }

  for (const a of amonestaciones) {
    sumar(historico, a)
    if (a.fecha >= desde) sumar(enVentana, a)
  }

  return { ventanaMeses, desde, enVentana, historico }
}

// ── El panorama de un conjunto de evaluaciones ──────────────────────────────────

/** Lo mínimo que hace falta de una evaluación para resumirla. */
export interface EvaluacionResumible {
  estado: string
  global: Global
}

export interface PanoramaDesempeno {
  /** Cuántas hay en cada estado, en el orden del ciclo. */
  porEstado: { estado: string; cuantas: number }[]
  /**
   * Cuántas evaluaciones caen en cada punto de la escala, redondeando la global.
   *
   * El índice 0 es `ESCALA_MIN`. Es un histograma, no un promedio: un equipo con la mitad en 5 y
   * la mitad en 1 promedia 3, que es exactamente el número que esconde el problema.
   */
  histograma: number[]
  /** El promedio de las que TIENEN calificación. Null si ninguna la tiene. */
  promedio: number | null
  /**
   * Cuántas no pudieron calificarse, y por qué no.
   *
   * Se reporta y no se ignora: una evaluación sin nota puede ser una que nadie llenó o una con un
   * peso mal cargado, y meterlas al promedio como cero —o dejarlas fuera sin decirlo— convierte
   * un problema de datos en un número que parece bueno.
   */
  sinCalificar: { cuantas: number; motivos: { motivo: string; cuantas: number }[] }
}

/**
 * El panorama de un conjunto de evaluaciones, para pintarlo.
 *
 * Módulo puro y sin etiquetas: no dice si un 4 es "bueno". Esa escala no está definida por MPL y
 * el sistema no la inventa — es la misma regla que con los parámetros de incapacidad. Lo que sí
 * hace es CONTAR, que no requiere interpretar nada.
 */
export function panoramaDesempeno(
  evaluaciones: readonly EvaluacionResumible[],
  ordenEstados: readonly string[],
): PanoramaDesempeno {
  const porEstadoMap = new Map<string, number>()
  const histograma = new Array<number>(ESCALA_MAX - ESCALA_MIN + 1).fill(0)
  const motivos = new Map<string, number>()
  let suma = 0
  let conNota = 0

  for (const e of evaluaciones) {
    porEstadoMap.set(e.estado, (porEstadoMap.get(e.estado) ?? 0) + 1)

    if (e.global.ok) {
      suma += e.global.valor
      conNota++
      // `Math.round` y no `Math.floor`: un 3.5 pertenece más al 4 que al 3, y truncar correría el
      // histograma entero hacia abajo.
      const i = Math.round(e.global.valor) - ESCALA_MIN
      if (i >= 0 && i < histograma.length) histograma[i]!++
    } else {
      motivos.set(e.global.motivo, (motivos.get(e.global.motivo) ?? 0) + 1)
    }
  }

  return {
    // El orden lo pone quien llama —es el del ciclo de la evaluación— y los estados que no
    // aparecen se muestran en cero: una fila faltante se lee como "no existe ese estado".
    porEstado: ordenEstados.map(estado => ({ estado, cuantas: porEstadoMap.get(estado) ?? 0 })),
    histograma,
    promedio: conNota === 0 ? null : suma / conNota,
    sinCalificar: {
      cuantas: evaluaciones.length - conNota,
      motivos: [...motivos.entries()]
        .map(([motivo, cuantas]) => ({ motivo, cuantas }))
        .sort((a, b) => b.cuantas - a.cuantas || a.motivo.localeCompare(b.motivo)),
    },
  }
}

/**
 * Retiro del flujo anterior de evaluaciones (parte 4 de Evaluaciones 360).
 *
 * Con `true` las siete acciones que escribían evaluaciones y autoevaluaciones viejas devuelven el
 * mensaje de abajo y no tocan la base. Es la única constante: ponerla en `false` lo revierte todo.
 */
export const EVALUACIONES_ANTERIORES_SOLO_LECTURA = true

export const MENSAJE_EVALUACIONES_ANTERIORES =
  'Esta evaluación pertenece al flujo anterior y ya no se puede modificar. Usa Mis evaluaciones.'

/** El fallo que devuelven las acciones viejas si el bloqueo está activo; `null` si no. */
export function bloqueoEvaluacionesAnteriores(
  activo: boolean = EVALUACIONES_ANTERIORES_SOLO_LECTURA,
): { ok: false; error: string } | null {
  return activo ? { ok: false, error: MENSAJE_EVALUACIONES_ANTERIORES } : null
}
