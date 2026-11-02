/**
 * Doble de Supabase para los tests del Pulse. SOLO lo importan tests: ningún módulo de la app.
 *
 * Registra cada consulta —tabla, operación, columnas pedidas, filtros y payload— y cada llamada a
 * una función SQL, y devuelve lo que el test cargó. Ignora los filtros A PROPÓSITO: así lo único que
 * separa una fila ajena de un resultado es el filtro en memoria que el código bajo prueba tiene que
 * aplicar (el doble cerrojo), y los filtros que sí pidió quedan anotados para afirmarlos.
 *
 * Se usa así, en el archivo de test:
 *   vi.mock('@/lib/supabase/server', async () => {
 *     const { supabaseFalso } = await import('./doble-supabase')
 *     return { getSupabase: () => supabaseFalso }
 *   })
 *   import { doble } from './doble-supabase'
 */

export interface RespuestaDoble {
  data: unknown[] | null
  error: { message: string } | null
}

export interface Anotacion {
  tabla: string
  op: 'select' | 'insert' | 'upsert' | 'update' | 'delete'
  columnas: string
  payload: unknown
  filtros: string[]
  /** Las opciones del `.select()` (p. ej. `{ count: 'exact', head: true }`), si se pasaron. */
  opciones?: { count?: 'exact'; head?: boolean }
}

/**
 * Como PostgREST con su `max_rows` por defecto: una lectura devuelve como mucho 1000 filas, pero un
 * conteo (`count: 'exact'`) cuenta todas. Así un test detecta quien cuenta trayendo filas.
 */
export const MAX_FILAS_DOBLE = 1000

const OK_ESCRITURA: RespuestaDoble = { data: [{ id: 'nuevo' }], error: null }

export const doble = {
  /** Lo que devuelve un SELECT sobre cada tabla. Sin entrada: lista vacía. */
  lecturas: new Map<string, RespuestaDoble>(),
  /** SELECTs en orden sobre una misma tabla; al agotarse cae a `lecturas`. */
  colas: new Map<string, RespuestaDoble[]>(),
  /** Lo que devuelve un INSERT/UPDATE/DELETE. Por defecto, una fila tocada con id 'nuevo'. */
  escrituras: new Map<string, RespuestaDoble>(),
  rpcRespuesta: { data: null, error: null } as { data: unknown; error: { message: string } | null },
  /** Lo que devuelve una función por su nombre (p. ej. una lectura por rpc). Sin entrada: `rpcRespuesta`. */
  rpcPorNombre: new Map<string, { data: unknown; error: { message: string } | null }>(),
  anotaciones: [] as Anotacion[],
  rpcs: [] as { nombre: string; params: Record<string, unknown> }[],
  /**
   * Cada petición en el orden en que sale, como la vería un registro de la API: el método y lo que
   * va en la URL (tabla, columnas y filtros; el nombre de la función; la ruta en Storage), nunca el
   * cuerpo. Para comparar la secuencia de dos recorridos.
   */
  peticiones: [] as string[],

  reiniciar() {
    this.lecturas.clear()
    this.colas.clear()
    this.escrituras.clear()
    this.rpcRespuesta = { data: null, error: null }
    this.rpcPorNombre.clear()
    this.anotaciones = []
    this.rpcs = []
    this.peticiones = []
  },
  /** Las anotaciones de una tabla, opcionalmente de una sola operación. */
  de(tabla: string, op?: Anotacion['op']): Anotacion[] {
    return this.anotaciones.filter(a => a.tabla === tabla && (!op || a.op === op))
  },
  /** Todo lo que no fue lectura. */
  escriturasHechas(): Anotacion[] {
    return this.anotaciones.filter(a => a.op !== 'select')
  },
}

class BuilderFalso {
  private op: Anotacion['op'] = 'select'
  private columnas = ''
  private payload: unknown = undefined
  private filtros: string[] = []
  private opciones: Anotacion['opciones'] = undefined
  private anotado = false
  private orden: string | null = null
  private rango: [number, number] | null = null

  constructor(private readonly tabla: string) {}

