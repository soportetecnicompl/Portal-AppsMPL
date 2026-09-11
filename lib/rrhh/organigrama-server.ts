import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { aplicarAlcance, type Alcance } from './alcance'
import { LIMITE_PADRON } from './guard'
import { lineaDeMando } from './organigrama'
import { COLUMNAS_MANDO, type AristaMando } from './types'
import { aplicarAmbito, type Ambito } from '@/lib/empresas/ambito'

/** Lo que la pantalla del organigrama necesita de cada persona. */
export interface NodoPersona {
  id: string
  jefe_id: string | null
  first_name: string
  last_name: string
  email: string
  sede: string
  dept: string
  departamento_id: string | null
  start_date: string | null
  status: string
}

const COLUMNAS =
  'id,jefe_id,first_name,last_name,email,sede,dept,departamento_id,start_date,status'

/**
 * El padrón para el organigrama, dentro del alcance de quien consulta.
 *
 * Trae también a los inactivos cuando se pide, porque un organigrama que oculta a alguien que
 * todavía es jefe de otros produce huérfanos visuales — mejor mostrarlo marcado que perder su
 * rama.
 */
export async function getPadronOrganigrama(
  ambito: Ambito,
  alcance: Alcance,
  opciones: { incluirInactivos?: boolean } = {},
): Promise<NodoPersona[]> {
  let q = getSupabase().from('employees').select(COLUMNAS)
  if (!opciones.incluirInactivos) q = q.eq('status', 'active')
  q = aplicarAmbito(q, ambito)
  q = aplicarAlcance(q, alcance, 'id')

  const { data, error } = await q.order('first_name')
  if (error) throw new Error(`No se pudo leer el padrón: ${error.message}`)
  return (data ?? []) as unknown as NodoPersona[]
}

/**
 * El padrón que ve un COLABORADOR en el organigrama: su línea de mando.
 *
 * ── El problema ──
 * `getPadronOrganigrama` filtra por alcance, y el de un colaborador es 'propio': el organigrama le
 * mostraba UNA tarjeta, la suya. Un organigrama de una persona no es un organigrama — no dice a
 * quién reporta, ni dónde queda dentro de la empresa, que es lo único que hace falta saber.
 *
 * ── Qué devuelve ──
 * Ella y la cadena de jefes hacia arriba, hasta la raíz. Nada lateral: ni sus pares, ni la gente
 * de otras ramas. Es la información mínima que responde "dónde estoy", y son los mismos nombres
 * que figuran en cualquier aprobación suya.
 *
 * ── Qué NO devuelve ──
 * Compensación: `COLUMNAS` no la incluye, igual que en la consulta general. Y no recibe un
 * `Alcance` a propósito — si lo recibiera, alguien podría pasarle uno de tipo 'todos' y abrir el
 * padrón entero por esta puerta. Toma un employeeId y resuelve la línea ella misma.
 *
 * SÍ recibe `Ambito`: a diferencia del alcance, el ámbito no abre el padrón entero por esta
 * puerta —sigue recortando solo de qué EMPRESAS, no de qué personas— y sin él las dos consultas
 * de abajo leerían la cadena de mando de todo el grupo, no solo la de la empresa de quien pregunta.
 */
export async function getLineaDeMando(ambito: Ambito, employeeId: string): Promise<NodoPersona[]> {
  const cliente = getSupabase()

  // Las dos columnas del padrón, para poder subir la cadena. Es la misma lectura que hace el guard
  // para resolver el alcance de una jefatura, con el mismo tope. Acotada por ámbito: una cadena de
  // mando no cruza de empresa (el organigrama es por empresa), así que filtrar acá no pierde nada
  // y evita traer el padrón de las demás.
  let qAristas = cliente.from('employees').select(COLUMNAS_MANDO).limit(LIMITE_PADRON + 1)
  qAristas = aplicarAmbito(qAristas, ambito)
  const { data: filas, error: errorAristas } = await qAristas
  if (errorAristas) throw new Error(`No se pudo leer el organigrama: ${errorAristas.message}`)

  const aristas = (filas ?? []) as unknown as AristaMando[]
  if (aristas.length > LIMITE_PADRON) {
    throw new Error(
      `El padrón supera ${LIMITE_PADRON} filas: la línea de mando debe resolverse en Postgres ` +
      `(ver la CTE recursiva documentada en lib/rrhh/alcance.ts)`,
    )
  }

  const ids = lineaDeMando(aristas, employeeId)

  let q = cliente.from('employees').select(COLUMNAS).in('id', ids).order('first_name')
  q = aplicarAmbito(q, ambito)
  const { data, error } = await q
  if (error) throw new Error(`No se pudo leer tu línea de mando: ${error.message}`)
  return (data ?? []) as unknown as NodoPersona[]
}
