import { antiguedad, diasVacacionesPorAntiguedad } from './organigrama'

/**
 * El motor de saldo de vacaciones.
 *
 * ── El saldo NO se almacena: se deriva ──
 * No hay ninguna columna `dias_disponibles` en la base. El saldo es esta función, calculada al
 * leer, sobre los períodos y las ausencias aprobadas.
 *
 * Un contador denormalizado es la forma más común de que un módulo de vacaciones empiece a
 * mentir: alguien corrige una ausencia a mano, el contador no se enteró, y desde ahí los dos
 * números discrepan sin que nadie sepa cuál es el bueno. Derivándolo, los hechos —las filas de
 * ausencia— son la única fuente, y no hay nada que sincronizar.
 *
 * ── Módulo puro ──
 * Sin Supabase y sin `new Date()`. La fecha de referencia entra por parámetro.
 */

/**
 * Cuántos períodos se pueden acumular antes de que los más viejos se venzan.
 *
 * **Es un valor por defecto documentado, no una certeza.** El Código del Trabajo limita la
 * acumulación de vacaciones, pero la regla exacta hay que confirmarla con el contador de MPL
 * (pregunta abierta 1 del plan del Incremento 2). Está acá, en una constante con nombre, para que
 * cambiarla sea una línea — y para que nadie tenga que buscarla dentro de un cálculo.
 */
export const PERIODOS_ACUMULABLES = 2

export interface Periodo {
  numero: number
  desde: string
  hasta: string
  /** Días que otorga el artículo 346 por ese año de servicio. */
  dias_derecho: number
  /**
   * Días que traía la persona del Excel al momento de la carga inicial. Separado de
   * `dias_derecho` a propósito: siempre se puede responder si un número lo calculó el sistema o
   * vino importado.
   */
  dias_iniciales?: number
}

export interface DetallePeriodo {
  numero: number
  desde: string
  hasta: string
  derecho: number
  tomado: number
  disponible: number
  /** True si el período completo ya venció por acumulación. */
  vencido_total: boolean
}

export interface Saldo {
  detalle: DetallePeriodo[]
  disponible: number
  tomado: number
  vencido: number
  /**
   * Días tomados por encima del derecho. Se reporta en vez de esconderse: es un dato que RRHH
   * tiene que ver —normalmente significa un adelanto o un error de captura— y dejarlo en un
   * `disponible` negativo lo haría propagarse como si fuera crédito.
   */
  excedido: number
}

/**
 * Los períodos de vacaciones que le corresponden a alguien, uno por año de servicio CUMPLIDO.
 *
 * El derecho se gana al cumplir el año, no durante: quien lleva 11 meses tiene cero períodos. Es
 * lo que dice el artículo 346 y es también lo que evita la pregunta incómoda de cuánto le
 * corresponde a alguien "a la mitad" de un año.
 */
export function periodosDe(fechaIngreso: string | null | undefined, hoy: string): Periodo[] {
  const a = antiguedad(fechaIngreso, hoy)
  if (!a || !fechaIngreso || a.anios < 1) return []

  const [anio, mes, dia] = fechaIngreso.split('-').map(Number)
  const periodos: Periodo[] = []

  for (let n = 1; n <= a.anios; n++) {
    const desde = fecha(anio + n - 1, mes, dia)
    // El período termina el día ANTES del siguiente aniversario.
    const hasta = diaAnterior(fecha(anio + n, mes, dia))
    periodos.push({ numero: n, desde, hasta, dias_derecho: diasVacacionesPorAntiguedad(n) })
  }
  return periodos
}

