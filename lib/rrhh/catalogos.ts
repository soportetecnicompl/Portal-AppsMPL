import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { columnasPuesto, marcarCompensacion, type PuestoBase, type PuestoCompensacion, type PuestoVisible } from './compensacion'
import type { CentroCosto, Departamento, Empresa } from './types'
import {
  resumirPuestos, type ContratoDePuesto, type PersonaDePuesto, type ResumenPuesto,
} from './puestos-resumen'

/**
 * Lectura de los catálogos del módulo: empresas, departamentos y puestos.
 *
 * Estas funciones NO reciben `Alcance`, y es deliberado. Un catálogo es global: no tiene dueño
 * ni pertenece a nadie, así que forzar un alcance sobre él solo enseñaría al equipo a escribir
 * `alcanceTodos()` de relleno — justo el hábito que la firma obligatoria de queries.ts quiere
 * evitar. Por eso viven en su propio archivo: la regla "toda función de queries.ts recibe
 * Alcance" no tiene excepciones, y una regla con una excepción deja de ser una regla.
 *
 * Lo que sí protege el catálogo es el guard: quién puede escribirlo lo decide `canEdit`, y eso
 * se chequea en actions.ts. Y las tablas tienen RLS con cero políticas, así que solo entra la
 * service role key del servidor.
 *
 * Igual que queries.ts, estas funciones LANZAN en vez de devolver `[]`: un catálogo vacío por
 * error de esquema se leería en pantalla como "no hay departamentos" y alguien los volvería a
 * crear a mano, duplicándolos.
 */

const COLUMNAS_EMPRESA = 'id,nombre,razon_social,rtn,es_principal,activo,created_at,updated_at'
const COLUMNAS_DEPARTAMENTO =
  'id,empresa_id,nombre,sede,jefe_id,centro_costo_id,activo,created_at,updated_at'
const COLUMNAS_CENTRO_COSTO =
  'id,codigo,nombre,empresa_id,activo,created_at,updated_at'


export async function getEmpresas(): Promise<Empresa[]> {
  const { data, error } = await getSupabase()
    .from('rrhh_empresas')
    .select(COLUMNAS_EMPRESA)
    .order('es_principal', { ascending: false })
    .order('nombre')
  if (error) throw new Error(`No se pudieron leer las empresas: ${error.message}`)
  return (data ?? []) as unknown as Empresa[]
}

export async function getDepartamentos(
  opciones: { incluirInactivos?: boolean } = {},
): Promise<Departamento[]> {
  let q = getSupabase().from('rrhh_departamentos').select(COLUMNAS_DEPARTAMENTO)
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
  opciones: { incluirInactivos?: boolean } = {},
): Promise<CentroCosto[]> {
  let q = getSupabase().from('rrhh_centros_costo').select(COLUMNAS_CENTRO_COSTO)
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
  puedeVerCompensacion: boolean,
  opciones: { incluirInactivos?: boolean } = {},
): Promise<PuestoVisible[]> {
  let q = getSupabase().from('rrhh_puestos').select(columnasPuesto(puedeVerCompensacion))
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
 * devuelve ni un nombre, ni un correo, ni una fila de empleado.
 */
export async function contarPorDepartamento(): Promise<{
  porDepartamento: Record<string, number>
  sinDepartamento: number
}> {
  const { data, error } = await getSupabase()
    .from('employees')
    .select('departamento_id')
    .eq('status', 'active')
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
 * están en `CAMPOS_CONTRATO_COMPENSACION`, así que esta lectura no toca el cortafuegos.
 *
 * El cálculo entero está en lib/rrhh/puestos-resumen.ts, que es puro y tiene tests. Acá sólo se
 * traen las dos listas.
 */
export async function getResumenPuestos(): Promise<Map<string, ResumenPuesto>> {
  const sb = getSupabase()
  const [{ data: personas, error: e1 }, { data: contratos, error: e2 }] = await Promise.all([
    sb.from('employees').select('id,puesto_id').eq('status', 'active'),
    sb.from('rrhh_contratos').select('employee_id,tipo,jornada').eq('vigente', true),
  ])
  if (e1) throw new Error(`No se pudo leer el padrón por puesto: ${e1.message}`)
  if (e2) throw new Error(`No se pudieron leer los contratos vigentes: ${e2.message}`)

  return resumirPuestos(
    (personas ?? []) as unknown as PersonaDePuesto[],
    (contratos ?? []) as unknown as ContratoDePuesto[],
  )
}
