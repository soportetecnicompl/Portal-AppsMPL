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
 * Incremento 3, PR 1: las seis del dominio de ausencias (ver su bloque más abajo). Las otras
 * nueve de RRHH entran en los PR siguientes.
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
  // Pulse (B2). Entran el mismo día en que se crean —antes que las 15 de RRHH del Incremento 3—
  // porque el spec exige que toda lectura del Pulse lleve el ámbito desde el primer día. Las otras
  // cuatro tablas del Pulse no tienen `empresa_id`: se filtran por los ids de rondas ya leídas con
  // ámbito. Las respuestas solo las escribe la función SQL `rrhh_pulse_responder`.
  'rrhh_pulse_rondas',
  'rrhh_pulse_respuestas',
  // Trámites (C2). Entra el mismo día en que se crea: toda lectura lleva el ámbito desde el primero.
  // Los documentos de un trámite (`rrhh_documentos`) todavía no tienen `empresa_id` —entran con el PR 2
  // del Incremento 3—: se piden por ids de trámites ya leídos con ámbito. Sus comentarios y sus
  // ausencias (`rrhh_comentarios`, `rrhh_ausencias`) YA la tienen y van por el ámbito como cualquier otra.
  'rrhh_tramites',
  'rrhh_tramite_numeracion',
  // Notificaciones (C1). Entra el día en que se crea, como Pulse y Trámites.
  'rrhh_notificaciones',
  // Casos (C3): entran el día en que se crean; las hijas se piden por ids de casos ya leídos con ámbito.
  'rrhh_casos',
  'rrhh_caso_receptores',
  'rrhh_caso_receptores_cambios',
  // Permisos guiados. Entran el día en que se crean: la cola de eventos de Google Calendar y el
  // calendario compartido de cada empresa.
  'rrhh_eventos_calendario',
  'google_calendarios',
  // Nómina (Plan 1). El catálogo de conceptos y sus tres tablas de parámetros entran el día en
  // que se crean: un concepto de planilla es de UNA empresa y su fórmula no cruza.
  'rrhh_concepto_bases',
  'rrhh_concepto_escalas',
  'rrhh_concepto_tramos',
  'rrhh_conceptos',
  // Ausencias (Incremento 3, PR 1). Las seis tablas del dominio de ausencias: lo que una persona
  // pidió (solicitudes), lo que se le descontó o concedió (ausencias y períodos de vacaciones), sus
  // incapacidades, los comentarios de cada solicitud y los avisos de vencimiento ya enviados. Entran
  // con su `empresa_id` backfilleado y en NOT NULL por la migración de este incremento. A diferencia
  // de Pulse o Trámites, ya tenían consultas, y todas se migraron a `clienteConAmbito`: ninguna
  // de las seis tiene una exención en ARCHIVOS_EXENTOS.
  'rrhh_ausencias',
  'rrhh_solicitudes',
  'rrhh_incapacidades',
  'rrhh_periodos_vacaciones',
  'rrhh_comentarios',
  'rrhh_avisos_enviados',
  // Días de vacaciones por compensación: entra el día en que se crea, como las otras de ausencias.
  'rrhh_creditos_vacaciones',
  // Los tres catálogos de RRHH (departamentos, puestos y centros de costo). Son los más viejos de
  // esta lista y entran los últimos, que es justamente el problema que cierran: tienen `empresa_id`
  // NOT NULL desde el Incremento 1 (20260910000000_multiempresa_cimientos.sql:201-203) y aun así
  // el guardián no los miraba, porque el guardián solo mira lo que está acá. En ese hueco ya había
  // entrado una consulta sin filtro —`directorio-server.ts` leía los dos catálogos ENTEROS, de
  // todas las empresas—, y nadie se enteró.
  //
  // Lo que se ve hoy no es fuga de datos personales (id y nombre de un puesto), pero sí es un
  // desplegable donde se podía elegir el departamento de otra empresa. Lo que importa más es lo
  // otro: era la puerta por la que iba a entrar la próxima consulta sin filtro, en silencio.
  'rrhh_departamentos',
  'rrhh_puestos',
  'rrhh_centros_costo',
  // El expediente (Incremento 3, PR 2A). Cinco de las catorce tablas que le faltaban al módulo:
  // el contrato y su documento —que es donde vivía la fuga de compensación H2—, los documentos del
  // expediente, la bitácora de movimientos y el catálogo de plantillas de contrato. Entran con su
  // `empresa_id` backfilleado y en NOT NULL por 20261121000001_rrhh_expediente_empresa.sql.
  //
  // `rrhh_historial_laboral` NO entra, y no es un olvido: es el empleo que la persona tuvo ANTES de
  // entrar al grupo, no una relación con ninguna empresa de él. Sus tres hermanas de expediente
  // —`rrhh_expediente`, `rrhh_dependientes` y `rrhh_educacion`— tampoco son de empresa. El
  // razonamiento completo está en la cabecera de esa migración.
  //
  // Las 43 consultas de estas cinco las migraron las tareas C-A3, C-A4 y C-A5, cada una con su
  // exención TEMPORAL acá abajo mientras duró. Ya no queda ninguna: el campo `hasta` desapareció
  // de las tres entradas que lo llevaban.
  'rrhh_contratos',
  'rrhh_contratos_documento',
  'rrhh_documentos',
  'rrhh_movimientos',
  'rrhh_plantillas_contrato',
  // Desempeño y procesos (Incremento 3, PR 2B). Las cinco tablas detrás de las DOS pantallas que
  // H1 dice que se ven navegando: /portales/rrhh/desempeno y /portales/rrhh/procesos. Con alcance
  // `todos` en una sola empresa muestran hoy al grupo entero —la calificación y el plan de acción
  // de gente de otra empresa, y el motivo de sus amonestaciones—. Entran con su `empresa_id`
  // backfilleado y en NOT NULL por 20261130000000_rrhh_desempeno_procesos_empresa.sql.
  //
  // Las dos derivadas (`rrhh_evaluacion_respuestas` por su evaluación, `rrhh_proceso_tareas` por su
  // proceso) reciben columna PROPIA, no un filtro por el id ya filtrado del padre: es la misma
  // decisión del Incremento 2 con `license_assignments` y `ticket_comments`, y está explicada más
  // abajo en «El grupo "derivadas" SE DISOLVIÓ».
  //
  // `rrhh_competencias` y `rrhh_plantilla_tareas` NO entran: son catálogos globales, y la decisión
  // queda anotada con su consecuencia en la cabecera de esa migración y en PENDIENTES.md. No es un
  // caso cerrado —`rrhh_plantillas_contrato` también era un catálogo global y el PR 2A le dio
  // columna— pero lo que se ve de las dos son nombres de catálogo, no datos de una persona.
  //
  // Las 33 consultas de estas cinco las migran C-B2 (20) y C-B3 (13). Hasta entonces, los siete
  // archivos que las tienen llevan una exención TEMPORAL acá abajo, con el campo `hasta`.
  'rrhh_evaluaciones',
  'rrhh_evaluacion_respuestas',
  'rrhh_amonestaciones',
  'rrhh_procesos',
  'rrhh_proceso_tareas',
  // Evaluaciones 360 (parte 1: banco de preguntas y ciclos). Las seis nacen con `empresa_id` NOT NULL
  // por 20261211000000_evaluaciones360_banco_ciclos.sql, así que entran el día en que se crean: toda
  // lectura y escritura lleva el ámbito desde el primero. Las versiones, las preguntas del ciclo y las
  // asignaciones tienen columna PROPIA, no un filtro por el id del padre (misma decisión que
  // `license_assignments`: ver «El grupo "derivadas" SE DISOLVIÓ» más abajo).
  'rrhh_eval_secciones',
  'rrhh_eval_preguntas',
  'rrhh_eval_pregunta_versiones',
  'rrhh_eval_ciclos',
  'rrhh_eval_ciclo_preguntas',
  'rrhh_eval_asignaciones',
  'rrhh_eval_respuestas',
  // Firma electrónica de documentos (PR 3). Las tres entran el día en que se crean, con su
  // `empresa_id` NOT NULL por 20261204000001_rrhh_firma.sql: plantillas (lo que RRHH sube),
  // solicitudes (a quién se le pidió firmar) y firmas (la evidencia, que es de solo inserción).
  // `rrhh_firma_intentos` NO entra: se indexa por IP y no tiene empresa (ver la migración).
  'rrhh_plantillas_firma',
  'rrhh_solicitudes_firma',
  'rrhh_firmas',
  // Hoja de responsabilidad de equipos: qué equipos cubre cada solicitud de firma. Entra con su
  // `empresa_id` NOT NULL por 20261205000000_hoja_equipos.sql.
  'rrhh_solicitud_equipos',
  // Módulo de plantillas. `rrhh_plantillas_documento` era un catálogo global de texto (una plantilla para
  // todas las empresas); 20261209000000_plantillas_modulo.sql le dio `empresa_id` NOT NULL y copió cada
  // versión a cada empresa, así que desde entonces se consulta con ámbito. `rrhh_plantillas_gestores`
  // (quién puede editar los textos de una empresa) nace con su `empresa_id` NOT NULL.
  'rrhh_plantillas_documento',
  'rrhh_plantillas_gestores',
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
 * Cómo se identifica UNA fila de cada tabla, para los verbos que escriben «la fila tal» (`insertar`,
 * `insertarEnEmpresa`, `escribir`, `borrar` de `lib/empresas/cliente.ts`).
 *
 * Es un `Record<TablaConEmpresa, …>`, así que NO admite claves de menos: agregar una tabla a
 * `TABLAS_CON_EMPRESA` sin decir acá cómo se identifica no compila. Quien la agregue se entera al
 * escribirla, no cuando una escritura falle en producción.
 *
 *  - `'id'`: lo normal.
 *  - `'clave'` (`rrhh_avisos_enviados`): su llave primaria es `clave` (la arma `clave()` de
 *    `lib/rrhh/avisos.ts`, y de ella depende que dos corridas no manden el mismo aviso). Sin esto el
 *    envoltorio pedía `.select('id')` a una tabla que no la tiene y PostgREST respondía con error: la
 *    reserva del aviso fallaba siempre y el cron lo habría leído como «ya avisado».
 *  - un texto (tres tablas): no tienen una columna que sirva. `columnaDeIdentidad` LANZA con ese texto en
 *    vez de devolver `'id'` por defecto, que sería prometer algo falso (PostgREST rechazaría la
 *    consulta). Hoy ningún llamador las escribe con estos verbos; quien lo necesite tiene que resolver
 *    antes cómo identificar la fila. `tabla()` (las lecturas) no pasa por acá y las sigue leyendo.
 */
