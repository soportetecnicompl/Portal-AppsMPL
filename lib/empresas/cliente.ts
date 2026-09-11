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

/** Lo que este módulo necesita de un builder de PostgREST. Estructural, no importado. */
interface Builder {
  select(columnas: string): Builder
  insert(fila: unknown): Builder
  update(cambios: unknown): Builder
  delete(): Builder
  eq(columna: string, valor: string): Builder
  in(columna: string, valores: string[]): Builder
}

export interface ClienteConAmbito {
  /**
   * Lectura ya filtrada por empresa. Devuelve el builder para seguir encadenando
   * (`.eq()`, `.order()`, `.limit()`…).
   *
   * `columnas` acepta joins embebidos y no hace falta tratarlos distinto: con la tabla padre
   * filtrada, el embebido queda alcanzado por inducción (§9.1).
   */
  tabla(nombre: TablaConEmpresa, columnas?: string): Builder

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
    tabla(nombre, columnas = '*') {
      return aplicarAmbito(sb.from(nombre).select(columnas), ambito)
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
