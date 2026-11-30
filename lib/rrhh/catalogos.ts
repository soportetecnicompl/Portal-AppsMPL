import 'server-only'
import { type Ambito } from '@/lib/empresas/ambito'
import { clienteConAmbito } from '@/lib/empresas/cliente'
import { columnasPuesto, marcarCompensacion, type PuestoBase, type PuestoCompensacion, type PuestoVisible } from './compensacion'
import type { CentroCosto, Departamento } from './types'
import {
  resumirPuestos, type ContratoDePuesto, type PersonaDePuesto, type ResumenPuesto,
} from './puestos-resumen'

/**
 * Lectura de los catálogos del módulo: departamentos, centros de costo y puestos.
 *
 * Estas funciones NO reciben `Alcance` —un catálogo no tiene filas de nadie— pero SÍ reciben
 * `Ambito`. La distinción es la que ordena todo el módulo:
 *
 *   el ALCANCE decide de quién son las filas — y un catálogo no es de nadie,
 *   el ÁMBITO decide de qué empresa son las filas — y un catálogo SÍ es de una empresa,
 *   el PERMISO decide qué columnas trae cada fila — y eso aplica igual a un catálogo.
 *
 * Antes del multiempresa acá decía que un catálogo es global y por eso no recibía nada. Eso dejó
 * de ser cierto: `rrhh_departamentos`, `rrhh_puestos` y `rrhh_centros_costo` tienen `empresa_id`
 * desde el Incremento 0, y dos empresas del grupo pueden tener cada una su "Contabilidad".
 * Devolver los departamentos de AISA a alguien de MPL Asesores no es solo una fuga: es un
 * desplegable donde se puede elegir mal.
 *
 * Lo que sí protege el catálogo es el guard: quién puede escribirlo lo decide `canEdit`, y eso
 * se chequea en actions.ts. Y las tablas tienen RLS con cero políticas, así que solo entra la
 * service role key del servidor.
 *
 * Igual que queries.ts, estas funciones LANZAN en vez de devolver `[]`: un catálogo vacío por
 * error de esquema se leería en pantalla como "no hay departamentos" y alguien los volvería a
 * crear a mano, duplicándolos.
 *
 * `getEmpresas()` se fue a lib/empresas/queries.ts: la empresa dejó de ser un catálogo de RRHH.
 */

const COLUMNAS_DEPARTAMENTO =
  'id,empresa_id,nombre,sede,jefe_id,centro_costo_id,activo,created_at,updated_at'
const COLUMNAS_CENTRO_COSTO =
  'id,codigo,nombre,empresa_id,activo,created_at,updated_at'

export { getEmpresas } from '@/lib/empresas/queries'

export async function getDepartamentos(
  ambito: Ambito,
  opciones: { incluirInactivos?: boolean } = {},
): Promise<Departamento[]> {
  let q = clienteConAmbito(ambito).tabla('rrhh_departamentos', COLUMNAS_DEPARTAMENTO)
  if (!opciones.incluirInactivos) q = q.eq('activo', true)
  const { data, error } = await q.order('nombre')
  if (error) throw new Error(`No se pudieron leer los departamentos: ${error.message}`)
  return (data ?? []) as unknown as Departamento[]
}

/**
 * Los centros de costo.
 *
 * Se ordenan por código y no por nombre: el código es el identificador que usa contabilidad, y es
 * por el que alguien los va a buscar en una lista.
 */
export async function getCentrosCosto(
  ambito: Ambito,
  opciones: { incluirInactivos?: boolean } = {},
): Promise<CentroCosto[]> {
  let q = clienteConAmbito(ambito).tabla('rrhh_centros_costo', COLUMNAS_CENTRO_COSTO)
  if (!opciones.incluirInactivos) q = q.eq('activo', true)
  const { data, error } = await q.order('codigo')
  if (error) throw new Error(`No se pudieron leer los centros de costo: ${error.message}`)
  return (data ?? []) as unknown as CentroCosto[]
}

/**
 * Los puestos del catálogo.
 *
 * A diferencia de las dos funciones de arriba, esta SÍ recibe un permiso: desde el Incremento 1
 * `rrhh_puestos` tiene banda salarial, y una banda salarial es compensación. Es la distinción
 * que vale la pena tener presente en todo el módulo:
 *
 *   el ALCANCE decide QUÉ FILAS se devuelven — y un catálogo global no tiene filas de nadie,
 *   el PERMISO decide QUÉ COLUMNAS trae cada fila — y eso aplica igual a un catálogo.
 *
 * Sin el permiso, `salario_min` y `salario_max` no se piden, así que no llegan al servidor de
 * render y menos al navegador. El tipo devuelto es la unión discriminada, de modo que la interfaz
 * tampoco puede leerlos sin comprobar antes.
 */
