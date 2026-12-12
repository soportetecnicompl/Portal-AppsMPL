import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { alcanzaAEmpresa, aplicarAmbito, empresaParaEscribir, type Ambito } from './ambito'
import { errorDeEscrituraAcotada } from './escritura'
import { columnaDeIdentidad, type TablaConEmpresa } from './tablas'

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
// `upsertarEnEmpresa` y `borrarDonde` se suman en el Incremento 3 por las ausencias: aprobar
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
 * `not` se agrega en el Incremento 3: las tres lecturas de `rrhh_ausencias` por rango de
 * fechas usan `.not('fecha', 'lt', …)` y `.not('fecha', 'gt', …)` para los dos bordes inclusivos.
 */
interface Builder extends PromiseLike<RespuestaLista> {
  select(columnas: string, opciones?: { count?: 'exact'; head?: boolean }): Builder
  insert(fila: unknown): Builder
  /** Para `upsertarEnEmpresa`: el alta idempotente de las ausencias y los períodos. */
  upsert(filas: unknown, opciones?: { onConflict?: string; ignoreDuplicates?: boolean }): Builder
  update(cambios: unknown): Builder
  delete(): Builder
  /**
   * `boolean` entra desde el Incremento 3 (los tres catálogos de RRHH): los tres se leen con
   * `.eq('activo', true)`, que es exactamente lo que PostgREST traduce a `activo=eq.true`. Sin
   * esto, migrar esas lecturas al cliente obligaba a escribirlas con un string `'true'` —que
   * funciona por accidente y se lee como un error— o a dejarlas fuera del envoltorio, que es
   * justamente lo que la migración vino a cerrar.
   */
  eq(columna: string, valor: string | number | boolean): Builder
  neq(columna: string, valor: string): Builder
  /** `.gte('updated_at', desde)`: el barrido de solicitudes recientes de la cola de Google Calendar. */
  gte(columna: string, valor: string): Builder
  /** Negación de un operador (`.not('fecha', 'lt', d)` = fecha >= d): los rangos de fechas de las ausencias. */
  not(columna: string, operador: string, valor: unknown): Builder
  in(columna: string, valores: string[]): Builder
  /** `.is('sueldo_confirmado', null)`: la columna todavía vacía (los permisos por confirmar). */
  is(columna: string, valor: null): Builder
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
  ): Promise<{ error: string | null; codigo: string | null; data: unknown[]; empresa: string }>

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
   *
   * `codigo` es el SQLSTATE que devolvió Postgres (`'23505'` = clave única violada), o `null` si no
   * hubo error o no vino uno —también cuando el rechazo es del propio envoltorio, que no tiene
   * código—. Existe para que quien reserva por clave única (los avisos) distinga «ya estaba» de
   * cualquier otro fallo sin leer el texto del mensaje.
   */
  insertarEnEmpresa(
    nombre: TablaConEmpresa,
    empresaId: string | null | undefined,
    fila: Record<string, unknown>,
  ): Promise<{ error: string | null; codigo: string | null; data: unknown[] }>

  /**
   * Alta idempotente de varias filas en una empresa EXPLÍCITA dentro del ámbito: un `insert ... on
   * conflict do nothing`. Devuelve el mensaje de error, o null.
   *
   * Mismo contrato que `insertarEnEmpresa` —la empresa es la de una fila ya leída por este cliente,
   * y se vuelve a comprobar con `alcanzaAEmpresa`; el `empresa_id` de cada fila queda PISADO por el
   * resuelto—, pero devuelve solo el error, como `escribir`.
   *
   * ── SOLO `ignoreDuplicates: true`, y por qué (decisión de seguridad) ──
   * Un upsert con `DO UPDATE` es una escritura sobre filas EXISTENTES, y este verbo no tiene WHERE
   * de ámbito sobre ellas: si la clave de conflicto no incluye `empresa_id` —y las de RRHH no lo
   * incluyen (`employee_id,fecha,tipo,hora_desde`, `employee_id,numero`)—, una fila de OTRA empresa
   * con la misma clave se sobrescribiría y además se le reescribiría el `empresa_id`. Con `DO
   * NOTHING` una fila existente nunca se toca, sea de la empresa que sea. Por eso `opciones` pide
   * `ignoreDuplicates: true` (en el tipo, y se comprueba en ejecución). Lo que necesite corregir
   * filas existentes tiene que leerlas por `tabla()` (acotada) y escribirlas con `escribir()`,
   * que sí cuenta filas — así lo hace `cargarSaldoInicial`.
   *
   * Límite que queda, dicho en voz alta: si la clave de una fila nueva choca con una fila de otra
   * empresa, el `DO NOTHING` la descarta SIN error. Para las ausencias la clave lleva `employee_id`,
   * y una persona solo tiene filas de otra empresa después de un traslado, que es un flujo aparte
   * (§8 del diseño) y deja la historia donde ocurrió.
   *
   * ── Por qué NO cuenta filas ──
   * `escribir` cuenta porque ahí «cero filas» es siempre un fallo: se pidió cambiar UNA fila
   * concreta y el filtro no la encontró. Acá cero filas insertadas es el reintento idempotente de
   * siempre, y contar las convertiría en errores falsos. Lo que impide la escritura fuera de la
   * empresa no es el conteo sino que la empresa la pone y la valida este verbo ANTES de escribir:
   * una empresa ajena devuelve error y no toca la base.
   *
   * El verbo no rechaza el consolidado (la empresa de la fila está en el ámbito, como en
   * `insertarEnEmpresa`): quien no deba escribir en consolidado llama antes a
   * `motivoSinEmpresaActiva`, y las acciones de solicitudes lo hacen.
   *
   * No hay un `upsertar` con la empresa del ámbito: estas filas son de UNA persona o de UNA
   * solicitud, cuya empresa ya se leyó, y atribuirlas a la "activa" sería adivinar.
   *
   * Una lista vacía no escribe y devuelve null.
   */
  upsertarEnEmpresa(
    nombre: TablaConEmpresa,
    empresaId: string | null | undefined,
    filas: Record<string, unknown>[],
    opciones: { onConflict: string; ignoreDuplicates: true },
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
   * Lo mismo que `borrar`, y además el SQLSTATE crudo de Postgres.
   *
   * ── Por qué hace falta un verbo y no un parámetro ──
   * `borrar` devuelve `string | null` y ese string sale de `errorDeEscrituraAcotada`, que mira
   * `error.message` y DESCARTA `error.code`. Para casi todo da igual. Para un borrado que la base
   * puede negar por una razón que el usuario tiene que entender, no: `rrhh_documentos` está
   * referenciado con `on delete restrict` desde la amonestación que ese documento sostiene, así
   * que borrarlo devuelve un 23503 que hay que traducir a una frase. Sin el código, la persona ve
   * el nombre de un constraint.
   *
   * Esta carencia estaba DECLARADA como motivo de una exención permanente: la entrada de
   * `lib/it-manager/actions.ts` en `ARCHIVOS_EXENTOS` dice que a `updateEmployee`/`deleteEmployee`
   * «`falla()` necesita el `.code` crudo de Postgres … y `db.escribir`/`db.borrar` lo colapsan a
   * un string». Este verbo cierra la mitad de borrado de esa carencia: la alternativa era abrir la
   * PRIMERA exención permanente de pura conveniencia sobre una tabla del expediente, y además
   * chocar con el guardián de dominio que escribió C-A6 (`lib/rrhh/ambito-expediente.test.ts`),
   * que no lee `ARCHIVOS_EXENTOS`.
   *
   * `codigo` es `null` cuando no hubo error de Postgres — también cuando el rechazo es del propio
   * envoltorio (cero filas tocadas), que no tiene código. Mismo contrato que `insertarEnEmpresa`.
   */
  borrarConCodigo(
    nombre: TablaConEmpresa,
    id: string,
    sujeto: string,
    condiciones?: Condiciones,
  ): Promise<{ error: string | null; codigo: string | null }>

  /**
   * Borra todo lo DERIVADO de una fila padre (p. ej. las ausencias de una solicitud). Devuelve el
   * mensaje de error, o null. Es un borrado en bloque, así que tiene tres frenos propios:
   *
   *  1. LANZA en consolidado, como `insertar` (`empresaParaEscribir`). Sin esto filtraría con `in`
   *     sobre TODAS las empresas del usuario y borraría en todas; que las acciones lo rechacen
   *     antes es una defensa del llamador, y esta es la del verbo.
   *  2. `condiciones` solo acepta `ColumnaDeDerivacion` (la columna que identifica al padre:
   *     `solicitud_id`, …), en el tipo y en ejecución. Con una columna cualquiera, `{ tipo:
   *     'vacaciones' }` borraría todas las vacaciones del ámbito. Sumar una columna a la lista es
   *     una decisión consciente, no un string suelto.
   *  3. Exige al menos una condición y rechaza `empresa_id` (la pone el ámbito): sin filtros sería
   *     «borrá todo mi ámbito».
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
  borrarDonde(
    nombre: TablaConEmpresa,
    condiciones: CondicionesDeDerivacion,
    excepto?: ExcepcionDeBorrado,
  ): Promise<string | null>

  /**
   * Upsert (`DO UPDATE`) de varias filas DERIVADAS de una fila padre, en UNA sola petición. Devuelve el
   * mensaje de error, o null. Lista vacía: no escribe.
   *
   * ── Por qué existe, si `upsertarEnEmpresa` desaconseja el DO UPDATE ──
   * Aquel verbo rechaza el `DO UPDATE` porque su clave de conflicto puede no incluir la empresa. Este
   * verbo TAMPOCO tiene un WHERE de ámbito sobre las filas existentes: el upsert se resuelve solo por
   * la clave de conflicto. Lo que lo acota es:
   *
   *  1. `onConflict` tiene que EMPEZAR por una `ColumnaDeDerivacion` (en el tipo y en ejecución): la
   *     clave arranca por el uuid del padre.
   *  2. TODAS las filas deben traer un valor no vacío en esa columna del padre.
   *  3. Lanza en consolidado (`empresaParaEscribir`), como los demás verbos de escritura, y la empresa
   *     explícita debe estar en el ámbito (`alcanzaAEmpresa`); se PISA en cada fila.
   *
   * ── Riesgo residual, dicho en voz alta ──
   * Nada de lo anterior comprueba que el padre sea de esa empresa: eso lo tiene que haber verificado
   * el llamador (leyéndolo por este mismo cliente, acotado por ámbito) antes de llamar. Si no lo
   * hiciera, un `DO UPDATE` podría sobrescribir y re-estampar una fila de otra empresa. El respaldo es
   * la base: la tabla destino debe tener una llave foránea COMPUESTA (padre, empresa_id) hacia el padre,
   * que impide que exista una fila hija con otra empresa que la de su padre
   * (`rrhh_eval_respuestas_asignacion_empresa_fk`). Por eso el verbo solo acepta las tablas de
   * `TABLAS_CON_PADRE_COMPUESTO` (lista cerrada, en el tipo y en ejecución: lanza con cualquier otra,
   * antes de escribir). Al sumar una tabla, verifica primero que tenga esa llave compuesta.
   *
   * Es todo o nada: una petición, un solo upsert, así que una falla no deja filas a medias.
   */
  upsertarDeDerivacion(
    nombre: TablaConPadreCompuesto,
    empresaId: string | null | undefined,
    filas: Record<string, unknown>[],
    opciones: { onConflict: `${ColumnaDeDerivacion}${string}` },
  ): Promise<string | null>
}