type Identidad = { readonly columna: string } | { readonly sinColumna: string }
const ID: Identidad = { columna: 'id' }

const IDENTIDAD_DE_LA_TABLA: Record<TablaConEmpresa, Identidad> = {
  employees: ID,
  assets: ID,
  licenses: ID,
  tickets: ID,
  activity_log: ID,
  license_assignments: ID,
  ticket_comments: ID,
  license_assignment_counts: {
    sinColumna:
      'es una VISTA (`license_id`, `empresa_id`, `assigned_count`), no una tabla: solo se lee con `tabla()`, ' +
      'no se inserta, ni se actualiza, ni se borra',
  },
  rrhh_pulse_rondas: ID,
  rrhh_pulse_respuestas: ID,
  rrhh_tramites: ID,
  rrhh_tramite_numeracion: {
    sinColumna:
      'no tiene columna `id`: su llave primaria es compuesta (`empresa_id`, `anio`), un contador por empresa y ' +
      'año que mueve una función SQL. Para usar estos verbos hay que decidir antes cómo identificar la fila',
  },
  rrhh_notificaciones: ID,
  rrhh_casos: ID,
  rrhh_caso_receptores: ID,
  rrhh_caso_receptores_cambios: ID,
  rrhh_eventos_calendario: ID,
  google_calendarios: {
    sinColumna:
      'no tiene columna `id`: su llave primaria es `empresa_id` (una fila por empresa), y estos verbos acotan ' +
      'por identidad Y por empresa. Se escribe con el upsert de `calendario-config-server.ts`; para usar estos ' +
      'verbos hay que decidir antes cómo identificar la fila',
  },
  rrhh_concepto_bases: ID,
  rrhh_concepto_escalas: ID,
  rrhh_concepto_tramos: ID,
  rrhh_conceptos: ID,
  rrhh_ausencias: ID,
  rrhh_solicitudes: ID,
  rrhh_incapacidades: ID,
  rrhh_periodos_vacaciones: ID,
  rrhh_creditos_vacaciones: ID,
  rrhh_comentarios: ID,
  rrhh_avisos_enviados: { columna: 'clave' },
  rrhh_departamentos: ID,
  rrhh_puestos: ID,
  rrhh_centros_costo: ID,
  rrhh_contratos: ID,
  rrhh_contratos_documento: ID,
  rrhh_documentos: ID,
  rrhh_movimientos: ID,
  rrhh_plantillas_contrato: ID,
  rrhh_evaluaciones: ID,
  rrhh_evaluacion_respuestas: ID,
  rrhh_amonestaciones: ID,
  rrhh_procesos: ID,
  rrhh_proceso_tareas: ID,
  rrhh_eval_secciones: ID,
  rrhh_eval_preguntas: ID,
  rrhh_eval_pregunta_versiones: ID,
  rrhh_eval_ciclos: ID,
  rrhh_eval_ciclo_preguntas: ID,
  rrhh_eval_asignaciones: ID,
  rrhh_eval_respuestas: ID,
  rrhh_plantillas_firma: ID,
  rrhh_solicitudes_firma: ID,
  rrhh_firmas: ID,
  rrhh_solicitud_equipos: ID,
  rrhh_plantillas_documento: ID,
  rrhh_plantillas_gestores: ID,
}

