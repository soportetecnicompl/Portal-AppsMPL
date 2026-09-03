/**
 * El calendario de ausencias: quién está fuera y cuándo.
 *
 * Módulo PURO. Las ausencias entran como una lista, los feriados como un conjunto y la fecha de
 * referencia como parámetro — igual que en lib/rrhh/habiles.ts y lib/rrhh/saldo.ts. No hay
 * `new Date()` sin argumentos en ninguna función exportada: el "hoy" lo decide el servidor y viaja
 * como dato, así que el mismo mes se ve igual en Tegucigalpa que en el runner de los tests.
 *
 * ── El solapamiento es un dato, no una prohibición ──
 * Este archivo CUENTA cuántas personas coinciden fuera y no decide nada. Cuántos pueden faltar a
 * la vez depende de si es cierre de mes, de quién cubre a quién y de cosas que no están en la base
 * — es una decisión de la jefatura. Un límite duro acá se convertiría en la primera regla que
 * alguien pide saltarse, y la salida sería un permiso especial para saltarla: peor que no tenerla.
 * Lo que sí evita el error real (aprobar tres vacaciones simultáneas en un equipo de cuatro) es
 * que el número esté a la vista EN EL MOMENTO de aprobar, y eso es lo que `resumirSolapamiento`
 * le entrega a la bandeja.
 *
 * ── Fechas como texto ISO ──
 * Todo es `YYYY-MM-DD` y los meses `YYYY-MM`. El orden alfabético de esos formatos es el
 * cronológico y la aritmética se hace en UTC, así que no hay zona horaria que corra un día.
 */

import { esHabil } from './habiles'
import { TIPO_AUSENCIA_VELADA, seVela } from './estados-solicitud'

const MS_DIA = 86_400_000

/** Sábado (6) y domingo (0), en la numeración de `getUTCDay`. */
const FIN_DE_SEMANA = new Set([0, 6])

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
] as const

/** Los encabezados de la rejilla. La semana arranca en lunes, como los calendarios de acá. */
export const DIAS_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const

/**
 * Lo que el calendario necesita de una ausencia.
 *
 * Es un subconjunto estructural de lo que devuelve `getAusenciasDelRango`: las filas reales traen
 * más campos y son asignables a esto. Se declara acá para que los tests puedan armar una ausencia
 * sin inventar un uuid ni un `periodo_id`.
 */
export interface AusenciaCalendario {
  employee_id: string
  fecha: string
  tipo: string
  colaborador: string
  sede: string
  departamento: string
  departamentoId: string | null
}

export interface DiaCalendario {
  fecha: string
  /** El número que se imprime en la celda. */
  dia: number
  /** false en los días de relleno que completan la primera y la última semana. */
  delMes: boolean
  esHoy: boolean
  finDeSemana: boolean
  feriado: boolean
  ausencias: readonly AusenciaCalendario[]
  /** Personas distintas fuera ese día. Una persona con dos ausencias el mismo día cuenta una. */
  personas: number
}

export interface ResumenSolapamiento {
  /** Días del rango en los que hay al menos otra persona fuera. */
  dias: number
  /** Nombres distintos, ordenados. Es lo que la jefatura reconoce de un vistazo. */
  personas: readonly string[]
  /** El día de mayor coincidencia. null si no hay ninguna. */
  pico: { fecha: string; cantidad: number } | null
}

export interface GrupoCalendario {
  clave: string
  etiqueta: string
  /** Días-persona: la suma de las ausencias del grupo en el rango. */
  diasPersona: number
  /** Personas distintas del grupo que estuvieron fuera. */
  personas: number
  /** El día de mayor coincidencia dentro del grupo, que es la señal de riesgo de cobertura. */
  pico: { fecha: string; cantidad: number } | null
}

function aUtc(fecha: string): number {
  return Date.parse(`${fecha}T00:00:00Z`)
}

function aIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/** Lunes = 0 … domingo = 6. Es el desplazamiento que ordena la rejilla. */
function indiceLunes(ms: number): number {
  return (new Date(ms).getUTCDay() + 6) % 7
}

/**
 * ¿Es un `YYYY-MM` real?
 *
 * El mes llega de la URL, así que puede ser cualquier cosa. Se valida en vez de confiar: un
 * `2026-13` produciría un `Date` inválido y la rejilla saldría vacía sin decir por qué.
 */
export function mesValido(mes: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(mes)
}

/** El mes al que pertenece una fecha. */
export function mesDe(fecha: string): string {
  return fecha.slice(0, 7)
}

