import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA, type Alcance } from './alcance'
import { calcularSaldo, periodosDe, type Periodo, type Saldo } from './saldo'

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
  alcance: Alcance,
  employeeId: string,
  hoy: string,
): Promise<SaldoDeColaborador | null> {
  if (!alcanzaA(alcance, employeeId)) return null

  const sb = getSupabase()
  const [{ data: emp }, { data: filas }, { data: ausencias }] = await Promise.all([
    sb.from('employees').select('start_date').eq('id', employeeId).maybeSingle(),
    sb.from('rrhh_periodos_vacaciones')
      .select('id,numero,desde,hasta,dias_derecho,dias_iniciales')
      .eq('employee_id', employeeId),
    sb.from('rrhh_ausencias')
      .select('periodo_id')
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
  const tomados = ((ausencias ?? []) as unknown as { periodo_id: string | null }[]).map(a => ({
    periodo: a.periodo_id === null ? null : (numeroPorId.get(a.periodo_id) ?? null),
    dias: 1,
  }))

  return {
    saldo: calcularSaldo({ periodos, tomados, hoy }),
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
  alcance: Alcance,
  employeeId: string,
  hoy: string,
): Promise<number> {
  const s = await getSaldo(alcance, employeeId, hoy)
  return s?.saldo.disponible ?? 0
}
