# RRHH Incremento 3 (Onboarding y offboarding unificados) — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el alta y la baja de una persona dejen de ocurrir dos veces. RRHH inicia el proceso, el carril de IT se materializa como tickets reales en la cola que IT ya usa, los dos portales ven el mismo semáforo, y **una baja no se puede cerrar mientras haya equipo sin devolver o licencia sin revocar**.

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

### Task 1: La migración

**Files:**
- Create: `supabase/migrations/20260823000000_rrhh_procesos.sql`

- [ ] **Step 1: `rrhh_plantilla_tareas` — la checklist como DATO**

`tipo_proceso` (`onboarding` | `offboarding`), `carril` (`rrhh` | `it`), `clase` (`derivada` | `ticket` | `declarativa`), `clave` (identificador estable, p. ej. `equipos_devueltos`), `titulo`, `descripcion`, `orden`, `obligatoria`, `bloquea_cierre`, `ticket_type` (`acceso` | `equipo`, solo para las de clase `ticket`), `activo`.

En tabla y no en código por el mismo principio del spec que rige los parámetros legales: RRHH va a querer agregar "entregar carné" sin un despliegue. Unique por `(tipo_proceso, clave)`.

Seed de la checklist estándar de las dos clases de proceso. Las de clase `derivada` llevan claves que el motor conoce —`equipos_devueltos`, `licencias_revocadas`, `equipo_asignado`, `licencias_asignadas`— porque cada una necesita su propia consulta; el motor rechaza una clave derivada que no sepa comprobar en vez de darla por buena.

- [ ] **Step 2: `rrhh_procesos`**

`employee_id`, `tipo`, `estado` (`abierto` | `bloqueado` | `completado` | `cancelado`), `fecha_objetivo` (el ingreso real o la salida), `iniciado_por_email`, `cerrado_el`, `notas`.

**Índice único parcial:** un solo proceso ABIERTO por persona y tipo.

```sql
create unique index if not exists rrhh_procesos_uno_abierto
  on rrhh_procesos (employee_id, tipo)
  where estado in ('abierto', 'bloqueado');
```

Parcial y no `unique (employee_id, tipo)` a secas: una persona puede ser recontratada y tener un segundo onboarding años después. Lo que no puede es tener dos abiertos a la vez — eso son dos semáforos contradictorios de la misma cosa.

- [ ] **Step 3: `rrhh_proceso_tareas`**

`proceso_id`, y **copia** de la plantilla: `carril`, `clase`, `clave`, `titulo`, `orden`, `obligatoria`, `bloquea_cierre`. Más el estado propio: `completada`, `completada_el`, `completada_por_email`, `ticket_id` (referencia nullable a `tickets`, `on delete set null`), `notas`.

**Se copia, no se referencia.** Cambiar la plantilla mañana no puede reescribir la historia de un proceso que ya corrió — es el mismo principio del snapshot inmutable de la planilla. Unique por `(proceso_id, clave)`.

`ticket_id` va acá y no un `proceso_tarea_id` en `tickets`: la dependencia nueva vive en el módulo nuevo.

- [ ] **Step 4: RLS, grants, índices, y probar contra un Postgres real**

RLS con cero políticas y `grant` a `service_role`, como las catorce tablas anteriores. Índices por `employee_id` y por `proceso_id`. Y las mismas comprobaciones del cierre del Incremento 2: idempotencia en tres pasadas, y que `deleteEmployee` de IT Manager siga borrando en cascada con las tablas nuevas colgando.

**Verificar además** que el índice único parcial hace lo que dice: dos procesos abiertos del mismo tipo se rechazan, pero uno completado más un nuevo abierto se aceptan.

---

### Task 2: El motor puro

Es la lógica que decide si un proceso está listo, y la que no se puede equivocar sin que alguien pague licencias de más.

**Files:**
- Create: `lib/rrhh/procesos.ts`, `lib/rrhh/procesos.test.ts`

- [ ] **Step 1: Los tests que fallan primero**

