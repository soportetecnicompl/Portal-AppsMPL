// Qué tablas son de una empresa, y quién puede saltarse el filtro.
//
// Esta lista es el contrato que verifica lib/empresas/tablas.test.ts. CRECE UN INCREMENTO A LA
// VEZ, y eso es deliberado: si arrancara con las 20 tablas del grupo 1 del diseño, el test
// fallaría desde el primer commit y habría que desactivarlo — y un test desactivado no protege
// nada. Cada incremento migra unas tablas y las agrega acá en el mismo commit.
//
// Taxonomía completa (los cinco grupos) en §4 del diseño:
// docs/superpowers/specs/2026-09-10-multiempresa-design.md

/**
 * Tablas del grupo 1 YA MIGRADAS: llevan `empresa_id` y solo se consultan con ámbito.
 *
 * Incremento 1: employees.
 * Incremento 2, Task 3: assets, licenses, tickets, activity_log, license_assignments,
 * ticket_comments, y la vista license_assignment_counts.
 * Incremento 3 agregará: las 15 de RRHH.
 *
 * `license_assignments` y `ticket_comments` entran acá, no en un grupo de "derivadas" (ver el
 * comentario de más abajo sobre por qué ese grupo se disolvió): tienen su propia columna
 * `empresa_id`, backfilleada y en NOT NULL por 20260911000000_multiempresa_it_manager.sql, así
 * que se filtran exactamente igual que cualquier otra tabla de esta lista.
 *
 * `license_assignment_counts` es una VISTA, no una tabla, pero el tipo de abajo no distingue: una
 * vista con `empresa_id` se filtra igual que una tabla, y dejarla afuera de esta lista hasta el
 * Incremento 6 —como decía el plan original— habría dejado tres tareas enteras sin guardián sobre
 * ella, justo la ventana en la que las Tasks 4 y 5 tocan las licencias (§4, grupo 6 del diseño).
 */
export const TABLAS_CON_EMPRESA = [
  'employees',
  'assets',
  'licenses',
  'tickets',
  'activity_log',
  'license_assignments',
  'ticket_comments',
  'license_assignment_counts',
] as const

/**
 * El nombre de una tabla que lleva `empresa_id`, como TIPO.
 *
 * Es lo que hace que `db.tabla('assets')` compile y `db.tabla('rrhh_feriados')` no: el cliente con
 * ámbito solo acepta tablas de tenant, y para todo lo demás se sigue usando `getSupabase()`
 * directo. Sin este tipo, el envoltorio sería una convención; con él, es el compilador.
 */
export type TablaConEmpresa = (typeof TABLAS_CON_EMPRESA)[number]

/**
 * El grupo "derivadas" (hija sin `empresa_id` propia, filtrada por el `id` ya filtrado del padre)
 * SE DISOLVIÓ en el Incremento 2, Task 3, y no vuelve a existir en este archivo.
 *
 * El diseño (§4) proponía ese grupo para `license_assignments` y `ticket_comments`, pero no
 * sobrevivió al Incremento 1: cada camino especial que un grupo así habilita es un lugar más por
 * donde un dato se puede escapar sin que el guardián lo note, y la única fuga que llegó a `main`
 * en este proyecto salió de una tabla sin `empresa_id` propia. La Task 3 les dio columna propia a
 * las dos derivadas de IT Manager en vez de mantener el grupo — una sola regla para las seis
 * tablas nuevas, y un dato que no puede desincronizarse de un JOIN que alguien se olvide de hacer.
 */

/**
 * Los archivos que pueden usar `.from()` directo sobre una tabla de tenant, y por qué.
 *
 * Cada entrada es una excepción consciente. Si esta lista crece sin un motivo escrito al lado, el
 * aislamiento se está deshaciendo de a poco.
 */
export const ARCHIVOS_EXENTOS: readonly string[] = [
  // Resuelve el vínculo correo→employee_id y la cadena de mando ANTES de que exista un ámbito:
  // es lo que lo produce. Filtrar acá sería circular. Lee dos columnas (id, jefe_id) y un id por
  // correo — no devuelve datos de nadie.
  'lib/rrhh/guard.ts',
  //
  // `lib/rrhh/avisos-server.ts` ESTUVO acá y se fue: la exención afirmaba algo falso.
  //
  // Decía "no hay fuga porque no hay pantalla", y eso solo era cierto del cron. La misma
  // `correrAvisosDeVencimiento` la dispara un BOTÓN de RRHH (`enviarAvisosDeVencimiento`), cuyo
  // resultado vuelve al navegador con los nombres de los fallidos y los omitidos del grupo
  // entero, y con contadores que dicen cuánta gente tiene. Ahora los dos procesos reciben
  // `Ambito | null` y el botón pasa el suyo; el `null` del cron es el único camino sin filtro y
  // está escrito en el llamador (`app/api/rrhh/avisos-diarios/route.ts`), que es donde se ve.
  // Como el archivo ya referencia `aplicarAmbito`, tampoco necesita exención para el guardián.
  //
  // El chequeo de correo duplicado del alta NO se filtra por ámbito, y es a propósito:
  // `employees.email` es único sobre TODO el grupo —una persona es una sola fila aunque cambie de
  // empresa (ver §8 del diseño)— así que filtrar esa búsqueda dejaría pasar un alta duplicada de
  // alguien que ya está en OTRA empresa, y el `insert` fallaría igual pero con un 23505 de
  // PostgREST en vez del mensaje amigable que este chequeo existe para dar. La fuga que sí importa
  // —mostrar el NOMBRE de esa persona a quien no debería verlo— se cierra con `alcanzaAEmpresa`
  // sobre la fila encontrada, no con un filtro en la consulta. Y la empresa del alta la decide
  // `empresaParaEscribir(ambito)`, no el formulario. Ver los comentarios en `crearColaborador`.
  'lib/rrhh/padron-actions.ts',
  //
  // `lib/rrhh/expediente-actions.ts` migró TODAS sus consultas de `employees` a `clienteConAmbito`
  // en el Incremento 2 (Task 2), salvo una: dentro de `asignarJefe`, la detección de ciclos del
  // organigrama lee `employees` COMPLETO, sin ámbito y sin alcance, a propósito (ver el docstring
  // de la función). Un ciclo puede pasar por una arista vieja que cruza de empresa —nada lo
  // impedía antes de esa misma validación—, así que acotar esa lectura dejaría pasar justo el
  // ciclo que existe para detectar. Es dos columnas de ids de ~60 filas, no datos de nadie —mismo
  // argumento que exime a `lib/rrhh/guard.ts`—. Con esa única lectura sin `aplicarAmbito` en todo
  // el archivo (el resto pasa por el cliente), el guardián de co-ocurrencia ya no encuentra la
  // referencia y necesita la exención.
  'lib/rrhh/expediente-actions.ts',
]
