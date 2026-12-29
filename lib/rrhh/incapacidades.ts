/**
 * Reparto de una incapacidad entre el patrono y el IHSS, y el conteo de sus días.
 *
 * Módulo PURO: los parámetros legales y los feriados entran como datos, así que todo lo que decide
 * dinero se puede probar sin base. Es deliberado, por el mismo motivo que `habiles.ts`: es la lógica
 * que más se puede equivocar, y equivocarse acá es pagarle mal a una persona.
 *
 * ── La decisión que ordena todo este archivo ──
 * **Cuántos días paga el patrono antes del subsidio del IHSS no está confirmado.** La migración
 * sembró las tres claves con `valor` en nulo, a propósito. Así que `repartir` NO devuelve un número
 * cuando no puede justificarlo: devuelve por qué no puede.
 *
 * Un reparto mal calculado es dinero mal pagado, y sale plausible. Un valor por defecto —cero, tres,
 * el que fuera— sería exactamente el número inventado que este módulo existe para no producir. Por eso
 * el resultado es una unión discriminada y no un objeto con campos opcionales: sin ella, "el patrono
 * paga cero días" y "no sé cuántos días paga el patrono" se verían igual, y son cosas muy distintas.
 *
 * ── Los cinco motivos por los que se niega a repartir ──
 * Cada uno es una causa concreta, con su arreglo distinto, y por eso no se colapsan en un solo error:
 *
 *   sin_parametro         → falta cargar el valor. Es el estado de HOY para los tres tipos.
 *   valor_invalido        → el valor cargado no es un número entero de días (se carga a mano).
 *   unidad_desconocida    → el valor está, pero no dice días. 'porcentaje' y 'lempiras' son unidades
 *                           legítimas de la tabla que no significan nada para un reparto de días.
 *   vigencia_ambigua      → dos parámetros cubren la fecha. La respuesta correcta no es elegir.
 *   feriados_incompletos  → la unidad es días hábiles y falta cargar los feriados de un año, así que
 *                           la base del reparto estaría inflada.
 *
 * ── Fechas como texto ISO ──
 * `YYYY-MM-DD`, igual que en todo el módulo. El orden alfabético de ese formato es el cronológico, lo
 * que hace que comparar vigencias sea comparar strings, sin zona horaria que corra un día.
 */

import { aniosIncompletos, contarDiasHabiles, expandirDias } from './habiles'

const MS_DIA = 86_400_000

export type TipoIncapacidad = 'enfermedad' | 'prenatal' | 'postnatal' | 'maternidad' | 'riesgo_profesional'

/**
 * Los tipos, como lista. Espejo del CHECK de `rrhh_incapacidades.tipo`.
 * Existe para que las validaciones no tengan que repetir el arreglo: había una copia en
 * lib/rrhh/incapacidades-actions.ts y ahora las dos leen de acá.
 */
export const TIPOS_INCAPACIDAD: readonly TipoIncapacidad[] = [
  'enfermedad', 'prenatal', 'postnatal', 'maternidad', 'riesgo_profesional',
]

/**
 * Los que se pueden elegir en un caso NUEVO. `maternidad` quedó partida en prenatal y postnatal, que
 * tienen plazos y boletas distintas: sigue siendo un tipo válido para los casos que ya la usan, pero
 * no se ofrece ni se acepta en uno nuevo.
 */
export const TIPOS_INCAPACIDAD_OFRECIDOS: readonly TipoIncapacidad[] =
  TIPOS_INCAPACIDAD.filter(t => t !== 'maternidad')

/**
 * Una fila de `rrhh_parametros_legales`.
 *
 * `unidad` es `string` y NO la unión de las cuatro que admite el CHECK, a propósito: es un dato que
 * cruza la frontera de la base, y tiparlo estrecho le haría creer al compilador que un `switch` es
 * exhaustivo cuando una migración futura puede agregar un valor. Lo que protege de verdad es que
 * `repartir` rechace lo que no reconoce.
 *
 * `valor` es nullable porque el nulo es un estado con significado —"falta confirmarlo"— y no un dato
 * faltante por descuido. Ver el sembrado de la migración.
 */
export type ParametroLegal = {
  clave: string
  valor: number | null
  unidad: string
  vigente_desde: string
  vigente_hasta: string | null
  fuente: string
  nota: string
}

/** Los dos conteos de una incapacidad, más el aviso de los feriados que faltan. */
export type ConteoIncapacidad = {
  /** Los días corridos, ambas fechas incluidas. Es lo que suele contar una boleta médica. */
  calendario: number
  /** Los días de trabajo perdidos. Es lo que descuenta la planilla. */
  habiles: number
  /** Una fecha por día hábil: lo que se escribe en `rrhh_ausencias`. */
  fechasHabiles: string[]
  /** Los años del rango sin feriados cargados. Si trae algo, `habiles` está inflado. */
  aniosIncompletos: number[]
}