Casos obligatorios del semáforo: proceso sin tareas; todas completas; una obligatoria pendiente; una no obligatoria pendiente (no bloquea, sí baja el porcentaje); una `bloquea_cierre` pendiente. Del bloqueo: un equipo aún asignado; una licencia aún asignada; los dos; ninguno. De la clase `derivada`: una clave que el motor no conoce.

- [ ] **Step 2: `avance(tareas)` → el semáforo**

Devuelve `{ total, completadas, pendientes, obligatoriasPendientes, porcentaje, porCarril }`. Puro, sin fechas ni IO.

El porcentaje cuenta **todas** las tareas y los bloqueos solo las obligatorias: son dos preguntas distintas ("cuánto falta" y "se puede cerrar") y juntarlas en un número haría que agregar una tarea opcional pareciera un retroceso.

- [ ] **Step 3: `bloqueos(realidad)` → por qué NO se puede cerrar**

Recibe lo que la realidad dice —equipos aún asignados con su valor de compra, licencias aún asignadas con su costo anual— y devuelve la lista de bloqueos con su motivo y su monto. No recibe las tareas: **un bloqueo no se calcula de una casilla.**

Devuelve monto porque es lo que hace que alguien actúe: "3 pendientes" se ignora, "L 45,000 en equipo sin devolver y L 18,000 al año en licencias" no. Es el mismo criterio del aviso de vencimiento de vacaciones.

- [ ] **Step 4: `estadoDerivado(tareas, bloqueos)` y `puedeCerrar(...)`**

`abierto` mientras falte algo, `bloqueado` si hay bloqueos, `completado` cuando no falta nada. `puedeCerrar` devuelve el resultado discriminado del repo (`{ ok: true } | { ok: false, error }`) con el motivo escrito para que se pueda mostrar tal cual — no un booleano que obligue a la pantalla a redactar la explicación.

- [ ] **Step 5: `comprobarDerivada(clave, realidad)`**

Cada clave derivada tiene su comprobación, en una tabla `Record<ClaveDerivada, (r: Realidad) => boolean>` escrita entera, para que el compilador exija la fila al agregar una clave. Una clave que no esté en la tabla **no se da por cumplida**: se reporta como no comprobable. Dar por buena una comprobación que no existe es el fallo silencioso de este módulo.

---

### Task 3: Consultas y alcance

**Files:**
- Create: `lib/rrhh/procesos-server.ts`

- [ ] **Step 1: `getProcesos(alcance, filtros)` y `getProceso(alcance, id)`**

Con `aplicarAlcance(q, alcance, 'employee_id')` y columnas enumeradas, como todo `lib/rrhh/`. Una jefatura ve los procesos de su equipo; un colaborador, el suyo.

- [ ] **Step 2: `getRealidad(employeeId)` — la consulta que sostiene el bloqueo**

Lee `assets` (asignados a la persona, con `purchase_price`) y `license_assignments` con su licencia (con el costo anual). Es la única lectura de tablas de IT Manager que hace RRHH, y va acá y no en `lib/it-manager/` porque el consumidor es el motor de procesos.

**La condición exacta del bloqueo por equipo, y por qué:**

```
assigned_to_id = <persona>  AND  status <> 'retired'
```

`assets.status` ya admite `'retired'` (verificado en `20240101000000_init.sql:32`), y esa es la salida honesta para el equipo extraviado o robado: **el equipo deja de estar pendiente porque dejó de existir, con su motivo en `notes` y su rastro en el inventario — no porque alguien apretó un botón para saltarse el bloqueo.** Por eso el filtro excluye `retired` y no `assigned_to_id`: dar de baja el activo es un acto registrado en IT Manager, con nombre y fecha, y limpiar `assigned_to_id` a mano no lo es.

Como IT Manager no limpia `assigned_to_id` al retirar un activo, un equipo retirado puede quedar apuntando a la persona. El filtro por `status` lo tolera a propósito: es data desordenada, no un bloqueo.

**Sin `select('*')`,** aunque sea sobre tablas de IT: la regla es del directorio, y enumerar columnas es lo que impide que una columna sensible futura de `assets` viaje sin querer.

- [ ] **Step 3: `getProcesosAbiertos()` para IT**