/** La columna por la que se identifica una fila de la tabla, o LANZA si la tabla no tiene una. */
export function columnaDeIdentidad(nombre: TablaConEmpresa): string {
  const identidad = IDENTIDAD_DE_LA_TABLA[nombre]
  if ('sinColumna' in identidad) {
    throw new Error(`'${nombre}' no se puede escribir por identidad con el cliente con ámbito: ${identidad.sinColumna}`)
  }
  return identidad.columna
}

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

/** Una exención del guardián: qué archivo, y cuántas apariciones tapa. */
export interface ArchivoExento {
  /** Ruta relativa a la raíz del repo, con `/`. */
  readonly ruta: string
  /**
   * Cuántas apariciones de `.from('<tabla de tenant>')` tapa esta entrada, EXACTAMENTE.
   *
   * Es el número que cuenta el guardián, no el que cuenta un humano: son apariciones TEXTUALES,
   * así que una mención en un comentario suma igual (le pasa a `lib/empresas/cliente.ts`, que
   * tapa 1 aparición y 0 consultas reales — ver su entrada). El test compara con `toBe`, no con
   * `toBeGreaterThan`: una consulta de menos también falla, para que una exención que quedó sin
   * uso se note y se borre en vez de seguir cubriendo el archivo para siempre.
   */
  readonly apariciones: number
  /**
   * La tarea que QUITA esta exención, para las TEMPORALES. Ausente en las permanentes.
   *
   * Es un CAMPO y no una nota en el comentario a propósito: una exención que se va a ir tiene que
   * poder distinguirse de una que se queda sin leer prosa. El porqué largo —y qué es lo que de
   * verdad impide que una temporal se quede para siempre— está en el test que lo comprueba,
   * `lib/empresas/tablas.test.ts`, que es donde se puede escribir sin disparar su propia regla.
   */
  readonly hasta?: string
}