/**
 * Las tablas sobre las que `upsertarDeDerivacion` puede escribir: las que tienen una llave foránea
 * COMPUESTA (padre, empresa_id) hacia su padre, que es el respaldo en la base de ese verbo. Cerrada.
 */
export const TABLAS_CON_PADRE_COMPUESTO = ['rrhh_eval_respuestas'] as const
export type TablaConPadreCompuesto = (typeof TABLAS_CON_PADRE_COMPUESTO)[number]

/**
 * Las columnas por las que `borrarDonde` puede EXCLUIR filas del borrado (las que se conservan). Cerrada
 * como `COLUMNAS_DE_DERIVACION`. `ciclo_pregunta_id` es de las respuestas de una evaluación: al
 * reemplazar todas las de una asignación, las que ya no vienen se borran y las demás se conservan.
 */
export const COLUMNAS_DE_EXCEPCION = ['ciclo_pregunta_id'] as const
export type ExcepcionDeBorrado = Readonly<{
  columna: (typeof COLUMNAS_DE_EXCEPCION)[number]
  /** Ids (uuid) que NO se borran. Vacío: no se excluye nada. */
  valores: readonly string[]
}>
const UUID_EXCEPCION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Filtros `eq` EXTRA de una escritura acotada, para las que dependen del estado de la fila (el
 * Pulse: borrar solo un borrador, cerrar solo una abierta). Comprobar el estado en memoria y después
 * escribir deja una carrera; en el WHERE no: si la fila cambió, se tocan cero filas y eso es error.
 * `id` y `empresa_id` no se aceptan: esos los pone el envoltorio.
 *
 * Un valor `null` pide `IS NULL` (la columna todavía vacía): es lo que necesita «enviar solo si aún no
 * se envió» —la autoevaluación—, donde un `eq` no sirve porque no hay un valor que comparar.
 */