export type Vigencia =
  | { estado: 'unico'; parametro: ParametroLegal }
  | { estado: 'ninguno' }
  | { estado: 'ambiguo'; cuantos: number }

export type Reparto =
  | {
      ok: true
      /** Sobre cuántos días se repartió. Cuál de los dos conteos es depende de la unidad. */
      base: number
      patrono: number
      ihss: number
      /** La norma a la vista: quien mire el reparto tiene que poder ver de dónde salió. */
      parametro: {
        clave: string
        valor: number
        unidad: 'dias_calendario' | 'dias_habiles'
        vigente_desde: string
        fuente: string
      }
    }
  | { ok: false; motivo: 'sin_parametro'; clave: string }
  | { ok: false; motivo: 'valor_invalido'; clave: string; valor: number }
  | { ok: false; motivo: 'unidad_desconocida'; clave: string; unidad: string }
  | { ok: false; motivo: 'vigencia_ambigua'; clave: string; cuantos: number }
  | { ok: false; motivo: 'feriados_incompletos'; clave: string; anios: number[] }

export type ContrasteBoleta =
  | { estado: 'sin_boleta' }
  | { estado: 'coincide'; dias: number }
  | {
      estado: 'difiere'
      diasBoleta: number
      calendario: number
      habiles: number
      /** Positiva si la boleta dice más días que el rango capturado. */
      diferencia: number
    }

/**
 * La clave del parámetro de un tipo de incapacidad.
 *
 * Se ARMA y no se escribe a mano en cada llamada: un typo en una clave no produce un error, produce
 * "sin parámetro" para siempre — y eso se ve igual que un parámetro que de verdad falta cargar.
 */
export function claveDelTipo(tipo: TipoIncapacidad): string {
  return `incapacidad.${tipo}.dias_patrono`
}

/**
 * Los dos conteos del rango, y qué años les faltan feriados.
 *
 * Reutiliza `contarDiasHabiles` y `expandirDias`: no se reimplementa nada de calendario acá. Si esta
 * función contara distinto que el motor de vacaciones, el mismo rango de fechas daría dos números en
 * dos pantallas del mismo sistema.
 *
 * `aniosCargados` no es un adorno: hoy los feriados móviles de 2026 y 2027 no están cargados, así que
 * el conteo de días hábiles de esos años sale INFLADO. Que el aviso viaje dentro del conteo es lo que
 * hace imposible olvidarse de él más adelante.
 */
export function diasDeIncapacidad(
  desde: string,
  hasta: string,
  feriados: ReadonlySet<string>,
  aniosCargados: ReadonlySet<number>,
): ConteoIncapacidad {
  const inicio = Date.parse(`${desde}T00:00:00Z`)
  const fin = Date.parse(`${hasta}T00:00:00Z`)

  // Un rango invertido devuelve cero, no un negativo: un negativo se propagaría al reparto como si
  // el IHSS tuviera que pagar días que nadie estuvo incapacitado.
  const calendario =
    !Number.isFinite(inicio) || !Number.isFinite(fin) || fin < inicio
      ? 0
      : Math.round((fin - inicio) / MS_DIA) + 1

  return {
    calendario,
    habiles: contarDiasHabiles(desde, hasta, feriados),
    fechasHabiles: expandirDias(desde, hasta, feriados),
    aniosIncompletos: calendario === 0 ? [] : aniosIncompletos(desde, hasta, aniosCargados),
  }
}

/**
 * El parámetro de una clave cuya vigencia cubre la fecha.
 *
 * Los dos extremos están INCLUIDOS: el día en que empieza una vigencia ya rige, y el día en que
 * termina todavía rige. Es como se lee un decreto.
 *
 * ── Por qué "ambiguo" y no "gana el más reciente" ──
 * El índice único de la migración impide dos vigencias ABIERTAS de la misma clave, pero no dos
 * cerradas que se solapen. Si eso pasa, elegir la de `vigente_desde` más reciente sería defendible —y
 * sería un número inventado a partir de datos malos. La pantalla puede pedir que se corrijan las
 * vigencias; lo que no puede es pagar por sorteo.
 */
export function parametroVigente(
  parametros: readonly ParametroLegal[],
  clave: string,
  fecha: string,
): Vigencia {
  const cubren = parametros.filter(
    p =>
      p.clave === clave &&
      p.vigente_desde <= fecha &&
      (p.vigente_hasta === null || fecha <= p.vigente_hasta),
  )

  if (cubren.length === 0) return { estado: 'ninguno' }
  if (cubren.length > 1) return { estado: 'ambiguo', cuantos: cubren.length }
  return { estado: 'unico', parametro: cubren[0] }
}

