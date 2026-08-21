# RRHH Incremento 3 (Onboarding y offboarding unificados) — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el alta y la baja de una persona dejen de ocurrir dos veces. **El padrón pasa a escribirse en RRHH** —con la fecha de ingreso, que es el dato que hoy IT escucha por WhatsApp— el carril de IT se materializa como tickets reales en la cola que IT ya usa, los dos portales ven el mismo semáforo, y **una baja no se puede cerrar mientras haya equipo sin devolver o licencia sin revocar**.

**Architecture:** Un proceso con dos carriles y una tabla de tareas copiadas de una plantilla. La pieza que decide el diseño es que **el avance no se declara: se deriva de donde haya realidad que consultar.** Que el equipo esté devuelto no es una casilla que alguien marca — es `assets where assigned_to_id = <persona>` dando cero filas. Solo las tareas que no tienen realidad consultable ("contrato firmado", "inducción dada") son declarativas.

**Tech Stack:** Next.js 15 (App Router, Server Components y server actions), TypeScript, Supabase, Tailwind con tokens Merlin, lucide-react, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md` — §4.2 (onboarding de dos carriles), §4.3 (offboarding con bloqueo real), §4.5 (bitácora unificada), §9 Incremento 3, §12.5 (el mapa competitivo: el inventario de equipos y licencias es donde el portal ya gana).

**Depende de:** Incrementos 0, 1 y 2, implementados y con sus nueve migraciones aplicadas. Reutiliza el `Alcance` del Incremento 0, el permiso `canTicket` que la matriz ya reserva para esto, y toda la capa de IT Manager que ya existe — `assets`, `license_assignments`, `tickets` con su SLA, y los dos wizards.

---

## Global Constraints

Heredadas y vigentes: rama `claude/hr-module-brainstorm-7kw9dg`, nunca `main`; commits como `MPL Soporte Tecnico <soportetecnico@mpl.hn>`; todo en español; tokens Merlin; migraciones idempotentes aplicadas a mano; `supabase/schema.sql` no se toca; nada bajo `app/api/rrhh/*`; `select('*')` prohibido en `lib/rrhh/`; toda server action llama al guard antes de tocar la base; verificación con `npm test`, `npx tsc --noEmit` y `npm run build`, **nunca `npm run lint`**.

**Línea base a preservar:** al cerrar el Incremento 2 eran **422 pruebas en 29 archivos** y `tsc --noEmit` exit 0.

Y estas, propias de este incremento:

- **El wizard de IT no se reescribe: se conecta.** `components/it-manager/onboarding-wizard.tsx` y `offboarding-wizard.tsx` siguen siendo el carril de IT. Lo único que se les agrega es que, al confirmar, cierren las tareas del proceso abierto si hay uno. Reescribirlos sería rehacer lo que ya funciona y perder el camino que IT ya conoce.
- **No se toca la tabla `tickets`.** Ni una columna nueva. El vínculo vive del lado de RRHH (`rrhh_proceso_tareas.ticket_id`), igual que el cortafuegos de compensación mantiene lo sensible fuera de `employees`. Un `select('*')` sobre `tickets` no cambia de forma, y las vistas de IT no se enteran.
- **Los tickets del carril de IT usan los `type` que YA existen** — `acceso` para correo, accesos y licencias; `equipo` para hardware. El CHECK de `tickets` no se amplía. Un `type` nuevo dejaría estos tickets fuera de los filtros y de los tableros que IT ya usa, que es justo lo contrario de "su SLA aplica sin cambios". La fecha de ingreso real viaja en el título y la descripción del ticket, no en una columna que la interfaz de IT no pintaría.
- **Ningún trigger escribe en la tabla de otro módulo.** Los tres triggers que existen hoy sobre `employees` solo tocan su propia fila. Crear tickets desde un trigger haría aparecer trabajo en la cola de IT sin que nadie pueda rastrear de dónde salió. La materialización es una server action explícita y probable.
- **El bloqueo del offboarding no lo puede saltar ningún permiso.** Es la segunda regla del módulo de ese tipo, junto con "nadie resuelve su propia solicitud". No es cuestión de permisos —un permiso se puede otorgar— sino de que la empresa deje de pagar licencias de gente que se fue.
- **El padrón lo escribe RRHH; IT lo consume.** Decidido por MPL: *"IT debe alimentarse de los empleados de RRHH"*. Hoy es al revés — `employees` solo se puede crear desde IT Manager (`onboarding-wizard.tsx:88` y `employees-view.tsx:352`), y `lib/rrhh/` no tiene un solo `insert` sobre `employees`. Este incremento invierte esa dirección: el alta ocurre en RRHH, con la fecha de ingreso, y de ahí sale la solicitud a IT para equipo y licencias.
- **ORDEN OBLIGATORIO:** el alta de RRHH (Task 2) tiene que existir y estar verificada **antes** de quitarle a IT la creación de empleados (Task 6). Invertir ese orden deja al portal sin ninguna forma de contratar a nadie. Es el mismo riesgo de despliegue que el Incremento 0 tuvo al apuntar la url de rrhh antes de sembrar los roles, y se maneja igual: ordenando las tareas.
- **La liquidación es del Incremento 5.** Acá se construye la **compuerta**, no la puerta: el proceso de baja no puede llegar a `completado` con bloqueos pendientes, y el Incremento 5 leerá `rrhh_procesos.estado` antes de permitir cerrar una liquidación. Prometer más sería prometer una pantalla que no existe.

### La decisión central: derivado contra declarado

Es el mismo principio que sostiene el saldo de vacaciones, aplicado a otra cosa. Un semáforo de onboarding hecho de casillas miente en cuanto alguien marca una sin hacerla, y el modo de fallo es silencioso: la pantalla se ve verde. Entonces cada tarea declara **cómo se comprueba**:

| Clase | Cómo se cierra | Ejemplos |
|---|---|---|
| `derivada` | Se consulta la realidad. **No hay forma de marcarla a mano.** | Equipos devueltos (`assets.assigned_to_id`), licencias revocadas (`license_assignments`), equipo asignado, licencia asignada |
| `ticket` | Se cierra cuando el ticket que la materializa pasa a `resuelto` | Crear el correo, dar accesos a sistemas, configurar el equipo |
| `declarativa` | Alguien la marca, y queda con su nombre y la fecha | Contrato firmado, alta en IHSS y RAP, inducción, entrega de carné |

Las `derivadas` son las que hacen que el bloqueo del offboarding signifique algo. Si "equipos devueltos" fuera una casilla, la fuga de licencias seguiría abierta con un semáforo en verde.

### La fuga que este incremento cierra — verificada, no supuesta

`components/it-manager/offboarding-wizard.tsx:58-61` preselecciona todo lo que la persona tiene asignado, que es lo correcto. Pero el técnico **puede desmarcar** cualquier cosa, y `handleConfirm` (línea 70) manda solo lo seleccionado a `confirmOffboarding`, que en `lib/it-manager/actions.ts:230` pone `status='inactive'` y `end_date` **sin comprobar nada**.

O sea: hoy se puede dar de baja a alguien dejándole tres licencias asignadas, y no hay una sola pantalla en el portal que lo diga. Eso es exactamente lo que el spec §4.3 describe como "una licencia de Microsoft 365 que sigue facturándose seis meses después de que la persona se fue". No es una hipótesis: son cuatro líneas de código y las leí.

**Corolario de diseño:** la lista de pendientes se calcula de la base (qué sigue asignado), **nunca** de lo que el wizard ofreció. Si se calculara de lo que el wizard mandó, lo desmarcado desaparecería del radar — el error se volvería invisible justo en el momento en que ocurre.

---

### Task 1: La migración ✅

**Files:**
- Create: `supabase/migrations/20260823000000_rrhh_procesos.sql`

- [x] **Step 1: `rrhh_plantilla_tareas` — la checklist como DATO**

`tipo_proceso` (`onboarding` | `offboarding`), `carril` (`rrhh` | `it`), `clase` (`derivada` | `ticket` | `declarativa`), `clave` (identificador estable, p. ej. `equipos_devueltos`), `titulo`, `descripcion`, `orden`, `obligatoria`, `bloquea_cierre`, `ticket_type` (`acceso` | `equipo`, solo para las de clase `ticket`), `activo`.

En tabla y no en código por el mismo principio del spec que rige los parámetros legales: RRHH va a querer agregar "entregar carné" sin un despliegue. Unique por `(tipo_proceso, clave)`.

Seed de la checklist estándar de las dos clases de proceso. Las de clase `derivada` llevan claves que el motor conoce —`equipos_devueltos`, `licencias_revocadas`, `equipo_asignado`, `licencias_asignadas`— porque cada una necesita su propia consulta; el motor rechaza una clave derivada que no sepa comprobar en vez de darla por buena.

- [x] **Step 2: `rrhh_procesos`**

`employee_id`, `tipo`, `estado` (`abierto` | `bloqueado` | `completado` | `cancelado`), `fecha_objetivo` (el ingreso real o la salida), `iniciado_por_email`, `cerrado_el`, `notas`.

**Índice único parcial:** un solo proceso ABIERTO por persona y tipo.

```sql
create unique index if not exists rrhh_procesos_uno_abierto
  on rrhh_procesos (employee_id, tipo)
  where estado in ('abierto', 'bloqueado');
```

Parcial y no `unique (employee_id, tipo)` a secas: una persona puede ser recontratada y tener un segundo onboarding años después. Lo que no puede es tener dos abiertos a la vez — eso son dos semáforos contradictorios de la misma cosa.

- [x] **Step 3: `rrhh_proceso_tareas`**

`proceso_id`, y **copia** de la plantilla: `carril`, `clase`, `clave`, `titulo`, `orden`, `obligatoria`, `bloquea_cierre`. Más el estado propio: `completada`, `completada_el`, `completada_por_email`, `ticket_id` (referencia nullable a `tickets`, `on delete set null`), `notas`.

**Se copia, no se referencia.** Cambiar la plantilla mañana no puede reescribir la historia de un proceso que ya corrió — es el mismo principio del snapshot inmutable de la planilla. Unique por `(proceso_id, clave)`.

`ticket_id` va acá y no un `proceso_tarea_id` en `tickets`: la dependencia nueva vive en el módulo nuevo.

- [x] **Step 4: RLS, grants, índices, y probar contra un Postgres real**

RLS con cero políticas y `grant` a `service_role`, como las catorce tablas anteriores. Índices por `employee_id` y por `proceso_id`. Y las mismas comprobaciones del cierre del Incremento 2: idempotencia en tres pasadas, y que `deleteEmployee` de IT Manager siga borrando en cascada con las tablas nuevas colgando.

**Verificar además** que el índice único parcial hace lo que dice: dos procesos abiertos del mismo tipo se rechazan, pero uno completado más un nuevo abierto se aceptan.

---

### Task 2: El alta del colaborador en RRHH ✅

Es la tarea que la decisión de MPL vuelve prerrequisito de todo lo demás: hoy **RRHH no puede crear a nadie**. `lib/rrhh/` no tiene un solo `insert` sobre `employees` — verificado — así que el módulo administra un padrón que solo IT puede alimentar.

**Files:**
- Modify: `lib/rrhh/actions.ts` (o crear `lib/rrhh/padron-actions.ts`), `components/rrhh/colaboradores-view.tsx`

- [x] **Step 1: `crearColaborador(datos)`**

Guard primero, `canCreate`. Lo que RRHH sabe y el wizard de IT nunca supo: **fecha de ingreso**, empresa, departamento, puesto, jefatura y tipo de contrato. Es la razón de fondo de la decisión — el alta la hacía el portal que no tenía el dato.

`estado_laboral` arranca en `'activo'`; el `CHECK` de la base admite `periodo_prueba`, pero cuál corresponde es política de MPL y el sistema no la inventa.

- [x] **Step 2: El correo duplicado, con nombre y apellido**

`employees.email` es **UNIQUE** (`20240101000000_init.sql:11`), y no es un detalle de esquema: ese correo es el vínculo con `portal_users` del que depende todo el alcance del módulo. Un `insert` duplicado devuelve un `23505` de PostgREST que en pantalla no dice nada útil.

Se comprueba antes y se responde con la persona que ya existe y un enlace a su ficha. El caso real no es un error de dedo: es alguien recontratado, o alguien que RRHH cree nuevo y ya está en el padrón porque IT lo creó. Mandar a esa persona a la ficha existente es la respuesta correcta; crear un segundo `employees` con el mismo correo no lo es, y la base tampoco lo permitiría.

- [x] **Step 3: El formulario en `/portales/rrhh/colaboradores`**

Con los catálogos ya normalizados como selectores —empresa, departamento, puesto, jefatura— no como texto libre. Al guardar, a la ficha de la persona.

`empresa_id` se puede dejar vacío: el trigger `a_rrhh_empresa_por_defecto` pone la principal. Está probado contra un Postgres real en el cierre del Incremento 2.

- [x] **Step 4: La casilla de onboarding**

El alta ofrece **iniciar el proceso de onboarding**, marcada por defecto **solo si la fecha de ingreso es hoy o futura**. Un ingreso con fecha pasada normalmente es RRHH poniendo al día el padrón, y arrancarle un onboarding a alguien que trabaja acá desde 2019 llenaría la pantalla de procesos que nadie va a cerrar.

El cableado con el proceso llega en la Task 5; acá la casilla existe y decide.


**Cómo quedó (Tasks 1 y 2)**

- Tres tablas: `rrhh_plantilla_tareas` (17 tareas sembradas), `rrhh_procesos` y `rrhh_proceso_tareas`. `tickets` sin tocar: 16 columnas, verificado.
- El índice único **parcial** funciona como se diseñó: rechaza dos procesos abiertos del mismo tipo, y acepta uno completado más uno nuevo — la recontratación.
- **La regla "una derivada no se marca a mano" vive en la base**, no solo en la acción: un CHECK rechaza `completada = true` sobre una tarea derivada, al insertar y al actualizar. Es la que hace que el bloqueo del offboarding signifique algo.
- Dos CHECK más que salieron de pensar en cómo se siembra mal una plantilla: una tarea de clase `ticket` sin `ticket_type` y una `derivada` en el carril de RRHH (no hay realidad que consultar) se rechazan.
- `ticket_id` con `on delete set null`: si IT borra un ticket, la tarea vuelve a estar sin materializar. Borrar el ticket no puede borrar el hecho de que la tarea hace falta.

**Un hallazgo que cambió la migración.** Al probar el alta contra un Postgres real: el UNIQUE de `employees.email` **distingue mayúsculas**. `Ana.Cruz@MPL.HN` y `ana.cruz@mpl.hn` entran como dos filas y la base no dice nada — y ese correo es la única llave entre `employees` y `portal_users`, sin FK. La comprobación de duplicado de la acción busca por el valor normalizado, así que no habría encontrado a alguien que IT creó con mayúsculas antes de este cambio: dos fichas de la misma persona, antigüedad partida en dos, sin un error en pantalla.

Se cerró con un índice único sobre `lower(btrim(email))`, que lo impide para **todo** escritor y no solo para el alta. Si el padrón ya tuviera duplicados, la migración **falla ahí**, con el detalle del correo repetido — y fallar es lo correcto: cuál ficha conserva la antigüedad es una decisión a mano. La consulta para verlo antes está en `PENDIENTES.md` §2-quater.

Se descartó comparar con `ilike`: un correo con guion bajo (`ana_cruz@mpl.hn`) haría de `_` un comodín y bloquearía un alta legítima. Probado: con el índice, ese correo entra bien.

**El alta.** `lib/rrhh/padron.ts` es puro y probado (25 tests); la acción solo trae el permiso, el duplicado y el insert. Tres cosas que decidió la validación:

- **La fecha de ingreso es obligatoria** aunque la columna sea nulable: es la razón de que el alta se haya movido a RRHH.
- **Filtro de dedo en la fecha:** más de un año adelante se rechaza. Un `2036` donde iba `2026` no se ve — la persona queda sin antigüedad y sin períodos de vacaciones, indistinguible de un ingreso reciente porque `periodosDe` devuelve lista vacía en los dos casos.
- **Los uuid vacíos viajan como `null`, nunca como `''`**: la cadena vacía produce un `invalid input syntax for type uuid` en vez de dejar el campo sin asignar. Verificado en la base.

`status` y `estado_laboral` son fijos y no vienen de la entrada. `dept` **no se escribe**: la sincroniza el trigger desde `departamento_id`, y escribirla sería un segundo autor sobre la misma columna.

El botón exige **alcance `todos`**, no solo `canCreate`: una jefatura tiene `canCreate` para registrar solicitudes de su equipo, no para incorporar gente a la empresa. La pantalla no lo ofrece y la acción lo rechaza igual.

---

### Task 3: El motor puro ✅

Es la lógica que decide si un proceso está listo, y la que no se puede equivocar sin que alguien pague licencias de más.

**Files:**
- Create: `lib/rrhh/procesos.ts`, `lib/rrhh/procesos.test.ts`

- [x] **Step 1: Los tests que fallan primero**

Casos obligatorios del semáforo: proceso sin tareas; todas completas; una obligatoria pendiente; una no obligatoria pendiente (no bloquea, sí baja el porcentaje); una `bloquea_cierre` pendiente. Del bloqueo: un equipo aún asignado; una licencia aún asignada; los dos; ninguno. De la clase `derivada`: una clave que el motor no conoce.

- [x] **Step 2: `avance(tareas)` → el semáforo**

Devuelve `{ total, completadas, pendientes, obligatoriasPendientes, porcentaje, porCarril }`. Puro, sin fechas ni IO.

El porcentaje cuenta **todas** las tareas y los bloqueos solo las obligatorias: son dos preguntas distintas ("cuánto falta" y "se puede cerrar") y juntarlas en un número haría que agregar una tarea opcional pareciera un retroceso.

- [x] **Step 3: `bloqueos(realidad)` → por qué NO se puede cerrar**

Recibe lo que la realidad dice —equipos aún asignados con su valor de compra, licencias aún asignadas con su costo anual— y devuelve la lista de bloqueos con su motivo y su monto. No recibe las tareas: **un bloqueo no se calcula de una casilla.**

Devuelve monto porque es lo que hace que alguien actúe: "3 pendientes" se ignora, "L 45,000 en equipo sin devolver y L 18,000 al año en licencias" no. Es el mismo criterio del aviso de vencimiento de vacaciones.

- [x] **Step 4: `estadoDerivado(tareas, bloqueos)` y `puedeCerrar(...)`**

`abierto` mientras falte algo, `bloqueado` si hay bloqueos, `completado` cuando no falta nada. `puedeCerrar` devuelve el resultado discriminado del repo (`{ ok: true } | { ok: false, error }`) con el motivo escrito para que se pueda mostrar tal cual — no un booleano que obligue a la pantalla a redactar la explicación.

- [x] **Step 5: `comprobarDerivada(clave, realidad)`**

Cada clave derivada tiene su comprobación, en una tabla `Record<ClaveDerivada, (r: Realidad) => boolean>` escrita entera, para que el compilador exija la fila al agregar una clave. Una clave que no esté en la tabla **no se da por cumplida**: se reporta como no comprobable. Dar por buena una comprobación que no existe es el fallo silencioso de este módulo.


**Cómo quedó**

`lib/rrhh/procesos.ts`, puro, 43 tests. La pieza central es `resolverTareas`: la única función que decide si algo está hecho, y el resto del motor consume su salida.

- **`COMPROBACIONES` es un `Record` completo**, no un `Partial`: agregar una clave a `CLAVES_DERIVADAS` sin escribir su comprobación no compila. Y una clave que el motor no conoce devuelve `'no_comprobable'` — nunca `'completada'`. La distinción importa: "pendiente" dice que falta trabajo, "no comprobable" dice que el sistema no sabe cómo averiguarlo, y eso se arregla en la plantilla.
- **`bloqueos` recibe las tareas pero no les cree.** Entran solo para saber *qué* bloqueos están en juego (cuáles marca la plantilla con `bloquea_cierre`); el bloqueo se calcula **siempre** contra `realidad`. Hay un test que fuerza `completada: true` en las dos tareas bloqueantes y comprueba que el bloqueo sigue ahí.
- **El monto va en el bloqueo.** "3 pendientes" se ignora; "L 62,900 en juego" no. Mismo criterio que el aviso de vencimiento de vacaciones.
- **El porcentaje redondea hacia abajo salvo cuando está todo hecho.** 199 de 200 daría 100 al redondear y la pantalla diría "listo" sobre un proceso que no lo está.
- **Un ticket cancelado no cierra la tarea.** IT decidió no hacerla, pero la tarea sigue haciendo falta.
- **`puedeCerrar` distingue tres motivos** —bloqueo, no comprobable, obligatoria pendiente— y devuelve el texto listo para mostrar, como `puedeAccionar` en las solicitudes.

**Refinamiento del plan que salió de construirlo.** El plan decía (Task 6 Step 1) que al resolver un ticket había que escribir `completada` en la tarea. El motor lo hace mejor: **deriva la tarea del ESTADO del ticket**, que llega por el join. Consecuencias:

- No hay nada que sincronizar, así que no hay nada que pueda quedar desincronizado. Guardar el estado del ticket en la tarea sería el mismo contador denormalizado que el módulo evita en el saldo de vacaciones.
- **Reabrir un ticket reabre la tarea sola.** Con la copia guardada, un ticket reabierto habría dejado la tarea cerrada y el semáforo en verde.
- Task 6 Step 1 deja de ser una escritura y pasa a ser un join en la consulta. Menos código y un punto de fallo menos.
- Costo: `getProceso` tiene que unir `tickets`. Una consulta más ancha a cambio de una clase entera de desincronización.

Y si el join no trae el estado (`ticket_id` presente, estado ausente), la tarea es `'no_comprobable'` y no se asume nada: asumir resuelto cerraría una tarea por un dato ausente, y asumir abierto esconderían el problema de la consulta.

**Un test estructural que ya se pagó.** Compara las claves derivadas del motor con las del seed de la migración. La primera vez que corrió falló — pero no por un desfase real: mi propio recorte del SQL llegaba hasta el CHECK de `rrhh_proceso_tareas`, que repite `clase in ('derivada','ticket','declarativa')`, y colaba `'ticket'` como si fuera una clave derivada. El test estaba mal medido y lo dijo de inmediato.

Las cinco mutaciones que probé a mano rompen tests distintos, y la más importante —que `bloqueos` lea la casilla en vez del inventario— rompe cinco.

---

### Task 4: Consultas y alcance ✅

**Files:**
- Create: `lib/rrhh/procesos-server.ts`

- [x] **Step 1: `getProcesos(alcance, filtros)` y `getProceso(alcance, id)`**

Con `aplicarAlcance(q, alcance, 'employee_id')` y columnas enumeradas, como todo `lib/rrhh/`. Una jefatura ve los procesos de su equipo; un colaborador, el suyo.

- [x] **Step 2: `getRealidad(employeeId)` — la consulta que sostiene el bloqueo**

Lee `assets` (asignados a la persona, con `purchase_price`) y `license_assignments` con su licencia (con el costo anual). Es la única lectura de tablas de IT Manager que hace RRHH, y va acá y no en `lib/it-manager/` porque el consumidor es el motor de procesos.

**La condición exacta del bloqueo por equipo, y por qué:**

```
assigned_to_id = <persona>  AND  status <> 'retired'
```

`assets.status` ya admite `'retired'` (verificado en `20240101000000_init.sql:32`), y esa es la salida honesta para el equipo extraviado o robado: **el equipo deja de estar pendiente porque dejó de existir, con su motivo en `notes` y su rastro en el inventario — no porque alguien apretó un botón para saltarse el bloqueo.** Por eso el filtro excluye `retired` y no `assigned_to_id`: dar de baja el activo es un acto registrado en IT Manager, con nombre y fecha, y limpiar `assigned_to_id` a mano no lo es.

Como IT Manager no limpia `assigned_to_id` al retirar un activo, un equipo retirado puede quedar apuntando a la persona. El filtro por `status` lo tolera a propósito: es data desordenada, no un bloqueo.

**Sin `select('*')`,** aunque sea sobre tablas de IT: la regla es del directorio, y enumerar columnas es lo que impide que una columna sensible futura de `assets` viaje sin querer.

- [x] **Step 3: `getProcesosAbiertos()` para IT**

Sin alcance de RRHH: la usa el portal de IT, que tiene sus propios permisos. Devuelve lo mínimo —persona, tipo, fecha objetivo, avance del carril de IT— porque IT no necesita ver el carril de RRHH y no tiene por qué recibirlo.

---

### Task 5: Las acciones ✅

**Files:**
- Create: `lib/rrhh/procesos-actions.ts`, `lib/rrhh/procesos-actions.test.ts`

- [x] **Step 1: `iniciarProceso(employeeId, tipo, fechaObjetivo)`**

Guard primero, `canCreate` y alcance. Copia las tareas activas de la plantilla. Si ya hay uno abierto **no crea el segundo**: devuelve el que existe, con un mensaje que lo diga. El índice único es la red; esto es la puerta, para que el caso normal no llegue como un error de base de datos.

`fechaObjetivo` es la **fecha de ingreso que RRHH capturó en el alta**, no la de hoy. Es el dato que hoy IT escucha por WhatsApp, y todo el carril de IT existe para que llegue escrito.

**Se cablea con la Task 2:** cuando el alta viene con la casilla marcada, el mismo camino que crea la persona inicia su proceso y materializa la solicitud a IT. Es la frase de MPL hecha código: *"el onboarding tiene fecha de inicio en RRHH, y de ahí también se hace la solicitud a IT para asignación de equipo y licencias"*.

El orden es persona → proceso → tickets, y se elige por cómo falla: si se corta después de crear la persona, queda alguien en el padrón sin proceso, que se ve y se arregla con un clic. Al revés no hay a quién colgarle el proceso.

- [x] **Step 2: `materializarTickets(procesoId)`**

Exige `canTicket` —el permiso que la matriz ya reserva para esto desde el Incremento 0— y crea un `ticket` por cada tarea de clase `ticket` del carril de IT que no tenga uno. `type` según la plantilla (`acceso` o `equipo`), `employee_id` puesto, y **el título y la descripción llevan la fecha objetivo**: es como IT se entera del ingreso real sin que nadie le escriba por WhatsApp.

**Idempotente por construcción:** solo crea tickets para tareas con `ticket_id` nulo, y escribe el `ticket_id` inmediatamente después de cada creación. Un reintento a media máquina no duplica trabajo en la cola de IT. Es la misma disciplina del `upsert` de ausencias, con otra herramienta: acá no hay unique que la garantice, así que la garantiza el orden.

- [x] **Step 3: `completarTarea(tareaId, notas)`**

Solo tareas de clase `declarativa`. Una `derivada` se rechaza con el motivo — "esta tarea se comprueba contra el inventario, no se marca" — y una de clase `ticket` también: se cierra cerrando el ticket. Guarda quién y cuándo.

- [x] **Step 4: `cerrarProceso(procesoId)` — la compuerta**

Recalcula bloqueos **desde la base** en el momento de cerrar, nunca desde lo que la pantalla traía. Entre que se pintó la pantalla y el clic pudo pasar cualquier cosa; es el mismo motivo por el que la aprobación de vacaciones revalida el saldo en vez de confiar en el número con el que se pidió.

Si hay bloqueos, no cierra y devuelve la lista con montos. **Ningún permiso lo salta.**

- [x] **Step 5: Cierre del hallazgo §4-ter de `PENDIENTES.md`**

Al completar un offboarding, `estado_laboral` pasa a `'inactivo'` junto con `status`. Hoy la baja de IT deja el estado fino de RRHH en `'activo'` — dos columnas diciendo cosas distintas de la misma persona. Verificado contra la base en el cierre del Incremento 2, y este es el incremento al que le toca.


**Cómo quedaron (Tasks 4 y 5)**

- `lib/rrhh/procesos-server.ts` trae los datos y llama al motor; el cálculo sigue viviendo en el módulo puro. El semáforo de la lista y el del detalle salen de la **misma** función: calcularlos distinto en dos pantallas es como empiezan a discrepar.
- **`getRealidad` lanza si el inventario no se pudo leer.** No es paranoia: "sin equipos asignados" es exactamente lo que desbloquea una baja, así que un error de red se leería como "ya devolvió todo". Mismo criterio que el padrón, que lanza en vez de devolver lista vacía.
- **El estado del ticket llega por join** (`ticket:tickets(status,number)`), no guardado. Es lo que hace que reabrir un ticket reabra la tarea sola.
- **La vista para IT solo manda el carril de IT.** Que el contrato esté firmado o el alta del IHSS haya salido no es asunto de IT: lo que no se necesita, no se manda. Misma disciplina que el cortafuegos de compensación.
- `iniciarProceso` **asegura la checklist también cuando el proceso ya existía**. Si la copia se cortó a medio camino la primera vez, el segundo intento la completa en vez de dejar un proceso con media checklist para siempre.
- `materializarTickets` es idempotente **por el orden**, no por un unique: `tickets` no tiene ninguna restricción que impida crear dos iguales, así que se crea el ticket y se escribe `ticket_id` inmediatamente después, tarea por tarea. Un reintento a media máquina retoma en la primera sin ticket.
- `completarTarea` acepta **solo declarativas**, y rechaza las otras dos con el motivo — no con un "no se puede". La base además lo impide para las derivadas: esto es la puerta y el CHECK es la red.
- `cerrarProceso` **recalcula desde la base** y da de baja a la persona **antes** de cerrar el proceso. Y escribe `estado_laboral: 'inactivo'` junto con `status`, que cierra el hallazgo §4-ter del Incremento 2, con `end_date` = la fecha **real** de salida y no la de hoy que escribe `confirmOffboarding`.
- Se agregó `desmarcarTarea`: una casilla que no se puede desmarcar es una trampa.

**Un ajuste a la migración que salió de escribir la materialización.** La copia de la plantilla no traía `ticket_type`, así que al materializar no había forma de saber si el ticket era de acceso o de equipo — y consultarlo en la plantilla en ese momento habría roto el "se copia, no se referencia": un cambio de plantilla en 2027 haría que un proceso de 2026 materializara con el tipo nuevo.

Se agregó la columna a la copia, con un `alter table ... if not exists` para quien ya hubiera corrido la migración. Y el CHECK se saca de la definición en línea y se pone con nombre propio en un bloque `do`, para que **el esquema quede idéntico se haya llegado por instalación limpia o por el ALTER** — dos CHECK equivalentes con nombres distintos según el camino es la diferencia que confunde al comparar entornos. Los dos caminos verificados contra un Postgres real: misma lista de seis restricciones.

**El flujo completo, probado contra la base.** Una baja con dos equipos y una licencia asignados: el bloqueo reporta **L 36,500 en equipo y L 8,400 al año en licencias**. Se retira el equipo extraviado del inventario y deja de bloquear —quedando la fila apuntando a la persona, que es data desordenada y no un pendiente—, se devuelve el resto, y el cierre deja las tres columnas de la persona coherentes con la fecha real de salida. Después se puede abrir un proceso nuevo: la recontratación funciona.

Las siete mutaciones que probé a mano rompen siete tests distintos, entre ellas las dos que más importan: que cerrar confíe en lo que trajo la pantalla, y que se invierta el orden de las dos escrituras.

---

### Task 6: La conexión con IT Manager ✅

Es el "no se reescribe, se conecta". El cambio en IT Manager tiene que ser pequeño y evidente.

**Files:**
- Modify: `lib/it-manager/actions.ts`, `components/it-manager/offboarding-wizard.tsx`

- [x] ~~**Step 1: Que el ticket resuelto cierre la tarea**~~ **Resuelto por el motor (Task 3), sin escritura.**

El motor **deriva** la tarea del estado del ticket en vez de guardar una copia de ese estado, así que IT no tiene que avisar nada al resolver: la tarea se ve completa porque el ticket lo está. Reabrir el ticket reabre la tarea sola.

Lo que queda de este step es una consulta, no una acción: `getProceso` une `tickets` para traer `ticket_estado`. Va en la Task 4.

- [x] **Step 2: Que `confirmOnboarding` y `confirmOffboarding` refresquen el proceso**

No hay transacciones, así que el orden importa y se elige por **cómo falla**: primero lo real (asignar o liberar el equipo, la licencia), después el proceso. Si falla lo segundo, el proceso muestra pendiente algo que ya se hizo — visible y corregible al recalcular, porque las tareas que importan son derivadas. Al revés quedaría un semáforo en verde sobre trabajo que no ocurrió.

- [x] **Step 3: IT deja de crear empleados**

Es la mitad de la decisión de MPL que toca código ajeno, y **solo se hace cuando la Task 2 está verificada**.

Hoy hay dos caminos que crean personas desde IT:

| Dónde | Qué pasa a ser |
|---|---|
| `onboarding-wizard.tsx:88` — el formulario del paso 1 | Se reemplaza por elegir un **proceso abierto** o una persona del padrón. El wizard deja de crear y se dedica a lo suyo: equipo y licencias. |
| `employees-view.tsx:352` — el botón "nuevo" de la lista | Se quita. La lista queda de consulta y edición, con un enlace a `/portales/rrhh/colaboradores` para dar de alta. |

`createEmployee` queda sin llamadores y **se elimina**, no se deja muerta: una acción de servidor sin llamadores sigue siendo un endpoint HTTP que crea empleados sin fecha de ingreso ni capa organizacional. Dejarla "por si acaso" es dejar abierta la puerta que este cambio viene a cerrar.

`updateEmployee` y `deleteEmployee` **se quedan**. IT sigue corrigiendo el correo o el usuario de red de alguien, y sigue pudiendo borrar — la cascada por las diez tablas satélite está probada contra un Postgres real. Lo que cambia es quién da de alta, no quién administra.

- [x] **Step 4: El aviso en el wizard de offboarding**

Cuando el técnico desmarca algo, el paso de resumen le dice **qué se va a quedar asignado y cuánto cuesta al año**. No lo bloquea —desmarcar puede ser legítimo, un equipo extraviado se reporta distinto— pero deja de ser invisible. Y lo que quede sin devolver aparece como bloqueo en el proceso de RRHH, que es donde tiene consecuencia.

Mismo criterio que el solapamiento del calendario: mostrar donde se decide, no prohibir desde lejos.


**Cómo quedó**

**El Step 2 también se encogió, por el mismo motivo que el Step 1.** El plan pedía que `confirmOnboarding` y `confirmOffboarding` "refrescaran el proceso". Con las tareas derivadas del inventario no hay nada que refrescar: asignar un equipo ya satisface `equipo_asignado` la próxima vez que alguien lea el proceso. Lo único que hacía falta era **revalidar la ruta de RRHH**, o su pantalla mostraría un bloqueo que ya no existe. Dos steps del plan reducidos a un join y a una línea de `revalidatePath`: es el retorno de haber derivado en vez de guardar.

**IT dejó de crear empleados.** Los dos caminos:

- El paso 1 del wizard ahora arranca desde los **onboardings en curso de RRHH**, con la fecha de ingreso real y qué falta del carril de IT — el "IT sabe la fecha y no la escucha por WhatsApp" de §4.2. Debajo queda el selector del padrón completo, para el caso de asignarle equipo a alguien que ya trabaja acá.
- El botón "+ Nuevo Usuario" de la lista pasó a ser un **enlace al alta de RRHH**. Quitarlo sin decir dónde quedó el alta habría sido peor que dejarlo.

`createEmployee` se eliminó, y `ModalMode` perdió el valor `'create'` — se saca del **tipo** y no solo del formulario, para que el compilador cace cualquier camino que vuelva a intentar crear desde ahí.

**El aviso del wizard de offboarding.** Lo que el técnico desmarca se calcula de **lo que la persona tiene menos lo seleccionado**, nunca de lo que se va a mandar — calcularlo de lo enviado es lo que hacía el error invisible. El resumen dice qué se queda asignado, con su serie y su costo anual, y cuánto va a seguir pagando la empresa. No bloquea: desmarcar puede ser legítimo, y lo que quede sin devolver va a aparecer como bloqueo en el proceso de RRHH, que es donde tiene consecuencia. Mismo criterio que el solapamiento del calendario — mostrar donde se decide, no prohibir desde lejos.

**El test que sostiene la decisión.** `lib/rrhh/esquema.test.ts` comprueba ahora que en **todo el repo haya un solo `insert` sobre `employees`**. Las comprobaciones por archivo son útiles, pero esta es la que cierra la puerta: recorre `lib`, `components` y `app`. Verificada agregando un `createEmployee` "temporal" en IT — falla con la lista de archivos que insertan.

Una decisión así se erosiona sola: alguien necesita crear a alguien rápido, agrega un formulario provisional, y la fecha de ingreso vuelve a viajar por WhatsApp. El test la sostiene para que no dependa de que alguien recuerde por qué se tomó.

---

### Task 7: La pantalla de procesos en RRHH ✅

**Files:**
- Create: `app/portales/rrhh/procesos/page.tsx`, `app/portales/rrhh/procesos/[id]/page.tsx`, `components/rrhh/procesos-view.tsx`, `components/rrhh/proceso-detalle-view.tsx`
- Modify: `app/portales/rrhh/layout.tsx`, `lib/navegacion.ts`

- [x] **Step 1: La lista** con el semáforo por carril, la fecha objetivo y los días que faltan. Los bloqueados arriba.

- [x] **Step 2: El detalle** — los dos carriles lado a lado. Cada tarea dice **cómo se cierra**: la derivada muestra contra qué se comprueba, la de ticket enlaza a su ticket con su estado y su SLA, la declarativa tiene el botón.

- [x] **Step 3: El panel de bloqueos**, con la lista exacta de qué falta devolver y el valor de compra al lado, como pide §4.3. Es lo que RRHH va a mirar antes de liquidar, y en el Incremento 5 es lo que la liquidación va a leer.

- [x] **Step 4: Iniciar un proceso** desde la ficha del colaborador, que es donde RRHH ya está trabajando cuando contrata o da de baja.

---

### Task 8: El semáforo en IT Manager ✅

**Files:**
- Modify: `app/portales/it-manager/onboarding/page.tsx`, `app/portales/it-manager/offboarding/page.tsx`

- [x] **Step 1: Los procesos abiertos que vienen de RRHH**, arriba de cada wizard: quién, la fecha real de ingreso o salida, y qué falta del carril de IT. Es el "IT sabe la fecha de ingreso real" de §4.2.

- [x] **Step 2: Del proceso al wizard.** Elegir un proceso abierto arranca el wizard con esa persona ya seleccionada. Nada más: el wizard sigue siendo el wizard.


**Cómo quedaron (Tasks 7 y 8)**

`/portales/rrhh/procesos` con la lista y `/procesos/[id]` con el detalle. Los dos son componentes de servidor salvo el detalle, que necesita las acciones.

- **La lista pinta el estado DERIVADO**, no la columna `estado`: si alguien le reasignó una licencia a una persona después de cerrar su baja, la lista lo dice. Y el **monto retenido va en la lista**, no solo en el detalle — "1 bloqueo" se ignora, "L 36,500 sin devolver" hace que alguien entre. Arriba, la suma de todo lo retenido por bajas que nadie terminó de cerrar.
- **El detalle son los dos carriles lado a lado**, y cada tarea dice **cómo se comprobó** — no solo si está hecha. Es lo que separa esto de una checklist: una derivada muestra contra qué se midió ("2 equipos siguen asignados"), una de ticket enlaza al suyo con su estado, y solo la declarativa tiene botón.
- **La leyenda de las tres clases** está en la pantalla. No es decoración: la primera pregunta que va a aparecer es "¿por qué esta tarea no tiene botón?".
- **El panel de bloqueos** lleva la lista exacta con serie y valor de compra, como pide §4.3 — y **la salida escrita**: si un equipo se extravió, se retira del inventario con su motivo. Sin esa frase el bloqueo parece un callejón sin salida y alguien va a pedir que se le quite.
- **El botón de cerrar se apaga con el motivo al lado.** Un botón apagado sin explicación se lee como que el sistema está roto.
- Se agregó `cancelarProceso` con motivo obligatorio, y `desmarcarTarea`: una casilla que no se puede desmarcar es una trampa.
- **Iniciar un proceso desde la ficha**, que es donde RRHH ya está cuando contrata o da de baja. Va en la página y no dentro de `FichaView`: la ficha es una pantalla de consulta con pestañas y meterle un formulario la obligaría a conocer algo que no le toca. La baja pide la **fecha de salida real**, no la de hoy.
- Iniciar exige `canCreate` **y alcance total**, igual que el alta: una jefatura tiene `canCreate` para las solicitudes de su equipo, no para mover la cola de IT.

**La Task 8 ya estaba hecha.** Sus dos steps —los procesos abiertos arriba de cada wizard, y que elegir uno arranque el wizard con la persona seleccionada— se implementaron en la Task 6, porque era el mismo cambio: para que el wizard dejara de crear personas había que darle de dónde elegirlas. Se marca cerrada sin trabajo nuevo en vez de inventar una pantalla que ya existe.

**Un test que corregí por overclaiming.** Escribí uno que decía proteger "que el motivo del cierre esté a la vista", y al romperlo a propósito —cambiando la condición del bloque del mensaje por `false`— **seguía pasando**: el string `!proceso.cierre.ok` sigue apareciendo en el `disabled`. Un grep confirma que las piezas existen, no que estén cableadas a la condición correcta.

Lo reescribí para que afirme solo lo que verifica —que el `disabled` usa el resultado del servidor y no un booleano local, que sí se rompe— y dejé escrito en el propio test qué NO cubre y dónde se verifica: mirando la pantalla, en el recorrido de `PENDIENTES.md`.

---

### Task 9: Verificación y cierre ✅

- [x] La tríada. Probar la migración contra un Postgres real, incluida la cascada de `deleteEmployee` con las tres tablas nuevas y el índice único parcial. Recorrido de no-regresión de IT Manager con foco en tickets, onboarding y offboarding. Actualizar `PENDIENTES.md`.

- [x] **Lo que hay que comprobar por el cambio de dirección del padrón**, que es lo más delicado de este incremento:
  - Que **exista un solo camino** para crear un empleado. Un test estructural que falle si `createEmployee` reaparece, o si algún componente de `components/it-manager/` vuelve a insertar en `employees`. Es el mismo tipo de guarda que `lib/rrhh/esquema.test.ts` puso sobre las columnas sensibles: la decisión la sostiene una prueba, no la memoria de quien la tomó.
  - Que el alta de RRHH escriba las seis columnas organizacionales y la fecha de ingreso, contra un Postgres real.
  - Que el correo duplicado responda con la ficha existente y no con un `23505`.
  - Que ningún camino del portal quede sin forma de dar de alta antes de quitarle la suya a IT — se verifica en ese orden, y se despliega en ese orden.

---

## Preguntas abiertas

1. ~~**¿Quién puede cerrar un proceso de baja con bloqueos?**~~ **Resuelta al escribir el plan.** Nadie, y no hace falta una excepción: `assets.status` ya admite `'retired'`, así que el equipo extraviado o robado se retira del inventario con su motivo y deja de bloquear. La salida existe y es una que queda registrada. Ver Task 4 Step 2.
2. **¿La checklist estándar de MPL es la que trae el seed?** El seed va a ser una propuesta razonable (contrato, IHSS, RAP, inducción, correo, equipo, licencias, accesos). La checklist real la tiene RRHH en la cabeza y hay que sentarse a escribirla — es media hora que ahorra que la pantalla nazca con tareas que nadie hace y sin las que sí.
3. ~~**¿El proceso de onboarding lo inicia RRHH siempre?**~~ **Resuelta por MPL:** sí. *"IT debe alimentarse de los empleados de RRHH; el onboarding tiene fecha de inicio en RRHH y de ahí también se hace la solicitud a IT, para asignación de equipo y licencias."* IT deja de crear personas (Task 6 Step 3) y RRHH gana el alta que hoy no tiene (Task 2). Consecuencia de orden: la Task 2 va antes que la Task 6, o el portal se queda sin forma de contratar.
4. **¿Cuánto antes de la fecha de ingreso se inicia el proceso?** De eso depende que el correo esté listo el primer día. No es una decisión de código —el sistema no la impone— pero sí de qué avisar y cuándo, y conviene escribirla antes de que la primera persona llegue sin equipo.

**La tríada:** 523 pruebas en 32 archivos, `tsc --noEmit` exit 0, `npm run build` exit 0. Diez rutas de RRHH y las diez de IT Manager compilando. Línea base al cerrar el Incremento 2: 422 pruebas — el Incremento 3 sumó 101.

**Las DIEZ migraciones desde cero contra un Postgres 16.** Base restaurada al esquema previo a RRHH, las diez aplicadas en orden, **tres pasadas completas sin un error**. Sobre esa instalación limpia:

- **17 tablas** `rrhh_*`, todas con RLS activo y **cero políticas**, todas con grant a `service_role`.
- **`employees` sigue en 19 columnas y cero sensibles** — la premisa del cortafuegos intacta después de diez migraciones.
- **`tickets` sigue en 16 columnas y ninguna de proceso.** El vínculo vive del lado de RRHH, como se prometió.
- Los 5 roles en el orden correcto de `created_at`, con `colaborador` último.
- Los tres triggers sobre `employees` conviven en el orden que dice su nombre.
- La plantilla con sus 17 tareas, sin duplicar en tres pasadas.
- `rrhh_proceso_tareas` con **seis** restricciones y ninguna duplicada — el esquema queda idéntico se haya llegado por instalación limpia o por el `ALTER`.

**`deleteEmployee` de IT Manager sigue funcionando, ahora con la cascada de DOS niveles.** Una persona con filas en las trece tablas satélite se borra con un `delete` plano: se van las once directas y también las **siete tareas del proceso**, que cuelgan de `rrhh_procesos` y no de `employees`. El catálogo de plantillas queda intacto. Sin un error de clave ajena.

**Dieciocho restricciones probadas una por una, por código de salida**, sobre la instalación limpia: el correo duplicado y el duplicado de capitalización, el correo con guion bajo que un `ilike` habría confundido, las cuatro combinaciones del índice único parcial (incluida la recontratación, que **sí** se acepta), las cinco de la tarea derivada que no se marca, la idempotencia de la aprobación de vacaciones, que `'incapacidad'` no puede ser una solicitud —la base coincide con `TipoSolicitable`—, `jefe_id` apuntándose a sí mismo, y el `RESTRICT` de una empresa en uso.

**Lo que queda para el recorrido manual** está en `PENDIENTES.md` §7-quater y §8-quater. Los dos puntos que ninguna prueba automática cubre, y por qué:

1. **Resolver un ticket en IT y ver la tarea cumplida en RRHH sin que nadie la marque** — y reabrirlo y verla volver a pendiente. Es la prueba de punta a punta de lo derivado, y cruza dos portales y una base real.
2. **Que el motivo del cierre esté renderizado junto al botón apagado.** El test verifica que el dato llega a la vista; que esté pintado se comprueba mirando. Está dicho en el propio test.

---

## Cierre del Incremento 3

Nueve tareas, nueve cerradas. Lo que el módulo hace hoy que no hacía antes:

| | |
|---|---|
| **El padrón** | Se escribe en RRHH, con fecha de ingreso. IT lo consume. Un test comprueba que hay **un solo** `insert` sobre `employees` en todo el repo. |
| **El proceso** | Dos carriles, checklist copiada de una plantilla editable sin desplegar. Un solo proceso abierto por persona y tipo. |
| **El avance** | **Derivado**, no declarado. Una tarea derivada no se puede marcar ni desde la app ni desde la base. |
| **El carril de IT** | Tickets reales con los `type` que IT ya usa, su SLA sin cambios, y la fecha objetivo escrita en el ticket. |
| **La compuerta** | Una baja no se cierra con equipo sin devolver o licencias sin revocar, con el monto a la vista. Ningún permiso la salta. |
| **La salida honesta** | El equipo extraviado se retira del inventario con su motivo. Deja de bloquear porque dejó de existir. |
| **El semáforo** | Compartido: RRHH ve el avance de los dos carriles, IT ve el suyo y la fecha real. |

**Tres cosas que este incremento descubrió y arregló, que no estaban en el plan:**

1. El UNIQUE de `employees.email` **distingue mayúsculas** — dos fichas de la misma persona, antigüedad partida en dos, y el vínculo del portal apuntando a una de las dos. Cerrado con un índice sobre `lower(btrim(email))`.
2. La copia de la plantilla no traía `ticket_type`, así que al materializar no se sabía si el ticket era de acceso o de equipo. Agregado a la copia, no consultado en la plantilla — que habría roto el "se copia, no se referencia".
3. El hallazgo §4-ter del Incremento 2: el offboarding dejaba `estado_laboral` en `'activo'`. Ahora se escribe junto con `status`, y `end_date` toma la fecha **real** de salida y no la de hoy.

**Y dos correcciones a mis propios tests**, las dos por medir lo que no decían medir: el recorte del SQL que colaba `'ticket'` como clave derivada, y el test de la pantalla que "protegía" el motivo del cierre y seguía pasando con el mensaje apagado. Los dos reescritos para afirmar solo lo que verifican.

**Lo que sigue pendiente y no depende de código:** los feriados móviles de 2026 y 2027 (`PENDIENTES.md` §2-ter) y la checklist real de MPL (§5-quater). Y **la pregunta abierta 4** sigue abierta: con cuánta antelación se inicia un onboarding. No es una decisión de código —el sistema no la impone— pero de ella depende que el correo esté listo el primer día.
