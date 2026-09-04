import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { BUCKET, urlDeDescarga } from './documentos-server'
import { armarCarpetas, type Archivo, type Carpeta, type CarpetaConArchivos } from './archivos'
import type { TipoAlcance } from './alcance'

/**
 * Lectura de los archivos de la empresa.
 *
 * No reciben `Alcance` sino su TIPO, porque lo que deciden no es qué filas de una persona se ven
 * sino qué carpetas: la visibilidad la fija la carpeta, no el dueño del archivo. Es el mismo
 * motivo por el que `lib/rrhh/catalogos.ts` tampoco recibe alcance — un archivo de empresa no
 * pertenece a nadie.
 *
 * El filtrado por visibilidad ocurre en `armarCarpetas`, que es puro y tiene tests.
 */

const COL_CARPETA = 'id,nombre,descripcion,visible_para,orden,activo'
const COL_ARCHIVO =
  'id,carpeta_id,storage_path,nombre_original,tipo_mime,tamano_bytes,descripcion,' +
  'subido_por_email,created_at'

const LIMITE = 2000

export async function getArchivosDeEmpresa(
  alcance: TipoAlcance,
  opciones: { incluirInactivas?: boolean } = {},
): Promise<CarpetaConArchivos[]> {
  const sb = getSupabase()

  const [{ data: carpetas, error: e1 }, { data: archivos, error: e2 }] = await Promise.all([
    sb.from('rrhh_carpetas_archivo').select(COL_CARPETA).order('orden').limit(LIMITE),
    sb.from('rrhh_archivos').select(COL_ARCHIVO).limit(LIMITE),
  ])

  if (e1) throw new Error(`No se pudieron leer las carpetas: ${e1.message}`)
  if (e2) throw new Error(`No se pudieron leer los archivos: ${e2.message}`)

  return armarCarpetas(
    (carpetas ?? []) as unknown as Carpeta[],
    (archivos ?? []) as unknown as Archivo[],
    alcance,
    opciones,
  )
}

/**
 * Un enlace firmado para abrir un archivo, o null si quien pregunta no puede ver su carpeta.
 *
 * ── Por qué se vuelve a comprobar la visibilidad acá ──
 * La pantalla ya escondió las carpetas que este alcance no ve, pero esto es una server action: se
 * puede llamar con el id de un archivo que nunca se mostró. Sin esta comprobación, esconder la
 * carpeta sería decoración y cualquiera podría descargar el material de RRHH sabiendo un uuid.
 */
export async function urlDeArchivoDeEmpresa(
  alcance: TipoAlcance,
  archivoId: string,
): Promise<string | null> {
  const { data, error } = await getSupabase()
    .from('rrhh_archivos')
    .select('storage_path,carpeta:rrhh_carpetas_archivo(visible_para,activo)')
    .eq('id', archivoId)
    .maybeSingle()

  if (error) throw new Error(`No se pudo leer el archivo: ${error.message}`)

  const fila = data as unknown as {
    storage_path: string
    carpeta: { visible_para: string; activo: boolean } | null
  } | null
  if (!fila?.carpeta) return null

  // `armarCarpetas` con una sola carpeta: la MISMA función que filtra la pantalla decide acá. Si
  // fueran dos implementaciones podrían separarse, y la que manda es la que nadie mira.
  const visible = armarCarpetas(
    [{
      id: 'x', nombre: '', descripcion: '',
      visible_para: fila.carpeta.visible_para, orden: 0, activo: fila.carpeta.activo,
    }],
    [],
    alcance,
  )
  if (visible.length === 0) return null

  return urlDeDescarga(fila.storage_path)
}

export { BUCKET }
