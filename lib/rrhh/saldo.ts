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
 * ── El libro mayor también se deriva ──
 * `calcularSaldo` no calcula un número: REPRODUCE la historia en orden y devuelve cada movimiento
 * con su saldo corriente. El disponible es el último renglón de esa lista, no un segundo cálculo.
 *
 * Eso resuelve dos cosas de una. La primera es que el vencimiento —la única resta que ocurre sola,
 * sin que la persona pida nada— pasa a tener dónde leerse: antes el saldo bajaba y no había
 * pantalla que lo explicara. La segunda es que las tomas viejas se cobran del período que estaba
 * abierto ESE día. La versión anterior las repartía entre los períodos vivos AL DÍA DE HOY, y con
 * eso unas vacaciones de 2021 le descontaban días de 2026 a alguien que ya los había pagado con un
 * período que de todas formas se le iba a vencer.
 *
 * Y no hay tabla de movimientos, por la misma razón que no hay contador: guardarlos sería una
 * segunda versión de la verdad que un día discreparía de la primera.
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

/**
 * Los períodos de una persona: los que RRHH cargó, MÁS los que se han cumplido desde la carga.
 *
 * Antes, con una sola fila guardada se usaban solo las guardadas: `cargarSaldoInicial` las crea y
 * nada crea el siguiente, así que quien tenía períodos cargados dejaba de acumular vacaciones el
 * día de su siguiente aniversario. Ahora lo guardado manda (es lo que RRHH conció) y lo que viene
 * después, que no puede estar guardado todavía, se deriva de la antigüedad con la misma regla del
 * artículo 346. Los períodos cargados se numeran con `periodosDe`, así que el número es el mismo.
 */
