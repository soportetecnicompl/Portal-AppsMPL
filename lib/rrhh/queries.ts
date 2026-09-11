import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { aplicarAlcance, type Alcance } from './alcance'
import { aplicarAmbito, type Ambito } from '@/lib/empresas/ambito'
import { COLUMNAS_COLABORADOR, type Colaborador } from './types'

// ────────────────────────────────────────────────────────────────────────────────
// LA REGLA DE ESTE ARCHIVO
//
// Toda función exportada de aquí recibe `alcance: Alcance` como PRIMER parámetro y lo aplica
// antes de devolver. No es una convención que haya que recordar: `Alcance` lleva una marca
// fantasma que solo lib/rrhh/alcance.ts puede producir (y solo la producen las constructoras que
// llama el guard), así que la consulta sin alcance no compila y el `{ tipo: 'todos' }` escrito a
// mano tampoco. Ver el bloque "Disciplina de firmas" al final del archivo.
//
// Los CATÁLOGOS (rrhh_departamentos, rrhh_puestos) NO van aquí: son globales, el alcance no
// significa nada sobre ellos, y forzarlos a recibir uno solo enseñaría al equipo a escribir
// `alcanceTodos()` de relleno — que es justo el hábito que este archivo quiere evitar.
// Van en lib/rrhh/catalogos.ts, sin alcance.
//
// Tampoco va aquí la resolución del vínculo correo→employee: corre ANTES de que exista un
// alcance (es lo que lo produce) y por eso vive dentro de lib/rrhh/guard.ts, no exportada.
//
// DESDE EL MULTIEMPRESA hay DOS filtros, y los dos son obligatorios en la firma:
//   `ambito: Ambito`   — de qué EMPRESAS son las filas
//   `alcance: Alcance` — de qué PERSONAS
// Los dos llevan marca fantasma, así que ninguno se puede escribir a mano ni omitir. El ámbito va
// primero porque es el orden en que se razona el filtro, y porque así el error de TypeScript de
// quien se olvide de él apunta al primer argumento.
//
// Y los CATÁLOGOS cambiaron de bando: antes no recibían nada porque un catálogo era global. Ya no
// lo es — un departamento, un puesto y un centro de costo son DE UNA EMPRESA. Reciben ámbito
// (pero no alcance: siguen sin ser filas de nadie). Ver el encabezado de catalogos.ts.
// ────────────────────────────────────────────────────────────────────────────────

export interface FiltrosColaborador {
  sede?: string
  departamentoId?: string
  /** Por defecto solo activos: el padrón histórico se pide explícitamente. */
  incluirInactivos?: boolean
}

/**
 * El padrón que este usuario puede ver.
 *
 * A diferencia de `getEmployees()` de IT Manager, no hace `select('*')`: enumera columnas. El día
 * que el Incremento 1 agregue una columna sensible a `employees`, esta consulta no la arrastra.
 */
export async function getColaboradores(
  ambito: Ambito,
  alcance: Alcance,
  filtros: FiltrosColaborador = {},
): Promise<Colaborador[]> {
  let q = getSupabase().from('employees').select(COLUMNAS_COLABORADOR)

  // Los dos filtros van primero y siempre. Estas dos líneas son las únicas que deciden de quién
  // son las filas: el ámbito la empresa, el alcance la persona.
  q = aplicarAmbito(q, ambito)
  q = aplicarAlcance(q, alcance, 'id')

  if (!filtros.incluirInactivos) q = q.eq('status', 'active')
  if (filtros.sede) q = q.eq('sede', filtros.sede)
  if (filtros.departamentoId) q = q.eq('departamento_id', filtros.departamentoId)

  const { data, error } = await q.order('first_name')

  // A propósito NO se hace `return data ?? []`. En este repo ese patrón convierte un error de
  // esquema de PostgREST en una lista vacía sin un solo mensaje (pasa hoy en getTickets y en la
  // página de costos). En un módulo de permisos, "no hay filas" y "la consulta falló" no pueden
  // verse igual: una lista vacía se lee como "esta jefatura no tiene equipo".
  if (error) throw new Error(`No se pudo leer el padrón de colaboradores: ${error.message}`)
  return (data ?? []) as unknown as Colaborador[]
}

/**
 * Un colaborador, si el alcance lo alcanza.
 *
 * El filtro de alcance se aplica en la MISMA consulta que el id, no después de leer la fila: si el
 * empleado existe pero está fuera del alcance, la consulta devuelve cero filas y esta función
 * devuelve null. El dato nunca sale de la base.
 */
export async function getColaborador(
  ambito: Ambito,
  alcance: Alcance,
  employeeId: string,
): Promise<Colaborador | null> {
  let q = getSupabase().from('employees').select(COLUMNAS_COLABORADOR).eq('id', employeeId)
  q = aplicarAmbito(q, ambito)
  q = aplicarAlcance(q, alcance, 'id')

  const { data, error } = await q.maybeSingle()
  if (error) throw new Error(`No se pudo leer el colaborador: ${error.message}`)
  return (data as unknown as Colaborador) ?? null
}

/** Cuántas personas ve este usuario. Para los contadores de la portada del módulo. */
export async function contarColaboradores(ambito: Ambito, alcance: Alcance): Promise<number> {
  let q = getSupabase()
    .from('employees')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'active')
  q = aplicarAmbito(q, ambito)
  q = aplicarAlcance(q, alcance, 'id')

  const { count, error } = await q
  if (error) throw new Error(`No se pudo contar el padrón: ${error.message}`)
  return count ?? 0
}

// ────────────────────────────────────────────────────────────────────────────────
// Disciplina de firmas — por qué el olvido es un error de compilación
//
// 1. Olvidar los parámetros:
//      getColaboradores()
//      // ts(2554): Expected 2-3 arguments, but got 0.
//
// 2. Inventarse un ámbito o un alcance a mano en el punto de llamada:
//      getColaboradores({ tipo: 'todos' }, alcance)
//      // ts(2345): Argument of type '{ tipo: "todos"; }' is not assignable to parameter of type
//      //           'Ambito'. Property '[MARCA_AMBITO]' is missing.
//      getColaboradores(ambito, { tipo: 'todos' })
//      // ts(2345): Argument of type '{ tipo: "todos"; }' is not assignable to parameter of type
//      //           'Alcance'. Property '[MARCA_ALCANCE]' is missing.
//      El único camino es `const { ambito, alcance } = await requireRrhhPerms()`.
//
// 3. Escribir una función nueva de personas sin ámbito ni alcance:
//      export async function getJefaturas(): Promise<Colaborador[]>
//      Eso SÍ compila —ningún tipo obliga a declarar un parámetro— y es el hueco real que queda.
//      Se cierra en revisión, no con el compilador; el ancla es que `aplicarAmbito` y
//      `aplicarAlcance` son los únicos lugares del módulo que filtran por empresa y por persona,
//      así que una consulta a `employees` que no los llame salta a la vista en el diff. Un test
//      que exija que toda función exportada de este archivo tenga aridad >= 2 es posible, pero
//      verifica la forma y no el uso: no cabe confiar en él más que en la revisión.
// ────────────────────────────────────────────────────────────────────────────────
