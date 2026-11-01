/**
 * Distinguir "esta persona no tiene permisos" de "no se pudo preguntar".
 *
 * ── El caso real que lo motivó ──
 * El 2026-09-17 el proyecto de Supabase estaba en pausa. Quien entra desde un dominio propio no
 * toca la base para iniciar sesión (ver el camino rápido de `auth.ts`), así que la sesión se abrió
 * normal; pero `getPortalUserByEmail` devolvía `null` —porque descartaba el `error` y se quedaba
 * con el `data` vacío— y el portal lo tradujo a "Sin acceso a portales". Un super administrador
 * estuvo un rato creyendo que le habían quitado los permisos.
 *
 * Los dos casos piden acciones opuestas: uno se arregla pidiéndole acceso a un administrador, el
 * otro despertando el proyecto. Confundirlos manda a la persona al lugar equivocado.
 *
 * Módulo PURO a propósito, mismo molde que `super-admin.ts`: `queries.ts` hace el IO y no se puede
 * testear en este repo; la decisión vive acá y por eso sí tiene tests.
 */

/**
 * El código de PostgREST para "la consulta no devolvió ninguna fila".
 *
 * `.single()` lo devuelve como error cuando no hay fila, que para nosotros es un resultado
 * legítimo: el usuario no está en `portal_users`. Cualquier OTRO código es un fallo de verdad.
 */
export const SIN_FILAS = 'PGRST116'

/**
 * La base no se pudo consultar. No dice nada sobre los permisos de nadie.
 *
 * Los consumidores la distinguen con `instanceof` para mostrar "no se pudo consultar" en vez de
 * "no tenés acceso".
 */
export class ErrorBaseInaccesible extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorBaseInaccesible'
  }
}

/** Lo que devuelve una consulta de Supabase: o el dato, o el error, o ninguno de los dos. */
export interface LecturaSupabase<T> {
  data: T | null
  error: { code?: string; message: string } | null
}

/**
 * La fila leída, `null` si no existe, y LANZA si no se pudo preguntar.
 *
 * Lanzar y no devolver `null` es la decisión del módulo: `null` ya significa "no está", y los
 * guards del portal lo traducen todos a "sin permiso". Mientras el fallo sea un valor de retorno,
 * cada consumidor nuevo vuelve a tener que acordarse de distinguirlo; siendo una excepción, el que
 * no haga nada falla ruidosamente en vez de mentir.
 */
export function interpretarFila<T>({ data, error }: LecturaSupabase<T>): T | null {
  exigirQueSePudoConsultar(error)
  return data ?? null
}

/**
 * Las filas leídas, y LANZA si no se pudo preguntar.
 *
 * La misma trampa que `interpretarFila`, un escalón más abajo: un `?? []` sobre una consulta que
 * falló da una lista vacía, y una lista vacía de `user_portal_access` se lee en pantalla como un
 * usuario sin ningún módulo asignado. Acá no hace falta el caso `SIN_FILAS`: una consulta de
 * varias filas que no encuentra nada devuelve `[]` sin error.
 */
export function interpretarLista<T>({ data, error }: LecturaSupabase<T[]>): T[] {
  exigirQueSePudoConsultar(error)
  return data ?? []
}

function exigirQueSePudoConsultar(error: LecturaSupabase<unknown>['error']): void {
  if (error && error.code !== SIN_FILAS) {
    throw new ErrorBaseInaccesible(`No se pudo consultar el portal: ${error.message}`)
  }
}
