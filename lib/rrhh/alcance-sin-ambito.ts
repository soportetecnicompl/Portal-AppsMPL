/**
 * El censo de las lecturas comprobadas SOLO por alcance.
 *
 * ── Qué cuenta, y por qué importa contarlo ──
 *
 * `alcanzaA(alcance, employeeId)` con alcance `'todos'` —el de `admin_rrhh`, `analista_rrhh` y
 * `auditor`— devuelve TRUE PARA CUALQUIER ID del grupo. Es correcto: el alcance recorta de qué
 * PERSONAS son las filas, no de qué EMPRESAS. De las empresas se encarga el ÁMBITO, que es otro
 * filtro y vive en `lib/empresas/ambito.ts`.
 *
 * El problema aparece cuando una lectura POR UN ID QUE VIENE DE LA PETICIÓN se comprueba solo con
 * `alcanzaA` sobre una tabla que todavía no tiene `empresa_id`. Ahí, quien conozca el UUID ve la
 * fila de alguien de otra empresa del grupo. Eso fue H2 en
 * `/portales/rrhh/contratos/<uuid>/imprimir`, el único sitio de esta clase alcanzable navegando.
 *
 * H2 se cerró. Lo que este archivo cierra es lo otro: que nadie contaba los demás. Una aparición
 * nueva se agregaba sin que nada se enterara — que es exactamente lo que le pasó a
 * `padron-actions.ts`, que declaraba dos apariciones y tenía tres, hasta que `ARCHIVOS_EXENTOS`
 * empezó a contar.
 *
 * ── Las tres categorías, y por qué solo una es deuda ──
 *
 *   (a) el `employeeId` viene de una fila YA LEÍDA CON ÁMBITO. El alcance es el segundo filtro, no
 *       el único. No es deuda.
 *   (b) el `employeeId` viene de la PROPIA SESIÓN (`miColaboradorId()`, `ctx.miEmployeeId`, el
 *       `employeeId` que devuelve el guard). Nadie puede pedir el de otro. No es deuda.
 *   (c) el `employeeId` viene de la PETICIÓN y la tabla que se lee NO tiene `empresa_id` todavía.
 *       ES DEUDA: la cierra el PR 2, y `DEUDA_DEL_PR_2` es ese número.
 *
 * La regla para escribir un motivo es la que impide que esta lista se llene de «legítimo»: si no
 * se puede explicar en DOS LÍNEAS por qué el id no puede venir de la petición sin ámbito, la
 * categoría es (c). Sobreestimar la deuda solo hace que el PR 2 parezca más grande; subestimarla
 * deja una fuga sin contar.
 *
 * ── El límite del instrumento, dicho en voz alta ──
 *
 * Cuenta llamadas DIRECTAS a `alcanzaA(`, con los comentarios quitados. Un chequeo envuelto en un
 * helper NO aparece: `completarTarea` y `desmarcarTarea` (`procesos-actions.ts`) pasan por
 * `tareaDelAlcance`, que resuelve el proceso con `getProceso(alcance, ámbito, …)` y nunca escribe
 * `alcanzaA(`. No están acá, y está bien que no estén —sí llevan ámbito—, pero la moraleja vale
 * para los que sí serían deuda: **`DEUDA_DEL_PR_2` es un PISO, no el total del PR 2.** Dice cuánto
 * falta de ESTA clase de lectura, escrita de ESTA forma.
 *
 * ── Por qué una lista con número y no un grep ──
 *
 * Es la misma disciplina que `ARCHIVOS_EXENTOS` en `lib/empresas/tablas.ts`: cada entrada declara
 * CUÁNTAS tapa, con el motivo al lado, y el test compara con `toBe` y no con `toBeGreaterThan`.
 * Una de menos también falla. Un umbral mudo deja agregar apariciones sin que nadie se entere.
 */

export type CategoriaDeAlcance =
  /** El employeeId viene de una fila ya leída con ámbito. */
  | 'a'
  /** El employeeId viene de la propia sesión. */
  | 'b'
  /** El employeeId viene de la petición y la tabla no tiene `empresa_id` todavía. Deuda del PR 2. */
  | 'c'

export interface LecturaSoloPorAlcance {
  /** Ruta relativa al repositorio, con barras normales. */
  readonly ruta: string
  /** Cuántas llamadas directas a `alcanzaA(` tiene el archivo, sin contar comentarios. */
  readonly apariciones: number
  readonly categoria: CategoriaDeAlcance
  /** Por qué cae en esa categoría. Dos líneas. Si no alcanzan, la categoría es (c). */
  readonly porQue: string
}

/**
 * Lo que se mide hoy en `lib/rrhh`, `app/portales/rrhh` y `components/rrhh`.
 *
 * El plan decía 45. Son 44: el grep del plan contaba también la mención en prosa de
 * `expediente.ts:28` («Cada función comprueba `alcanzaA()` antes de consultar»), que está dentro de
 * un comentario y no ejecuta nada. Es justamente por lo que este censo quita los comentarios antes
 * de contar.
 */
export const LINEA_BASE = 44

export const LECTURAS_SOLO_POR_ALCANCE: readonly LecturaSoloPorAlcance[] = []

/** La suma de las apariciones de categoría (c): lo que el PR 2 tiene que llevar a cero. */
export const DEUDA_DEL_PR_2 = 0