Sin alcance de RRHH: la usa el portal de IT, que tiene sus propios permisos. Devuelve lo mínimo —persona, tipo, fecha objetivo, avance del carril de IT— porque IT no necesita ver el carril de RRHH y no tiene por qué recibirlo.

---

### Task 4: Las acciones

**Files:**
- Create: `lib/rrhh/procesos-actions.ts`, `lib/rrhh/procesos-actions.test.ts`

- [ ] **Step 1: `iniciarProceso(employeeId, tipo, fechaObjetivo)`**

Guard primero, `canCreate` y alcance. Copia las tareas activas de la plantilla. Si ya hay uno abierto **no crea el segundo**: devuelve el que existe, con un mensaje que lo diga. El índice único es la red; esto es la puerta, para que el caso normal no llegue como un error de base de datos.

- [ ] **Step 2: `materializarTickets(procesoId)`**

Exige `canTicket` —el permiso que la matriz ya reserva para esto desde el Incremento 0— y crea un `ticket` por cada tarea de clase `ticket` del carril de IT que no tenga uno. `type` según la plantilla (`acceso` o `equipo`), `employee_id` puesto, y **el título y la descripción llevan la fecha objetivo**: es como IT se entera del ingreso real sin que nadie le escriba por WhatsApp.

**Idempotente por construcción:** solo crea tickets para tareas con `ticket_id` nulo, y escribe el `ticket_id` inmediatamente después de cada creación. Un reintento a media máquina no duplica trabajo en la cola de IT. Es la misma disciplina del `upsert` de ausencias, con otra herramienta: acá no hay unique que la garantice, así que la garantiza el orden.

- [ ] **Step 3: `completarTarea(tareaId, notas)`**

Solo tareas de clase `declarativa`. Una `derivada` se rechaza con el motivo — "esta tarea se comprueba contra el inventario, no se marca" — y una de clase `ticket` también: se cierra cerrando el ticket. Guarda quién y cuándo.

- [ ] **Step 4: `cerrarProceso(procesoId)` — la compuerta**

Recalcula bloqueos **desde la base** en el momento de cerrar, nunca desde lo que la pantalla traía. Entre que se pintó la pantalla y el clic pudo pasar cualquier cosa; es el mismo motivo por el que la aprobación de vacaciones revalida el saldo en vez de confiar en el número con el que se pidió.

Si hay bloqueos, no cierra y devuelve la lista con montos. **Ningún permiso lo salta.**

- [ ] **Step 5: Cierre del hallazgo §4-ter de `PENDIENTES.md`**

Al completar un offboarding, `estado_laboral` pasa a `'inactivo'` junto con `status`. Hoy la baja de IT deja el estado fino de RRHH en `'activo'` — dos columnas diciendo cosas distintas de la misma persona. Verificado contra la base en el cierre del Incremento 2, y este es el incremento al que le toca.

---

### Task 5: La conexión con los wizards de IT

Es el "no se reescribe, se conecta". El cambio en IT Manager tiene que ser pequeño y evidente.

**Files:**
- Modify: `lib/it-manager/actions.ts`, `components/it-manager/offboarding-wizard.tsx`

- [ ] **Step 1: Que el ticket resuelto cierre la tarea**

Donde IT resuelve un ticket, si ese ticket es el `ticket_id` de una tarea, la tarea queda completa. Una sola función exportada desde `lib/rrhh/procesos-server.ts` que IT llama: la lógica de RRHH se queda en RRHH.

- [ ] **Step 2: Que `confirmOnboarding` y `confirmOffboarding` refresquen el proceso**

No hay transacciones, así que el orden importa y se elige por **cómo falla**: primero lo real (asignar o liberar el equipo, la licencia), después el proceso. Si falla lo segundo, el proceso muestra pendiente algo que ya se hizo — visible y corregible al recalcular, porque las tareas que importan son derivadas. Al revés quedaría un semáforo en verde sobre trabajo que no ocurrió.

- [ ] **Step 3: El aviso en el wizard de offboarding**

