/**
 * Doble de Supabase para los tests de Trámites. SOLO lo importan tests: ningún módulo de la app.
 *
 * Las tablas y el `rpc` son los del doble del Pulse, el MISMO objeto (ignora los filtros y los anota:
 * lo único que separa una fila ajena de un resultado es el filtro en memoria del código bajo prueba;
 * emula el `max_rows` de PostgREST y los conteos `head`). Se le suma Storage, que Trámites usa para
 * el adjunto, la constancia y las URL firmadas.
 *
 * Cada operación de Storage anota lo que se pidió y se puede hacer fallar con su `error*`: una
 * operación que falla devuelve `{ data: null, error }` y NO anota el efecto (no hubo subida, ni
 * borrado, ni URL).
 *
 *   vi.mock('@/lib/supabase/server', async () => {
 *     const { supabaseFalso } = await import('./doble-supabase')
 *     return { getSupabase: () => supabaseFalso }
 *   })
 *   import { almacen, doble } from './doble-supabase'   // y en beforeEach: doble.reiniciar(); almacen.reiniciar()
 */
import { doble as dobleDeTablas, supabaseFalso as tablas } from '../pulse/doble-supabase'

/**
 * El mismo objeto que el del Pulse. Una constante y no `export { doble }`: el reexport de un binding
 * importado salía `undefined` con la transformación de módulos de vitest.
 */
export const doble = dobleDeTablas

type ErrorDoble = { message: string } | null

export interface Subida {
  bucket: string
  path: string
  bytes: Uint8Array
  /** `bytes.length`: lo que después tiene que decir el `metadata.size` del objeto. */
  tamano: number
  contentType: string | undefined
  upsert: boolean | undefined
}

export interface ObjetoListado {
  name: string
  metadata: { size: number; mimetype: string }
}

export const almacen = {
  subidas: [] as Subida[],
  borrados: [] as string[],
  firmadas: [] as { path: string; segundos: number }[],
  urlsDeSubida: [] as { bucket: string; path: string }[],
  /** Lo que devuelve `list` (la verificación del objeto subido). */
  listado: [] as ObjetoListado[],
  listados: [] as { bucket: string; carpeta: string; search: string | undefined }[],
  errorSubida: null as ErrorDoble,
  errorBorrado: null as ErrorDoble,
  errorFirmada: null as ErrorDoble,
  errorUrlSubida: null as ErrorDoble,
  errorListado: null as ErrorDoble,
  reiniciar() {
    this.subidas = []
    this.borrados = []
    this.firmadas = []
    this.urlsDeSubida = []
    this.listado = []
    this.listados = []
    this.errorSubida = null
    this.errorBorrado = null
    this.errorFirmada = null
    this.errorUrlSubida = null
    this.errorListado = null
  },
}

export const supabaseFalso = {
  ...tablas,
  storage: {
    from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array, opciones?: { contentType?: string; upsert?: boolean }) => {
        if (almacen.errorSubida) return { data: null, error: almacen.errorSubida }
        almacen.subidas.push({
          bucket, path, bytes, tamano: bytes.length, contentType: opciones?.contentType, upsert: opciones?.upsert,
        })
        return { data: { path }, error: null }
      },
      remove: async (paths: string[]) => {
        if (almacen.errorBorrado) return { data: null, error: almacen.errorBorrado }
        almacen.borrados.push(...paths)
        return { data: [], error: null }
      },
      createSignedUrl: async (path: string, segundos: number) => {
        if (almacen.errorFirmada) return { data: null, error: almacen.errorFirmada }
        almacen.firmadas.push({ path, segundos })
        return { data: { signedUrl: `https://firmada.test/${path}` }, error: null }
      },
      createSignedUploadUrl: async (path: string) => {
        if (almacen.errorUrlSubida) return { data: null, error: almacen.errorUrlSubida }
        almacen.urlsDeSubida.push({ bucket, path })
        return { data: { signedUrl: `https://subida.test/${path}`, token: 'tok', path }, error: null }
      },
      list: async (carpeta = '', opciones?: { search?: string }) => {
        almacen.listados.push({ bucket, carpeta, search: opciones?.search })
        if (almacen.errorListado) return { data: null, error: almacen.errorListado }
        return { data: almacen.listado, error: null }
      },
    }),
  },
}
