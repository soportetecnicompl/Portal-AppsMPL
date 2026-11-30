import 'server-only'

/**
 * Leer una tabla ENTERA, por páginas, con un orden estable.
 *
 * ── Por qué hace falta un helper y no cuatro bucles ──
 *
 * PostgREST tiene un `max_rows` de 1000 y lo aplica EN SILENCIO: una lectura de 1500 filas
 * devuelve 1000, `error: null`, y una lista corta se ve exactamente igual que una lista completa.
 * No hay forma de notarlo desde el código que la consume. Por eso el modo de falla de este tope no
 * es «se cayó», es «el número salió mal»: un saldo de vacaciones al que le faltan ausencias que
 * descontar sale INFLADO, y la persona pide días que no tiene.
 *
 * El patrón ya existía copiado en tres lugares (`padron-visible-server.ts`,
 * `casos/receptores-server.ts`, `pulse/mezcla-server.ts`) y faltaba en otros cuatro. Copiado, la
 * próxima lectura nueva vuelve a nacer sin paginar, porque no hay nada que recordárselo. Acá está
 * una vez.
 *
 * ── Por qué recibe una FUNCIÓN y no un builder ──
 *
 * Dos razones, y las dos importan:
 *
 *  1. Un builder de PostgREST se consume al esperarlo: no se puede pedir la página 2 con el mismo
 *     objeto. Cada vuelta necesita uno nuevo.
 *  2. Así la llamada `db.tabla('employees', …)` se queda ESCRITA en el cuerpo de quien lee. El
 *     repositorio tiene guardianes estructurales (`lib/rrhh/ambito-escrituras.test.ts`) que leen
 *     el cuerpo de `getSaldosDelPadron` y de `correrAvisosDeVencimiento` y exigen ver ahí
 *     `db.tabla('employees'`. Si el helper se llevara la construcción de la consulta, esos
 *     guardianes se quedarían mirando un cuerpo vacío — y dejarían de proteger el ámbito sin que
 *     nadie se entere. El filtro de empresa se sigue viendo en el lugar donde se lee.
 *
 * ── El orden no es decoración ──
 *
 * Sin `order` por una columna ÚNICA, dos páginas consecutivas pueden solaparse o saltarse filas:
 * Postgres no promete un orden estable entre consultas. Eso convierte el bug de hoy (contar de
 * menos) en el contrario (contar de más), que tampoco avisa. Por eso el orden es un parámetro
 * obligatorio y no un opcional con default: quien llama tiene que elegir la columna única de SU
 * tabla, que no siempre es `id` (`rrhh_avisos_enviados` se identifica por `clave`).
 */

/** El tope de PostgREST. Una página pide exactamente esto, así que `< PAGINA` significa «última». */
export const PAGINA = 1000

/**
 * Lo mínimo que el helper necesita de un builder. Estructural y no importado de supabase-js, por
 * la misma razón que `FiltrablePorEmpresa` en `lib/empresas/ambito.ts`: así el módulo es puro y se
 * prueba con un doble.
 */
export interface Paginable extends PromiseLike<{
  data: unknown[] | null
  error: { message: string } | null
}> {
  order(columna: string, opciones?: { ascending?: boolean }): Paginable
  range(desde: number, hasta: number): Paginable
}

/**
 * Todas las filas de la consulta que `construir` arma, en páginas de 1000.
 *
 * `alFallar` es el mensaje COMPLETO que precede al del error (p. ej. `'No se pudieron leer las
 * ausencias'`), no un sustantivo: el castellano no deja componerlo bien desde afuera («No se pudo
 * leer las ausencias»), y estos mensajes aparecen en pantallas y en tests.
 *
 * Lanza y no degrada a lista vacía: una lectura a medias de la que depende un cálculo es peor que
 * una que falla, porque la que falla se ve.
 */
export async function leerPaginado<T>(
  construir: () => Paginable,
  orden: string,
  alFallar: string,
): Promise<T[]> {
  const todas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await construir().order(orden).range(desde, desde + PAGINA - 1)
    if (error) throw new Error(`${alFallar}: ${error.message}`)
    const filas = (data ?? []) as T[]
    for (const f of filas) todas.push(f)
    // Una página corta es la última. Con una página EXACTA de 1000 se pide una más, que vuelve
    // vacía: una consulta de sobra cada mil filas, a cambio de no inventar un «ya está».
    if (filas.length < PAGINA) return todas
  }
}
