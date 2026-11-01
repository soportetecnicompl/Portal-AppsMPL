import 'server-only'
import type { Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { alcanzaA, type Alcance } from './alcance'

/**
 * Lo que RRHH lee de IT Manager para armar la ficha 360.
 *
 * ── Por qué esto vive en su propio archivo ──
 * Es la ÚNICA parte del módulo de RRHH que consulta tablas de IT Manager (`assets`,
 * `license_assignments`, `licenses`). Aislarlo hace evidente dónde está la frontera: si mañana
 * alguien busca "qué de RRHH depende de IT", la respuesta es este archivo y nada más.
 *
 * ── Solo lectura, y sin tocar su código ──
 * No hay una sola escritura aquí, y ninguna tarea de este incremento modifica lib/it-manager/*.
 * La ficha muestra lo que IT ya sabe; no lo administra. Asignar un equipo se sigue haciendo desde
 * IT Manager, que es donde tiene sentido.
 *
 * ── Esto ES la tesis del spec hecha código ──
 * El mismo `employees.id` que IT usa para saber qué laptop tiene alguien es el que RRHH usa para
 * su expediente. No hay sincronización, no hay puente de datos, no hay dos registros por persona:
 * hay una fila y dos portales con permisos distintos mirándola.
 */

/** Equipo asignado, con lo mínimo para mostrarlo y para calcular su costo. */
export interface EquipoAsignado {
  id: string
  type: string
  brand: string
  model: string
  serie: string
  it_tag: string
  purchase_price: number | null
  purchase_date: string | null
  assigned_date: string | null
  status: string
}

/** Licencia asignada, con su costo y ciclo para el cálculo anual. */
export interface LicenciaAsignada {
  license_id: string
  assigned_date: string | null
  name: string
  provider: string
  plan: string
  cost_per_unit: number | null
  billing_cycle: string
  renewal_date: string
}

const COLUMNAS_EQUIPO =
  'id,type,brand,model,serie,it_tag,purchase_price,purchase_date,assigned_date,status'

/**
 * Los equipos que tiene asignados esta persona.
 *
 * Recibe `Alcance` aunque los datos no sean compensación: **de quién** se puede ver información
 * es siempre decisión del alcance, no del tipo de dato. Una jefatura no debería poder listar los
 * equipos de alguien que no es de su equipo, igual que no puede ver su expediente.
 */
export async function getEquiposAsignados(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
): Promise<EquipoAsignado[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  const db = clienteConAmbito(ambito)
  const { data, error } = await db
    .tabla('assets', COLUMNAS_EQUIPO)
    .eq('assigned_to_id', employeeId)
    .order('assigned_date', { ascending: false })

  // Lanza en vez de devolver []: una lista vacía se leería como "no tiene equipo asignado", que
  // es una afirmación distinta de "no se pudo consultar". Es el mismo criterio del resto del
  // módulo, y el fallo que hoy tiene getTickets de IT Manager.
  if (error) throw new Error(`No se pudieron leer los equipos asignados: ${error.message}`)
  return (data ?? []) as unknown as EquipoAsignado[]
}

/**
 * Las licencias que consume esta persona.
 *
 * El `select` anidado nombra las columnas de `licenses` explícitamente. Es el mismo patrón que
 * usan `ticket-queries.ts` y la página de costos de IT — con una diferencia: aquí el error se
 * lanza en vez de convertirse en lista vacía, que es justo el fallo silencioso que esas dos
 * tienen hoy.
 */
export async function getLicenciasAsignadas(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
): Promise<LicenciaAsignada[]> {
  if (!alcanzaA(alcance, employeeId)) return []

  const db = clienteConAmbito(ambito)
  const { data, error } = await db
    .tabla('license_assignments', 'license_id,assigned_date,license:licenses(name,provider,plan,cost_per_unit,billing_cycle,renewal_date)')
    .eq('employee_id', employeeId)

  if (error) throw new Error(`No se pudieron leer las licencias asignadas: ${error.message}`)

  type Fila = {
    license_id: string
    assigned_date: string | null
    license: {
      name: string; provider: string; plan: string
      cost_per_unit: number | null; billing_cycle: string; renewal_date: string
    } | null
  }

  return ((data ?? []) as unknown as Fila[])
    // Una asignación cuya licencia ya no existe se descarta: mostrarla como una fila en blanco
    // confundiría más que omitirla, y el inventario real vive en IT Manager.
    .filter(f => f.license !== null)
    .map(f => ({
      license_id: f.license_id,
      assigned_date: f.assigned_date,
      name: f.license!.name,
      provider: f.license!.provider,
      plan: f.license!.plan,
      cost_per_unit: f.license!.cost_per_unit,
      billing_cycle: f.license!.billing_cycle,
      renewal_date: f.license!.renewal_date,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
