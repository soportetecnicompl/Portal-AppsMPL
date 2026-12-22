import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { COLUMNAS_EMPRESA, type Empresa, type EmpresaCompleta } from './types'

/**
 * Las empresas del grupo.
 *
 * LANZA en vez de devolver `[]`, igual que lib/rrhh/catalogos.ts: una lista vacía por error de
 * esquema se leería en pantalla como "no hay empresas" y alguien las volvería a crear a mano.
 * Y acá es peor que en un catálogo cualquiera — sin empresas, nadie entra a ningún módulo.
 */
export async function getEmpresas(
  opciones: { incluirInactivas?: boolean } = {},
): Promise<Empresa[]> {
  let q = getSupabase().from('rrhh_empresas').select(COLUMNAS_EMPRESA)
  if (!opciones.incluirInactivas) q = q.eq('activo', true)
  const { data, error } = await q
    .order('es_principal', { ascending: false })
    .order('nombre')
  if (error) throw new Error(`No se pudieron leer las empresas: ${error.message}`)
  return (data ?? []) as unknown as Empresa[]
}

/**
 * Las empresas que este usuario puede ver.
 *
 * El super admin no necesita filas en `user_empresa_access`: ve todas las ACTIVAS, incluidas las
 * que se creen mañana. Sin esta regla, crear una empresa nueva la dejaría invisible para quien la
 * acaba de crear.
 *
 * Para el resto, la intersección de sus accesos con las empresas activas: desactivar una empresa
 * la saca de circulación sin tener que ir a borrar los accesos uno por uno.
 *
 * Devuelve `[]` y no lanza cuando el usuario no tiene ninguna: es una configuración incompleta
 * legítima que el guard traduce a una pantalla que la explica, no un error de esquema.
 */
export async function getEmpresasDeUsuario(
  userId: string,
  esSuperAdmin: boolean,
): Promise<Empresa[]> {
  const activas = await getEmpresas()
  if (esSuperAdmin) return activas

  const { data, error } = await getSupabase()
    .from('user_empresa_access')
    .select('empresa_id')
    .eq('user_id', userId)
  if (error) throw new Error(`No se pudieron leer los accesos a empresas: ${error.message}`)

  const permitidas = new Set((data ?? []).map(f => (f as { empresa_id: string }).empresa_id))
  return activas.filter(e => permitidas.has(e.id))
}

// `nombresDeEmpresa` se mudó a ./ambito.ts. Es pura y su único consumidor —el selector de
// empresa— es un componente de cliente, que no puede importar de acá: este módulo empieza con
// `import 'server-only'`.

/**
 * Para la pantalla de administración: todas, con sus datos legales y de contacto. `*` y no una lista:
 * así la pantalla sigue cargando aunque la migración de esos campos todavía no se haya corrido.
 */
export async function getEmpresasParaAdmin(): Promise<EmpresaCompleta[]> {
  const { data, error } = await getSupabase().from('rrhh_empresas').select('*').order('nombre')
  if (error) throw new Error(`No se pudieron leer las empresas: ${error.message}`)
  return (data as unknown as EmpresaCompleta[]) ?? []
}