/**
 * Los archivos que pueden usar `.from()` directo sobre una tabla de tenant, y por qué.
 *
 * Cada entrada es una excepción consciente. Si esta lista crece sin un motivo escrito al lado, el
 * aislamiento se está deshaciendo de a poco.
 *
 * ── El límite de esta lista, y por qué ahora se verifica en vez de prometerse ──
 * La exención sigue siendo del ARCHIVO entero, no de la consulta: acotarla a la línea exacta
 * exigiría que el guardián supiera parsear el archivo en vez de buscar una cadena, y ESA es la
 * clase de fragilidad que el propio test evita a propósito (ver el comentario de `tablas.test.ts`
 * sobre por qué compara con `includes` y no recorta el fuente).
 *
 * Lo que cambió es la mitigación. Antes decía «cada entrada dice EXACTAMENTE qué consulta cubre,
 * así que una consulta nueva sin mención acá la atrapa una revisión de código». **Esa promesa ya
 * falló una vez en esta misma rama**: la entrada de `padron-actions.ts` decía "dos consultas" y
 * había tres; lo atrapó un revisor, no el test. Así que ahora cada entrada además DECLARA CUÁNTAS
 * tapa y el guardián CUENTA (`lib/empresas/tablas.test.ts`). Una consulta nueva en un archivo
 * exento ya no pasa invisible: rompe el test, y quien la agregue tiene que subir el número a mano
 * y explicar por qué esa también es legítima.
 *
 * Los números de abajo se midieron contra el fuente, no se estimaron.
 */
