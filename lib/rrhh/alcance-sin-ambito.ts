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
 *   (a) la función RECIBE el ámbito y lo USA: o resuelve el `employeeId` con una lectura acotada
 *       (`empresaDelColaborador`, `correoDe`, `getIncapacidad(ambito, …)`) antes de tocar nada, o
 *       el id sale de una fila que ella misma leyó por `clienteConAmbito`. El `alcanzaA` es el
 *       segundo filtro, no el único. No es deuda.
 *   (b) el `employeeId` sale de la PROPIA SESIÓN y nadie puede pedir el de otro. No es deuda.
 *   (c) el `employeeId` viene de la PETICIÓN, la función NO recibe el ámbito, y la tabla que se
 *       lee no tiene `empresa_id` todavía. ES DEUDA: la cierra el PR 2.
 *
 * La línea entre (a) y (c) está puesta a propósito en la FIRMA y no en el llamador. Varias
 * funciones de (c) tienen hoy un único llamador que valida el id contra el ámbito antes —la ficha
 * del colaborador hace `getColaborador(ambito, alcance, id)` y `notFound()` antes de leer el
 * expediente— y eso NO las saca de (c). Una garantía que vive solo en el llamador es exactamente
 * la forma que tenía H2: la ruta de impresión del contrato también «sabía» que el id era de la
 * ficha, hasta que alguien escribió el UUID a mano.
 *
 * Y la regla que impide que esta lista se llene de «legítimo»: si no se puede explicar en DOS
 * LÍNEAS por qué el id no puede venir de la petición sin ámbito, la categoría es (c).
 * Sobreestimar la deuda solo hace que el PR 2 parezca más grande; subestimarla deja una fuga sin
 * contar.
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
 *
 * Un archivo puede aparecer más de una vez, una por categoría: `desempeno-actions.ts` tiene una
 * lectura (a) y seis (c), y colapsarlas en una sola entrada escondería justamente la diferencia
 * que este censo existe para mostrar.
 */

export type CategoriaDeAlcance =
  /** La función recibe el ámbito y lo usa: el `alcanzaA` es el segundo filtro. */
  | 'a'
  /** El employeeId sale de la propia sesión. */
  | 'b'
  /** Viene de la petición, sin ámbito, y la consulta no acota por empresa. Deuda del PR 2. */
  | 'c'

export interface LecturaSoloPorAlcance {
  /** Ruta relativa al repositorio, con barras normales. */
  readonly ruta: string
  /** Cuántas de las llamadas de ese archivo caen en esta categoría. */
  readonly apariciones: number
  readonly categoria: CategoriaDeAlcance
  /** Por qué cae en esa categoría. Dos líneas. Si no alcanzan, la categoría es (c). */
  readonly porQue: string
}

/**
 * Lo que se mide hoy en `lib/rrhh`, `app/portales/rrhh` y `components/rrhh`.
 *
 * El plan decía 45. Son 44: el grep del plan contaba también la mención en prosa de
 * `expediente.ts:28` («Cada función comprueba `alcanzaA()` antes de consultar»), que está dentro
 * de un comentario y no ejecuta nada. Es justamente por lo que este censo quita los comentarios
 * antes de contar.
 *
 * Pasó a 47 con los días por compensación (`creditos-actions.ts` y `creditos-server.ts`), los tres de
 * categoría (a).
 */
export const LINEA_BASE = 47

