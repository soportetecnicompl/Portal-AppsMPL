import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { aplicarAlcance, type Alcance } from './alcance'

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
  alcance: Alcance,
  opciones: { incluirInactivos?: boolean } = {},
): Promise<NodoPersona[]> {
  let q = getSupabase().from('employees').select(COLUMNAS)
  if (!opciones.incluirInactivos) q = q.eq('status', 'active')
  q = aplicarAlcance(q, alcance, 'id')

  const { data, error } = await q.order('first_name')
  if (error) throw new Error(`No se pudo leer el padrón: ${error.message}`)
  return (data ?? []) as unknown as NodoPersona[]
}