/**
 * El mes desplazado `n` posiciones. Negativo va hacia atrás.
 *
 * Se hace con aritmética de meses y no sumando días, porque sumar 30 días a enero da febrero pero
 * sumar 30 a marzo puede dar abril o mayo según el año.
 */
export function desplazarMes(mes: string, n: number): string {
  const anio = Number(mes.slice(0, 4))
  const m = Number(mes.slice(5, 7))
  const total = anio * 12 + (m - 1) + n
  const nuevoAnio = Math.floor(total / 12)
  const nuevoMes = total - nuevoAnio * 12 + 1
  return `${String(nuevoAnio).padStart(4, '0')}-${String(nuevoMes).padStart(2, '0')}`
}

/** `2026-09` → `septiembre de 2026`. Los nombres son datos: no depende del locale del runtime. */
export function nombreMes(mes: string): string {
  const i = Number(mes.slice(5, 7)) - 1
  const nombre = MESES[i]
  if (nombre === undefined) return mes
  return `${nombre} de ${mes.slice(0, 4)}`
}

/** El primer y el último día del mes. */
export function rangoDelMes(mes: string): { desde: string; hasta: string } {
  const anio = Number(mes.slice(0, 4))
  const m = Number(mes.slice(5, 7))
  return { desde: `${mes}-01`, hasta: aIso(Date.UTC(anio, m, 1) - MS_DIA) }
}

/**
 * El rango que la rejilla muestra: semanas completas de lunes a domingo.
 *
 * Es más ancho que el mes, y a propósito: la consulta tiene que traer también las ausencias de los
 * días de relleno. Si trajera solo el mes, la última semana de agosto aparecería vacía al mirar
 * septiembre y alguien leería que no hay nadie fuera.
 */
export function rangoVisible(mes: string): { desde: string; hasta: string } {
  const { desde, hasta } = rangoDelMes(mes)
  const inicio = aUtc(desde) - indiceLunes(aUtc(desde)) * MS_DIA
  const fin = aUtc(hasta) + (6 - indiceLunes(aUtc(hasta))) * MS_DIA
  return { desde: aIso(inicio), hasta: aIso(fin) }
}

/**
 * Las fechas corridas de un rango, ambas incluidas.
 *
 * Corridas, no hábiles, y no necesita feriados: las ausencias solo existen en días hábiles, así
 * que un sábado incluido en el recorrido aporta cero coincidencias. Pedir el conjunto de feriados
 * para llegar al mismo resultado sería acoplar el calendario a un dato que no cambia la respuesta.
 */
export function diasDelRango(desde: string, hasta: string): string[] {
  const inicio = aUtc(desde)
  const fin = aUtc(hasta)
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin < inicio) return []

  const dias: string[] = []
  for (let ms = inicio; ms <= fin; ms += MS_DIA) dias.push(aIso(ms))
  return dias
}

/** Las ausencias indexadas por fecha. */
export function agruparPorFecha(
  ausencias: readonly AusenciaCalendario[],
): Map<string, AusenciaCalendario[]> {
  const porFecha = new Map<string, AusenciaCalendario[]>()
  for (const a of ausencias) {
    const lista = porFecha.get(a.fecha)
    if (lista) lista.push(a)
    else porFecha.set(a.fecha, [a])
  }
  return porFecha
}

function personasDistintas(ausencias: readonly AusenciaCalendario[]): number {
  return new Set(ausencias.map(a => a.employee_id)).size
}

/**
 * La rejilla del mes, semana por semana.
 *
 * Devuelve SIEMPRE semanas completas de siete días —incluidos los de relleno, marcados con
 * `delMes: false`— para que la vista no tenga que calcular desplazamientos ni celdas vacías. Toda
 * la aritmética de calendario vive acá, donde se puede probar.
 */
export function construirMes(
  mes: string,
  ausencias: readonly AusenciaCalendario[],
  contexto: { feriados: ReadonlySet<string>; hoy: string },
): DiaCalendario[][] {
  if (!mesValido(mes)) return []

  const porFecha = agruparPorFecha(ausencias)
  const { desde, hasta } = rangoVisible(mes)
  const semanas: DiaCalendario[][] = []
  let semana: DiaCalendario[] = []

  for (const fecha of diasDelRango(desde, hasta)) {
    const delDia = porFecha.get(fecha) ?? []
    semana.push({
      fecha,
      dia: Number(fecha.slice(8, 10)),
      delMes: fecha.slice(0, 7) === mes,
      esHoy: fecha === contexto.hoy,
      finDeSemana: FIN_DE_SEMANA.has(new Date(aUtc(fecha)).getUTCDay()),
      feriado: contexto.feriados.has(fecha),
      ausencias: delDia,
      personas: personasDistintas(delDia),
    })
    if (semana.length === 7) {
      semanas.push(semana)
      semana = []
    }
  }
  // `rangoVisible` cierra en domingo, así que no queda resto. La comprobación está por si alguien
  // cambia ese contrato: mejor una semana corta visible que días que desaparecen sin aviso.
  if (semana.length > 0) semanas.push(semana)
  return semanas
}