/**
 * Reparte los días de una incapacidad entre el patrono y el IHSS.
 *
 * El parámetro se busca por la fecha de INICIO de la incapacidad, no por hoy: una incapacidad de
 * marzo se reparte con la regla que regía en marzo, aunque se registre en agosto. Es la razón entera
 * de que `rrhh_parametros_legales` esté versionada.
 *
 * Cuando devuelve `ok: true`, las dos partes suman siempre la base y ninguna es negativa. El mínimo
 * no es defensivo: sin él, una incapacidad de dos días con un tope de cinco diría que el patrono paga
 * cinco y el IHSS menos tres — y un negativo en una planilla es un cobro.
 */
export function repartir(
  conteo: ConteoIncapacidad,
  tipo: TipoIncapacidad,
  parametros: readonly ParametroLegal[],
  fechaInicio: string,
): Reparto {
  const clave = claveDelTipo(tipo)
  const vigencia = parametroVigente(parametros, clave, fechaInicio)

  if (vigencia.estado === 'ambiguo') {
    return { ok: false, motivo: 'vigencia_ambigua', clave, cuantos: vigencia.cuantos }
  }
  if (vigencia.estado === 'ninguno') return { ok: false, motivo: 'sin_parametro', clave }

  const { valor, unidad, vigente_desde, fuente } = vigencia.parametro

  // Una clave sembrada sin valor y una clave que no existe son el mismo problema para quien mira la
  // pantalla —falta cargar el número— y por eso comparten motivo.
  if (valor === null) return { ok: false, motivo: 'sin_parametro', clave }

  // La columna es `numeric` y el número lo teclea una persona: un valor imposible no es hipotético,
  // es un typo a una tecla de distancia. Redondearlo escondería el error. `planDeCarga` ya filtra
  // lo obvio en la pantalla, y esta comprobación igual se queda: es la que protege a las filas
  // cargadas antes de que esa pantalla existiera, y a cualquier `update` hecho a mano.
  if (!Number.isInteger(valor) || valor < 0) {
    return { ok: false, motivo: 'valor_invalido', clave, valor }
  }

  if (unidad !== 'dias_calendario' && unidad !== 'dias_habiles') {
    return { ok: false, motivo: 'unidad_desconocida', clave, unidad }
  }

  // El aviso de feriados dispara sólo cuando cambia el resultado. Con la unidad en días hábiles, un
  // año sin feriados cargados infla la base y con ella el reparto; con la unidad en días calendario,
  // los feriados no entran en la cuenta y bloquear sería un falso positivo que enseña a ignorar avisos.
  if (unidad === 'dias_habiles' && conteo.aniosIncompletos.length > 0) {
    return { ok: false, motivo: 'feriados_incompletos', clave, anios: conteo.aniosIncompletos }
  }

  const base = unidad === 'dias_calendario' ? conteo.calendario : conteo.habiles
  const patrono = Math.min(valor, base)

  return {
    ok: true,
    base,
    patrono,
    ihss: base - patrono,
    parametro: { clave, valor, unidad, vigente_desde, fuente },
  }
}

/**
 * Compara los días que escribió el médico con los que dan las fechas capturadas.
 *
 * Se compara contra los días CALENDARIO porque es lo que suele contar una boleta médica. Cuando no
 * coinciden devuelve los dos conteos, no sólo el que no cuadró: pasa a menudo que la boleta cuadre
 * con los hábiles, y ver los dos números es lo que permite darse cuenta.
 *
 * La discrepancia no se resuelve acá: se MUESTRA. Que el sistema imponga su número en silencio es lo
 * que hace que una boleta mal transcrita no se descubra nunca.
 */
export function contrasteBoleta(
  diasBoleta: number | null,
  conteo: ConteoIncapacidad,
): ContrasteBoleta {
  if (diasBoleta === null) return { estado: 'sin_boleta' }
  if (diasBoleta === conteo.calendario) return { estado: 'coincide', dias: diasBoleta }

  return {
    estado: 'difiere',
    diasBoleta,
    calendario: conteo.calendario,
    habiles: conteo.habiles,
    diferencia: diasBoleta - conteo.calendario,
  }
}

// ── La máquina de estados: de lo que alguien reporta a lo que la planilla paga ──

/**
 * Los tres estados de una incapacidad. Espejo del CHECK de `rrhh_incapacidades.estado`.
 *
 *   reportada  → la creó el propio colaborador. NO tiene días en `rrhh_ausencias`.
 *   registrada → alguien de RRHH ya vio la boleta. Sus días existen y la planilla los va a usar.
 *   anulada    → dejó de valer, con motivo escrito. Sus días fueron revertidos.
 *
 * La diferencia que importa está entre las dos primeras: los días de `rrhh_ausencias` son el
 * contrato con la planilla, y materializarlos con lo que alguien escribió en un formulario —antes
 * de que nadie viera el papel— dejaría que la planilla se mueva sin respaldo. Por eso una
 * incapacidad reportada se VE en la lista pero no cuenta todavía.
 */