export async function getPuestos(
  ambito: Ambito,
  puedeVerCompensacion: boolean,
  opciones: { incluirInactivos?: boolean } = {},
): Promise<PuestoVisible[]> {
  let q = clienteConAmbito(ambito).tabla('rrhh_puestos', columnasPuesto(puedeVerCompensacion))
  if (!opciones.incluirInactivos) q = q.eq('activo', true)
  const { data, error } = await q.order('nombre')
  if (error) throw new Error(`No se pudieron leer los puestos: ${error.message}`)
  return marcarCompensacion<PuestoBase, PuestoCompensacion>(data ?? [], puedeVerCompensacion)
}

/**
 * Cuántos colaboradores hay en cada departamento y cuántos quedaron sin departamento.
 *
 * Es lo que hace útil la pantalla de catálogos después del backfill: tras la migración quedan
 * departamentos derivados de texto libre y 31 de 44 personas sin ligar, y esto es el inventario
 * que RRHH necesita ver para limpiarlos.
 *
 * No recibe alcance porque es un conteo agregado del catálogo, no una lectura de personas: no
 * devuelve ni un nombre, ni un correo, ni una fila de empleado. Pero SÍ recibe ámbito: un conteo
 * del padrón de otra empresa es una fuga aunque no muestre nombres, dice cuánta gente tiene.
 */
export async function contarPorDepartamento(ambito: Ambito): Promise<{
  porDepartamento: Record<string, number>
  sinDepartamento: number
}> {
  const db = clienteConAmbito(ambito)
  const { data, error } = await db.tabla('employees', 'departamento_id').eq('status', 'active')
  if (error) throw new Error(`No se pudo contar el padrón por departamento: ${error.message}`)

  const filas = (data ?? []) as unknown as { departamento_id: string | null }[]
  const porDepartamento: Record<string, number> = {}
  let sinDepartamento = 0
  for (const f of filas) {
    if (!f.departamento_id) sinDepartamento++
    else porDepartamento[f.departamento_id] = (porDepartamento[f.departamento_id] ?? 0) + 1
  }
  return { porDepartamento, sinDepartamento }
}

/**
 * El resumen de ocupación de cada puesto: cuánta gente lo tiene y con qué contratos.
 *
 * No recibe alcance, igual que el resto de este archivo: no devuelve ni un nombre ni un correo,
 * sólo conteos agregados por puesto. Y NO devuelve salarios — el tipo de contrato y la jornada no
 * están en `CAMPOS_CONTRATO_COMPENSACION`, así que esta lectura no toca el cortafuegos. Pero SÍ
 * recibe ámbito: un conteo del padrón de otra empresa es una fuga aunque no muestre nombres.
 *
 * El cálculo entero está en lib/rrhh/puestos-resumen.ts, que es puro y tiene tests. Acá sólo se
 * traen las dos listas.
 *
 * ── El cruce dejó de ser la defensa (PR 2A) ──
 *
 * Hasta el PR 2A `rrhh_contratos` no llevaba `empresa_id`, así que el ámbito se aplicaba solo
 * sobre `employees` y lo que mantenía fuera a un contrato ajeno era el cruce por `employee_id` de
 * `resumirPuestos`: el contrato salía de la base y se descartaba al cruzar. Funcionaba, y
 * dependía de que nadie tocara el cruce.
 *
 * Ahora la tabla tiene columna propia y las dos listas se leen acotadas. El cruce sigue estando
 * —es como se arma el resumen— pero ya no es lo que protege.
 */
export async function getResumenPuestos(ambito: Ambito): Promise<Map<string, ResumenPuesto>> {
  const db = clienteConAmbito(ambito)
  const qPersonas = db.tabla('employees', 'id,puesto_id').eq('status', 'active')
  const [{ data: personas, error: e1 }, { data: contratos, error: e2 }] = await Promise.all([
    qPersonas,
    db.tabla('rrhh_contratos', 'employee_id,tipo,jornada').eq('vigente', true),
  ])
  if (e1) throw new Error(`No se pudo leer el padrón por puesto: ${e1.message}`)
  if (e2) throw new Error(`No se pudieron leer los contratos vigentes: ${e2.message}`)

  return resumirPuestos(
    (personas ?? []) as unknown as PersonaDePuesto[],
    (contratos ?? []) as unknown as ContratoDePuesto[],
  )
}