export const ARCHIVOS_EXENTOS: readonly ArchivoExento[] = [
  // Resuelve el vínculo correo→employee_id y la cadena de mando ANTES de que exista un ámbito:
  // es lo que lo produce. Filtrar acá sería circular. No devuelve datos de nadie. Las tres
  // apariciones son tres consultas:
  //  - `getEmployeeIdPorEmail`: el id de UNA persona por su correo (columna `id`).
  //  - `getEmployeeIdsPorEmails`: el id de VARIAS por sus correos (columnas `id,email`), para saber
  //    si el alcance de OTRAS personas llega al sujeto. Reutiliza un solo constructor de consulta
  //    para el `.in()` y el `.eq()`, así que cuenta una aparición.
  //  - `getAristasMando`: el organigrama (dos columnas, `id` y `jefe_id`).
  { ruta: 'lib/rrhh/guard.ts', apariciones: 3 },
  //
  // Tres consultas SIN ámbito, a propósito:
  //
  // 1. El chequeo de correo duplicado del alta (`crearColaborador`): `employees.email` es único
  //    sobre TODO el grupo —una persona es una sola fila aunque cambie de empresa (ver §8 del
  //    diseño)— así que filtrar esa búsqueda dejaría pasar un alta duplicada de alguien que ya
  //    está en OTRA empresa, y el `insert` fallaría igual pero con un 23505 de PostgREST en vez
  //    del mensaje amigable que este chequeo existe para dar. La fuga que sí importa —mostrar el
  //    NOMBRE de esa persona a quien no debería verlo— se cierra con `alcanzaAEmpresa` sobre la
  //    fila encontrada, no con un filtro en la consulta. Y la empresa del alta la decide
  //    `empresaParaEscribir(ambito)`, no el formulario.
  // 2. El insert en `employees` del alta: `empresa_id` no viene del formulario, sino que se
  //    resuelve con `empresaParaEscribir(ambito)` y se agrega VIA SPREAD antes de validar
  //    (línea 67: `{ ...datos, empresa_id: empresaId }`). Así, la empresa la decide el ámbito
  //    y no el llamador — no hace falta filtro en la consulta.
  // 3. El insert en `activity_log` del mismo alta: es una ESCRITURA con la empresa ya resuelta
  //    (la del alta), no una lectura — no hay fila de otra empresa que devolver.
  { ruta: 'lib/rrhh/padron-actions.ts', apariciones: 3 },
  //
  // `lib/rrhh/expediente-actions.ts` migró TODAS sus consultas de `employees` a `clienteConAmbito`
  // en el Incremento 2 (Task 2), salvo una: dentro de `asignarJefe`, la detección de ciclos del
  // organigrama lee `employees` COMPLETO, sin ámbito y sin alcance, a propósito (ver el docstring
  // de la función). Un ciclo puede pasar por una arista vieja que cruza de empresa —nada lo
  // impedía antes de esa misma validación—, así que acotar esa lectura dejaría pasar justo el
  // ciclo que existe para detectar. Es dos columnas de ids de ~60 filas, no datos de nadie —mismo
  // argumento que exime a `lib/rrhh/guard.ts`.
  // Las tres consultas de `rrhh_movimientos` —la bitácora de `abrirContrato`, la de
  // `registrarMovimiento` y la del cambio de jefatura— YA NO ESTÁN: C-A5 las migró a
  // `insertarEnEmpresa`, con la empresa de la PERSONA y no la del ámbito. Eran siete con las
  // cuatro de `rrhh_contratos` y su documento, que migró C-A3. Queda la permanente de arriba.
  { ruta: 'lib/rrhh/expediente-actions.ts', apariciones: 1 },
  //
  // `actualizarDepartamento` y `fusionarDepartamentos`: dos UPDATE masivos de `employees` filtrados
  // por `departamento_id` (una FK), no por `id`. `db.escribir` solo acota por UN id, así que un
  // quinto verbo del cliente para dos llamadas sería sobre-ingeniería (juzgado así en la revisión
  // de la Task 2). `aplicarAmbito` sigue siendo el filtro real sobre las dos — no es una lectura
  // sin filtrar, es una escritura que no pasa por el envoltorio.
  //
  // `eliminarPuesto`: cuenta `employees` con ese `puesto_id` SIN ámbito, a propósito. Es la guarda
  // que reemplaza a la llave foránea (`on delete set null`): cualquier persona que apunte al puesto,
  // de la empresa que sea, impide borrarlo. Devuelve un número (`head: true`), no filas.
  // Las dos consultas de `rrhh_movimientos` (la bitácora de `asignarDepartamento` y
  // `asignarPuesto`) YA NO ESTÁN: C-A5 las migró. La empresa del renglón sale de la MISMA lectura
  // acotada que ya traía el valor anterior, así que no costó un viaje de más.
  //
  // Lo que el guardián NO ve en este archivo, dicho en voz alta: `nombresDeCatalogo` lee
  // `rrhh_puestos` y `rrhh_departamentos` con `getSupabase().from(tabla)`, donde `tabla` es una
  // VARIABLE. El conteo de arriba es textual y no la cuenta, así que esta exención no la tapa ni
  // la declara. Sólo rotula un renglón de la bitácora con nombres de filas que el llamador ya
  // pudo escribir, pero sigue siendo un punto ciego: lo que el guardián no ve no deja de existir.
  // Era la misma clase de punto ciego que la lectura de contratos de la analítica; esa la cerró
  // C-A6, y con ella queda ÉSTE como el único sitio donde una tabla de TABLAS_CON_EMPRESA se
  // consulta con el nombre en una variable.
  { ruta: 'lib/rrhh/actions.ts', apariciones: 3 },
  //
  // `lib/rrhh/avisos-server.ts` YA NO ESTÁ ACÁ: el cron arma su ámbito con las empresas activas y el
  // padrón y `rrhh_avisos_enviados` van por `clienteConAmbito`. Lo verifica el guardián como cualquier otro.
  //
  // `lib/rrhh/saldo-server.ts` YA NO ESTÁ ACÁ: `getSaldosDelPadron` recibe un `Ambito` obligatorio (el
  // del botón o el del grupo en el cron) y el padrón, los períodos y las ausencias van por `clienteConAmbito`.
  //
  // `mezclarRondasVencidas` (Pulse): el tercer paso del cron de avisos diarios. Lista las rondas
  // terminadas y sin mezclar de TODAS las empresas para llamar a `rrhh_pulse_mezclar`; no hay
  // sesión ni ámbito que resolver. Una sola consulta, y solo trae ids y fechas de rondas.
  { ruta: 'lib/rrhh/pulse/mezcla-server.ts', apariciones: 1 },
  //
  // `hayJefeVigente` (permisos guiados): lee `id,email,status` de los JEFES de una persona, sin
  // ámbito, para responder un solo booleano ("¿tiene un jefe vigente?"). Es un hecho de la persona,
  // no de quien pregunta: con el ámbito del actor, un jefe de otra empresa contaría como "sin jefe" y
  // admin_rrhh resolvería la etapa de jefe que no le toca. Mismo argumento que `getEmployeeIdsPorEmails`
  // en `guard.ts`: no devuelve datos de nadie. El solicitante sí se lee con ámbito (etapas-server.ts).
  { ruta: 'lib/rrhh/permisos-guiado/guiadas-server.ts', apariciones: 1 },
  //
  // La cola de eventos de Google Calendar (permisos guiados). Corre DESPUÉS de responder (`after()`) y
  // desde el cron diario, sin sesión ni ámbito. Tres consultas sin ámbito, a propósito:
  //  - `leerPersona`: `id,empresa_id,email,first_name,last_name` de UN empleado, por el `employee_id`
  //    de la solicitud (nunca uno que mande quien llama). Es la lectura que DECIDE la empresa del
  //    evento —mismo molde que `lib/rrhh/guard.ts`: produce el ámbito, filtrarla sería circular—.
  //  - `reintentarEventos`: la cola de TODAS las empresas (`id,solicitud_id,empresa_id,estado`), como
  //    `mezcla-server.ts`. No devuelve datos de nadie: solo ids para reconciliar.
  //  - `barrerSolicitudesSinEventos` (Task 14): `solicitud_id` de la cola para un lote de ≤ 100 ids
  //    de solicitudes guiadas recientes, para saber cuáles NO tienen filas (la base falló antes de
  //    insertarlas). Solo ids, de TODAS las empresas, como el reintento; cada una se reconcilia
  //    después con `sincronizarEventos`, que decide su empresa por el empleado.
  // Todo lo demás (la cola de una solicitud y `google_calendarios`) va con
  // `clienteConAmbito(ambitoUna(<empresa del empleado>))`.
  //
  // Las dos lecturas de `rrhh_solicitudes` (la de una solicitud y el barrido) ya van por
  // `clienteConAmbito(ambitoDelGrupo())`: el cron dejó de ser una excepción para esa tabla.
  { ruta: 'lib/rrhh/permisos-guiado/eventos-server.ts', apariciones: 3 },
  //
  // La configuración del calendario compartido (Task 15): UN upsert en `google_calendarios`
  // (`escribirCalendario`). La clave de esa tabla es `empresa_id`, sin columna `id`, y
  // `clienteConAmbito` solo escribe por `id`. La empresa ya la validó la acción (super admin activo,
  // empresa activa y en su ámbito) y el upsert escribe exactamente esa clave. Las lecturas y el
  // reinicio de intentos van con `clienteConAmbito(ambitoUna(empresa))`.
  { ruta: 'lib/rrhh/permisos-guiado/calendario-config-server.ts', apariciones: 1 },
  //
  // Seis consultas de `updateEmployee`, `deleteEmployee`, `assignLicense`, `revokeLicense`,
  // `vincularEquipos` y `asignarConVinculados`, todas revisadas en la Task 2 y la Task 4 y
  // aceptadas como limitaciones reales de la API del cliente, no huecos:
  //   - `updateEmployee`/`deleteEmployee` sobre `employees`: `falla()` necesita el `.code` crudo
  //     de Postgres (p. ej. `23505`) para su traducción a mensaje propio, y `db.escribir`/
  //     `db.borrar` lo colapsan a un string.
  //   - `assignLicense` (insert en `license_assignments`) necesita el mismo `.code` crudo
  //     (`23505`, la pareja license_id+employee_id repetida), y `db.insertar` también lo colapsa.
  //   - `revokeLicense` (delete en `license_assignments`) es por la PAREJA
  //     (license_id, employee_id), no por un `id` único: `db.borrar` solo acota por UN id.
  //   - `vincularEquipos`/`asignarConVinculados` (dos updates en `assets`) son en BLOQUE con
  //     `.in('id', [...])` sobre varios equipos a la vez: `db.escribir` solo acota por UN id.
  // Las seis leen la fila (o las filas) ANTES de escribir con `db.tabla(...)`, ya acotadas por
  // ámbito, así que el cruce entre empresas ya se validó antes de que la mutación sin envoltorio
  // se ejecute — lo que falta no es el filtro, es que `clienteConAmbito` todavía no expone un
  // verbo para "actualiza/borra e igual dame el error crudo" ni para clave compuesta o `in`.
  { ruta: 'lib/it-manager/actions.ts', apariciones: 6 },
  //
  // El envoltorio mismo. `db.tabla/insertar/escribir/borrar` en `clienteConAmbito` llaman
  // `sb.from(nombre)` con `nombre: TablaConEmpresa` — es el ÚNICO lugar donde `.from()` directo
  // sobre una tabla de tenant es correcto por definición: es lo que hace que todo lo demás no lo
  // necesite. (El texto real usa una variable, `sb.from(nombre)`, así que ni siquiera dispara la
  // cadena literal que busca el guardián — pero el propio archivo, en prosa, explica ese mismo
  // patrón nombrando una tabla entre comillas junto al método `.from`, y el guardián es textual:
  // sin esta entrada, esa mención también lo marcaría como infracción.)
  //
  // Por eso esta es la única entrada cuyo número NO son consultas: tapa 1 APARICIÓN y 0 consultas
  // reales. La aparición es la línea de prosa de arriba, en el comentario de cabecera de
  // `cliente.ts`. Si algún día se reescribe ese párrafo sin nombrar la tabla entre comillas, el
  // guardián va a contar 0 donde acá dice 1 y el test va a fallar: la respuesta correcta ahí es
  // BORRAR esta entrada, no bajar el número.
  { ruta: 'lib/empresas/cliente.ts', apariciones: 1 },
  //
  // `empresaDelSolicitante`: la empresa del EMPLEADO por su correo, para el alta pública de
  // tickets de Soporte (`createTicketPublic`, `getTicketsDeUsuario`) — cualquier colaborador
  // autenticado, sea o no usuario del portal. Mismo molde que `lib/rrhh/guard.ts`: resuelve el
  // ámbito ANTES de que exista uno, así que filtrar acá sería circular. Sus dos llamadores pasan
  // siempre el correo de la SESIÓN propia (verificado en la revisión de la Task 5) — nunca uno
  // que el formulario público pueda elegir — así que no es un oráculo para consultar la empresa de
  // otra persona. Lee una sola columna (`empresa_id`) por un correo exacto.
  { ruta: 'lib/empresas/guard.ts', apariciones: 1 },
  //
  // El panel de cuentas huérfanas de Google. Filtra por empresa, pero NO con `aplicarAmbito`, y
  // es a propósito: la página recorre UN TENANT A LA VEZ. Los tenants salen de
  // `tenantsDeEmpresas(empresaIds)` y `empresaIds` se deriva del ámbito que devolvió
  // `requireITManagerPerms`, así que cada consulta lleva `.eq('empresa_id', tenant.empresa_id)`
  // con un id que YA pasó por el ámbito. Meter `aplicarAmbito` encima agregaría un segundo filtro
  // sobre la misma columna: en el caso "varias" sería un `.in()` redundante y en el caso "una"
  // un `.eq()` repetido — ruido que sugiere que el filtro real está en otro lado.
  //
  // Lo que sostiene esta exención es que `empresaIds` no sale de la petición: sale del guard. El
  // día que la página acepte una empresa por querystring, esta exención deja de ser cierta.
  { ruta: 'app/portales/it-manager/google/page.tsx', apariciones: 1 },
  //
  // `nombreDelEmisor` de la constancia: el nombre de quien EMITE, buscado por su correo exacto (el de
  // la sesión de RRHH, nunca de la petición) y sin ámbito, a propósito: RRHH de MPL emite para AISA o
  // ACC y su fila es de MPL; con el ámbito de la franja la constancia salía firmada con el correo. Lee
  // tres columnas (nombre, apellido y el correo para confirmar la fila), solo para imprimirlas en el
  // pie de un documento que esa misma persona está emitiendo. Los datos de la persona de la constancia
  // siguen leyéndose con `clienteConAmbito`.
  // Era 4 y volvió a 1, que es esta: las tres temporales del PR 2A se fueron. C-A3 migró la lectura
  // del sueldo del contrato vigente y C-A4 el alta del PDF emitido y su borrado de compensación —y
  // de paso corrige lo que decía esta entrada, que hablaba de «el registro del PDF y su lectura»
  // cuando en realidad eran un INSERT y un DELETE; no había ninguna lectura de `rrhh_documentos`
  // en este archivo. Medir habría bastado para no escribirlo mal, y por eso el guardián cuenta.
  { ruta: 'lib/rrhh/tramites/constancia-server.ts', apariciones: 1 },
  //
  // `getAnalitica` (analítica de RRHH): el helper local `leer(tabla, …)` lee contratos, evaluaciones y
  // procesos con el nombre de la tabla en una VARIABLE (`cliente.from(tabla)`), así que el guardián,
  // que es textual, no la ve — por eso este archivo declara 0 apariciones y no 1 o 2: no hay ninguna
  // consulta con tabla literal que contar. Las incapacidades, que sí son de tenant, se sacaron del
  // helper y van por `clienteConAmbito`, y desde el Incremento 3 también `nombresDeDepartamentos`,
  // que era la única consulta de ese archivo con la tabla ESCRITA — por eso el 0 sigue siendo 0
  // después de que los tres catálogos entraran a la lista.
  //
  // Las TRES pasan ya por `clienteConAmbito`, y la tercera llegó antes de lo planeado. C-A6 migró
  // `rrhh_contratos` y dejó el parámetro de la puerta sin ámbito DERIVADO de esta lista
  // (`Exclude<TablaDeLaFoto, TablaConEmpresa>`) en vez de escrito a mano, para que el día que
  // `rrhh_evaluaciones` o `rrhh_procesos` entraran acá arriba su lectura dejara de compilar. Ese día
  // fue C-B1, y disparó: `tsc` cortó con «Argument of type '"rrhh_evaluaciones"' is not assignable
  // to parameter of type 'never'», en el sitio de llamada. El plan le daba ese trabajo a C-B4; el
  // compilador no dejó esperar, y tenía razón — con la columna puesta y la lectura sin migrar, la
  // analítica habría seguido contando evaluaciones de otras empresas.
  //
  // Las tres entran igual al mismo helper, que es quien pone el troceo por ids y los dos cerrojos:
  // `in('employee_id', …)` en la consulta más el filtro en memoria, la diferencia entre «la fila se
  // descartó en memoria» y «la fila nunca salió de la base».
  //
  // La entrada se QUEDA aunque ya no tape ninguna lectura sin ámbito, y en 0: es el único lugar
  // donde está escrito que este archivo consulta tablas de tenant con el nombre en una variable, y
  // que por eso el conteo textual del guardián no puede medir nada acá. Lo que sostiene el archivo
  // es una prueba de COMPORTAMIENTO sobre los filtros que recibe cada consulta
  // (`lib/rrhh/analitica/analitica-server.test.ts`), no este número.
  //
  // SIN `hasta`, y a propósito: el campo dispara el test «ninguna exención temporal sobrevivió a su
  // tarea», que compara el conteo textual de `.from('<tabla>')` del archivo contra lo declarado. Acá
  // ese conteo es 0 —la tabla viaja en una variable— así que un `hasta` pondría la suite en rojo el
  // mismo día que se escribe, sin que haya nada que arreglar.
  { ruta: 'lib/rrhh/analitica/analitica-server.ts', apariciones: 0 },
  //
  //
  // ── Lo que queda del PR 2A ──
  //
  // Las cinco tablas del expediente entraron a TABLAS_CON_EMPRESA con la migración
  // 20261121000001, así que el guardián ya las ve. Eran 43 consultas por `getSupabase()`; C-A3
  // migró las 24 de `rrhh_contratos`, `rrhh_contratos_documento` y `rrhh_plantillas_contrato`,
  // C-A4 las 13 de `rrhh_documentos` y C-A5 las 6 de `rrhh_movimientos`. Con eso NO queda ninguna
  // exención temporal del PR 2A: las 43 están migradas y las tres entradas que las declaraban
  // (`expediente-actions.ts`, `actions.ts`, `expediente.ts`) volvieron a su número permanente o
  // se borraron, que es lo que la tarea de cada una exigía.
  //
  // Había UNA de `rrhh_contratos` que no estaba entre esas 43 y que el guardián no podía ver —la
  // lectura de la analítica, con el nombre de la tabla en una VARIABLE—: la cerró C-A6, y desde
  // entonces esa consulta lleva el ámbito en la consulta misma. No la fija un conteo textual, que
  // ahí no puede medir nada, sino una prueba de COMPORTAMIENTO sobre los filtros que recibe
  // (`lib/rrhh/analitica/analitica-server.test.ts`). C-A6 agregó además el guardián de dominio
  // `lib/rrhh/ambito-expediente.test.ts`, que NO lee `ARCHIVOS_EXENTOS` y recorre también
  // `components/`: dos guardianes que fallan por motivos distintos.
  //
  // Lo que impide que alguna se quede para siempre no es una promesa: es el test «cada exento tapa
  // exactamente las consultas que declara», que compara con `toBe`. Migrado el archivo, su conteo
  // baja a 0, el declarado sigue en N y la suite se pone roja hasta que la entrada se borre.
  //
  // Entran acá y no antes a propósito: cada PR agrega SOLO sus tablas, para que nunca haya una
  // exención que cruce de un PR a otro.
  // `lib/rrhh/contratos-documento-server.ts`, `lib/rrhh/contratos-documento-actions.ts` y
  // `lib/rrhh/catalogos.ts` YA NO ESTÁN: C-A3 migró sus 17 consultas y, con cero consultas de
  // tenant, su exención quedó huérfana. Borrarlas es parte de la tarea, no una limpieza posterior:
  // el test «ninguna exención temporal sobrevivió a su tarea» las habría nombrado una por una.
  //
  // `lib/rrhh/expediente.ts` YA NO ESTÁ: C-A3 migró la lista de contratos y el contrato vigente, y
  // C-A5 el historial de movimientos. Las tres reciben ahora un `Ambito` obligatorio y un `db`
  // inyectable, y las tres pasaron de categoría (c) a (a) en `lib/rrhh/alcance-sin-ambito.ts`.
  // Queda `getExpediente`, que lee `rrhh_expediente`: esa tabla NO es de tenant —no está en
  // `TABLAS_CON_EMPRESA`— así que el guardián nunca la miró y la entrada no la tapaba.
  // `lib/rrhh/documentos-actions.ts`, `lib/rrhh/documentos-server.ts`,
  // `lib/rrhh/tramites/tramites-server.ts`, `lib/rrhh/tramites/tramites-actions.ts` y
  // `lib/rrhh/boleta-actions.ts` YA NO ESTÁN: C-A4 migró sus 11 consultas y los cinco archivos
  // quedaron en cero. Ninguna sobrevivió como permanente, y eso costó dos decisiones:
  //
  //  · `adjuntoYaRegistrado` pregunta por un `storage_path`, que es UNIQUE en TODA la tabla y sin
  //    empresa. Se evaluó eximirla —la pregunta es global— y se descartó: acotada no pierde ningún
  //    caso alcanzable hoy (el llamador ya exige que el path sea de la carpeta de la persona de la
  //    sesión, y no existe flujo de traslado), y lo que la lectura no vea lo ve el UNIQUE, cuyo
  //    23505 `registrarAdjuntoEn` ahora traduce a un aviso que dice qué hacer. Una exención ahí
  //    habría tenido que sobrevivir además al guardián de dominio de C-A6
  //    (`lib/rrhh/ambito-expediente.test.ts`), que no lee esta lista.
  //  · `eliminarDocumento` necesita el SQLSTATE crudo (23503) para explicar que un documento es la
  //    constancia de una amonestación. `db.borrar` lo colapsaba a un mensaje, que es la carencia
  //    que la entrada de `lib/it-manager/actions.ts` declara más abajo. En vez de abrir la primera
  //    exención permanente de pura conveniencia sobre una tabla del expediente, se le agregó a
  //    `clienteConAmbito` el verbo que faltaba: `borrarConCodigo`.
  //
  // `lib/rrhh/detalle-actions.ts` NO necesita exención, y es la consecuencia visible de dejar
  // `rrhh_historial_laboral` fuera: sus dos consultas son de esa tabla, que no es de empresa.
  //
  // Las seis tablas de ausencias (Incremento 3, PR 1) ya no tienen ninguna exención: no queda un solo
  // `.from()` directo sobre ellas fuera de `lib/empresas/cliente.ts`. Una consulta nueva a cualquiera
  // de las seis en un archivo que no esté en esta lista rompe el guardián.
  //
  // Los TRES CATÁLOGOS (Incremento 3, B3) tampoco tienen ninguna: las catorce consultas que había
  // —tres lecturas de catálogo, dos del directorio, cuatro de fichas y constancias, una de la
  // analítica y las cinco escrituras de `actions.ts`, más las tres altas— se migraron todas. Las
  // altas van por `insertarEnEmpresa` y no por `insertar`, porque `insertar` llama a
  // `empresaParaEscribir`, que LANZA en consolidado, y las tres acciones resuelven el consolidado
  // antes con `empresaDelAmbito`, que lo convierte en el cartel rojo de la pantalla. Ninguna de las
  // cuentas de arriba se movió por esta migración: ese 3 de `lib/rrhh/actions.ts` sigue siendo el de
  // `employees` y `activity_log`, y el 1 de `constancia-server.ts` el de `nombreDelEmisor`.
  //
  //
  // ── Incremento 3, PR 2B: desempeño y procesos ──
  //
  // Las siete exenciones TEMPORALES que nacieron con 20261130000000 (33 consultas de las cinco tablas
  // nuevas) se retiraron: C-B2 migró las 20 de desempeño, autoevaluación y el cron, y C-B3 las 13 de
  // procesos. Ninguno de esos siete archivos lleva ya una consulta directa a esas tablas. Las tres
  // lecturas por JOIN EMBEBIDO de `rrhh_evaluacion_respuestas` quedan acotadas por su tabla padre
  // (§9.1, y el docstring de `tabla()` en `cliente.ts`).
]