export const ESTADOS_INCAPACIDAD = ['reportada', 'registrada', 'anulada'] as const

export type EstadoIncapacidad = (typeof ESTADOS_INCAPACIDAD)[number]

/**
 * Las transiciones permitidas. Tabla explícita, como `buildPerms`: agregar un estado obliga a
 * decir a dónde va, en vez de heredar permisos por descarte.
 *
 * 'registrada' NO vuelve a 'reportada': sus días ya existen, y desandarlos es exactamente lo que
 * hace `anular`, que además exige un motivo. Una vuelta atrás silenciosa dejaría días huérfanos.
 */
const TRANSICIONES_INCAPACIDAD: Record<EstadoIncapacidad, readonly EstadoIncapacidad[]> = {
  reportada: ['registrada', 'anulada'],
  registrada: ['anulada'],
  anulada: [],
}

export function transicionIncapacidadValida(
  desde: EstadoIncapacidad,
  hacia: EstadoIncapacidad,
): boolean {
  return TRANSICIONES_INCAPACIDAD[desde].includes(hacia)
}

/** `true` si el caso todavía cuenta: no está anulado. Reportada y registrada son las dos vigentes. */
export function esVigente(estado: EstadoIncapacidad): boolean {
  return estado !== 'anulada'
}

/**
 * `true` si este caso ya materializó sus días en `rrhh_ausencias`.
 *
 * Es la pregunta que decide si `diasIncompletos` tiene sentido: una reportada sin días no está
 * incompleta, está esperando. Marcarla en rojo diría que algo falló cuando el sistema hizo
 * exactamente lo que tenía que hacer.
 */
export function tieneDiasMaterializados(estado: EstadoIncapacidad): boolean {
  return estado === 'registrada'
}

/**
 * Lo que un colaborador puede escribir al reportar su propia incapacidad, y lo que NO.
 *
 * El diagnóstico no está en la lista. No es que no lo sepa —es suyo— sino que este formulario
 * existe para AVISAR, y el avisado es RRHH: escribirlo acá lo metería en una fila que después ve
 * quien administra el módulo, sin que nadie se lo haya pedido. El dato de salud entra al
 * expediente cuando entra la boleta, que es un documento con su propio control de acceso.
 *
 * `medico` y `centro_medico` sí, porque son lo que hace verificable la boleta.
 */
export interface ReporteIncapacidad {
  tipo: TipoIncapacidad
  desde: string
  hasta: string
  diasBoleta: number | null
  medico: string
  centroMedico: string
  notas: string
}

export type ValidacionReporte =
  | { ok: true }
  | { ok: false; campo: 'tipo' | 'fechas' | 'dias_boleta' | 'futuro'; error: string }

/**
 * Valida un reporte antes de que toque la base.
 *
 * `hoy` entra como parámetro y no se lee de `new Date()`: es la misma regla del resto del módulo,
 * y acá además importa porque la única validación temporal —no reportar una incapacidad que
 * todavía no empezó— tiene que poder probarse sin depender del reloj del runner.
 *
 * ── Por qué se rechaza el futuro y no el pasado ──
 * Una incapacidad es un hecho médico que YA ocurrió: la boleta la extiende un médico después de
 * ver a la persona. Una que empieza el mes que viene no es una incapacidad, es un plan, y
 * aceptarla dejaría días de ausencia futuros que nadie va a poder contrastar contra un papel.
 * El pasado, en cambio, es lo normal: la gente avisa cuando vuelve.
 */
export function validarReporte(r: ReporteIncapacidad, hoy: string): ValidacionReporte {
  if (!TIPOS_INCAPACIDAD_OFRECIDOS.includes(r.tipo)) {
    return { ok: false, campo: 'tipo', error: 'Elegí el tipo de incapacidad' }
  }
  if (!r.desde || !r.hasta) {
    return { ok: false, campo: 'fechas', error: 'Faltan las fechas de la incapacidad' }
  }
  if (r.hasta < r.desde) {
    return { ok: false, campo: 'fechas', error: 'La fecha de fin es anterior a la de inicio' }
  }
  if (r.desde > hoy) {
    return {
      ok: false,
      campo: 'futuro',
      error: 'Una incapacidad se reporta cuando ya empezó: la fecha de inicio no puede ser futura',
    }
  }
  if (r.diasBoleta !== null && (!Number.isInteger(r.diasBoleta) || r.diasBoleta <= 0)) {
    return {
      ok: false,
      campo: 'dias_boleta',
      error: 'Los días de la boleta tienen que ser un número entero mayor que cero',
    }
  }
  return { ok: true }
}