Cuando el técnico desmarca algo, el paso de resumen le dice **qué se va a quedar asignado y cuánto cuesta al año**. No lo bloquea —desmarcar puede ser legítimo, un equipo extraviado se reporta distinto— pero deja de ser invisible. Y lo que quede sin devolver aparece como bloqueo en el proceso de RRHH, que es donde tiene consecuencia.

Mismo criterio que el solapamiento del calendario: mostrar donde se decide, no prohibir desde lejos.

---

### Task 6: La pantalla de procesos en RRHH

**Files:**
- Create: `app/portales/rrhh/procesos/page.tsx`, `app/portales/rrhh/procesos/[id]/page.tsx`, `components/rrhh/procesos-view.tsx`, `components/rrhh/proceso-detalle-view.tsx`
- Modify: `app/portales/rrhh/layout.tsx`, `lib/navegacion.ts`

- [ ] **Step 1: La lista** con el semáforo por carril, la fecha objetivo y los días que faltan. Los bloqueados arriba.

- [ ] **Step 2: El detalle** — los dos carriles lado a lado. Cada tarea dice **cómo se cierra**: la derivada muestra contra qué se comprueba, la de ticket enlaza a su ticket con su estado y su SLA, la declarativa tiene el botón.

- [ ] **Step 3: El panel de bloqueos**, con la lista exacta de qué falta devolver y el valor de compra al lado, como pide §4.3. Es lo que RRHH va a mirar antes de liquidar, y en el Incremento 5 es lo que la liquidación va a leer.

- [ ] **Step 4: Iniciar un proceso** desde la ficha del colaborador, que es donde RRHH ya está trabajando cuando contrata o da de baja.

---

### Task 7: El semáforo en IT Manager

**Files:**
- Modify: `app/portales/it-manager/onboarding/page.tsx`, `app/portales/it-manager/offboarding/page.tsx`

- [ ] **Step 1: Los procesos abiertos que vienen de RRHH**, arriba de cada wizard: quién, la fecha real de ingreso o salida, y qué falta del carril de IT. Es el "IT sabe la fecha de ingreso real" de §4.2.

- [ ] **Step 2: Del proceso al wizard.** Elegir un proceso abierto arranca el wizard con esa persona ya seleccionada. Nada más: el wizard sigue siendo el wizard.

---

### Task 8: Verificación y cierre

- [ ] La tríada. Probar la migración contra un Postgres real, incluida la cascada de `deleteEmployee` con las tres tablas nuevas y el índice único parcial. Recorrido de no-regresión de IT Manager con foco en tickets, onboarding y offboarding. Actualizar `PENDIENTES.md`.

---

## Preguntas abiertas

1. ~~**¿Quién puede cerrar un proceso de baja con bloqueos?**~~ **Resuelta al escribir el plan.** Nadie, y no hace falta una excepción: `assets.status` ya admite `'retired'`, así que el equipo extraviado o robado se retira del inventario con su motivo y deja de bloquear. La salida existe y es una que queda registrada. Ver Task 3 Step 2.
2. **¿La checklist estándar de MPL es la que trae el seed?** El seed va a ser una propuesta razonable (contrato, IHSS, RAP, inducción, correo, equipo, licencias, accesos). La checklist real la tiene RRHH en la cabeza y hay que sentarse a escribirla — es media hora que ahorra que la pantalla nazca con tareas que nadie hace y sin las que sí.
3. **¿El proceso de onboarding lo inicia RRHH siempre?** §4.2 dice que RRHH crea el expediente y eso genera el proceso. Pero hoy IT también crea empleados desde su wizard, y esa vía seguiría sin generar proceso. Las dos opciones son que el alta de IT también inicie el proceso, o que la de IT quede como la vía rápida sin proceso. La primera es más consistente; la segunda respeta que IT a veces crea a alguien que RRHH todavía no contrató formalmente.
4. **¿Cuánto antes de la fecha de ingreso se inicia el proceso?** De eso depende que el correo esté listo el primer día. No es una decisión de código —el sistema no la impone— pero sí de qué avisar y cuándo, y conviene escribirla antes de que la primera persona llegue sin equipo.
