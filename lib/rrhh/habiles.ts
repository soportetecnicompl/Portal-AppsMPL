/**
 * Días hábiles y feriados.
 *
 * Módulo PURO: los feriados entran como un conjunto de fechas, así que esta función no sabe de
 * dónde salen ni necesita la base para probarse. Es deliberado — es la lógica que más se puede
 * equivocar de todo el incremento.
 *
 * ── Por qué los feriados son datos y no un algoritmo ──
 * Los feriados de Honduras se dividen en fijos (1 de enero, 14 de abril, 1 de mayo,
 * 15 de septiembre, 25 de diciembre) y móviles: Semana Santa, que depende de la Pascua, y la
 * Semana Morazánica, que el Decreto 130-2014 creó consolidando el 3, 12 y 21 de octubre.
 *
 * Los móviles NO se calculan acá. Un algoritmo de Pascua o una regla de la Semana Morazánica
 * enterrados en este archivo serían una constante disfrazada, y un feriado mal calculado descuenta
 * un día de vacaciones que no corresponde — un error que el colaborador nota. Van en la tabla
 * `rrhh_feriados`, y `aniosIncompletos` existe para que la pantalla AVISE cuando faltan, en vez de
 * calcular con datos incompletos y no decir nada.
 *
 * ── Fechas como texto ISO ──
 * Todo se maneja como `YYYY-MM-DD`. El orden alfabético de ese formato es el cronológico, y la
 * aritmética se hace en UTC, así que no hay zona horaria que corra un día.
 */

const MS_DIA = 86_400_000

/** Los días de la semana que no se trabajan. Sábado (6) y domingo (0). */
const NO_LABORABLES = new Set([0, 6])

function aUtc(fecha: string): number {
  return Date.parse(`${fecha}T00:00:00Z`)
}

function aIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * ¿Es un día hábil?
 *
 * Evalúa cada día UNA vez contra las dos exclusiones. Es lo que evita el error clásico de contar
 * fines de semana y feriados por separado: un feriado que cae en sábado descontaría dos veces.
 */
export function esHabil(fecha: string, feriados: ReadonlySet<string>): boolean {
  if (feriados.has(fecha)) return false
  return !NO_LABORABLES.has(new Date(aUtc(fecha)).getUTCDay())
}

/**
 * Cuántos días hábiles hay entre dos fechas, ambas incluidas.
 *
 * Un rango invertido devuelve 0 y no un número negativo: una solicitud con las fechas al revés es
 * un error de captura, y un negativo se propagaría al saldo como si fuera un crédito.
 */
export function contarDiasHabiles(
  desde: string,
  hasta: string,
  feriados: ReadonlySet<string>,
): number {
  const inicio = aUtc(desde)
  const fin = aUtc(hasta)
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin < inicio) return 0

  let cuenta = 0
  for (let ms = inicio; ms <= fin; ms += MS_DIA) {
    if (esHabil(aIso(ms), feriados)) cuenta++
  }
  return cuenta
}

/**
 * Las fechas hábiles del rango, en orden.
 *
 * Es lo que alimenta las filas de `rrhh_ausencias` — una por día. Su longitud coincide siempre
 * con `contarDiasHabiles` porque las dos recorren el rango con el mismo criterio: son la misma
 * verdad, y si discreparan, el número que ve el colaborador y las filas que consume la planilla
 * dirían cosas distintas.
 */
export function expandirDias(
  desde: string,
  hasta: string,
  feriados: ReadonlySet<string>,
): string[] {
  const inicio = aUtc(desde)
  const fin = aUtc(hasta)
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin < inicio) return []

  const dias: string[] = []
  for (let ms = inicio; ms <= fin; ms += MS_DIA) {
    const fecha = aIso(ms)
    if (esHabil(fecha, feriados)) dias.push(fecha)
  }
  return dias
}

/**
 * Los años del rango a los que les FALTAN feriados.
 *
 * Sin esta comprobación, una solicitud de un año sin feriados cargados contaría MÁS días hábiles
 * de los reales y nadie se enteraría: el número saldría plausible. La pantalla usa esto para
 * avisar antes de que alguien apruebe con un cálculo incompleto.
 *
 * El conjunto que hay que pasarle es el de años **con móviles** (`resumirFeriados`), no el de años
 * con algún feriado. Antes se le pasaba el segundo y por eso un año a medias —con los fijos
 * sembrados y sin los móviles— pasaba el filtro. Ver el bloque de `resumirFeriados`.
 */
export function aniosIncompletos(
  desde: string,
  hasta: string,
  aniosConMoviles: ReadonlySet<number>,
): number[] {
  const primero = Number(desde.slice(0, 4))
  const ultimo = Number(hasta.slice(0, 4))
  if (!Number.isFinite(primero) || !Number.isFinite(ultimo) || ultimo < primero) return []

  const faltantes: number[] = []
  for (let a = primero; a <= ultimo; a++) {
    if (!aniosConMoviles.has(a)) faltantes.push(a)
  }
  return faltantes
}

/** Una fila de `rrhh_feriados`, con lo poco que hace falta para resumirla. */
export interface FilaFeriado {
  fecha: string
  tipo: string
}

/**
 * Las filas de `rrhh_feriados`, resumidas en lo que consumen el conteo y el aviso.
 *
 * ── Por qué el año se mide por los MÓVILES ──
 * Los fijos se siembran de corrido para varios años; los móviles se cargan año por año, porque
 * dependen de la Pascua y de un decreto. Un año con los fijos y sin los móviles TIENE feriados, así
 * que la comprobación vieja —que sólo miraba si el año aparecía— lo daba por bueno; pero le faltan
 * cinco días y el conteo de hábiles sale de más, en silencio. No es hipotético: 2028, 2029 y 2030
 * estuvieron exactamente así hasta que se cargaron.
 *
 * ── Por qué "al menos uno" y no una cuenta ──
 * Lo normal son cinco móviles al año (dos de Semana Santa y tres de la Semana Morazánica), pero un
 * año en que el Viernes Santo cae sobre un feriado fijo tiene cuatro, porque esa fecha ya existe y
 * se conserva como fija — pasa en 2028. Exigir un número convertiría ese año legítimo en una alarma
 * permanente, y una alarma que siempre suena enseña a ignorarla.
 *
 * ── Lo que esto NO detecta ──
 * Un año con la Semana Santa cargada y la Morazánica no: tiene móviles, así que pasa. Detectarlo
 * pediría saber en qué meses caen, o sea meter el calendario hondureño dentro de este módulo — que
 * es justo lo que el bloque de arriba prohíbe. La defensa contra eso es cargar los dos grupos
 * juntos, como hacen las migraciones.
 */
export function resumirFeriados(filas: readonly FilaFeriado[]): {
  fechas: Set<string>
  aniosConMoviles: Set<number>
} {
  const fechas = new Set<string>()
  const aniosConMoviles = new Set<number>()

  for (const f of filas) {
    // Para CONTAR días, un feriado es un feriado: fijos y móviles entran igual.
    fechas.add(f.fecha)
    if (f.tipo === 'movil') aniosConMoviles.add(Number(f.fecha.slice(0, 4)))
  }
  return { fechas, aniosConMoviles }
}
