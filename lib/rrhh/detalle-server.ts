import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { TablaConEmpresa } from '@/lib/empresas/tablas'
import { alcanzaA, aplicarAlcance, type Alcance } from './alcance'

/** Fila de rrhh_dependientes. */
export interface Dependiente {
  id: string
  employee_id: string
  nombre: string
  parentesco: string
  fecha_nacimiento: string | null
  identidad: string | null
  es_beneficiario: boolean
  porcentaje: number | null
  activo: boolean
  created_at: string
}

/** Fila de rrhh_educacion. */
export interface Educacion {
  id: string
  employee_id: string
  nivel: string
  titulo: string
  institucion: string
  anio: number | null
  documento_id: string | null
  created_at: string
}

/** Fila de rrhh_historial_laboral. Sin salario, a propósito. */
export interface EmpleoAnterior {
  id: string
  employee_id: string
  empresa: string
  puesto: string
  desde: string | null
  hasta: string | null
  motivo_salida: string
  created_at: string
}

/**
 * Las tres tablas del detalle, como UNIÓN CERRADA y no como `string`, y sin las de tenant.
 *
 * `consulta()` lee con `getSupabase()` crudo, con el nombre de la tabla en una VARIABLE: ningún
 * guardián textual puede verlo (ni `lib/empresas/tablas.test.ts`, ni `ambito-expediente.test.ts`).
 * Hoy eso está bien, porque las tres son las de Z8 y todavía no llevan `empresa_id` — pero el
 * parámetro decía `string`, y con `string` nada impedía pasarle mañana una tabla del expediente y
 * dejar una consulta sin ámbito en la misma pantalla que acaba de cerrarse.
 *
 * El `Exclude` es lo que hace que no sea una promesa: el día que Z8 le ponga `empresa_id` a
 * cualquiera de las tres y la meta en `TABLAS_CON_EMPRESA`, su llamada de abajo DEJA DE COMPILAR,
 * con el nombre de la tabla a la vista. Mismo mecanismo que `TablaSinAmbito` en la analítica.
 */
type TablaDelDetalle = Exclude<
  'rrhh_dependientes' | 'rrhh_educacion' | 'rrhh_historial_laboral',
  TablaConEmpresa
>

const COL_DEPENDIENTE =
  'id,employee_id,nombre,parentesco,fecha_nacimiento,identidad,es_beneficiario,porcentaje,activo,created_at'
const COL_EDUCACION = 'id,employee_id,nivel,titulo,institucion,anio,documento_id,created_at'
const COL_EMPLEO = 'id,employee_id,empresa,puesto,desde,hasta,motivo_salida,created_at'

/**
 * Las tres listas del detalle, en una sola función.
 *
 * Van juntas porque la ficha las pide juntas: tres funciones separadas obligarían a tres
 * `alcanzaA` idénticos y a tres `Promise.all` en la página. Ninguna es compensación, así que
 * ninguna recibe el permiso — solo el alcance.
 */
export async function getDetalle(
  alcance: Alcance,
  employeeId: string,
): Promise<{ dependientes: Dependiente[]; educacion: Educacion[]; empleos: EmpleoAnterior[] }> {
  if (!alcanzaA(alcance, employeeId)) return { dependientes: [], educacion: [], empleos: [] }

  const sb = getSupabase()

  const consulta = (tabla: TablaDelDetalle, columnas: string, orden: string, asc = true) => {
    let q = sb.from(tabla).select(columnas).eq('employee_id', employeeId)
    q = aplicarAlcance(q, alcance, 'employee_id')
    return q.order(orden, { ascending: asc })
  }

  const [dep, edu, emp] = await Promise.all([
    consulta('rrhh_dependientes', COL_DEPENDIENTE, 'nombre'),
    consulta('rrhh_educacion', COL_EDUCACION, 'anio', false),
    consulta('rrhh_historial_laboral', COL_EMPLEO, 'desde', false),
  ])

  // Lanza en vez de devolver []: "no tiene dependientes" y "la consulta falló" son afirmaciones
  // distintas, y en un expediente la primera se toma por verdadera.
  if (dep.error) throw new Error(`No se pudieron leer los dependientes: ${dep.error.message}`)
  if (edu.error) throw new Error(`No se pudo leer la educación: ${edu.error.message}`)
  if (emp.error) throw new Error(`No se pudo leer el historial laboral: ${emp.error.message}`)

  return {
    dependientes: (dep.data ?? []) as unknown as Dependiente[],
    educacion: (edu.data ?? []) as unknown as Educacion[],
    empleos: (emp.data ?? []) as unknown as EmpleoAnterior[],
  }
}
