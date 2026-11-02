import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaAEmpresa, aplicarAmbito, empresaParaEscribir, type Ambito } from './ambito'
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
// ── Por qué varios verbos y no uno ──
// Porque hay varios modos de falla distintos y cada verbo cierra el suyo:
//   leer     → devolver filas de otra empresa
//   insertar → crear una fila sin empresa (que nadie ve) o en la empresa equivocada
//   escribir → tocar cero filas y reportarlo como éxito (PostgREST devuelve error: null)
// Un verbo genérico los dejaría a criterio del llamador, que es lo que ya falló.
//
// `insertarEnEmpresa` se sumó en la ronda 2 de la Task 4 y es el caso de la fila cuya empresa NO es
// la activa sino la de la cosa que cambió (la bitácora). Ver su docstring.
//
// `upsertarEnEmpresa` y `borrarDonde` se suman en el Incremento 3 (Task 4) por las ausencias: aprobar
// una solicitud materializa N filas con un upsert idempotente, y cancelarla las borra todas por
// `solicitud_id`. Ni `insertar` (no hace upsert) ni `borrar` (acota por UN id) lo expresan.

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
 *
 * `not` se agrega en el Incremento 3 (Task 3): las tres lecturas de `rrhh_ausencias` por rango de
 * fechas usan `.not('fecha', 'lt', …)` y `.not('fecha', 'gt', …)` para los dos bordes inclusivos.
 */
interface Builder extends PromiseLike<RespuestaLista> {
  select(columnas: string, opciones?: { count?: 'exact'; head?: boolean }): Builder
  insert(fila: unknown): Builder
  /** Para `upsertarEnEmpresa`: el alta idempotente de las ausencias y los períodos. */
  upsert(filas: unknown, opciones?: { onConflict?: string; ignoreDuplicates?: boolean }): Builder
  update(cambios: unknown): Builder
  delete(): Builder
  eq(columna: string, valor: string): Builder
  neq(columna: string, valor: string): Builder
  /** Negación de un operador (`.not('fecha', 'lt', d)` = fecha >= d): los rangos de fechas de las ausencias. */
  not(columna: string, operador: string, valor: unknown): Builder
  in(columna: string, valores: string[]): Builder
  order(columna: string, opciones?: { ascending?: boolean }): Builder
  limit(n: number): Builder
  /**
   * Una página `desde..hasta` (inclusive). Para leer más filas que el `max_rows` de PostgREST (1000)
   * sin perder ninguna: siempre con un `order` por una columna única, o las páginas se solapan. El
   * filtro de empresa ya está puesto en el builder que devuelve `tabla()`: cada página lo lleva.
   */
  range(desde: number, hasta: number): Builder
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

  /**
   * Alta. La empresa la pone el ámbito, no el llamador. Lanza en consolidado.
   *
   * Devuelve además la `empresa` en la que escribió: quien acaba de crear una fila y necesita
   * registrar el movimiento en la bitácora tiene ahí la empresa de esa fila sin volver a leerla
   * ni llamar a `empresaParaEscribir` por su cuenta.
   */
  insertar(
    nombre: TablaConEmpresa,
    fila: Record<string, unknown>,
  ): Promise<{ error: string | null; data: unknown[]; empresa: string }>

  /**
   * Alta en una empresa EXPLÍCITA, que tiene que estar dentro del ámbito.
   *
   * ── Por qué existe, y por qué no es un agujero en `insertar` ──
   * Hay filas cuya empresa NO es la "empresa activa" de quien escribe, sino la de la fila que
   * cambió: un renglón de `activity_log` pertenece a la empresa del equipo, la licencia o la
   * persona que se tocó. Con `insertar` esas altas eran imposibles en el consolidado —
   * `empresaParaEscribir` lanza— y ese `throw` tumbaba mutaciones YA APLICADAS: la escritura se
   * hacía (el consolidado filtra con `in` y funciona) y después la acción rechazaba, dejando la
   * fila modificada y un error en pantalla.
   *
   * No afloja la garantía de `insertar` porque la empresa no la elige el llamador a voluntad: es
   * la de una fila que ya se LEYÓ por este mismo cliente (o sea, ya filtrada por ámbito), y acá se
   * vuelve a comprobar con `alcanzaAEmpresa`. Escribir en una empresa fuera del ámbito devuelve
   * error, no una fila.
   *
   * Devuelve el error como valor y no como excepción a propósito: su único uso hoy es la bitácora,
   * que es best-effort y no debe tumbar la mutación que ya ocurrió.
   */
  insertarEnEmpresa(
    nombre: TablaConEmpresa,
    empresaId: string | null | undefined,
    fila: Record<string, unknown>,
  ): Promise<{ error: string | null; data: unknown[] }>