/**
 * Cuánta gente coincide fuera durante un rango.
 *
 * Es lo que la bandeja muestra al aprobar. `excluir` saca a la persona de la propia solicitud —si
 * ya tiene ausencias en esas fechas (una solicitud anterior, una incapacidad) no son coincidencia
 * con nadie— y `departamentoId` acota al equipo, que es donde el solapamiento significa algo: dos
 * personas fuera el mismo día en departamentos distintos no se dejan de cubrir entre sí.
 *
 * Si la persona no tiene departamento asignado NO se filtra: se resume todo el alcance. Devolver
 * "nadie fuera" por un dato faltante es exactamente el silencio que esta pantalla debe evitar.
 */
export function resumirSolapamiento(
  ausencias: readonly AusenciaCalendario[],
  rango: { desde: string; hasta: string },
  filtro: { excluir?: string; departamentoId?: string | null } = {},
): ResumenSolapamiento {
  const fechas = new Set(diasDelRango(rango.desde, rango.hasta))
  const relevantes = ausencias.filter(a =>
    fechas.has(a.fecha) &&
    a.employee_id !== filtro.excluir &&
    (!filtro.departamentoId || a.departamentoId === filtro.departamentoId),
  )

  const nombres = new Set<string>()
  let dias = 0
  let pico: { fecha: string; cantidad: number } | null = null

  for (const [fecha, delDia] of [...agruparPorFecha(relevantes)].sort((a, b) => a[0].localeCompare(b[0]))) {
    const cantidad = personasDistintas(delDia)
    if (cantidad === 0) continue
    dias++
    for (const a of delDia) nombres.add(a.colaborador)
    // Estricto: ante un empate gana la fecha más temprana, que es la que la jefatura tiene encima.
    if (pico === null || cantidad > pico.cantidad) pico = { fecha, cantidad }
  }

  return { dias, personas: [...nombres].sort((a, b) => a.localeCompare(b, 'es')), pico }
}

/**
 * El resumen por sede o por departamento.
 *
 * Responde la pregunta de cobertura al revés que la rejilla: no "quién falta hoy" sino "qué equipo
 * está más descubierto este mes". El `pico` es la señal que importa — treinta días-persona
 * repartidos no son un problema, cuatro el mismo martes sí.
 */
export function resumenPorGrupo(
  ausencias: readonly AusenciaCalendario[],
  clave: 'sede' | 'departamento',
): GrupoCalendario[] {
  const grupos = new Map<string, AusenciaCalendario[]>()
  for (const a of ausencias) {
    // Se agrupa por `departamento_id` y no por el nombre: dos departamentos homónimos en sedes
    // distintas son equipos distintos, y juntarlos inventaría un solapamiento que no existe.
    const k = clave === 'sede'
      ? (a.sede || 'Sin sede')
      : ((a.departamentoId ?? '') || a.departamento || 'Sin departamento')
    const lista = grupos.get(k)
    if (lista) lista.push(a)
    else grupos.set(k, [a])
  }

  const filas: GrupoCalendario[] = []
  for (const [k, lista] of grupos) {
    let pico: { fecha: string; cantidad: number } | null = null
    for (const [fecha, delDia] of [...agruparPorFecha(lista)].sort((a, b) => a[0].localeCompare(b[0]))) {
      const cantidad = personasDistintas(delDia)
      if (pico === null || cantidad > pico.cantidad) pico = { fecha, cantidad }
    }
    filas.push({
      clave: k,
      etiqueta: clave === 'sede'
        ? (lista[0]?.sede || 'Sin sede')
        : (lista[0]?.departamento || 'Sin departamento'),
      diasPersona: lista.length,
      personas: personasDistintas(lista),
      pico,
    })
  }

  // Por días-persona descendente: el equipo con más ausencia arriba, que es lo que se va a mirar.
  return filas.sort((a, b) => b.diasPersona - a.diasPersona || a.etiqueta.localeCompare(b.etiqueta, 'es'))
}

