import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA, type Alcance } from './alcance'
import { aplicarAmbito, type Ambito } from '@/lib/empresas/ambito'
import { agruparTomas, calcularSaldo, periodosDe, type Periodo, type Saldo } from './saldo'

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

/**
 * El saldo de una persona, o null si está fuera del alcance.
 *
 * Devuelve null en vez de un saldo en cero: cero se leería como "no le quedan días", y eso es una
 * afirmación sobre sus vacaciones, no sobre los permisos de quien consulta.
 */
export async function getSaldo(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
  hoy: string,
): Promise<SaldoDeColaborador | null> {
  if (!alcanzaA(alcance, employeeId)) return null

  const sb = getSupabase()
  let qEmp = sb.from('employees').select('start_date').eq('id', employeeId)
  qEmp = aplicarAmbito(qEmp, ambito)
  const [{ data: emp }, { data: filas }, { data: ausencias }] = await Promise.all([
    qEmp.maybeSingle(),
    sb.from('rrhh_periodos_vacaciones')
      .select('id,numero,desde,hasta,dias_derecho,dias_iniciales')
      .eq('employee_id', employeeId),
    sb.from('rrhh_ausencias')
      .select('fecha,periodo_id,solicitud_id')
      .eq('employee_id', employeeId)
      .eq('tipo', 'vacaciones'),
  ])

  const start_date = (emp as { start_date: string | null } | null)?.start_date ?? null
  const guardados = (filas ?? []) as unknown as PeriodoFila[]

  // Los períodos de la base tienen prioridad sobre los derivados: si RRHH ya conció los saldos,
  // esa es la verdad. Sin filas, se derivan de la antigüedad según el artículo 346.
  const periodos: Periodo[] = guardados.length > 0
    ? guardados.map(p => ({
        numero: p.numero,
        desde: p.desde,
        hasta: p.hasta,
        dias_derecho: Number(p.dias_derecho),
        dias_iniciales: Number(p.dias_iniciales),
      }))
    : periodosDe(start_date, hoy)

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
    const { data: sols } = await sb.from('rrhh_solicitudes').select('id,motivo').in('id', idsSolicitud)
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

  return {
    saldo: calcularSaldo({ periodos, tomas }),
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
 * El saldo de TODO el padrón activo, en tres consultas.
 *
 * ── Por qué no se llama a `getSaldo` en un bucle ──
 * Serían tres consultas por persona: con 44 colaboradores, 132 viajes a la base para responder
 * una pregunta que el proceso de avisos hace todos los días. Acá se traen las tres tablas enteras
 * una vez y el cálculo —que ya es puro— se hace en memoria, persona por persona.
 *
 * NO recibe alcance, y es deliberado: lo usa el proceso automático de avisos, que no actúa en
 * nombre de nadie. No devuelve nombres ni correos ni salarios; devuelve un saldo por id, y quien
 * llama decide qué hacer con él. La puerta de ese proceso es el secreto del endpoint, no un rol.
 *
 * Tampoco recibe ámbito, por la misma razón: el proceso de avisos corre para TODO el grupo, no
 * para la empresa de nadie en particular —no hay una sesión con un ámbito que pasarle—. Cada
 * persona recibe SOLO el aviso de su propio vencimiento (ver `correrAvisosDeVencimiento` en
 * avisos-server.ts, que está en `ARCHIVOS_EXENTOS` por el mismo motivo), así que no hay fuga:
 * nadie ve el saldo de otra persona, de su empresa o de otra.
 */
export async function getSaldosDelPadron(
  hoy: string,
): Promise<Map<string, SaldoDeColaborador>> {
  const sb = getSupabase()
  const [{ data: emps, error: e1 }, { data: filas, error: e2 }, { data: ausencias, error: e3 }] =
    await Promise.all([
      sb.from('employees').select('id,start_date').eq('status', 'active'),
      sb.from('rrhh_periodos_vacaciones')
        .select('id,employee_id,numero,desde,hasta,dias_derecho,dias_iniciales'),
      // Sin `solicitud_id` ni motivos: este camino alimenta los avisos automáticos, que solo
      // necesitan el número. Traer el libro mayor de 44 personas para leerle el último renglón
      // sería pagar por algo que nadie va a mirar.
      sb.from('rrhh_ausencias').select('employee_id,fecha,periodo_id').eq('tipo', 'vacaciones'),
    ])

  if (e1) throw new Error(`No se pudo leer el padrón: ${e1.message}`)
  if (e2) throw new Error(`No se pudieron leer los períodos: ${e2.message}`)
  if (e3) throw new Error(`No se pudieron leer las ausencias: ${e3.message}`)

  const periodosPorEmpleado = new Map<string, (PeriodoFila & { employee_id: string })[]>()
  for (const p of (filas ?? []) as unknown as (PeriodoFila & { employee_id: string })[]) {
    const lista = periodosPorEmpleado.get(p.employee_id)
    if (lista) lista.push(p)
    else periodosPorEmpleado.set(p.employee_id, [p])
  }

  const ausenciasPorEmpleado = new Map<string, { fecha: string; periodo_id: string | null }[]>()
  for (const a of (ausencias ?? []) as unknown as
    { employee_id: string; fecha: string; periodo_id: string | null }[]) {
    const lista = ausenciasPorEmpleado.get(a.employee_id)
    if (lista) lista.push(a)
    else ausenciasPorEmpleado.set(a.employee_id, [a])
  }

  const saldos = new Map<string, SaldoDeColaborador>()

  for (const emp of (emps ?? []) as unknown as { id: string; start_date: string | null }[]) {
    const guardados = periodosPorEmpleado.get(emp.id) ?? []

    // Las MISMAS dos reglas que `getSaldo`, y por eso conviene leerlas juntas: los períodos
    // cargados por RRHH ganan sobre los derivados, y una imputación que no corresponda a ningún
    // período cae a FIFO en vez de perderse.
    const periodos: Periodo[] = guardados.length > 0
      ? guardados.map(p => ({
          numero: p.numero,
          desde: p.desde,
          hasta: p.hasta,
          dias_derecho: Number(p.dias_derecho),
          dias_iniciales: Number(p.dias_iniciales),
        }))
      : periodosDe(emp.start_date, hoy)

    const numeroPorId = new Map(guardados.map(p => [p.id, p.numero]))
    const tomas = agruparTomas((ausenciasPorEmpleado.get(emp.id) ?? []).map(a => ({
      fecha: a.fecha,
      periodo: a.periodo_id === null ? null : (numeroPorId.get(a.periodo_id) ?? null),
    })))

    saldos.set(emp.id, {
      saldo: calcularSaldo({ periodos, tomas }),
      origen: guardados.length > 0 ? 'cargados' : 'derivados',
      start_date: emp.start_date,
    })
  }

  return saldos
}
