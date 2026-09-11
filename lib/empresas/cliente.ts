import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { aplicarAmbito, empresaParaEscribir, type Ambito } from './ambito'
import { errorDeEscrituraAcotada } from './escritura'
import type { TablaConEmpresa } from './tablas'

// La ÚNICA puerta a las tablas que llevan `empresa_id`.
//
// ── Por qué existe ──
// En el Incremento 1 cada consulta hacía `getSupabase().from('employees')` y aplicaba
// `aplicarAmbito` a continuación. Funcionaba, pero dejaba la garantía en manos de quien escribía
// la consulta, y el test que la verificaba solo podía comprobar CO-OCURRENCIA por archivo: un
// archivo con diez consultas y un solo `aplicarAmbito` pasaba. Apareció un caso real
// aprovechando ese hueco.
//
// Con este cliente el `.from()` desaparece de los módulos, así que la regla vuelve a ser
// "cero `.from()` directo" — verificable POR CONSULTA. Ver §9.1 y §9.2 del diseño.
//
// ── Por qué tres verbos y no uno ──
// Porque hay tres modos de falla distintos y cada verbo cierra el suyo:
//   leer     → devolver filas de otra empresa
//   insertar → crear una fila sin empresa (que nadie ve) o en la empresa equivocada
//   escribir → tocar cero filas y reportarlo como éxito (PostgREST devuelve error: null)
// Un verbo genérico los dejaría a criterio del llamador, que es lo que ya falló.

/**
 * Lo que este módulo necesita de un builder de PostgREST. Estructural, no importado.
 *
 * `order`, `limit` y `maybeSingle`, y el propio builder como `PromiseLike`, se agregaron migrando
 * `employees` (Incremento 2, Task 2): `db.tabla(...)` reemplaza el `getSupabase().from(...)` de
 * ~40 consultas reales, y esas tres formas de seguir encadenando —y de finalmente esperar el
 * resultado— aparecen en varias de ellas. Sin esto el envoltorio solo servía para el ejemplo del
 * diseño, no para la superficie real; es exactamente el "problema de diseño" que esta migración
 * buscaba encontrar antes de que la Task 3 sumara seis tablas más encima.
 *
 * `neq` se agrega en la Task 4: `getRealidad` (lib/rrhh/procesos-server.ts) excluye los equipos
 * retirados con `.neq('status', 'retired')` y esa consulta es de `assets`. Mismo patrón que los
 * tres anteriores: registrar en el doble de prueba y devolver `this`/el builder para seguir
 * encadenando.
 */
interface Builder extends PromiseLike<RespuestaLista> {
  select(columnas: string, opciones?: { count?: 'exact'; head?: boolean }): Builder
  insert(fila: unknown): Builder
  update(cambios: unknown): Builder
  delete(): Builder
  eq(columna: string, valor: string): Builder
  neq(columna: string, valor: string): Builder
  in(columna: string, valores: string[]): Builder
  order(columna: string, opciones?: { ascending?: boolean }): Builder
  limit(n: number): Builder
  maybeSingle(): PromiseLike<RespuestaFila>
}

/**
 * Las dos formas de la respuesta de PostgREST, y por qué `data` es `any`/`any[]` y no `unknown`.
 *
 * `getSupabase()` no lleva el genérico `Database` (ver lib/supabase/server.ts), así que ANTES de
 * este cliente `data` ya salía `any[] | null` de supabase-js — nunca `unknown`. Con `unknown`, cada
 * uno de los ~40 llamadores migrados que no castea (confiando en ese `any` como el resto del repo)
 * se hubiera roto por una precisión que el resto del código no tiene.
 *
 * Y `any[]` en `RespuestaLista` no es solo estética: un `data: any` A SECAS rompe el `.filter(e =>
 * …)` de los llamadores con `TS7006 Parameter 'e' implicitly has an 'any' type` — llamar a un
 * método sobre `any` no tipa su callback, pero sobre `any[]` sí, porque resuelve contra la firma
 * real de `Array<any>.filter`. `RespuestaFila` es la de `.maybeSingle()`, una fila y no una lista.
 */
interface RespuestaLista {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any[] | null
  error: { message: string } | null
  count?: number | null
}

interface RespuestaFila {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any
  error: { message: string } | null
}

export interface ClienteConAmbito {
  /**
   * Lectura ya filtrada por empresa. Devuelve el builder para seguir encadenando
   * (`.eq()`, `.order()`, `.limit()`…).
   *
   * `columnas` acepta joins embebidos y no hace falta tratarlos distinto: con la tabla padre
   * filtrada, el embebido queda alcanzado por inducción (§9.1).
   *
   * `opciones` pasa tal cual al `.select()` de PostgREST — hoy solo hace falta para
   * `{ count: 'exact', head: true }`, el conteo sin traer filas que usan los contadores de
   * portada (p. ej. `contarColaboradores`).
   */
  tabla(nombre: TablaConEmpresa, columnas?: string, opciones?: { count?: 'exact'; head?: boolean }): Builder

  /** Alta. La empresa la pone el ámbito, no el llamador. Lanza en consolidado. */
  insertar(
    nombre: TablaConEmpresa,
    fila: Record<string, unknown>,
  ): Promise<{ error: string | null; data: unknown[] }>

  /** Update acotado por id y empresa. Devuelve el mensaje de error, o null si de verdad escribió. */
  escribir(
    nombre: TablaConEmpresa,
    id: string,
    cambios: Record<string, unknown>,
    sujeto: string,
  ): Promise<string | null>

  /** Delete acotado por id y empresa. Mismo contrato que `escribir`. */
  borrar(nombre: TablaConEmpresa, id: string, sujeto: string): Promise<string | null>
}

export function clienteConAmbito(ambito: Ambito): ClienteConAmbito {
  const sb = getSupabase() as unknown as { from(t: string): Builder }

  return {
    tabla(nombre, columnas = '*', opciones) {
      return aplicarAmbito(sb.from(nombre).select(columnas, opciones), ambito)
    },

    async insertar(nombre, fila) {
      // `empresaParaEscribir` lanza en consolidado, y esa es la barrera real detrás de los botones
      // deshabilitados de la interfaz: si llegara una petición igual, no hay empresa que elegir.
      const empresa = empresaParaEscribir(ambito)
      // El spread va PRIMERO y `empresa_id` después: así un `empresa_id` que venga en la fila
      // queda pisado por el del ámbito en vez de pisarlo. El llamador no elige la empresa.
      const r = (await sb.from(nombre).insert({ ...fila, empresa_id: empresa }).select('id')) as unknown as {
        data: unknown[] | null
        error: { message: string } | null
      }
      return { error: r.error?.message ?? null, data: r.data ?? [] }
    },

    async escribir(nombre, id, cambios, sujeto) {
      // El `.select('id')` no es decorativo: es lo único que distingue "actualicé la fila" de
      // "el filtro no encontró nada". Sin él, PostgREST devuelve error: null en los dos casos.
      const r = (await aplicarAmbito(
        sb.from(nombre).update(cambios).eq('id', id),
        ambito,
      ).select('id')) as unknown as { data: unknown[] | null; error: { message: string } | null }
      return errorDeEscrituraAcotada(r, sujeto)
    },

    async borrar(nombre, id, sujeto) {
      const r = (await aplicarAmbito(
        sb.from(nombre).delete().eq('id', id),
        ambito,
      ).select('id')) as unknown as { data: unknown[] | null; error: { message: string } | null }
      return errorDeEscrituraAcotada(r, sujeto)
    },
  }
}