/** Un tramo de ausencia continua del mismo tipo, para leer un historial sin contar día por día. */
export interface TramoAusencia {
  tipo: string
  desde: string
  hasta: string
  /** Días de ausencia REALES del tramo, no días corridos entre las dos fechas. */
  dias: number
}

/**
 * Junta las ausencias día por día en tramos continuos del mismo tipo.
 *
 * `rrhh_ausencias` guarda una fila por día porque es lo que la planilla necesita preguntar (ver la
 * migración). Para un historial eso es ilegible: una incapacidad de cinco días aparecería como
 * cinco renglones. Esto los junta SIN perder el conteo — `dias` cuenta las filas del tramo, no los
 * días corridos entre las puntas.
 *
 * Dos ausencias son del mismo tramo si entre ellas no hay ningún día HÁBIL: un viernes y el lunes
 * siguiente son el mismo permiso, y contar el fin de semana como interrupción partiría en dos algo
 * que la persona vivió como una sola ausencia. Por eso hacen falta los feriados.
 */
export function agruparEnTramos(
  ausencias: readonly { fecha: string; tipo: string }[],
  feriados: ReadonlySet<string>,
): TramoAusencia[] {
  const ordenadas = [...ausencias].sort(
    (a, b) => a.tipo.localeCompare(b.tipo) || a.fecha.localeCompare(b.fecha),
  )

  const tramos: TramoAusencia[] = []
  for (const a of ordenadas) {
    const abierto = tramos[tramos.length - 1]
    if (abierto && abierto.tipo === a.tipo && continua(abierto.hasta, a.fecha, feriados)) {
      abierto.hasta = a.fecha
      abierto.dias++
      continue
    }
    tramos.push({ tipo: a.tipo, desde: a.fecha, hasta: a.fecha, dias: 1 })
  }

  // Más reciente primero: un historial se lee desde arriba.
  return tramos.sort((a, b) => b.desde.localeCompare(a.desde))
}

/** ¿`siguiente` continúa el tramo que venía cerrando en `ultima`? Solo si en medio no hay hábiles. */
function continua(ultima: string, siguiente: string, feriados: ReadonlySet<string>): boolean {
  if (siguiente <= ultima) return false
  const enMedio = diasDelRango(ultima, siguiente).slice(1, -1)
  return !enMedio.some(d => esHabil(d, feriados))
}

// ── Velar el motivo de la ausencia ajena ────────────────────────────────────────

/**
 * Reemplaza el TIPO de las ausencias ajenas SENSIBLES por `TIPO_AUSENCIA_VELADA`.
 *
 * Sensibles son dos de los seis: 'incapacidad' y 'falta_injustificada' (ver TIPOS_AUSENCIA_VELADOS).
 * Las otras cuatro —vacaciones, los dos permisos y home office— se muestran con su nombre real,
 * porque son coordinación del equipo y no un dato de nadie.
 *
 * ── Por qué existe ──
 * Un colaborador entraba al calendario y veía un mes vacío salvo sus propios días: el alcance
 * 'propio' filtra a una persona, así que la pantalla que existe para saber quién está fuera no le
 * decía nada. Coordinarse con el equipo —"¿puedo pedir esa semana?"— necesita ver a los demás.
 *
 * Pero de los seis tipos de ausencia, dos NO son coordinación: 'incapacidad' dice que alguien está
 * enfermo y 'falta_injustificada' dice que faltó sin avisar. Abrirle el calendario del
 * departamento a todo el mundo con esos dos a la vista publicaría entre compañeros algo que nadie
 * pidió publicar por querer elegir fechas.
 *
 * Así que se velan ESOS DOS y no los seis. La primera versión velaba todo, y protegía igual pero
 * costaba demasiado: un calendario donde cada ausencia ajena dice "Ausente" no deja ver la semana
 * en que medio equipo se va de vacaciones, que es justo para lo que sirve. Las propias no se velan
 * nunca: cada quien ya sabe por qué faltó.
 *
 * Es una función pura y se aplica en el SERVIDOR (ver getAusenciasDelDepartamento en
 * lib/rrhh/solicitudes.ts). Velar en el componente dejaría el tipo real viajando en el HTML, donde
 * se lee con "ver código fuente": no sería velar, sería esconder.
 */
export function velarAjenas<T extends { employee_id: string; tipo: string }>(
  ausencias: readonly T[],
  miEmployeeId: string,
): T[] {
  return ausencias.map(a =>
    a.employee_id === miEmployeeId || !seVela(a.tipo)
      ? a
      : { ...a, tipo: TIPO_AUSENCIA_VELADA },
  )
}
