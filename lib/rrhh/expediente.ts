import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaA, aplicarAlcance, type Alcance } from './alcance'
import {
  columnasContrato, columnasExpediente, columnasMovimiento, marcarCompensacion,
  type ContratoBase, type ContratoCompensacion, type ContratoVisible,
  type ExpedienteBase, type ExpedienteCompensacion, type ExpedienteVisible,
  type MovimientoBase, type MovimientoCompensacion, type MovimientoVisible,
} from './compensacion'

/**
 * Lecturas del expediente digital.
 *
 * ── Las firmas SON el diseño ──
 * Toda función recibe `Alcance` **y** el permiso de compensación. Son dos parámetros
 * obligatorios porque son dos preguntas distintas, y confundirlas es el error que este módulo
 * hace imposible:
 *
 *     el ALCANCE dice DE QUIÉN son las filas   (todos | su equipo | solo él)
 *     el PERMISO dice QUÉ COLUMNAS trae cada fila  (con o sin compensación)
 *
 * Una jefatura tiene alcance de equipo y NO tiene el permiso: ve a su gente sin ver sus sueldos.
 * Un colaborador tiene alcance propio y SÍ tiene el permiso: ve su sueldo y el de nadie más.
 * Las dos combinaciones salen del mismo par de parámetros.
 *
 * ── Doble defensa sobre el alcance ──
 * Cada función comprueba `alcanzaA()` antes de consultar Y aplica el filtro en la consulta. Es
 * redundante a propósito: `alcanzaA` da la respuesta limpia (null, sin tocar la base) y el filtro
 * lo impone Postgres. Si alguien refactoriza y se lleva la comprobación, el filtro sigue ahí.
 * Para lo que guarda salarios, la redundancia es barata.
 *
 * ── Lanzan en vez de devolver [] ──
 * Igual que queries.ts, y por la misma razón: en este repo `return data ?? []` convierte un error
 * de esquema en una lista vacía sin mensaje. Aquí "no tiene contratos" y "la consulta falló" no
 * pueden verse igual.
 */

type Resultado = { data: unknown; error: { message: string } | null }

/**
 * Lo mínimo que se necesita del cliente de Supabase, declarado estructuralmente.
 *
 * No es abstracción por gusto: es lo que permite que las pruebas inyecten un doble que RECUERDA
 * qué lista de columnas se pidió. Sin eso, la propiedad más importante del módulo —que la
 * consulta use la lista base cuando falta el permiso— quedaría sin probar, y es justo donde el
 * error es fácil de cometer y difícil de notar.
 */
export interface ConsultaRrhh extends PromiseLike<Resultado> {
  select(columnas: string): ConsultaRrhh
  eq(columna: string, valor: unknown): ConsultaRrhh
  in(columna: string, valores: readonly string[]): ConsultaRrhh
  order(columna: string, opciones?: { ascending?: boolean }): ConsultaRrhh
  limit(n: number): ConsultaRrhh
  maybeSingle(): PromiseLike<Resultado>
}

export interface ClienteRrhh {
  from(tabla: string): ConsultaRrhh
}

/** El cliente real. El cast es el único de este archivo y vive aquí, no en cada función. */
function clientePorDefecto(): ClienteRrhh {
  return getSupabase() as unknown as ClienteRrhh
}

// ── Expediente ──────────────────────────────────────────────────────────────────

export async function getExpediente(
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
  cliente: ClienteRrhh = clientePorDefecto(),
): Promise<ExpedienteVisible | null> {
  if (!alcanzaA(alcance, employeeId)) return null

  let q = cliente.from('rrhh_expediente').select(columnasExpediente(puedeVerCompensacion))
  q = q.eq('employee_id', employeeId)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(`No se pudo leer el expediente: ${error.message}`)
  if (!data) return null

  return marcarCompensacion<ExpedienteBase, ExpedienteCompensacion>(
    [data],
    puedeVerCompensacion,
  )[0]
}

// ── Contratos ───────────────────────────────────────────────────────────────────

/** Todos los contratos, del más reciente al más viejo. Es el historial salarial. */
export async function getContratos(
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
  cliente: ClienteRrhh = clientePorDefecto(),
): Promise<ContratoVisible[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  let q = cliente.from('rrhh_contratos').select(columnasContrato(puedeVerCompensacion))
  q = q.eq('employee_id', employeeId)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('fecha_inicio', { ascending: false })
  if (error) throw new Error(`No se pudieron leer los contratos: ${error.message}`)
  return marcarCompensacion<ContratoBase, ContratoCompensacion>(
    (data ?? []) as unknown[],
    puedeVerCompensacion,
  )
}

/**
 * El contrato vigente, que es de donde sale el salario actual.
 *
 * Devuelve uno o ninguno porque la base lo garantiza: el índice unique parcial
 * `rrhh_contratos_uno_vigente` no permite dos vigentes por colaborador. Si algún día devolviera
 * dos, el problema estaría en la base y no aquí.
 */
export async function getContratoVigente(
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
  cliente: ClienteRrhh = clientePorDefecto(),
): Promise<ContratoVisible | null> {
  if (!alcanzaA(alcance, employeeId)) return null

  let q = cliente.from('rrhh_contratos').select(columnasContrato(puedeVerCompensacion))
  q = q.eq('employee_id', employeeId).eq('vigente', true)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(`No se pudo leer el contrato vigente: ${error.message}`)
  if (!data) return null

  return marcarCompensacion<ContratoBase, ContratoCompensacion>([data], puedeVerCompensacion)[0]
}

// ── Movimientos ─────────────────────────────────────────────────────────────────

/** La trayectoria del colaborador: ascensos, aumentos, traslados y cambios de jefatura. */
export async function getMovimientos(
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
  cliente: ClienteRrhh = clientePorDefecto(),
): Promise<MovimientoVisible[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  let q = cliente.from('rrhh_movimientos').select(columnasMovimiento(puedeVerCompensacion))
  q = q.eq('employee_id', employeeId)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('fecha', { ascending: false })
  if (error) throw new Error(`No se pudieron leer los movimientos: ${error.message}`)
  return marcarCompensacion<MovimientoBase, MovimientoCompensacion>(
    (data ?? []) as unknown[],
    puedeVerCompensacion,
  )
}
