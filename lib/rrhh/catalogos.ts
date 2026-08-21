import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { Departamento, Empresa, Puesto } from './types'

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
  'id,empresa_id,nombre,sede,jefe_id,centro_costo,activo,created_at,updated_at'
const COLUMNAS_PUESTO =
  'id,empresa_id,departamento_id,nombre,descripcion,activo,created_at,updated_at'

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

export async function getPuestos(
  opciones: { incluirInactivos?: boolean } = {},
): Promise<Puesto[]> {
  let q = getSupabase().from('rrhh_puestos').select(COLUMNAS_PUESTO)
  if (!opciones.incluirInactivos) q = q.eq('activo', true)
  const { data, error } = await q.order('nombre')
  if (error) throw new Error(`No se pudieron leer los puestos: ${error.message}`)
  return (data ?? []) as unknown as Puesto[]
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