  /**
   * Alta idempotente (`upsert`) de varias filas en una empresa EXPLÍCITA dentro del ámbito.
   *
   * Mismo contrato que `insertarEnEmpresa` —la empresa es la de una fila ya leída por este cliente,
   * y se vuelve a comprobar con `alcanzaAEmpresa`; el `empresa_id` de cada fila queda PISADO por el
   * resuelto— pero devuelve solo el mensaje de error (o null), como `escribir`, y NO cuenta filas:
   * con `ignoreDuplicates` un reintento que no inserta nada es lo esperado, no un fallo.
   *
   * ── Por qué NO cuenta filas (decisión de seguridad) ──
   * `escribir` cuenta porque ahí «cero filas» es siempre un fallo: se pidió cambiar UNA fila
   * concreta y el filtro no la encontró. Un upsert no tiene esa expectativa —con `ignoreDuplicates`
   * una repetición inserta cero filas y está bien—, y contar las convertiría en errores falsos que
   * rompen la idempotencia del reintento. Lo que impide el éxito silencioso acá NO es el conteo,
   * es que la escritura no puede salirse de la empresa: la pone este verbo (pisa la de la fila) y
   * se comprueba contra el ámbito ANTES de escribir; una empresa ajena devuelve error y no toca
   * la base. Un upsert que no escribe por ser duplicado no oculta ningún daño; uno que escribiera
   * en otra empresa es el que este verbo cierra.
   *
   * El verbo no rechaza el consolidado (la empresa de la fila está en el ámbito, como en
   * `insertarEnEmpresa`): quien no deba escribir en consolidado llama antes a
   * `motivoSinEmpresaActiva`, y las acciones de solicitudes lo hacen.
   *
   * ── Por qué no hay un `upsertar` con la empresa del ámbito ──
   * Los cuatro upserts de RRHH escriben filas de UNA persona o de UNA solicitud, cuya empresa ya se
   * leyó. Atribuirlas a la empresa "activa" sería mal en el consolidado (lanza) y, peor, mal con una
   * empresa activa distinta a la de la persona. La empresa de la fila sale de la fila.
   *
   * Una lista vacía no escribe y devuelve null.
   */
  upsertarEnEmpresa(
    nombre: TablaConEmpresa,
    empresaId: string | null | undefined,
    filas: Record<string, unknown>[],
    opciones: { onConflict: string; ignoreDuplicates?: boolean },
  ): Promise<string | null>

  /**
   * Update acotado por id y empresa. Devuelve el mensaje de error, o null si de verdad escribió.
   *
   * RECHAZA `empresa_id` entre los cambios. Es la contraparte del spread de `insertarEn`: sin
   * esto, `escribir` era el único verbo del envoltorio que dejaba mover una fila de empresa
   * —`cambios` iba tal cual al `.update()`, así que `db.escribir('assets', id, { empresa_id:
   * otra }, …)` compilaba y mudaba el equipo—. Hoy no es alcanzable (ningún esquema zod declara
   * `empresa_id` en edición: se lo quitó `ed8d8c8`), pero el envoltorio existe justamente para
   * que la garantía no dependa de eso. Un traslado es un flujo con su propia decisión de
   * liquidación o continuidad (§8 del diseño), no un update de formulario.
   */
  escribir(
    nombre: TablaConEmpresa,
    id: string,
    cambios: Record<string, unknown>,
    sujeto: string,
    condiciones?: Condiciones,
  ): Promise<string | null>

