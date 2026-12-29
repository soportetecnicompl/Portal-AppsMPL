import 'server-only'
import { alcanzaA, type Alcance } from './alcance'
import { type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { agruparTomas, calcularSaldo, periodosVigentes, type Credito, type Periodo, type Saldo } from './saldo'
import { leerPaginado } from './paginar'

/**
 * El saldo de vacaciones, leído de la base.
 *
 * Es la ÚNICA lectura del saldo del módulo. Antes vivía dentro de `solicitudes-actions.ts` como
 * un helper privado, y la pantalla de autoservicio necesitaba lo mismo: dos consultas paralelas
 * del mismo número es la manera de que un día devuelvan cosas distintas y nadie sepa cuál vale.
 *
 * El cálculo sigue siendo puro y vive en `lib/rrhh/saldo.ts`. Acá solo se trae lo que ese motor
 * necesita: los períodos, la fecha de ingreso y los días tomados.
 */

export interface SaldoDeColaborador {
  saldo: Saldo
  /**
   * De dónde salieron los períodos.
   *
   * Se reporta porque es la diferencia entre "esto lo calculó el sistema desde el artículo 346" y
   * "esto lo declaró RRHH en la carga inicial". Sin decirlo, un saldo importado con un error se
   * lee igual que uno calculado bien — que es justo lo que la conciliación de la carga inicial
   * existe para evitar.
   */
  origen: 'cargados' | 'derivados'
  start_date: string | null
}

interface AusenciaFila {
  fecha: string
  periodo_id: string | null
  solicitud_id: string | null
}

interface PeriodoFila {
  id: string
  numero: number
  desde: string
  hasta: string
  dias_derecho: number
  dias_iniciales: number
}

interface CreditoFila {
  id: string
  fecha: string
  dias: number | string
  motivo?: string
}

/** Una sola traducción para las dos lecturas (`getSaldo` y `getSaldosDelPadron`): no pueden discrepar. */
const aCredito = (c: CreditoFila): Credito => ({
  fecha: c.fecha, dias: Number(c.dias), ...(c.motivo ? { motivo: c.motivo } : {}),
})

/**
 * El saldo de una persona, o null si está fuera del alcance o del ámbito.
 *
 * Devuelve null en vez de un saldo en cero: cero se leería como "no le quedan días", y eso es una
 * afirmación sobre sus vacaciones, no sobre los permisos de quien consulta. Los DOS filtros
 * devuelven null, y no solo el alcance — ver el corte por `emp` más abajo.
 *
 * ── El saldo cuenta solo lo que pasó en la empresa del ámbito ──
 * Los períodos, las vacaciones tomadas y los motivos de las solicitudes se leen TODOS por el cliente
 * con ámbito. Es lo que hace que el número no mienta: con las ausencias de otra empresa dentro, el
 * saldo de quien se pide en AISA descontaría días tomados en MPL, y la persona decidiría si pide
 * días con una cuenta que no es la suya. Una ausencia es un hecho que se queda donde ocurrió (§4 del
 * diseño), así que el saldo de una empresa es el de lo ocurrido en ella.
 */
export async function getSaldo(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
  hoy: string,
  /** Calcula como si este crédito no existiera: es la pregunta de quien va a anularlo. */
  opciones: { sinCredito?: string } = {},
): Promise<SaldoDeColaborador | null> {
  if (!alcanzaA(alcance, employeeId)) return null

  const db = clienteConAmbito(ambito)
  const qEmp = db.tabla('employees', 'start_date').eq('id', employeeId)
  const [
    { data: emp, error: eEmp },
    { data: filas, error: ePeriodos },
    { data: ausencias, error: eAusencias },
    { data: creditos, error: eCreditos },
  ] = await Promise.all([
    qEmp.maybeSingle(),
    db.tabla('rrhh_periodos_vacaciones', 'id,numero,desde,hasta,dias_derecho,dias_iniciales')
      .eq('employee_id', employeeId),
    db.tabla('rrhh_ausencias', 'fecha,periodo_id,solicitud_id')
      .eq('employee_id', employeeId)
      .eq('tipo', 'vacaciones'),
    db.tabla('rrhh_creditos_vacaciones', 'id,fecha,dias,motivo')
      .eq('employee_id', employeeId)
      .eq('estado', 'aprobada'),
  ])

  // Una lectura que falla LANZA: no se calcula con lo que llegó. Sin las ausencias el saldo saldría
  // inflado (como si nunca hubiera tomado días), y la persona pediría días que no tiene; sin los
  // períodos caería a los derivados, que pueden no ser los que RRHH cargó; y sin la ficha se
  // confundiría con «fuera del ámbito». Un error en pantalla es mejor que un número que miente.
  if (eEmp) throw new Error(`No se pudo leer la ficha para el saldo: ${eEmp.message}`)
  if (ePeriodos) throw new Error(`No se pudieron leer los períodos de vacaciones: ${ePeriodos.message}`)
  if (eAusencias) throw new Error(`No se pudieron leer las ausencias de vacaciones: ${eAusencias.message}`)

  if (eCreditos) throw new Error(`No se pudieron leer los días por compensación: ${eCreditos.message}`)

  // Fuera del ÁMBITO se devuelve null por la misma razón que fuera del alcance, y hace falta
  // decirlo aparte: el `maybeSingle` acotado devuelve `null` sin error, así que sin este corte la
  // persona caía a `start_date = null`, `periodosDe(null, hoy)` daba lista vacía y la función
  // terminaba devolviendo un saldo en CERO — la afirmación "no le quedan días" sobre alguien de
  // otra empresa, que es justo lo que el docstring de arriba rechaza. `getDisponible` sigue
  // cayendo a 0 sobre este null, y eso está bien: ahí cero es "no se puede", no "no le quedan".
  if (!emp) return null

  const start_date = (emp as { start_date: string | null } | null)?.start_date ?? null
  const guardados = (filas ?? []) as unknown as PeriodoFila[]

  // Los períodos de la base tienen prioridad sobre los derivados: si RRHH ya conció los saldos,
  // esa es la verdad. Los que se cumplieron DESPUÉS de la carga no pueden estar guardados todavía,
  // así que se agregan derivados según el artículo 346 (ver `periodosVigentes`); sin filas, todos.
  const periodos: Periodo[] = periodosVigentes(
    guardados.map(p => ({
      numero: p.numero,
      desde: p.desde,
      hasta: p.hasta,
      dias_derecho: Number(p.dias_derecho),
      dias_iniciales: Number(p.dias_iniciales),
    })),
    start_date,
    hoy,
  )

  // El `periodo_id` de una ausencia es un uuid y el motor razona con el NÚMERO de período, así
  // que hace falta traducirlo. Hoy todas las vacaciones se guardan sin imputar —el motor las
  // reparte FIFO al leer, que es lo favorable al colaborador— pero si alguna trae imputación se
  // respeta: es un hecho registrado. Un id que no corresponda a ningún período cae a FIFO en vez
  // de perderse.
  const numeroPorId = new Map(guardados.map(p => [p.id, p.numero]))
  const dias = (ausencias ?? []) as unknown as AusenciaFila[]

  // El motivo que escribió la persona al pedir los días. Es lo que convierte un renglón del libro
  // mayor de "−3 días" en "−3 días, viaje familiar": sin él, el libro dice cuánto se movió el
  // saldo pero no por qué, que es justo la pregunta que lleva a alguien a abrirlo.
  const idsSolicitud = [...new Set(dias.map(a => a.solicitud_id).filter((x): x is string => !!x))]
  const motivoPorSolicitud = new Map<string, string>()
  if (idsSolicitud.length > 0) {
    const { data: sols } = await db.tabla('rrhh_solicitudes', 'id,motivo').in('id', idsSolicitud)
    for (const s of (sols ?? []) as unknown as { id: string; motivo: string | null }[]) {
      if (s.motivo) motivoPorSolicitud.set(s.id, s.motivo)
    }
  }

  const tomas = agruparTomas(dias.map(a => ({
    fecha: a.fecha,
    periodo: a.periodo_id === null ? null : (numeroPorId.get(a.periodo_id) ?? null),
    solicitud_id: a.solicitud_id,
    motivo: a.solicitud_id ? (motivoPorSolicitud.get(a.solicitud_id) ?? null) : null,
  })))

  const otorgados = ((creditos ?? []) as unknown as CreditoFila[])
    .filter(c => c.id !== opciones.sinCredito)
    .map(aCredito)

  return {
    saldo: calcularSaldo({ periodos, tomas, creditos: otorgados }),
    origen: guardados.length > 0 ? 'cargados' : 'derivados',
    start_date,
  }
}

/**
 * Solo el número disponible, para las validaciones de las acciones.
 *
 * Fuera del alcance devuelve 0 y no null: quien no alcanza a la persona no puede crearle una
 * solicitud igual, y 0 hace que la validación de saldo también la rechace. Falla cerrado.
 */
export async function getDisponible(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
  hoy: string,
): Promise<number> {
  const s = await getSaldo(ambito, alcance, employeeId, hoy)
  return s?.saldo.disponible ?? 0
}

/**
 * El saldo de TODO el padrón activo, en cuatro consultas.
 *
 * ── Por qué no se llama a `getSaldo` en un bucle ──
 * Serían tres consultas por persona: con 44 colaboradores, 132 viajes a la base para responder
 * una pregunta que el proceso de avisos hace todos los días. Acá se traen las tres tablas enteras
 * una vez y el cálculo —que ya es puro— se hace en memoria, persona por persona.
 *
 * NO recibe alcance, y es deliberado: lo usa el proceso de avisos, que no actúa en nombre de una
 * persona sino de un rol. No devuelve nombres ni correos ni salarios; devuelve un saldo por id, y
 * quien llama decide qué hacer con él.
 *
 * ── El ámbito es obligatorio en la firma ──
 * Esta función alimenta los dos caminos de `correrAvisosDeVencimiento`: un botón de RRHH cuyo
 * resultado vuelve a una pantalla y el cron. Los dos pasan un ámbito real: el del botón es el de la
 * sesión, y el del cron es el del grupo (`ambitoDeLaCorrida` de `avisos-server.ts`, con las
 * empresas activas). No hay camino sin filtro: ni el padrón ni los períodos ni las ausencias se
 * leen sin acotar por empresa, y los tres van por `clienteConAmbito`.
 */
export async function getSaldosDelPadron(
  hoy: string,
  ambito: Ambito,
): Promise<Map<string, SaldoDeColaborador>> {
  const db = clienteConAmbito(ambito)

  // Las tres lecturas van PAGINADAS. Las ausencias son el caso que obliga: una fila por día
  // tomado, sin filtro de fecha, acumulándose año tras año. Con 44 personas el tope de 1000 filas
  // de PostgREST se cruza por el PASO DEL TIEMPO, no porque el grupo crezca — y cuando se cruza,
  // el saldo sale INFLADO (faltan días que descontar) sin que nada falle. Ver lib/rrhh/paginar.ts.
  const emps = await leerPaginado<{ id: string; start_date: string | null; empresa_id: string | null }>(
    () => db.tabla('employees', 'id,start_date,empresa_id').eq('status', 'active'),
    'id',
    'No se pudo leer el padrón',
  )
  if (emps.length === 0) return new Map()

  const [filas, ausencias, creditos] = await Promise.all([
    leerPaginado<PeriodoFila & { employee_id: string }>(
      () => db.tabla('rrhh_periodos_vacaciones', 'id,employee_id,numero,desde,hasta,dias_derecho,dias_iniciales'),
      'id',
      'No se pudieron leer los períodos',
    ),
    // Sin `solicitud_id` ni motivos: este camino alimenta los avisos automáticos, que solo
    // necesitan el número. Traer el libro mayor de 44 personas para leerle el último renglón
    // sería pagar por algo que nadie va a mirar.
    //
    // El orden es por `id` y no por `fecha`: `fecha` se repite (varias personas toman el mismo
    // día) y un orden no único hace que dos páginas se solapen o se salten filas.
    leerPaginado<{ employee_id: string; fecha: string; periodo_id: string | null }>(
      () => db.tabla('rrhh_ausencias', 'employee_id,fecha,periodo_id').eq('tipo', 'vacaciones'),
      'id',
      'No se pudieron leer las ausencias',
    ),
    leerPaginado<CreditoFila & { employee_id: string }>(
      () => db.tabla('rrhh_creditos_vacaciones', 'id,employee_id,fecha,dias').eq('estado', 'aprobada'),
      'id',
      'No se pudieron leer los días por compensación',
    ),
  ])

  const periodosPorEmpleado = new Map<string, (PeriodoFila & { employee_id: string })[]>()
  for (const p of filas) {
    const lista = periodosPorEmpleado.get(p.employee_id)
    if (lista) lista.push(p)
    else periodosPorEmpleado.set(p.employee_id, [p])
  }

  const ausenciasPorEmpleado = new Map<string, { fecha: string; periodo_id: string | null }[]>()
  for (const a of ausencias) {
    const lista = ausenciasPorEmpleado.get(a.employee_id)
    if (lista) lista.push(a)
    else ausenciasPorEmpleado.set(a.employee_id, [a])
  }

  const creditosPorEmpleado = new Map<string, Credito[]>()
  for (const c of creditos) {
    creditosPorEmpleado.set(c.employee_id, [...(creditosPorEmpleado.get(c.employee_id) ?? []), aCredito(c)])
  }

  const saldos = new Map<string, SaldoDeColaborador>()

  for (const emp of emps) {
    const guardados = periodosPorEmpleado.get(emp.id) ?? []

    // Las MISMAS dos reglas que `getSaldo`, y por eso conviene leerlas juntas: los períodos
    // cargados por RRHH ganan sobre los derivados, y una imputación que no corresponda a ningún
    // período cae a FIFO en vez de perderse.
    const periodos: Periodo[] = periodosVigentes(
      guardados.map(p => ({
        numero: p.numero,
        desde: p.desde,
        hasta: p.hasta,
        dias_derecho: Number(p.dias_derecho),
        dias_iniciales: Number(p.dias_iniciales),
      })),
      emp.start_date,
      hoy,
    )

    const numeroPorId = new Map(guardados.map(p => [p.id, p.numero]))
    const tomas = agruparTomas((ausenciasPorEmpleado.get(emp.id) ?? []).map(a => ({
      fecha: a.fecha,
      periodo: a.periodo_id === null ? null : (numeroPorId.get(a.periodo_id) ?? null),
    })))

    saldos.set(emp.id, {
      saldo: calcularSaldo({ periodos, tomas, creditos: creditosPorEmpleado.get(emp.id) ?? [] }),
      origen: guardados.length > 0 ? 'cargados' : 'derivados',
      start_date: emp.start_date,
    })
  }

  return saldos
}
