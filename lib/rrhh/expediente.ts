import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { ClienteRrhh, ConsultaRrhh } from './cliente'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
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

/**
 * Lo mínimo que las dos lecturas de contratos necesitan del cliente con ÁMBITO.
 *
 * Declarado acá y estructural, no importado entero, por la misma razón que `ClienteRrhh`: así el
 * doble de prueba puede ser un objeto de tres métodos en vez de implementar los nueve verbos de
 * `ClienteConAmbito`. `clienteConAmbito(ambito)` lo satisface tal cual.
 */
export interface LectorDeContratos {
  tabla(nombre: 'rrhh_contratos', columnas: string): ConsultaRrhh
}

/**
 * Lo mismo para la bitácora. Es una interfaz APARTE y no una unión con la de contratos: cada
 * función declara la única tabla que puede pedir, así que un `tabla('rrhh_contratos', …)` dentro
 * de `getMovimientos` no compila. `clienteConAmbito(ambito)` satisface las dos.
 */
export interface LectorDeMovimientos {
  tabla(nombre: 'rrhh_movimientos', columnas: string): ConsultaRrhh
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

/**
 * Todos los contratos, del más reciente al más viejo. Es el historial salarial.
 *
 * Recibe ÁMBITO desde el PR 2A. Antes no lo recibía y el corte de empresa vivía en el llamador —la
 * ficha valida el id con `getColaborador(ambito, …)` antes de llegar acá—, que es la forma exacta
 * que tenía H2. En el censo de `lib/rrhh/alcance-sin-ambito.ts` esta función era categoría (c).
 */
export async function getContratos(
  ambito: Ambito,
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
  db: LectorDeContratos = clienteConAmbito(ambito),
): Promise<ContratoVisible[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  let q = db.tabla('rrhh_contratos', columnasContrato(puedeVerCompensacion))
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
  ambito: Ambito,
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
  db: LectorDeContratos = clienteConAmbito(ambito),
): Promise<ContratoVisible | null> {
  if (!alcanzaA(alcance, employeeId)) return null

  let q = db.tabla('rrhh_contratos', columnasContrato(puedeVerCompensacion))
  q = q.eq('employee_id', employeeId).eq('vigente', true)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(`No se pudo leer el contrato vigente: ${error.message}`)
  if (!data) return null

  return marcarCompensacion<ContratoBase, ContratoCompensacion>([data], puedeVerCompensacion)[0]
}

// ── Movimientos ─────────────────────────────────────────────────────────────────

/**
 * La trayectoria del colaborador: ascensos, aumentos, traslados y cambios de jefatura.
 *
 * Recibe ÁMBITO desde C-A5, igual que las dos lecturas de contratos. Antes el corte de empresa
 * vivía en el llamador —la ficha valida el id con `getColaborador(ambito, …)` antes de llegar
 * acá—, que es la forma exacta que tenía H2: la ruta de impresión del contrato también "sabía"
 * que el id venía de la ficha, hasta que alguien escribió el uuid a mano. En el censo de
 * `lib/rrhh/alcance-sin-ambito.ts` esta función era categoría (c) y pasa a (a).
 */
export async function getMovimientos(
  ambito: Ambito,
  alcance: Alcance,
  puedeVerCompensacion: boolean,
  employeeId: string,
  db: LectorDeMovimientos = clienteConAmbito(ambito),
): Promise<MovimientoVisible[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  let q = db.tabla('rrhh_movimientos', columnasMovimiento(puedeVerCompensacion))
  q = q.eq('employee_id', employeeId)
  q = aplicarAlcance(q, alcance, 'employee_id')

  const { data, error } = await q.order('fecha', { ascending: false })
  if (error) throw new Error(`No se pudieron leer los movimientos: ${error.message}`)
  return marcarCompensacion<MovimientoBase, MovimientoCompensacion>(
    (data ?? []) as unknown[],
    puedeVerCompensacion,
  )
}