export function periodosVigentes(
  guardados: readonly Periodo[],
  fechaIngreso: string | null | undefined,
  hoy: string,
): Periodo[] {
  if (guardados.length === 0) return periodosDe(fechaIngreso, hoy)
  const ultimo = Math.max(...guardados.map(p => p.numero))
  return [...guardados, ...periodosDe(fechaIngreso, hoy).filter(p => p.numero > ultimo)]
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
 * Una toma: días de vacaciones efectivamente usados.
 *
 * ── Por qué lleva fecha ──
 * La versión anterior de este motor recibía solo `{periodo, dias}` y repartía lo no imputado entre
 * los períodos VIVOS AL DÍA DE HOY. Eso da el número equivocado en cuanto pasa el tiempo: unas
 * vacaciones tomadas en 2021 salían del período 1 —que era el que estaba abierto entonces— pero el
 * cálculo se las cobraba al período 5, que es el más viejo de los vivos hoy. El colaborador perdía
 * días que ya había pagado con un período que de todas formas se le iba a vencer.
 *
 * Con la fecha, el motor puede REPRODUCIR lo que pasó en orden, y ahí no hay ambigüedad: cada toma
 * se cobra de lo que estaba abierto ESE día. Es también lo que hace posible el libro mayor: sin
 * orden no hay saldo corriente que mostrar.
 */
export interface Toma {
  /** El primer día de la ausencia. */
  fecha: string
  /** El último día. Igual a `fecha` cuando es un solo día; sirve para mostrar el rango. */
  hasta?: string
  /** Días REALES de ausencia, no días corridos entre las puntas. */
  dias: number
  /** El período al que se imputó, si alguno. Casi siempre null: el motor reparte FIFO. */
  periodo: number | null
  /** El motivo que escribió quien la pidió, cuando vino de una solicitud. */
  motivo?: string
}

/**
 * Días por compensación (horas o días extra trabajados) que aprobó Recursos Humanos.
 *
 * No pertenecen a ningún período, y de ahí salen sus tres reglas: los puede tener quien todavía no
 * cumple un año, no se vencen con el período abierto, y se gastan DESPUÉS de los días que sí vencen.
 */
export interface Credito {
  /** El día trabajado que se compensa: desde ahí cuenta. */
  fecha: string
  /** De medio en medio día. */
  dias: number
  motivo?: string
}

/**
 * Qué le pasó al saldo y cuándo.
 *
 * `apertura`, `carga_inicial` y `credito` suman; `toma` y `vencimiento` restan. Nunca hay un movimiento de
 * cero días: un renglón que dice "se vencieron 0 días" es ruido que enseña a no leer el libro.
 */
export type TipoMovimiento = 'apertura' | 'carga_inicial' | 'credito' | 'toma' | 'vencimiento'

export interface Movimiento {
  fecha: string
  tipo: TipoMovimiento
  /** Firmado: positivo suma al saldo, negativo lo resta. */
  dias: number
  /** El saldo DESPUÉS de este movimiento. Puede ser negativo: ver `excedido`. */
  saldo: number
  /** El período involucrado. null en una toma que se repartió entre varios. */
  periodo: number | null
  /** El período que abre o vence, para poder nombrarlo sin volver a buscarlo. */
  rango: { desde: string; hasta: string } | null
  /** El último día de una toma, cuando abarca más de uno. */
  hasta: string | null
  motivo: string | null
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
  /** Los días por compensación, aparte de los períodos: `disponible` es la suma de los dos. */
  creditos: { otorgado: number; tomado: number; disponible: number }
  /**
   * El libro mayor: cada movimiento en orden, con el saldo corriente.
   *
   * No se guarda en ninguna tabla. Se deriva de los mismos períodos y ausencias de los que sale el
   * saldo — y de hecho `disponible` ES el último renglón de esta lista, no un segundo cálculo.
   * Guardarlo sería crear una segunda versión de la verdad que un día discreparía de la primera.
   */
  movimientos: Movimiento[]
  disponible: number
  tomado: number
  vencido: number
  /**
   * Días tomados por encima de lo que alcanzaron a respaldar los períodos. Se reporta en vez de
   * esconderse: normalmente significa un adelanto o un error de captura, y dejarlo dentro de un
   * `disponible` negativo lo haría propagarse como si fuera crédito.
   *
   * Es exactamente el saldo corriente en negativo al final del libro. Un adelanto tomado antes de
   * cumplir el año NO queda acá para siempre: la siguiente apertura lo salda, igual que en la
   * realidad.
   */
  excedido: number
}

/** El orden dentro de un mismo día. */
const ORDEN: Record<TipoMovimiento, number> = {
  apertura: 0,
  carga_inicial: 1,
  credito: 2,
  // Una toma el mismo día en que abre un período usa ese período; una el día en que otro se vence
  // todavía alcanza a usar el que se está cayendo. Las dos cosas son favorables al colaborador y
  // las dos salen de poner la toma en el medio.
  toma: 3,
  vencimiento: 4,
}

interface Evento {
  fecha: string
  tipo: TipoMovimiento
  orden: number
  periodo?: DetallePeriodo
  dias?: number
  toma?: Toma
  credito?: Credito
}

/**
 * El saldo, derivado de los períodos y de lo tomado — reproduciendo la historia en orden.
 *
 * ── Cómo funciona ──
 * Se arman los eventos (cada período que abre, cada toma, cada vencimiento), se ordenan por fecha
 * y se recorren llevando dos cosas: cuánto queda en cada período ABIERTO y cuánta deuda hay.
 *
 * - Una toma imputada se cobra de su período; si no alcanza, sigue por los demás.
 * - Una toma sin imputar se cobra del período abierto más VIEJO. Es lo favorable al colaborador:
 *   gasta primero lo que está por vencerse. Cobrar del más nuevo le haría vencer días teniendo
 *   saldo, que es el peor resultado posible.
 * - Lo que no alcanza a cobrarse queda como deuda, y la próxima apertura la salda. Así un adelanto
 *   —vacaciones antes de cumplir el año— se comporta como lo que es: días prestados contra el
 *   período siguiente, no un error permanente.
 * - Un período vence cuando abre el que está `PERIODOS_ACUMULABLES` lugares más adelante, y lo que
 *   le quedaba se pierde ahí, en esa fecha.
 *
 * El saldo corriente del último movimiento ES `disponible`. No hay dos cálculos que puedan
 * discrepar.
 *
 * ── Por qué ya no recibe `hoy` ──
 * La versión anterior lo pedía y no lo usaba: quién estaba vivo lo decidía la POSICIÓN en la lista
 * (los últimos `PERIODOS_ACUMULABLES`). La reproducción dice lo mismo en fechas, así que el
 * parámetro dejó de tener a qué referirse. Quién arma la lista de períodos es quien decide hasta
 * qué fecha llega — `periodosDe` solo emite años CUMPLIDOS— y eso ya estaba resuelto ahí.
 */
export function calcularSaldo(entrada: {
  periodos: readonly Periodo[]
  tomas: readonly Toma[]
  /** Solo los aprobados: los pendientes, rechazados y anulados no llegan hasta acá. */
  creditos?: readonly Credito[]
}): Saldo {
  const ordenados = [...entrada.periodos].sort((a, b) => a.numero - b.numero)

  const detalle: DetallePeriodo[] = ordenados.map(p => ({
    numero: p.numero,
    desde: p.desde,
    hasta: p.hasta,
    derecho: p.dias_derecho + Math.max(0, p.dias_iniciales ?? 0),
    tomado: 0,
    disponible: 0,
    vencido_total: false,
  }))

  const eventos: Evento[] = []

  ordenados.forEach((p, i) => {
    // El período se gana al CUMPLIR el año, o sea el día después de que cierra.
    const abre = diaSiguiente(p.hasta)
    const d = detalle[i]!
    eventos.push({ fecha: abre, tipo: 'apertura', orden: ORDEN.apertura, periodo: d, dias: p.dias_derecho })
    if ((p.dias_iniciales ?? 0) !== 0) {
      eventos.push({
        fecha: abre, tipo: 'carga_inicial', orden: ORDEN.carga_inicial, periodo: d,
        dias: p.dias_iniciales!,
      })
    }

    // Se vence cuando abre el que está PERIODOS_ACUMULABLES lugares más adelante. Si ese período
    // todavía no existe, este sigue vivo: es la misma regla que "los últimos N están vivos",
    // dicha en fechas en vez de en posiciones.
    const releva = ordenados[i + PERIODOS_ACUMULABLES]
    if (releva) {
      d.vencido_total = true
      eventos.push({ fecha: diaSiguiente(releva.hasta), tipo: 'vencimiento', orden: ORDEN.vencimiento, periodo: d })
    }
  })

  for (const t of entrada.tomas) {
    eventos.push({ fecha: t.fecha, tipo: 'toma', orden: ORDEN.toma, toma: t })
  }

  for (const c of entrada.creditos ?? []) {
    eventos.push({ fecha: c.fecha, tipo: 'credito', orden: ORDEN.credito, credito: c })
  }

  eventos.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden - b.orden)

  /** Lo que queda en cada período abierto, en orden de apertura. El primero es el más viejo. */
  const abiertos: { d: DetallePeriodo; restante: number }[] = []
  /** El fondo de los días por compensación: uno solo, no vence y se cobra al final. */
  const fondo = { otorgado: 0, tomado: 0, disponible: 0 }
  let deuda = 0
  let saldo = 0
  const movimientos: Movimiento[] = []

  /** Acredita días a un período. La deuda se salda antes que nada: son días que ya se usaron. */
  const abrir = (fecha: string, d: DetallePeriodo, dias: number, tipo: TipoMovimiento) => {
    const paga = Math.min(deuda, dias)
    deuda -= paga
    d.tomado += paga

    const abierto = abiertos.find(a => a.d === d)
    if (abierto) abierto.restante += dias - paga
    else abiertos.push({ d, restante: dias - paga })

    saldo += dias
    movimientos.push({
      fecha, tipo, dias, saldo, periodo: d.numero,
      rango: { desde: d.desde, hasta: d.hasta }, hasta: null, motivo: null,
    })
  }

  /**
   * Cobra días de los períodos abiertos, del más VIEJO al más nuevo, después de los días por
   * compensación (que no vencen: gastarlos antes haría vencer los otros), y devuelve lo que no alcanzó
   * a cubrirse. Lo usan las tomas y también el ajuste negativo de la carga inicial: los dos son
   * días consumidos, y cobrarlos con la misma regla es lo que evita que un período quede con
   * `derecho - tomado` distinto de su `disponible`.
   */
  const cobrar = (dias: number, preferido: number | null): number => {
    let porCobrar = dias
    const primero = preferido === null ? undefined : abiertos.find(a => a.d.numero === preferido)
    const orden = primero ? [primero, ...abiertos.filter(x => x !== primero)] : abiertos
    for (const a of orden) {
      if (porCobrar <= 0) break
      const usa = Math.min(a.restante, porCobrar)
      a.restante -= usa
      a.d.tomado += usa
      porCobrar -= usa
    }
    const delFondo = Math.min(fondo.disponible, porCobrar)
    fondo.disponible -= delFondo
    fondo.tomado += delFondo
    return porCobrar - delFondo
  }

  for (const e of eventos) {
    if (e.tipo === 'apertura' || (e.tipo === 'carga_inicial' && e.dias! > 0)) {
      abrir(e.fecha, e.periodo!, e.dias!, e.tipo)
      continue
    }

    if (e.tipo === 'credito') {
      const c = e.credito!
      // Igual que una apertura: primero salda lo que ya se tomó de más.
      const paga = Math.min(deuda, c.dias)
      deuda -= paga
      fondo.otorgado += c.dias
      fondo.tomado += paga
      fondo.disponible += c.dias - paga
      saldo += c.dias
      movimientos.push({
        fecha: c.fecha, tipo: 'credito', dias: c.dias, saldo, periodo: null,
        rango: null, hasta: null, motivo: c.motivo ?? null,
      })
      continue
    }

    // ── El ajuste NEGATIVO de la carga inicial ──
    // `dias_iniciales` puede ser negativo, y es el caso más común: el Excel dice menos días que el
    // artículo 346 porque la persona tomó vacaciones antes de que existiera el sistema y no hay
    // ausencias que lo registren (ver `cargarSaldoInicial`). Son días CONSUMIDOS, así que se
    // cobran igual que una toma en vez de rebajar el derecho: la tabla de períodos dice entonces
    // "te correspondían 10, usaste 4" y no "te correspondían 6", que es lo que de verdad pasó.
    if (e.tipo === 'carga_inicial') {
      deuda += cobrar(-e.dias!, null)
      saldo += e.dias!
      movimientos.push({
        fecha: e.fecha, tipo: 'carga_inicial', dias: e.dias!, saldo, periodo: e.periodo!.numero,
        rango: { desde: e.periodo!.desde, hasta: e.periodo!.hasta }, hasta: null, motivo: null,
      })
      continue
    }

    if (e.tipo === 'vencimiento') {
      const i = abiertos.findIndex(a => a.d === e.periodo)
      const perdido = i >= 0 ? abiertos[i]!.restante : 0
      if (i >= 0) abiertos.splice(i, 1)
      if (perdido <= 0) continue

      saldo -= perdido
      movimientos.push({
        fecha: e.fecha, tipo: 'vencimiento', dias: -perdido, saldo, periodo: e.periodo!.numero,
        rango: { desde: e.periodo!.desde, hasta: e.periodo!.hasta }, hasta: null, motivo: null,
      })
      continue
    }

    const t = e.toma!
    // El período imputado va primero si está abierto —una imputación es un hecho registrado— y lo
    // que no alcance sigue por los demás en vez de perderse.
    deuda += cobrar(t.dias, t.periodo)

    saldo -= t.dias
    movimientos.push({
      fecha: t.fecha, tipo: 'toma', dias: -t.dias, saldo, periodo: t.periodo,
      rango: null, hasta: t.hasta ?? null, motivo: t.motivo ?? null,
    })
  }

  for (const d of detalle) {
    d.disponible = abiertos.find(a => a.d === d)?.restante ?? 0
  }

  // Sale del libro y no de `entrada.tomas`, para que incluya el ajuste negativo de la carga
  // inicial: también son días usados, y dejarlos fuera haría que `Σ detalle.tomado` no coincidiera
  // con este número.
  const tomado = movimientos
    .filter(m => m.dias < 0 && m.tipo !== 'vencimiento')
    .reduce((n, m) => n - m.dias, 0)
  const vencido = movimientos
    .filter(m => m.tipo === 'vencimiento')
    .reduce((n, m) => n - m.dias, 0)

  return {
    detalle,
    creditos: fondo,
    movimientos,
    // El saldo corriente al final del libro. Negativo significa que se tomó de más.
    disponible: Math.max(0, saldo),
    tomado,
    vencido,
    excedido: Math.max(0, -saldo),
  }
}

