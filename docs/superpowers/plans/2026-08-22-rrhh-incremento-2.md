# RRHH Incremento 2 (Vacaciones y ausencias) — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que RRHH deje de llevar las vacaciones en Excel: saldo por antigüedad calculado desde el Código del Trabajo, solicitudes con aprobación de jefatura, calendario de ausencias, y el registro de ausencias que la planilla del Incremento 5 va a consumir.

**Architecture:** Una sola tabla de solicitudes para todo lo que se aprueba, una sola bandeja para la jefatura. El saldo no se guarda como número: se **deriva** de los períodos de servicio menos lo tomado, para que no exista un contador que pueda quedar desincronizado de los hechos. Los días hábiles y los feriados son lógica pura y datos, nunca constantes en el código.

**Tech Stack:** Next.js 15 (App Router, Server Components y server actions), TypeScript, Supabase, Tailwind con tokens Merlin, lucide-react, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md` (§9 Incremento 2, §8 marco legal, §12 demo de Legadmi)

**Depende de:** Incrementos 0 y 1, ya implementados y con sus siete migraciones aplicadas en la nube. Reutiliza `diasVacacionesPorAntiguedad` y `antiguedad` de `lib/rrhh/organigrama.ts`, que ya calculan el derecho del artículo 346.

## Global Constraints

Heredadas y vigentes: rama `claude/hr-module-brainstorm-7kw9dg`, nunca `main`; commits como `MPL Soporte Tecnico <soportetecnico@mpl.hn>`; todo en español; tokens Merlin; migraciones idempotentes aplicadas a mano; `supabase/schema.sql` no se toca; nada bajo `app/api/rrhh/*`; `select('*')` prohibido en `lib/rrhh/`; toda server action llama al guard antes de tocar la base; verificación con `npm test`, `npx tsc --noEmit` y `npm run build`, **nunca `npm run lint`**.

**Línea base a preservar:** al cerrar el Incremento 1 eran **273 tests** y `tsc --noEmit` exit 0.

Y estas, propias de este incremento:

- **Los feriados son DATOS, no código.** Ver §"La decisión de los feriados" abajo. Ninguna fecha de feriado se calcula con un algoritmo dentro del código.
- **El saldo se deriva, no se almacena.** No hay una columna `dias_disponibles` que alguien pueda actualizar mal. El saldo es una función de los períodos y de las ausencias aprobadas, y se calcula al leer. Un contador denormalizado es la forma más común de que un módulo de vacaciones empiece a mentir.
- **Nada de compensación entra en este incremento.** Las vacaciones pagadas y el descuento por permiso sin sueldo son cálculo de planilla: Incremento 5. Acá se registra el hecho (cuántos días, de qué tipo), no su valor en lempiras.
- **Toda fecha se maneja como texto ISO `YYYY-MM-DD`**, igual que en documentos y antigüedad. El orden alfabético es el cronológico y eso elimina los errores de zona horaria. La fecha de referencia la calcula siempre el servidor.
- **`rrhh_ausencias` es el contrato con el Incremento 5.** Es lo que la planilla va a leer para saber qué descontar. Su forma se diseña pensando en ese consumidor, no solo en la pantalla de hoy.

### La decisión de los feriados

Los feriados nacionales de Honduras se dividen en dos clases:

- **Fijos:** 1 de enero, 14 de abril (Día de las Américas), 1 de mayo (Día del Trabajo), 15 de septiembre (Independencia), 25 de diciembre.
- **Móviles:** Semana Santa (jueves, viernes y sábado, que dependen de la Pascua) y la **Semana Morazánica**, que el Decreto 130-2014 creó consolidando los feriados del 3, 12 y 21 de octubre en una sola semana.

**Los móviles NO se calculan en código.** Dos razones:

1. La regla exacta de la Semana Morazánica no se puede afirmar con certeza desde aquí, y un feriado mal calculado descuenta un día de vacaciones que no corresponde — un error que el colaborador nota y que erosiona la confianza en el módulo entero.
2. Es exactamente el mismo principio que el spec ya fijó para la planilla: **parámetros versionados en tabla, nunca constantes en el código**. Un algoritmo de Pascua enterrado en un `.ts` es una constante disfrazada.

Así que van en `rrhh_feriados`, una fila por fecha y por año, con un seed de los fijos hasta 2030 y **los móviles pendientes de cargar**. La pantalla avisa cuando un año no tiene feriados cargados, en vez de calcular días hábiles con datos incompletos y no decir nada.

---

### Task 1: La migración

**Files:**
- Create: `supabase/migrations/20260822000003_rrhh_vacaciones.sql`

- [ ] **Step 1: `rrhh_feriados`**

`fecha date primary key`, `nombre`, `tipo` (`fijo` | `movil`), `anio` generado o índice por año. La PK es la fecha: un feriado es una fecha, y eso impide duplicarlo por descuido.

Seed de los cinco fijos de 2026 a 2030. Los móviles **no** se siembran: se cargan a mano y hay una consulta de verificación que dice qué años están incompletos.

- [ ] **Step 2: `rrhh_periodos_vacaciones`**

Un período por año de servicio: `employee_id`, `numero` (1, 2, 3…), `desde`, `hasta`, `dias_derecho`, `dias_iniciales` (lo que venía del Excel), `vence_el`, `cerrado`.

`dias_iniciales` existe para la carga inicial: es el saldo que traía la persona del Excel, y va **separado** de `dias_derecho` para que siempre se pueda distinguir lo que el sistema calculó de lo que se importó. Sin esa separación, un error de importación se vuelve indistinguible de un error de cálculo.

Unique por `(employee_id, numero)`.

- [ ] **Step 3: `rrhh_solicitudes` — una sola tabla**

`tipo` (`vacaciones`, `permiso_con_sueldo`, `permiso_sin_sueldo`, `home_office`), `estado` (`borrador`, `pendiente`, `aprobada`, `rechazada`, `cancelada`), `desde`, `hasta`, `dias_habiles`, `motivo`, `solicitante_email`, `aprobador_email`, `resuelto_el`, `resolucion`.

Una tabla y no una por tipo: es **una sola bandeja de aprobación** para la jefatura, un solo motor de estados y un solo lugar donde auditar quién aprobó qué. Misma lección que `lib/reclamos/estados.ts`.

`dias_habiles` se guarda calculado y no se recalcula al leer: los feriados de un año pueden cargarse después, y una solicitud ya aprobada no puede cambiar de días retroactivamente. Es el mismo principio del snapshot de la planilla.

- [ ] **Step 4: `rrhh_ausencias` — el contrato con la planilla**

`employee_id`, `tipo`, `fecha` (una fila por DÍA, no un rango), `solicitud_id` opcional, `periodo_id` opcional, `origen` (`solicitud` | `directa`).

**Una fila por día** y no un rango: es lo que la planilla necesita para preguntar "cuántos días de permiso sin sueldo cayeron en esta quincena", que es una pregunta sobre un período de pago que puede cortar un rango por la mitad. Con rangos, esa consulta requiere aritmética de intersección en cada corrida.

Unique por `(employee_id, fecha, tipo)`: la misma persona no puede tener dos veces el mismo tipo de ausencia el mismo día.

- [ ] **Step 5: RLS, grants, índices, y probar contra un Postgres real**

Como en los incrementos anteriores: RLS con cero políticas, `grant` a `service_role`, y verificar con SQL —no razonando— la idempotencia, los unique, y que `deleteEmployee` de IT Manager siga funcionando con las tablas nuevas colgando.

---

### Task 2: Días hábiles y feriados

Es la lógica que más se puede equivocar y la que más vale testear: aritmética de fechas con exclusiones.

**Files:**
- Create: `lib/rrhh/habiles.ts`, `lib/rrhh/habiles.test.ts`

- [ ] **Step 1: Los tests que fallan**

Casos obligatorios: un solo día; un rango que empieza y termina el mismo día hábil; un rango entero de fin de semana (0 días); un rango que cruza un fin de semana; un feriado en medio; un feriado que cae en sábado (no descuenta dos veces); cruce de mes; cruce de año; `desde > hasta` (0, no negativo); año bisiesto.

- [ ] **Step 2: `contarDiasHabiles(desde, hasta, feriados)`**

Cuenta días hábiles inclusivos, excluyendo sábados, domingos y las fechas del conjunto de feriados. El conjunto entra por parámetro: la función no sabe de dónde salen los feriados y por eso es pura.

- [ ] **Step 3: `expandirDias(desde, hasta, feriados)`**

Devuelve la lista de fechas hábiles del rango. Es lo que alimenta las filas de `rrhh_ausencias` — una por día.

- [ ] **Step 4: `aniosSinFeriados(desde, hasta, feriadosCargados)`**

Devuelve los años del rango que **no** tienen feriados cargados. Es lo que permite que la pantalla avise en vez de calcular con datos incompletos. Sin esto, una solicitud de enero de 2027 contaría los feriados de 2027 como inexistentes y daría más días hábiles de los reales.

---

### Task 3: El motor de saldo

**Files:**
- Create: `lib/rrhh/saldo.ts`, `lib/rrhh/saldo.test.ts`

- [ ] **Step 1: Los períodos que le corresponden a alguien**

`periodosDe(fechaIngreso, hoy)` genera un período por año de servicio cumplido, cada uno con sus días de derecho según el artículo 346 —reutilizando `diasVacacionesPorAntiguedad`— y su fecha de vencimiento.

- [ ] **Step 2: El saldo, derivado**

`calcularSaldo(periodos, ausencias, hoy)` devuelve, por período: derecho, tomado, vencido, disponible. Y un total.

**No hay ninguna columna de saldo en la base.** El saldo es esta función. Un contador almacenado es la forma más común de que un módulo de vacaciones empiece a mentir: alguien corrige una ausencia a mano, el contador no se enteró, y a partir de ahí los dos números discrepan sin que nadie sepa cuál es el bueno.

- [ ] **Step 3: El vencimiento**

El Código del Trabajo limita la acumulación. La regla exacta (cuántos períodos se pueden acumular antes de perderse) **es una pregunta abierta para el contador** — se implementa parametrizable con un valor por defecto documentado, no cableada.

- [ ] **Step 4: Tests de los casos que importan**

Alguien con menos de un año (0 días); exactamente un año; varios períodos acumulados; un período parcialmente tomado; un período vencido; una solicitud que cruza dos períodos.

---

### Task 4: La carga de saldos iniciales

**Es el hueco que el demo de Legadmi reveló y que bloqueaba este incremento.** Sin esto, el día uno el saldo está mal para las 45 personas.

**Files:**
- Create: `app/portales/rrhh/vacaciones/carga/page.tsx`, `components/rrhh/carga-saldos-view.tsx`, `lib/rrhh/carga-saldos.ts` + test

- [ ] **Step 1: Conciliación, no importación a ciegas**

La pantalla muestra, por colaborador: lo que **el sistema calcula** desde su fecha de ingreso, lo que **RRHH dice** que tiene en el Excel, y la **diferencia**. RRHH confirma o corrige fila por fila.

Importar el Excel sin conciliar sería peor que capturar a mano: un error de importación quedaría indistinguible de un cálculo correcto, y nadie volvería a revisarlo.

- [ ] **Step 2: Lo importado queda marcado**

Va a `dias_iniciales`, separado de `dias_derecho`. Siempre se puede responder "¿este número lo calculó el sistema o vino del Excel?".

---

### Task 5: Solicitudes y bandeja de aprobación

**Files:**
- Create: `lib/rrhh/solicitudes.ts`, `lib/rrhh/solicitudes-actions.ts`, `lib/rrhh/estados-solicitud.ts` + tests, `app/portales/rrhh/vacaciones/page.tsx`, `components/rrhh/solicitudes-view.tsx`

- [ ] **Step 1: La máquina de estados, pura y testeada**

`transicionesValidas(estado)` y `puedeTransicionar(de, a, perms)`. Modelada como `lib/reclamos/estados.ts`. Reglas: solo `pendiente` se aprueba o rechaza; una `aprobada` solo se cancela; nadie aprueba su propia solicitud —**ni siquiera un admin**, porque eso es control interno y no un permiso.

- [ ] **Step 2: Aprobar es un acto con consecuencias**

Aprobar una solicitud **materializa las ausencias**: una fila por día hábil en `rrhh_ausencias`. En la misma acción, no en dos — igual que el movimiento al cambiar un salario. Si no, existiría una solicitud aprobada que la planilla no ve.

- [ ] **Step 3: Validar contra el saldo al aprobar, no solo al solicitar**

Entre solicitar y aprobar puede haber pasado otra solicitud. Se revalida en la aprobación, que es el momento en que el saldo se compromete.

- [ ] **Step 4: La bandeja**

Filtra por el alcance: una jefatura ve las de su equipo. Con el aviso de años sin feriados cargados de la Task 2.

---

### Task 6: Calendario de ausencias ✅

**Files:** `components/rrhh/calendario-view.tsx`, `lib/rrhh/calendario.ts` + test

- [x] **Step 1: Quién está fuera y cuándo**, por sede y departamento, con el alcance aplicado. Es lo que evita aprobar tres vacaciones simultáneas en un equipo de cuatro.
- [x] **Step 2: El solapamiento como dato, no como prohibición.** La pantalla lo muestra al aprobar; no lo bloquea. Cuántas personas pueden faltar a la vez es una decisión de la jefatura, no una regla que el sistema deba imponer.

**Cómo quedó**

- `lib/rrhh/calendario.ts` es puro: los feriados entran como conjunto y el "hoy" como parámetro. Fechas como texto ISO, meses como `YYYY-MM`, aritmética en UTC.
- La rejilla se arma en el servidor y el mes viaja en la URL (`?mes=2026-09`), así que el enlace se comparte y abre en el mes correcto. Un `mes` inválido cae al mes de hoy en vez de romper.
- La consulta pide el **rango visible** (semanas completas de lunes a domingo), no el mes: si trajera solo el mes, la última semana de agosto se vería vacía al mirar septiembre y eso se lee como "no falta nadie". La invariante está en un test — toda ausencia del rango visible aparece exactamente una vez en la rejilla.
- El resumen de cobertura agrupa por `departamento_id`, no por el nombre: dos departamentos homónimos en sedes distintas son equipos distintos. El dato que importa no es el total de días-persona sino el **pico** — treinta días repartidos no son un problema, cuatro el mismo martes sí.
- El paso 2 quedó donde se decide: la bandeja calcula el solapamiento de cada pendiente en el servidor (una sola consulta para todas) y lo muestra en la fila y, más grande, en el diálogo de aprobación. Ningún camino lo convierte en validación, y hay un test estructural que lo fija: `solicitudes-actions.ts` no importa `./calendario`.
- De paso se unificó el vocabulario de tipos de ausencia en `estados-solicitud.ts` (`TIPOS_AUSENCIA`, `TIPOS_SOLICITABLES`, `TIPO_AUSENCIA_META`, `metaTipoAusencia`), con un test estructural que lo compara contra el CHECK de la migración. Un tipo desconocido se pinta en gris con su nombre crudo en vez de desaparecer.
- `getAusenciasDelRango` ahora falla fuerte por encima de 5000 filas en vez de truncar: un calendario recortado se ve idéntico a uno completo.

**Sin migración.** El calendario solo lee `rrhh_ausencias` y `employees`; no hay SQL que correr.

---

### Task 7: Autoservicio del colaborador ✅

- [x] **Step 1: Su saldo y su historial**, con alcance `propio`.
- [x] **Step 2: Solicitar.** Es la primera escritura del rol `colaborador`, así que revisar la matriz: hoy tiene `canCreate: false`. **Decisión pendiente** (ver Preguntas abiertas).

**Cómo quedó**

- `/portales/rrhh/mis-vacaciones` — componente de SERVIDOR, sin estado ni acciones. Responde tres preguntas: cuántos días tengo, cuáles se me vencen, y qué pedí. No lleva formulario: el de `/vacaciones` ya funciona con alcance `propio` y duplicarlo serían dos validaciones del mismo dato en dos lugares.
- La pregunta abierta 2 quedó resuelta desde el Incremento 2: `colaborador` tiene `canCreate: true` y las DOS vías están abiertas —él desde el portal y RRHH por él— porque hay gente que va a usar el portal y gente que va a pedirlo de palabra.
- Sirve a **todos los roles**, no solo al colaborador: una jefatura y quien administra RRHH también tienen vacaciones. Un usuario sin fila en el padrón (una cuenta de servicio, un contador externo) ve una explicación, no una pantalla en cero — cero se leería como "no te corresponden vacaciones".
- **`proximoVencimiento`** (`lib/rrhh/saldo.ts`, puro) es la única cifra de la pantalla que sirve para actuar: "tenés 10 días" no apura a nadie, "10 días se vencen el 15 de marzo" sí. La fecha se DERIVA de `PERIODOS_ACUMULABLES` y del cierre del último período — no se inventa — y no avisa cuando no hay días que perder, porque una alarma de cero enseña a ignorar las alarmas.
- **`agruparEnTramos`** (`lib/rrhh/calendario.ts`, puro) junta las ausencias día por día en tramos del mismo tipo. Dos días son del mismo tramo si entre ellos no hay ningún día HÁBIL: el viernes y el lunes siguiente son el mismo permiso, y partirlos sería un artefacto de guardar una fila por día. Hay una invariante en test: los tramos suman exactamente las filas que entraron.
- El formulario de `/vacaciones` ahora dice el saldo disponible — pero solo cuando el alcance llega a **una** persona. Para una jefatura o para RRHH, que eligen a quién, "tu saldo" sería el saldo de la persona equivocada.

**Deuda pagada de paso: el saldo se leía en dos lugares.** La consulta vivía dentro de `solicitudes-actions.ts` como helper privado y esta pantalla necesitaba la misma. Se extrajo a `lib/rrhh/saldo-server.ts` (`getSaldo`, `getDisponible`) y las acciones pasan por ahí; hay un test estructural que lo fija. De paso, la nueva lectura **respeta `periodo_id`** cuando viene: la anterior seleccionaba la columna y la descartaba, así que una imputación futura se habría ignorado en silencio.

**Bug real encontrado y corregido:** el selector de colaborador del formulario miraba `puedeEditar`. Una jefatura tiene `canCreate: true` con `canEdit: false` y alcance `equipo`, así que caía en la rama del campo fijo y **registrar la solicitud de cualquiera de su equipo la creaba a nombre de `colaboradores[0]`** — el primero por orden alfabético — sin ningún error, con las fechas correctas y la persona equivocada. El criterio correcto no es el permiso sino el alcance: si alcanza a una persona no hay nada que elegir, si alcanza a varias hay que elegir tenga `canEdit` o no. Con test de regresión.

---

### Task 8: Verificación y cierre ✅

- [x] La tríada. Probar la migración contra un Postgres real. Recorrido de no-regresión de IT Manager. Actualizar `PENDIENTES.md`.

**La tríada:** 422 pruebas en 29 archivos, `tsc --noEmit` exit 0, `npm run build` exit 0 con siete rutas de RRHH. Línea base al cerrar el Incremento 1: 273 pruebas — el Incremento 2 sumó 149.

`tsc` volvió a cachar algo que vitest dejó pasar: una bandera `s` de expresión regular que no existe con `target: ES2017`. Es la tercera vez en este módulo, y confirma que las dos comprobaciones son necesarias y no redundantes.

**Contra un Postgres 16 real.** Se levantó un clúster desechable, se restauró el esquema previo a RRHH y se aplicaron **las nueve migraciones desde cero**. Lo que se probó y el resultado está en `PENDIENTES.md` §5-ter; lo esencial:

- Idempotencia: **tres pasadas** completas, cero errores.
- 14 tablas `rrhh_*`, todas con RLS activo y **cero políticas**, todas con grant a `service_role`.
- Los 5 roles en el orden correcto de `created_at`, `colaborador` último.
- **`deleteEmployee` de IT Manager sigue funcionando:** un empleado con filas en las diez tablas satélite se borra con un `delete` plano y arrastra las 15 filas en cascada, sin un error de clave ajena. Era el riesgo real de colgarle nueve migraciones a `employees`.
- Las restricciones se probaron **una por una y por código de salida**, no mirando la salida: los dos `unique`, los CHECK de tipo/estado/origen, la PK de feriados, `jefe_id` apuntándose a sí mismo, el `RESTRICT` de una empresa en uso, y que al borrar a un jefe los subordinados y su departamento sobrevivan sin jefe.
- La base **coincide con el compilador** en algo que se descubrió por separado: `'incapacidad'` no puede ser una solicitud. El CHECK de `rrhh_solicitudes` lo rechaza y `TipoSolicitable` no lo admite.
- La idempotencia de la aprobación: reinsertar la misma ausencia falla, con `on conflict do nothing` no — que es de lo que depende reintentar una aprobación a medio camino.

**Se corrigió un falso positivo propio.** En el Incremento 1 reporté que el CHECK de banda salarial de `rrhh_puestos` "no disparaba". Era mentira: la tabla estaba vacía y el UPDATE tocaba cero filas. Reprobado con datos, rechaza `max < min` tanto en insert como en update.

**La premisa del cortafuegos, ahora en un test.** Todo `lib/rrhh/compensacion.ts` protege lo que RRHH lee, pero `lib/it-manager/queries.ts` hace `select('*')` sobre `employees` en cinco lugares y ahí no hay lista de columnas que filtrar. Lo único que impide que un técnico de IT vea un salario es que el salario **no esté** en `employees` — y eso no lo sostenía ningún tipo ni ninguna consulta, lo sostenía el esquema. Un `alter table employees add column salario_base` en una migración futura habría roto el cortafuegos **sin tocar una línea de TypeScript**, y todo habría seguido compilando. `lib/rrhh/esquema.test.ts` lee las migraciones y falla si aparece una columna sensible; se verificó agregando `salario_base` a propósito.

**Hallazgos nuevos, en `PENDIENTES.md` §4-ter:** el offboarding de IT no toca `estado_laboral` (le toca al Incremento 3); borrar una solicitud dejaría sus ausencias huérfanas (hoy no pasa, el flujo cancela); y la banda salarial de los puestos existe en la base sin pantalla que la exponga.

**Reportado sin corregir, fuera de alcance:** `lib/reclamos/adjuntos.ts:42` tiene el mismo error de saneo que ya se corrigió en `lib/rrhh/documentos.ts:68` — reproducido, `'../../etc/passwd'` produce un path con barras de más. Detalle y corrección propuesta en `PENDIENTES.md` §6-ter.

---

## Cierre del Incremento 2

Ocho tareas, ocho cerradas. Lo que el módulo hace hoy que no hacía antes:

| | |
|---|---|
| **Saldo** | Derivado del artículo 346, nunca almacenado. No existe una columna que alguien pueda actualizar mal. |
| **Días hábiles** | Lógica pura con los feriados como datos. Un año sin feriados cargados **bloquea** en vez de contar de más en silencio. |
| **Solicitudes** | Una tabla, una bandeja, una máquina de estados. Nadie resuelve la propia, ni un administrador. |
| **Aprobación** | Materializa las ausencias **antes** de cambiar el estado, para que un fallo a medio camino se auto-cure al reintentar en vez de mentir. |
| **Carga inicial** | Conciliación contra el Excel con detección de desajuste sistemático. No hay importación a ciegas. |
| **Calendario** | Quién está fuera y cuándo, con el solapamiento como dato y no como prohibición. |
| **Autoservicio** | Saldo, vencimientos e historial propios, para todos los roles. |

**Lo que sigue bloqueado y no depende de código:** los feriados móviles de 2026 y 2027 (`PENDIENTES.md` §2-ter). Semana Santa tiene fechas candidatas por confirmar; la Semana Morazánica necesita que MPL diga qué días aplica.

**Preguntas abiertas que quedan:** la 1 (cuántos períodos se acumulan) sigue con `PERIODOS_ACUMULABLES = 2` como valor por defecto documentado, pendiente de confirmar con el contador. La 2 (quién solicita) se resolvió: las dos vías. La 3 son los móviles. La 4 (hábiles o corridos) la va a responder la conciliación de la carga inicial la primera vez que se corra contra el Excel real — si aparece un desajuste sistemático, la respuesta es "corridos".

---

## Preguntas abiertas

1. **¿Cuántos períodos de vacaciones se pueden acumular antes de vencerse?** El Código del Trabajo limita la acumulación pero la regla exacta hay que confirmarla con el contador. Se implementa parametrizable con un valor por defecto documentado.
2. **¿El colaborador solicita, o solicita RRHH por él?** Hoy `colaborador` tiene `canCreate: false` y el spec dice "autoservicio de consulta". Pero una solicitud de vacaciones es el caso de autoservicio más natural que existe. Si se abre, es un cambio de una línea en el seed — y conviene decidirlo antes de acostumbrar a nadie al flujo contrario.
3. **Los feriados móviles de 2026 en adelante.** Semana Santa y Semana Morazánica: hay que cargarlos. ¿Quién los confirma?
4. **¿Las vacaciones se piden en días hábiles o corridos?** El artículo 346 habla de días hábiles y este plan asume eso, pero vale confirmar cómo lo lleva MPL hoy en el Excel: si lo lleva en corridos, los saldos importados no van a cuadrar con lo calculado y la conciliación de la Task 4 lo va a mostrar como diferencia sistemática.