export type Condiciones = Readonly<Record<string, string | null>>

/**
 * Las columnas por las que `borrarDonde` puede acotar: las que identifican a la fila PADRE de lo que
 * se borra. Una lista cerrada a propósito (ver el docstring de `borrarDonde`): agregar una es una
 * decisión de seguridad y se revisa como tal. `tramite_id` es de las ausencias que crea la aprobación
 * de un permiso especial (`lib/rrhh/tramites/permiso-server.ts`). `ciclo_id` es de lo que un ciclo de
 * evaluación en borrador dejó a medias (copias de preguntas y asignaciones): abrirlo lo limpia antes
 * de volver a generarlo (`lib/rrhh/evaluaciones/ciclos-server.ts`).
 */
export const COLUMNAS_DE_DERIVACION = ['solicitud_id', 'incapacidad_id', 'tramite_id', 'ciclo_id', 'asignacion_id'] as const
export type ColumnaDeDerivacion = (typeof COLUMNAS_DE_DERIVACION)[number]
export type CondicionesDeDerivacion = Readonly<Partial<Record<ColumnaDeDerivacion, string>>>

function conCondiciones<Q extends { eq(c: string, v: string): Q; is(c: string, v: null): Q }>(
  q: Q,
  condiciones: Condiciones | undefined,
): Q {
  let r = q
  for (const [columna, valor] of Object.entries(condiciones ?? {})) {
    r = valor === null ? r.is(columna, null) : r.eq(columna, valor)
  }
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
    const r = (await sb.from(nombre).insert({ ...fila, empresa_id: empresa }).select(columnaDeIdentidad(nombre))) as unknown as {
      data: unknown[] | null
      error: { message: string; code?: string } | null
    }
    return { error: r.error?.message ?? null, codigo: r.error?.code ?? null, data: r.data ?? [] }
  }

  /** El delete de verdad. Lo comparten `borrar` y `borrarConCodigo`: una sola consulta, dos vistas. */
  async function borrarEn(
    nombre: TablaConEmpresa, id: string, sujeto: string, condiciones: Condiciones | undefined,
  ): Promise<{ error: string | null; codigo: string | null }> {
    validarCondiciones(nombre, condiciones)
    const identidad = columnaDeIdentidad(nombre)
    const r = (await aplicarAmbito(
      conCondiciones(sb.from(nombre).delete().eq(identidad, id), condiciones),
      ambito,
    ).select(identidad)) as unknown as {
      data: unknown[] | null
      error: { message: string; code?: string } | null
    }
    return { error: errorDeEscrituraAcotada(r, sujeto), codigo: r.error?.code ?? null }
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
        return { error: `Falta la empresa de la fila para insertar en '${nombre}'`, codigo: null, data: [] }
      }
      // La segunda mitad de la garantía: la empresa viene de una fila ya leída con ámbito, y acá se
      // comprueba. Si no coincidiera, el llamador está escribiendo fuera de su ámbito.
      if (!alcanzaAEmpresa(ambito, empresa)) {
        return { error: `La empresa ${empresa} está fuera de tu ámbito`, codigo: null, data: [] }
      }
      return insertarEn(nombre, empresa, fila)
    },

    async upsertarEnEmpresa(nombre, empresaId, filas, opciones) {
      // El tipo ya lo exige; esto cubre un cast. Ver el docstring: `DO UPDATE` reescribiría filas de
      // otra empresa con la misma clave.
      if ((opciones as { ignoreDuplicates?: boolean }).ignoreDuplicates !== true) {
        throw new Error(`upsertarEnEmpresa('${nombre}') exige ignoreDuplicates: true: un DO UPDATE no tiene WHERE de ámbito`)
      }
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
      const identidad = columnaDeIdentidad(nombre)
      const r = (await aplicarAmbito(
        conCondiciones(sb.from(nombre).update(cambios).eq(identidad, id), condiciones),
        ambito,
      ).select(identidad)) as unknown as { data: unknown[] | null; error: { message: string } | null }
      return errorDeEscrituraAcotada(r, sujeto)
    },

    async upsertarDeDerivacion(nombre, empresaId, filas, opciones) {
      // El tipo ya lo exige; esto cubre un cast. Sin la llave compuesta (padre, empresa_id) el DO UPDATE
      // podría reescribir una fila de otra empresa. Antes de cualquier otra comprobación y de escribir.
      if (!(TABLAS_CON_PADRE_COMPUESTO as readonly string[]).includes(nombre)) {
        throw new Error(
          `upsertarDeDerivacion('${nombre}') exige una tabla con llave foránea compuesta (padre, empresa_id): solo ${TABLAS_CON_PADRE_COMPUESTO.join(', ')}`,
        )
      }
      // Como `insertar` y `borrarDonde`: en consolidado no hay empresa donde escribir.
      empresaParaEscribir(ambito)
      const claves = String(opciones?.onConflict ?? '').split(',').map(c => c.trim())
      const padre = claves[0] ?? ''
      if (!(COLUMNAS_DE_DERIVACION as readonly string[]).includes(padre)) {
        throw new Error(
          `upsertarDeDerivacion('${nombre}') exige que onConflict empiece por una columna de derivación (${COLUMNAS_DE_DERIVACION.join(', ')})`,
        )
      }
      const empresa = (empresaId ?? '').trim()
      if (!empresa) return `Falta la empresa de la fila para escribir en '${nombre}'`
      if (!alcanzaAEmpresa(ambito, empresa)) return `La empresa ${empresa} está fuera de tu ámbito`
      if (filas.length === 0) return null
      if (filas.some(f => typeof f[padre] !== 'string' || (f[padre] as string).trim() === '')) {
        throw new Error(`upsertarDeDerivacion('${nombre}'): toda fila debe traer '${padre}'`)
      }
      const r = (await sb.from(nombre).upsert(
        filas.map(f => ({ ...f, empresa_id: empresa })),
        { onConflict: opciones.onConflict },
      )) as unknown as { error: { message: string } | null }
      return r.error?.message ?? null
    },

    async borrarDonde(nombre, condiciones, excepto) {
      // Un borrado en bloque no puede apoyarse en que el llamador se acuerde de rechazar el
      // consolidado: lanza como `insertar`.
      empresaParaEscribir(ambito)
      const columnas = Object.keys(condiciones)
      if (columnas.length === 0) {
        throw new Error(`borrarDonde('${nombre}') sin condiciones borraría todo el ámbito`)
      }
      // El tipo ya lo impide; esto cubre un cast o un objeto armado dinámicamente.
      const ajena = columnas.find(c => !(COLUMNAS_DE_DERIVACION as readonly string[]).includes(c))
      if (ajena) {
        throw new Error(
          `borrarDonde('${nombre}') solo acota por una columna de derivación (${COLUMNAS_DE_DERIVACION.join(', ')}), no por '${ajena}'`,
        )
      }
      const conservar = excepto && excepto.valores.length > 0 ? excepto : null
      if (conservar) {
        if (!(COLUMNAS_DE_EXCEPCION as readonly string[]).includes(conservar.columna)) {
          throw new Error(`borrarDonde('${nombre}') solo excluye por ${COLUMNAS_DE_EXCEPCION.join(', ')}, no por '${conservar.columna}'`)
        }
        // Los valores van dentro de un filtro `in.(...)`: solo uuid, nada que cierre el paréntesis.
        if (conservar.valores.some(v => typeof v !== 'string' || !UUID_EXCEPCION.test(v))) {
          throw new Error(`borrarDonde('${nombre}'): los valores a conservar deben ser uuid`)
        }
      }
      let consulta = conCondiciones(sb.from(nombre).delete(), condiciones as Condiciones)
      if (conservar) consulta = consulta.not(conservar.columna, 'in', `(${conservar.valores.join(',')})`)
      const r = (await aplicarAmbito(consulta, ambito)) as unknown as { error: { message: string } | null }
      return r.error?.message ?? null
    },

    async borrar(nombre, id, sujeto, condiciones) {
      return (await borrarEn(nombre, id, sujeto, condiciones)).error
    },

    async borrarConCodigo(nombre, id, sujeto, condiciones) {
      return borrarEn(nombre, id, sujeto, condiciones)
    },
  }
}