  /** Delete acotado por id y empresa. Mismo contrato que `escribir`. */
  borrar(nombre: TablaConEmpresa, id: string, sujeto: string, condiciones?: Condiciones): Promise<string | null>

  /**
   * Delete en bloque acotado por empresa y por filtros `eq` (p. ej. todas las ausencias de una
   * solicitud). Devuelve el mensaje de error, o null.
   *
   * A diferencia de `borrar`, que cero filas tocadas sea éxito es CORRECTO: borrar «lo de esta
   * solicitud» cuando no tiene nada es un no-op legítimo. Lo que acota es el ámbito, y la fila
   * padre ya se leyó con él.
   *
   * Exige al menos una condición y rechaza `empresa_id`: sin filtros sería «borrá todo mi ámbito».
   *
   * ── Por qué cero filas es éxito, y por qué eso NO reintroduce el éxito silencioso (decisión de
   * seguridad) ──
   * El éxito silencioso que `escribir` y `borrar` previenen es «dije listo y no cambié la fila que
   * me pidieron»: ahí el llamador apunta a UNA fila por id y necesita saber que existía en su
   * ámbito. Acá el llamador no apunta a una fila sino a «todo lo derivado de ésta» (las ausencias
   * de una solicitud), y que no haya nada es un estado válido (la solicitud nunca tuvo días, o ya
   * se revirtieron en un intento anterior). Exigir una fila haría fallar el reintento.
   *
   * Lo que acota el daño es el WHERE, no el conteo: el borrado lleva SIEMPRE el filtro de ámbito
   * (`eq`/`in` sobre `empresa_id`), así que no puede tocar filas de otra empresa; y la fila padre
   * (la solicitud) ya se leyó y se escribió con `escribir`, que sí cuenta. Si el padre estuviera
   * fuera del ámbito, esa escritura falla y la acción devuelve error: el éxito nunca depende de
   * este borrado.
   */
  borrarDonde(nombre: TablaConEmpresa, condiciones: Condiciones): Promise<string | null>
}

/**
 * Filtros `eq` EXTRA de una escritura acotada, para las que dependen del estado de la fila (el
 * Pulse: borrar solo un borrador, cerrar solo una abierta). Comprobar el estado en memoria y después
 * escribir deja una carrera; en el WHERE no: si la fila cambió, se tocan cero filas y eso es error.
 * `id` y `empresa_id` no se aceptan: esos los pone el envoltorio.
 */
export type Condiciones = Readonly<Record<string, string>>

function conCondiciones<Q extends { eq(c: string, v: string): Q }>(q: Q, condiciones: Condiciones | undefined): Q {
  let r = q
  for (const [columna, valor] of Object.entries(condiciones ?? {})) r = r.eq(columna, valor)
  return r
}

function validarCondiciones(nombre: string, condiciones: Condiciones | undefined) {
  if (condiciones && ('id' in condiciones || 'empresa_id' in condiciones)) {
    throw new Error(`Una condición extra no puede ser id ni empresa_id ('${nombre}'): esas las pone el envoltorio`)
  }
}