/**
 * Junta las ausencias día por día en tomas, usando la solicitud que las originó.
 *
 * `rrhh_ausencias` guarda UNA FILA POR DÍA porque es lo que la planilla necesita preguntar. Para un
 * libro mayor eso es ilegible: una semana de vacaciones serían cinco renglones de un día.
 *
 * Se agrupa por `solicitud_id` y no por fechas contiguas a propósito. La solicitud es el registro
 * de lo que la persona pidió —con su motivo y sus puntas— así que agrupar por ella reconstruye
 * exactamente eso, y de paso resuelve el fin de semana en el medio sin necesitar los feriados. Los
 * días que RRHH registró directamente no tienen solicitud, y por eso quedan uno por renglón: no
 * hay nada en la base que diga que fueron una sola ausencia, y juntarlos sería inventarlo.
 */
export function agruparTomas(
  filas: readonly {
    fecha: string
    periodo: number | null
    solicitud_id?: string | null
    motivo?: string | null
  }[],
): Toma[] {
  const porSolicitud = new Map<string, Toma>()
  const sueltas: Toma[] = []

  for (const f of filas) {
    const una: Toma = {
      fecha: f.fecha, hasta: f.fecha, dias: 1, periodo: f.periodo,
      ...(f.motivo ? { motivo: f.motivo } : {}),
    }
    if (!f.solicitud_id) {
      sueltas.push(una)
      continue
    }
    const ya = porSolicitud.get(f.solicitud_id)
    if (!ya) {
      porSolicitud.set(f.solicitud_id, una)
      continue
    }
    ya.dias++
    if (f.fecha < ya.fecha) ya.fecha = f.fecha
    if (f.fecha > (ya.hasta ?? f.fecha)) ya.hasta = f.fecha
  }

  return [...porSolicitud.values(), ...sueltas].sort((a, b) => a.fecha.localeCompare(b.fecha))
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
 * La fecha se DERIVA de `PERIODOS_ACUMULABLES`, no se inventa. Un período se abre el día después
 * de que cierra (el derecho se gana al cumplir el año), y el más viejo de los vivos se cae cuando
 * se abre el que está `PERIODOS_ACUMULABLES` lugares más adelante: el mismo que usa el motor en
 * `calcularSaldo`. Ese período todavía no existe (el último que hay ya se abrió), así que su fecha
 * es el aniversario que cae `PERIODOS_ACUMULABLES` años después de aquel en que se abrió el más
 * viejo. Si todavía no hay tantos períodos como los acumulables, no hay nada por vencerse: al
 * cumplir el año siguiente van a seguir estando todos vivos.
 *
 * Antes devolvía el día después de que cerró el ÚLTIMO período: una fecha que ya pasó. Por eso el
 * aviso de 60, 30 y 15 días nunca salía y la pantalla mostraba un vencimiento en el pasado.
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

  // El aniversario en que se abrió el más viejo, más PERIODOS_ACUMULABLES años. Un ingreso en 29 de
  // febrero recorta al 28 en los años no bisiestos (igual que `periodosDe`).
  const [anio, mes, dia] = diaSiguiente(masViejo.hasta).split('-').map(Number) as [number, number, number]
  return { numero: masViejo.numero, dias: masViejo.disponible, fecha: fecha(anio + PERIODOS_ACUMULABLES, mes, dia) }
}