function fecha(anio: number, mes: number, dia: number): string {
  // Recorte al último día del mes, igual que en `antiguedad`: un ingreso el 31 no puede producir
  // un 31 de febrero.
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
  const d = Math.min(dia, ultimo)
  return `${anio}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function diaAnterior(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

/**
 * El saldo, derivado de los períodos y de lo tomado.
 *
 * Los días tomados llegan con el período al que se imputaron, o sin él. Los que llegan sin
 * imputar se consumen del período más VIEJO que siga vivo: es lo favorable al colaborador, porque
 * gasta primero lo que está por vencerse. Consumir del más nuevo le haría vencer días teniendo
 * saldo, que es el peor resultado posible.
 */
export function calcularSaldo(entrada: {
  periodos: readonly Periodo[]
  tomados: readonly { periodo: number | null; dias: number }[]
  hoy: string
}): Saldo {
  const { periodos, tomados } = entrada

  // Los períodos vivos son los últimos PERIODOS_ACUMULABLES. Los anteriores vencieron.
  const ordenados = [...periodos].sort((a, b) => a.numero - b.numero)
  const primerVivo = Math.max(0, ordenados.length - PERIODOS_ACUMULABLES)

  const detalle: DetallePeriodo[] = ordenados.map((p, i) => ({
    numero: p.numero,
    desde: p.desde,
    hasta: p.hasta,
    derecho: p.dias_derecho + (p.dias_iniciales ?? 0),
    tomado: 0,
    disponible: 0,
    vencido_total: i < primerVivo,
  }))

  // 1. Lo imputado a un período concreto va a ese período, vivo o vencido: es un hecho ocurrido.
  for (const t of tomados) {
    if (t.periodo === null) continue
    const d = detalle.find(x => x.numero === t.periodo)
    if (d) d.tomado += t.dias
  }

  // 2. Lo no imputado se reparte FIFO entre los vivos, del más viejo al más nuevo.
  let sinImputar = tomados.filter(t => t.periodo === null).reduce((n, t) => n + t.dias, 0)
  for (const d of detalle) {
    if (sinImputar <= 0) break
    if (d.vencido_total) continue
    const cabe = Math.max(0, d.derecho - d.tomado)
    const usa = Math.min(cabe, sinImputar)
    d.tomado += usa
    sinImputar -= usa
  }

  for (const d of detalle) {
    d.disponible = d.vencido_total ? 0 : Math.max(0, d.derecho - d.tomado)
  }

  const disponible = detalle.reduce((n, d) => n + d.disponible, 0)
  const tomado = detalle.reduce((n, d) => n + d.tomado, 0)
  const vencido = detalle
    .filter(d => d.vencido_total)
    .reduce((n, d) => n + Math.max(0, d.derecho - d.tomado), 0)

  return { detalle, disponible, tomado, vencido, excedido: sinImputar }
}

function diaSiguiente(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
}

/**
 * Qué días están por vencerse y cuándo, o null si no hay nada en riesgo.
 *
 * Es la única cifra del autoservicio que sirve para ACTUAR: "tenés 10 días disponibles" no le dice
 * a nadie que se apure; "10 días se vencen el 15 de marzo" sí.
 *
 * La fecha se DERIVA de `PERIODOS_ACUMULABLES`, no se inventa: con dos períodos acumulables, el
 * más viejo de los vivos se cae cuando se abre el siguiente, y el siguiente se abre el día después
 * de que cierra el último — o sea, en el próximo aniversario de ingreso. Si todavía no hay tantos
 * períodos como los acumulables, no hay nada por vencerse: al cumplir el año siguiente van a
 * seguir estando todos vivos.
 */
export function proximoVencimiento(
  saldo: Saldo,
): { numero: number; dias: number; fecha: string } | null {
  const vivos = saldo.detalle.filter(d => !d.vencido_total)
  if (vivos.length < PERIODOS_ACUMULABLES) return null

  const masViejo = vivos[0]
  const ultimo = saldo.detalle[saldo.detalle.length - 1]
  if (!masViejo || !ultimo) return null
  // Sin días disponibles no hay nada que perder, y avisar de un vencimiento de cero días sería
  // una alarma que enseña a ignorar las alarmas.
  if (masViejo.disponible <= 0) return null

  return { numero: masViejo.numero, dias: masViejo.disponible, fecha: diaSiguiente(ultimo.hasta) }
}