export function clienteConAmbito(ambito: Ambito): ClienteConAmbito {
  const sb = getSupabase() as unknown as { from(t: string): Builder }

  /** El insert de verdad, con la empresa ya decidida. Lo comparten los dos verbos de alta. */
  async function insertarEn(nombre: TablaConEmpresa, empresa: string, fila: Record<string, unknown>) {
    // El spread va PRIMERO y `empresa_id` después: así un `empresa_id` que venga en la fila
    // queda pisado por el resuelto acá en vez de pisarlo. El llamador no elige la empresa.
    const r = (await sb.from(nombre).insert({ ...fila, empresa_id: empresa }).select('id')) as unknown as {
      data: unknown[] | null
      error: { message: string } | null
    }
    return { error: r.error?.message ?? null, data: r.data ?? [] }
  }

  return {
    tabla(nombre, columnas = '*', opciones) {
      return aplicarAmbito(sb.from(nombre).select(columnas, opciones), ambito)
    },

    async insertar(nombre, fila) {
      // `empresaParaEscribir` lanza en consolidado, y esa es la barrera real detrás de los botones
      // deshabilitados de la interfaz: si llegara una petición igual, no hay empresa que elegir.
      const empresa = empresaParaEscribir(ambito)
      return { ...(await insertarEn(nombre, empresa, fila)), empresa }
    },

    async insertarEnEmpresa(nombre, empresaId, fila) {
      const empresa = (empresaId ?? '').trim()
      // Sin empresa no se inventa una: `activity_log.empresa_id` es NOT NULL desde la Task 3, así
      // que un insert sin ella lo rechaza Postgres igual — pero con un 23502 en vez de un mensaje
      // que dice de dónde tenía que salir el dato.
      if (!empresa) {
        return { error: `Falta la empresa de la fila para insertar en '${nombre}'`, data: [] }
      }
      // La segunda mitad de la garantía: la empresa viene de una fila ya leída con ámbito, y acá se
      // comprueba. Si no coincidiera, el llamador está escribiendo fuera de su ámbito.
      if (!alcanzaAEmpresa(ambito, empresa)) {
        return { error: `La empresa ${empresa} está fuera de tu ámbito`, data: [] }
      }
      return insertarEn(nombre, empresa, fila)
    },

    async upsertarEnEmpresa(nombre, empresaId, filas, opciones) {
      const empresa = (empresaId ?? '').trim()
      if (!empresa) return `Falta la empresa de la fila para escribir en '${nombre}'`
      if (!alcanzaAEmpresa(ambito, empresa)) return `La empresa ${empresa} está fuera de tu ámbito`
      if (filas.length === 0) return null
      // El spread va primero y `empresa_id` después, como en `insertarEn`: el llamador no elige.
      const r = (await sb.from(nombre).upsert(
        filas.map(f => ({ ...f, empresa_id: empresa })),
        opciones,
      )) as unknown as { error: { message: string } | null }
      return r.error?.message ?? null
    },

    async escribir(nombre, id, cambios, sujeto, condiciones) {
      // Simétrico al spread de `insertarEn`: allá `empresa_id` se PISA (el llamador no elige la
      // empresa de una fila nueva), acá se RECHAZA. Pisarlo en un update sería peor que
      // rechazarlo: dejaría pasar en silencio un intento de traslado y lo convertiría en un
      // no-op, así que quien lo escribió creería que funcionó.
      if ('empresa_id' in cambios) {
        throw new Error(
          `No se puede cambiar la empresa de una fila con un update ('${nombre}'): la empresa se cambia con un traslado, que decide liquidación o continuidad`,
        )
      }
      validarCondiciones(nombre, condiciones)
      // El `.select('id')` no es decorativo: es lo único que distingue "actualicé la fila" de
      // "el filtro no encontró nada". Sin él, PostgREST devuelve error: null en los dos casos.
      const r = (await aplicarAmbito(
        conCondiciones(sb.from(nombre).update(cambios).eq('id', id), condiciones),
        ambito,
      ).select('id')) as unknown as { data: unknown[] | null; error: { message: string } | null }
      return errorDeEscrituraAcotada(r, sujeto)
    },

    async borrarDonde(nombre, condiciones) {
      if (Object.keys(condiciones).length === 0) {
        throw new Error(`borrarDonde('${nombre}') sin condiciones borraría todo el ámbito`)
      }
      if ('empresa_id' in condiciones) {
        throw new Error(`Una condición no puede ser empresa_id ('${nombre}'): esa la pone el ámbito`)
      }
      const r = (await aplicarAmbito(
        conCondiciones(sb.from(nombre).delete(), condiciones),
        ambito,
      )) as unknown as { error: { message: string } | null }
      return r.error?.message ?? null
    },

    async borrar(nombre, id, sujeto, condiciones) {
      validarCondiciones(nombre, condiciones)
      const r = (await aplicarAmbito(
        conCondiciones(sb.from(nombre).delete().eq('id', id), condiciones),
        ambito,
      ).select('id')) as unknown as { data: unknown[] | null; error: { message: string } | null }
      return errorDeEscrituraAcotada(r, sujeto)
    },
  }
}