  select(columnas = '*', opciones?: Anotacion['opciones']) { this.columnas = columnas; this.opciones = opciones; return this }
  insert(fila: unknown) { this.op = 'insert'; this.payload = fila; return this }
  /** El payload son las filas; las opciones (`onConflict`, `ignoreDuplicates`) quedan como filtros anotados. */
  upsert(filas: unknown, opciones?: { onConflict?: string; ignoreDuplicates?: boolean }) {
    this.op = 'upsert'
    this.payload = filas
    if (opciones?.onConflict) this.filtros.push(`onConflict:${opciones.onConflict}`)
    if (opciones?.ignoreDuplicates) this.filtros.push('ignoreDuplicates')
    return this
  }
  update(cambios: unknown) { this.op = 'update'; this.payload = cambios; return this }
  delete() { this.op = 'delete'; return this }
  eq(c: string, v: unknown) { this.filtros.push(`eq:${c}=${String(v)}`); return this }
  neq(c: string, v: unknown) { this.filtros.push(`neq:${c}=${String(v)}`); return this }
  in(c: string, v: readonly unknown[]) { this.filtros.push(`in:${c}=[${v.join('|')}]`); return this }
  is(c: string, v: unknown) { this.filtros.push(`is:${c}=${String(v)}`); return this }
  not(c: string, op: string, v: unknown) { this.filtros.push(`not:${c}.${op}=${String(v)}`); return this }
  order(c?: string) { this.orden = c ?? null; return this }
  limit() { return this }
  /**
   * Como PostgREST: devuelve las filas `desde..hasta` (inclusive), igual recortadas en max_rows. Una
   * lectura paginada anota `range:desde-hasta` y su orden (`order:columna`), que es lo que hace estable
   * la paginación; las lecturas sin rango no anotan el orden.
   */
  range(desde: number, hasta: number) { this.rango = [desde, hasta]; return this }

  private resolver(): { data: unknown[] | null; error: { message: string } | null; count: number } {
    if (!this.anotado) {
      this.anotado = true
      if (this.rango) {
        this.filtros.push(`range:${this.rango[0]}-${this.rango[1]}`)
        if (this.orden !== null) this.filtros.push(`order:${this.orden}`)
      }
      doble.anotaciones.push({
        tabla: this.tabla, op: this.op, columnas: this.columnas, payload: this.payload, filtros: this.filtros,
        ...(this.opciones ? { opciones: this.opciones } : {}),
      })
      const metodo = { select: this.opciones?.head ? 'HEAD' : 'GET', insert: 'POST', upsert: 'POST', update: 'PATCH', delete: 'DELETE' }[this.op]
      doble.peticiones.push([metodo, this.tabla, this.op === 'select' ? this.columnas : '', this.filtros.join('&')]
        .filter(Boolean).join(' '))
    }
    const r = this.op === 'select'
      ? (doble.colas.get(this.tabla)?.shift() ?? doble.lecturas.get(this.tabla) ?? { data: [], error: null })
      : (doble.escrituras.get(this.tabla) ?? OK_ESCRITURA)
    const total = r.data?.length ?? 0
    if (this.op !== 'select' || r.error) return { data: r.data, error: r.error, count: total }
    // `head: true` no trae filas; una lectura normal se recorta en max_rows; el conteo es el real.
    const filas = this.rango ? (r.data ?? []).slice(this.rango[0], this.rango[1] + 1) : (r.data ?? [])
    const data = this.opciones?.head ? null : filas.slice(0, MAX_FILAS_DOBLE)
    return { data, error: null, count: total }
  }

  maybeSingle() {
    const r = this.resolver()
    return Promise.resolve({ data: (r.data ?? [])[0] ?? null, error: r.error })
  }

  then(ok?: (r: unknown) => unknown, ko?: (e: unknown) => unknown) {
    return Promise.resolve(this.resolver()).then(ok, ko)
  }
}

export const supabaseFalso = {
  from: (tabla: string) => new BuilderFalso(tabla),
  rpc: (nombre: string, params: Record<string, unknown>) => {
    doble.rpcs.push({ nombre, params })
    doble.peticiones.push(`POST rpc/${nombre}`)
    return Promise.resolve(doble.rpcPorNombre.get(nombre) ?? doble.rpcRespuesta)
  },
}