export const LECTURAS_SOLO_POR_ALCANCE: readonly LecturaSoloPorAlcance[] = [
  // ── (a) El ámbito está en la firma y se usa ───────────────────────────────────

  {
    ruta: 'lib/rrhh/desempeno-actions.ts',
    apariciones: 7,
    categoria: 'a',
    porQue:
      'crearEvaluacion y registrarAmonestacion resuelven la persona por `clienteConAmbito` antes de ' +
      'escribir (`correoDe` / `empresaDelColaborador`); las otras cinco leen la fila con ' +
      '`getEvaluacion(ambito, id)` / `getAmonestacion(ambito, id)` —o con la empresa de la persona, ' +
      'la firma—, así que una fila de otra empresa devuelve `null` y nunca llega a escribirse.',
  },
  {
    ruta: 'lib/rrhh/incapacidades-actions.ts',
    apariciones: 5,
    categoria: 'a',
    porQue:
      'registrarIncapacidad resuelve el id con `empresaDelColaborador(db, …)` antes de escribir; las ' +
      'otras cuatro (reparar, anular, confirmar, editar) lo sacan de la fila que devolvió ' +
      '`getIncapacidad(ambito, id)`, así que nunca reciben un employeeId de la petición.',
  },
  {
    ruta: 'lib/rrhh/contratos-documento-server.ts',
    apariciones: 3,
    categoria: 'a',
    porQue:
      'getDatosDelContrato, getContratoDocumento y getContratosDocumentoDe reciben `Ambito` y leen ' +
      'las tablas del contrato por `clienteConAmbito`: desde C-A3 el corte de empresa está EN LA ' +
      'CONSULTA, no en una relectura del dueño, y un contrato ajeno devuelve `null`.',
  },
  {
    ruta: 'lib/rrhh/ficha.ts',
    apariciones: 2,
    categoria: 'a',
    porQue:
      'getEquiposAsignados y getLicenciasAsignadas reciben `Ambito` y leen `assets` y ' +
      '`license_assignments` por `clienteConAmbito`; las dos tablas tienen `empresa_id` y están en ' +
      'TABLAS_CON_EMPRESA, así que el corte de empresa vive en la consulta.',
  },
  {
    ruta: 'lib/rrhh/solicitudes-actions.ts',
    apariciones: 3,
    categoria: 'a',
    porQue:
      'crearSolicitud, registrarAusenciaDirecta y cargarSaldoInicial resuelven el employeeId de la ' +
      'petición con `empresaDelColaborador(clienteConAmbito(ambito), …)` antes de escribir, y usan ' +
      'esa empresa para la fila que crean.',
  },
  {
    ruta: 'lib/rrhh/solicitudes.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'getAusencias recibe `Ambito` y lee `rrhh_ausencias` por `clienteConAmbito`; esa tabla tiene ' +
      '`empresa_id` desde el Incremento 3, así que el filtro de empresa está en la consulta.',
  },
  {
    ruta: 'lib/rrhh/saldo-server.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'getSaldo recibe `Ambito` y lee la ficha, los períodos y las ausencias por `clienteConAmbito`: ' +
      'una persona de otra empresa no devuelve ficha y la función contesta `null`, no un saldo en cero.',
  },
  {
    ruta: 'lib/rrhh/buscador-server.ts',
    apariciones: 2,
    categoria: 'a',
    porQue:
      'Los dos `alcanzaA` filtran filas que ya vinieron de `leerSolicitudes(ambito)` y ' +
      '`leerIncapacidades(ambito)`, y además se cruzan contra el padrón visible del ámbito: el id ' +
      'nunca entra por la consulta del buscador.',
  },
  {
    ruta: 'lib/rrhh/padron-visible-server.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'leerPadronVisible no recibe ningún employeeId: el `alcanzaA` es el segundo cerrojo en memoria ' +
      'sobre filas de `employees` que esa misma función acaba de leer por `clienteConAmbito`.',
  },
  {
    ruta: 'lib/rrhh/boleta-actions.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'exigirBoleta saca el employeeId de la fila que devolvió `getIncapacidad(ambito, id)`; el ' +
      'parámetro de las dos acciones que la usan es el id del CASO, nunca una persona.',
  },
  {
    ruta: 'lib/rrhh/comentarios-actions.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'comentarIncapacidad: mismo molde que boleta. El id sale de `getIncapacidad(ambito, …)`, y el ' +
      'comentario del propio archivo ya explica por qué el `alcanzaA` se queda además del ámbito.',
  },
  {
    ruta: 'lib/rrhh/permisos-guiado/etapas-server.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'leerFilaGuiada lee la solicitud con `clienteConAmbito` y `aplicarAlcance` en la consulta, y ' +
      'después comprueba en memoria el alcance Y `alcanzaAEmpresa`: doble cerrojo en los dos ejes.',
  },
  {
    ruta: 'lib/rrhh/permisos-guiado/pendientes.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'porConfirmar es puro: recibe filas que `leerFilasPorConfirmar(ambito, alcance)` ya leyó ' +
      'acotadas, y el `alcanzaA` las vuelve a cruzar contra el padrón visible.',
  },
  {
    ruta: 'lib/rrhh/pendientes.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'pendientesPorResolver es puro: las solicitudes, incapacidades y trámites que recibe las leyó ' +
      '`pendientes-server.ts` por `clienteConAmbito`, y el `alcanzaA` va junto a un `nombres.has(id)` ' +
      'que es el padrón del ámbito.',
  },

  {
    ruta: 'lib/rrhh/expediente.ts',
    apariciones: 3,
    categoria: 'a',
    porQue:
      'getContratos y getContratoVigente (C-A3) y getMovimientos (C-A5) reciben `Ambito` y leen ' +
      '`rrhh_contratos`/`rrhh_movimientos` por `clienteConAmbito`: las dos tablas tienen ' +
      '`empresa_id` desde 20261121000001, así que un employeeId de otra empresa no devuelve ' +
      'ninguna fila y el `alcanzaA` queda como el filtro de personas.',
  },
  {
    ruta: 'lib/rrhh/expediente-actions.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'El helper `exigir` (las cinco acciones) resuelve el employeeId con `empresaDelColaborador` ' +
      'ANTES de escribir y devuelve su empresa, que es la que llevan las filas que crea. Era (c), y ' +
      'su propio docstring lo dice.',
  },
  {
    ruta: 'lib/rrhh/documentos-actions.ts',
    apariciones: 2,
    categoria: 'a',
    porQue:
      'El helper `exigir` resuelve la persona con `empresaDelColaborador` antes de firmar una URL o ' +
      'escribir, y obtenerUrlDescarga lee `rrhh_documentos` por `clienteConAmbito`: un documento de ' +
      'otra empresa devuelve el mismo «no existe» que uno inexistente, no un enlace firmado.',
  },
  {
    ruta: 'lib/rrhh/detalle-actions.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'El helper `exigir` (las siete acciones de dependientes, educación e historial) resuelve el ' +
      'employeeId con `empresaDelColaborador` desde C-A5. Las tres tablas no llevan `empresa_id` ' +
      'y no lo van a llevar: el corte de empresa está en la PERSONA, no en la fila.',
  },
  {
    ruta: 'lib/rrhh/documentos-server.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'getDocumentos recibe `Ambito` en la firma desde C-A4 y lee por `clienteConAmbito`: el corte ' +
      'de empresa dejó de vivir en la ficha y pasó a la consulta. El `alcanzaA` se queda además, ' +
      'porque es el filtro de personas.',
  },

  {
    ruta: 'lib/rrhh/procesos-actions.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'iniciarProceso resuelve el employeeId de la petición con `empresaDelColaborador(db, …)` antes ' +
      'de crear nada, y usa esa empresa para el proceso, su checklist y la bitácora.',
  },
  {
    ruta: 'lib/rrhh/procesos-server.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'getProcesoAbierto recibe `Ambito` desde C-B3 y lee `rrhh_procesos` por `clienteConAmbito`: el ' +
      'corte de empresa vive en la consulta, y un proceso ajeno devuelve `null`.',
  },
  {
    ruta: 'lib/rrhh/creditos-actions.ts',
    apariciones: 2,
    categoria: 'a',
    porQue:
      'registrarCredito lee a la persona por `clienteConAmbito` antes de escribir, y usa esa empresa; ' +
      'aprobar, rechazar y anular leen el registro con `getCredito`, que va por el mismo cliente.',
  },
  {
    ruta: 'lib/rrhh/creditos-server.ts',
    apariciones: 1,
    categoria: 'a',
    porQue:
      'getCreditosDe recibe `Ambito` y lee por `clienteConAmbito`: el corte de empresa vive en la ' +
      'consulta. El `alcanzaA` es el filtro de personas.',
  },

  // ── (b) El id es el de la sesión ──────────────────────────────────────────────

  {
    ruta: 'lib/rrhh/contratos-documento-server.ts',
    apariciones: 1,
    categoria: 'b',
    porQue:
      'getContratosPendientesDeFirma: sus dos llamadores pasan `await miColaboradorId(email)` con el ' +
      'correo de la sesión. Además no devuelve el cuerpo del contrato, solo que hay algo pendiente.',
  },

  // ── (c) Deuda: el id viene de la petición y la consulta no acota por empresa ──

  {
    ruta: 'lib/rrhh/expediente.ts',
    apariciones: 1,
    categoria: 'c',
    porQue:
      'getExpediente sigue recibiendo el employeeId de la URL sin `Ambito`: `rrhh_expediente` no ' +
      'tiene `empresa_id` ni lo va a tener, así que no hay consulta que acotar. La cierra C-B2, ' +
      'resolviendo la persona antes de leer, como hizo C-A5 con `detalle-actions.ts`.',
  },
  {
    ruta: 'lib/rrhh/expediente-actions.ts',
    apariciones: 1,
    categoria: 'c',
    porQue:
      'guardarContacto escribe `rrhh_expediente`, que no tiene `empresa_id`, con el cliente sin ámbito. ' +
      'La persona SÍ se resuelve por el ámbito antes de escribir (`empresaDelColaborador`) salvo cuando ' +
      'es el propio colaborador, que edita su expediente sin importar qué empresa mire.',
  },
  {
    ruta: 'lib/rrhh/detalle-server.ts',
    apariciones: 1,
    categoria: 'c',
    porQue:
      'getDetalle lee dependientes, educación e historial laboral por el employeeId de la URL, sin ' +
      '`Ambito`: ninguna de las tres tablas tiene `empresa_id`.',
  },
]

/**
 * La suma de las apariciones de categoría (c): lo que el PR 2 tiene que llevar a cero.
 *
 * Es el número que hay que mirar bajar. Empezó en 20 de 44; C-A3 lo dejó en 16, C-A4 en 13 y
 * C-A5 en 11 (getMovimientos pasó a (a) al recibir `Ambito`, y el `exigir` de `detalle-actions.ts`
 * al resolver la persona con `empresaDelColaborador`). C-B2 (desempeño) y C-B3 (procesos) la dejaron
 * en 3: seis lecturas de `desempeno-actions.ts` y las dos de procesos pasaron a (a). Quedan las tres
 * de tablas sin `empresa_id`: `expediente.ts`, `expediente-actions.ts` y `detalle-server.ts`.
 *
 * `LINEA_BASE` no se mueve con ninguna de las dos, y eso es la señal de que se hizo bien: el
 * `alcanzaA` NO se quita al migrar —sigue siendo el filtro de PERSONAS— así que lo único que
 * cambia es la categoría. Un `LINEA_BASE` que baja junto con la deuda significaría que alguien
 * creyó que el ámbito reemplaza al alcance.
 */
export const DEUDA_DEL_PR_2 = 3
