# RRHH Incremento 4 (Incapacidades, asistencia, evaluaciones y disciplina) — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que RRHH deje de llevar en papel y en la cabeza las cuatro cosas que hoy no tienen registro: las incapacidades y su reparto entre empleador e IHSS, la asistencia contra el turno de cada persona, las evaluaciones por período, y las amonestaciones con su constancia escrita.

**Architecture:** La pieza que decide el diseño de la mitad de este incremento es la del demo de Legadmi (§12.4): **la marca cruda y la incidencia aprobada son dos entidades distintas.** El sistema importa del reloj, *propone* una incidencia, y una persona la confirma, la ajusta o la descarta con su justificación. Un motor que descuente automáticamente sería un retroceso frente al Excel actual, no un avance.

**Tech Stack:** Next.js 15 (App Router, Server Components y server actions), TypeScript, Supabase, Tailwind con tokens Merlin, lucide-react, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md` — §7 (modelo de datos: incapacidades, desempeño y disciplina, asistencia), §8 (marco legal: incapacidades, IHSS), §9 Incremento 4, §10 (el riesgo de `rrhh_marcajes`), §12.4 (la marca cruda y la incidencia).

**Depende de:** Incrementos 0 a 3, implementados y con sus diez migraciones aplicadas. Reutiliza `Alcance`, el motor de días hábiles de `lib/rrhh/habiles.ts`, `rrhh_ausencias` como contrato con la planilla, y `rrhh_documentos` para la boleta y la constancia.

**Decisiones de MPL que fijan el alcance:**

- **Hay reloj marcador y exporta archivo.** Cierra la pregunta abierta 3 del spec, que decía que esto "cambia por completo el Incremento 4". Así que la asistencia lleva **importador**, no pantalla de captura diaria.
- **Las cuatro partes, en el orden del spec:** incapacidades → asistencia → evaluaciones → disciplina.

---

## Global Constraints

Heredadas y vigentes: rama `claude/hr-module-brainstorm-7kw9dg`, nunca `main`; commits como `MPL Soporte Tecnico <soportetecnico@mpl.hn>`; todo en español; tokens Merlin; migraciones idempotentes aplicadas a mano; `supabase/schema.sql` no se toca; nada bajo `app/api/rrhh/*`; `select('*')` prohibido en `lib/rrhh/`; toda server action llama al guard antes de tocar la base; verificación con `npm test`, `npx tsc --noEmit` y `npm run build`, **nunca `npm run lint`**.

**Línea base a preservar:** al cerrar el Incremento 3 eran **523 pruebas en 32 archivos** y `tsc --noEmit` exit 0.

Y estas, propias de este incremento:

- **`rrhh_ausencias` sigue siendo el contrato con la planilla.** Una incapacidad no crea un registro paralelo de días: **extiende** la ausencia (§7 del spec lo dice así). El caso —tipo, boleta, médico, reparto— vive en `rrhh_incapacidades`, y sus días se materializan en `rrhh_ausencias` con `tipo = 'incapacidad'`, igual que hace la aprobación de vacaciones. Dos tablas contando los mismos días es la forma más rápida de que la planilla y el expediente discrepen.
- **El sistema PROPONE, una persona decide.** Ninguna incidencia de asistencia se convierte en descuento, falta ni amonestación sin que alguien la confirme con su nombre. Es requisito, no preferencia: el Excel actual tiene a una persona mirando cada caso, y un motor automático sería peor que lo que hay.
- **La marca cruda no se corrige: se interpreta.** `rrhh_marcajes` guarda lo que el reloj dijo, tal cual. Si la marca está mal, lo que se ajusta es la INCIDENCIA, con su justificación — y la marca original sigue ahí. Borrar o editar la marca destruye la única evidencia de lo que realmente pasó.
- **Los días a cargo del empleador y del IHSS son un PARÁMETRO, no un número en el código.** Es la regla del spec §8 y §10.1 para todo lo legal. Ver la sección siguiente.
- **`rrhh_marcajes` va con índice y particionado desde el diseño**, no después. Es el riesgo que el spec §10 nombra: 60 personas × 2 marcajes × 250 días son 30 000 filas al año, y crece para siempre.

### La decisión del reparto empleador / IHSS

El spec §8 dice: *"Primeros días a cargo del empleador, subsidio del IHSS después; maternidad con su propio plazo. Días a cargo de cada parte como parámetro, no como número en el código."*

**Cuántos días son exactamente NO se puede afirmar desde acá con certeza.** Es la misma situación que los feriados móviles del Incremento 2, y se resuelve igual:

1. Se crea `rrhh_parametros_legales` **ahora**, versionada por vigencia, aunque el spec la ubique en el Incremento 5. La necesita este incremento, y adelantarla es más barato que hardcodear un número que después haya que perseguir por el código. El Incremento 5 la extiende con ISR, IHSS, RAP e INFOP.
2. Se siembra la **estructura**, no el valor. Los días de cada parte quedan pendientes de confirmar con el contador.
3. Mientras el parámetro no esté cargado, la pantalla **avisa y no calcula el reparto**. La incapacidad se registra igual —los días, el tipo, la boleta, el médico— porque eso no depende del parámetro; lo que no se muestra es un reparto que el sistema no puede justificar.

Un reparto mal calculado es dinero mal pagado a una persona, y sale plausible. Preferimos no tener el número y decirlo, que tenerlo mal y callarlo.

### Lo que hace falta de MPL para la Task 6

**Un archivo de muestra del reloj**, aunque sea de un solo día. Sin él, el importador se escribiría adivinando el formato, y un importador que interpreta mal las columnas produce incidencias falsas para 45 personas — el peor resultado posible de este incremento. El parser se diseña detrás de un adaptador que **rechaza lo que no reconoce** en vez de suponer, así que el trabajo previo se puede hacer sin el archivo; lo que no se puede es dar por bueno un formato inventado.

---

### Task 1: La migración de incapacidades y parámetros ✅

**Files:**
- Created: `supabase/migrations/20260824000000_rrhh_incapacidades.sql`
- Modified: `lib/rrhh/documentos.ts`, `lib/rrhh/documentos.test.ts`

- [x] **Step 1: `rrhh_parametros_legales` — versionada por vigencia**

`clave`, `valor` (numeric), `unidad`, `vigente_desde`, `vigente_hasta` (nullable = vigente), `nota`, `fuente` (el decreto o artículo). Unique por `(clave, vigente_desde)`.

Versionada y no una fila por clave: recalcular una incapacidad de marzo con el parámetro de agosto daría un número distinto al que se pagó, y el spec §10.1 ya fijó que los parámetros legales se versionan por vigencia para poder **recalcular un período histórico con los parámetros de su época**.

Se siembran las **claves** de los tres tipos de incapacidad con `valor` nulo y una nota que dice qué falta confirmar. Una clave sin valor es lo que hace que la pantalla avise en vez de calcular.

- [x] **Step 2: `rrhh_incapacidades` — extiende la ausencia, no la duplica**

`employee_id`, `tipo` (`enfermedad` | `maternidad` | `riesgo_profesional`), `desde`, `hasta`, `dias_calendario`, `dias_habiles`, `diagnostico`, `medico`, `centro_medico`, `boleta_documento_id` (referencia a `rrhh_documentos`), `estado` (`registrada` | `anulada`), `registrado_por_email`, `notas`.

**NO lleva `dias_empleador` ni `dias_ihss`.** Se derivan del parámetro vigente a la fecha de inicio, con el motor puro de la Task 2. Guardarlos sería el mismo contador denormalizado que el módulo evita en el saldo de vacaciones: el día que el contador confirme el parámetro correcto, las filas viejas mentirían.

- [x] **Step 3: Extender el CHECK de `rrhh_documentos.tipo`**

Hoy admite once tipos y ninguno sirve para la boleta de incapacidad ni para una amonestación. Se agregan `boleta_incapacidad`, `amonestacion` y `evaluacion`, con el patrón idempotente de siempre: `drop constraint if exists` + `add constraint`, no un `alter` que falle en la segunda pasada.

- [x] **Step 4: RLS, grants, índices y probar contra un Postgres real**

Índice por `(employee_id, desde)`. RLS con cero políticas y `grant` a `service_role`. Tres pasadas de idempotencia, y comprobar que `deleteEmployee` de IT Manager sigue borrando en cascada con las tablas nuevas colgando — ya son quince.

#### Cierre de la Task 1

Aplicada tres veces contra un Postgres 16 real, sobre una copia del esquema con las diez
migraciones anteriores: `exit=0` y cero errores en las tres pasadas.

**Lo que se comprobó con datos, no con lectura del SQL.** Es la lección del Incremento 1, donde
reporté un CHECK como "no dispara" cuando lo que pasaba era que la tabla estaba vacía y el UPDATE
tocaba cero filas. Diez comprobaciones, cada una con su fila:

| Se intentó | Resultado |
| --- | --- |
| Un `tipo` de documento inventado | rechazado por `rrhh_documentos_tipo_check` |
| Los tres tipos nuevos (`boleta_incapacidad`, `amonestacion`, `evaluacion`) | aceptados |
| `unidad = 'manzanas'` | rechazada por el CHECK de `unidad` |
| `vigente_hasta` anterior a `vigente_desde` | rechazada |
| Una segunda vigencia ABIERTA de la misma clave | rechazada por el índice único parcial |
| Una vigencia cerrada + una abierta de la misma clave | aceptadas las dos |
| Una incapacidad con `hasta` anterior a `desde` | rechazada |
| `dias_boleta = 0` | rechazado |
| `estado = 'anulada'` sin motivo | rechazada |
| Borrar el empleado con todo colgando | cascada limpia, sin error |

Y las tres cascadas, que son las que se equivocan en silencio: borrar el **documento** deja la
incapacidad viva con `boleta_documento_id` en null; borrar la **incapacidad** se lleva sus tres días
de `rrhh_ausencias` y deja intacto el día que no le pertenecía; borrar el **empleado** limpia todo
en un solo `delete`, que es lo único que hace `deleteEmployee`.

**Que la re-aplicación no pise un valor cargado, comprobado aparte.** Se cargó `valor = 3` en un
parámetro, se volvió a correr la migración entera, y el valor siguió ahí. El `on conflict do nothing`
del sembrado es lo que lo garantiza: una migración idempotente que borra datos cargados no es
idempotente, es destructiva.

#### Tres decisiones que se apartan de lo que decía este plan

**1. `rrhh_incapacidades` NO guarda `dias_calendario` ni `dias_habiles`; guarda `dias_boleta`.**

El plan los listaba como columnas. Es el mismo error que el módulo evita en el saldo de vacaciones,
y acá tiene un motivo concreto y presente: **los feriados móviles de 2026 y 2027 todavía no están
cargados** (PENDIENTES.md §2-ter). Cualquier conteo de días hábiles que se guardara hoy quedaría mal
el día que se carguen, y quedaría mal en silencio, en una tabla donde el número se traduce a dinero.
`dias_calendario` es peor todavía: es `hasta - desde + 1`, aritmética pura sobre dos columnas que ya
están en la fila.

Lo que sí se guarda es `dias_boleta`: **el número que escribió el médico**. Eso no es un cálculo, es
un hecho del documento, y existe precisamente para poder contrastarlo con el conteo del sistema y
que una discrepancia se vea, en vez de que el sistema imponga su número sin decir nada.

**2. `unidad` no es decorativa: el motor la lee, y una que no reconozca la rechaza.**

El plan la mencionaba como columna sin más. Al escribir el sembrado apareció la pregunta que faltaba:
los días del reparto, ¿son calendario o hábiles? Es una segunda incógnita, y la respuesta honesta es
la misma que para el número — **la unidad también es parámetro**. Queda en la fila (`dias_calendario`
en el sembrado), y el motor de la Task 2 tiene que leerla en vez de suponerla. Eso agrega una variante
al resultado discriminado: `'unidad_desconocida'`.

**3. Hacía falta una columna que el plan no había previsto: `rrhh_ausencias.incapacidad_id`.**

Apareció al pensar cómo se anula. Sin la columna, anular tendría que borrar los días por rango de
fechas — y borraría también los de otra incapacidad que comparta un día. Va con `on delete cascade`
y no `set null`: un día con `tipo = 'incapacidad'` cuya incapacidad ya no existe es un día que nadie
puede explicar. Las filas que ya existían quedan en null, y está bien: son las que puso
`registrarAusenciaDirecta` cuando no había ningún caso al que colgarlas.

#### Y una que el plan no pedía: la prueba del espejo

`TIPOS_DOCUMENTO` en `lib/rrhh/documentos.ts` dice "espejo del CHECK … si cambia uno, cambia el otro"
desde el Incremento 1, y hasta hoy eso dependía de que alguien leyera el comentario. Esta migración
es la primera vez que el CHECK cambia, así que se agregó la prueba estructural que lo comprueba: lee
la **última** definición del CHECK en orden de migración —la que rige— y la compara con la lista.

Las dos formas de romper el espejo son distintas y las dos son malas: un tipo en la lista y no en el
CHECK hace que la pantalla lo ofrezca y la base lo rechace al subir el archivo; un tipo en el CHECK y
no en la lista hace que nadie pueda elegirlo.

Probada rompiéndola cuatro veces, y las cuatro la detecta: quitar un tipo del CHECK, quitar un tipo
de la lista, tomar la **primera** definición en vez de la última, y mover `'otro'` del final al
principio.

**Verificación:** 527 pruebas en 32 archivos (eran 523), `npx tsc --noEmit` exit 0, `npm run build`
exit 0.

**Pendiente para MPL:** cargar los tres parámetros cuando el contador los confirme. La migración deja
el `update` escrito en un comentario, listo para pegar en el SQL Editor.

---

### Task 2: El motor puro del reparto y de los días ✅

**Files:**
- Created: `lib/rrhh/incapacidades.ts`, `lib/rrhh/incapacidades.test.ts`

- [x] **Step 1: Los tests que fallan primero**

Casos obligatorios: una incapacidad de un día; una que cruza fin de semana; una que cruza un feriado; una de más días que el tope del empleador; una exactamente en el tope; una de maternidad (su propio plazo); **el parámetro ausente**; el parámetro con vigencia posterior a la fecha de la incapacidad; dos vigencias y la incapacidad en medio.

- [x] **Step 2: `parametroVigente(claves, clave, fecha)`**

Devuelve el parámetro cuya vigencia cubre la fecha, o `null`. Puro, con las fechas como texto ISO. Que devuelva `null` y no un valor por defecto es la decisión: un valor por defecto sería el número inventado que este plan evita.

- [x] **Step 3: `repartir(dias, tipo, parametros, fechaInicio)`**

Devuelve un resultado **discriminado**:

```
| { ok: true; empleador: number; ihss: number; parametro: { valor, unidad, fuente, vigente_desde } }
| { ok: false; motivo: 'sin_parametro'; clave: string }
| { ok: false; motivo: 'unidad_desconocida'; clave: string; unidad: string }
```

La tercera variante salió de la Task 1: la `unidad` del parámetro dice contra qué conteo aplicar el
número, y suponerla sería inventar la mitad de la respuesta. `repartir` recibe los dos conteos y elige
por la unidad; si no la reconoce, lo dice.

La unión discriminada es lo que impide que una pantalla imprima `empleador: 0` cuando lo que pasó es que no hay parámetro. Sin ella, "cero días a cargo del empleador" y "no sé cuántos días" se ven igual — y son cosas muy distintas cuando hay un pago de por medio.

El resultado lleva la **fuente** del parámetro: quien mire un reparto tiene que poder ver de qué decreto salió y desde cuándo rige, sin salir de la pantalla.

- [x] **Step 4: `diasDeIncapacidad(desde, hasta, feriados)`**

Reutiliza `contarDiasHabiles` y `expandirDias` de `lib/rrhh/habiles.ts`. **No se reimplementa nada de calendario:** si esta función contara distinto que el motor de vacaciones, el mismo rango de fechas daría dos números en dos pantallas.

Devuelve además los días **calendario**, que son los que suele contar una boleta médica. Los dos, nombrados distinto, para que nadie confunda uno con otro — y ninguno de los dos se guarda: la Task 1 dejó en la tabla solo `dias_boleta`, el número del médico, para poder contrastarlo.

#### Cierre de la Task 2

44 pruebas nuevas, escritas antes del módulo. 571 en total (eran 527), `npx tsc --noEmit` exit 0.

**`repartir` se niega a dar un número por cinco motivos, no por dos.** El plan preveía
`sin_parametro` y `unidad_desconocida`; los otros tres aparecieron escribiendo los casos, y cada uno
tiene una causa concreta y un arreglo distinto — por eso no se colapsan en un solo error:

| Motivo | Cuándo | Por qué no se puede repartir igual |
| --- | --- | --- |
| `sin_parametro` | La clave no está, o está con `valor` nulo | Es el estado de HOY para los tres tipos |
| `valor_invalido` | El valor cargado no es un entero >= 0 | Se cargan a mano en el SQL Editor y la columna es `numeric`: un `-3` o un `2.5` es un typo a una tecla de distancia, y redondearlo lo esconde |
| `unidad_desconocida` | La unidad no es de días | `porcentaje` y `lempiras` son unidades legítimas de la tabla —el Incremento 5 las usa— y no significan nada para un reparto de días |
| `vigencia_ambigua` | Dos vigencias cubren la fecha | El índice único sólo impide dos vigencias ABIERTAS. Elegir la más reciente sería defendible y sería un número inventado a partir de datos malos |
| `feriados_incompletos` | Unidad en días hábiles y falta un año de feriados | La base del reparto estaría inflada, y el número saldría plausible |

El último tiene una precisión que vale la pena anotar: **dispara sólo cuando cambia el resultado.**
Con la unidad en días calendario los feriados no entran en la cuenta, así que bloquear ahí sería un
falso positivo — y un aviso que sale cuando no hace falta es un aviso que la gente aprende a ignorar.

**Lo que la unión discriminada compra, medido:** un parámetro de **cero días** devuelve `ok: true` con
`patrono: 0`. Sin la unión eso se vería idéntico a "no sé cuántos días paga el patrono". Hay una prueba
dedicada sólo a esa distinción, porque es la que justifica el diseño entero.

#### Dos cosas que se apartan del plan

**1. `parametroVigente` no devuelve `null`: devuelve un estado de tres.** El plan decía "el parámetro
que cubre la fecha, o `null`". Con `null`, "no hay ninguno" y "hay dos solapados" se verían igual, y
el segundo caso necesita un mensaje distinto: uno se arregla cargando el parámetro, el otro
corrigiendo las vigencias.

**2. `diasDeIncapacidad` recibe también `aniosCargados`, y devuelve el aviso adentro del conteo.**
El plan le pasaba sólo los feriados. Que el aviso viaje dentro del `ConteoIncapacidad` es lo que hace
imposible olvidarse de él: `repartir` recibe el conteo entero, así que no hay forma de repartir sin
que el dato esté a mano. Con los feriados móviles de 2026 y 2027 sin cargar, esto no es una
precaución teórica.

**Invariantes con prueba propia**, porque son las que se rompen sin que nadie lo note:

- `fechasHabiles.length === habiles` siempre. La lista es lo que se escribe en `rrhh_ausencias` y el
  número es lo que se le muestra a la gente; si discreparan, la pantalla y la planilla dirían cosas
  distintas.
- `patrono + ihss === base` y ninguno negativo, probado sobre seis valores de parámetro. El mínimo no
  es defensivo: sin él, dos días con un tope de cinco daría `ihss: -3`, y un negativo en una planilla
  es un cobro.
- Un rango invertido da cero en los dos conteos, no un negativo.
- El orden en que llegan las filas de parámetros no cambia cuál se elige.

**`unidad` está tipada como `string`, no como la unión de las cuatro.** Es un dato que cruza la
frontera de la base: tiparlo estrecho le haría creer al compilador que un `switch` es exhaustivo
cuando una migración futura puede agregar un valor. Lo que protege de verdad es que `repartir` rechace
lo que no reconoce.

---

### Task 3: Registrar una incapacidad ✅

**Files:**
- Created: `lib/rrhh/incapacidades-server.ts`, `lib/rrhh/incapacidades-actions.ts` + test, `components/rrhh/incapacidades-view.tsx`, `components/rrhh/incapacidades-de-la-ficha.tsx`, `app/portales/rrhh/incapacidades/page.tsx`
- Modified: `app/portales/rrhh/layout.tsx`, `lib/navegacion.ts`, `app/portales/rrhh/colaboradores/[id]/page.tsx`

- [x] **Step 1: `registrarIncapacidad`**

Guard, `canEdit`, alcance. Crea el caso **y materializa sus días** en `rrhh_ausencias` con `tipo = 'incapacidad'`.

**El orden se elige por cómo falla**, igual que en la aprobación de vacaciones: primero las ausencias, después el caso. Si se corta en medio quedan ausencias registradas sin su caso — visibles, y el reintento las completa porque el `upsert` es idempotente por el `unique (employee_id, fecha, tipo)`. Al revés quedaría un caso que la planilla no ve.

Reutiliza `registrarAusenciaDirecta` o su cuerpo: ya existe desde el Incremento 2 y hace exactamente esta materialización.

- [x] **Step 2: `anularIncapacidad`**

Una incapacidad mal capturada se **anula con motivo**, no se borra: el caso queda con `estado = 'anulada'` y sus días se revierten de `rrhh_ausencias`. Borrar la fila destruiría el rastro de que existió, y una incapacidad registrada por error igual pasó por las manos de alguien.

- [x] **Step 3: La pantalla**

La lista con el reparto al lado de cada caso — o el aviso de que falta el parámetro, con la clave que hay que cargar. Y el formulario de registro, con la boleta subiéndose por el mismo camino de `rrhh_documentos` que ya existe.

- [x] **Step 4: En la ficha del colaborador**

Las incapacidades de la persona en su ficha, junto a lo demás. Es donde RRHH ya está mirando cuando alguien llega con una boleta.

---

#### Cierre de la Task 3

588 pruebas en 34 archivos (eran 571), `npx tsc --noEmit` exit 0, `npm run build` exit 0 con la ruta
`/portales/rrhh/incapacidades` registrada.

#### El orden de las escrituras es al REVÉS de lo que decía el plan, y no por gusto

El plan decía "primero las ausencias, después el caso". **No se puede:** los días llevan
`incapacidad_id` con clave foránea —la columna que la Task 1 agregó— así que no pueden existir antes
que el caso. La base lo impide, y está bien que lo impida: un día de incapacidad que no cuelga de
ningún caso es un día que nadie puede explicar.

Así que el caso va primero, y el riesgo que el plan quería evitar —un caso que la planilla no ve— se
resuelve haciéndolo **visible y reparable** en vez de imposible:

- `getIncapacidades` cuenta los días que el caso tiene de verdad en `rrhh_ausencias` y los compara
  con los que el rango dice que debería tener. La diferencia se pinta como "días incompletos", con
  un aviso agregado arriba de la lista.
- `repararDias` los completa. Es idempotente y seguro de repetir.

Es el mismo patrón que `asegurarChecklist` en los procesos, y el mismo motivo: lo que puede quedar a
medias tiene que poder verse y arreglarse, no depender de que la escritura nunca falle.

**El orden de la ANULACIÓN sí se eligió por cómo falla**, y quedó al contrario: primero los días,
después el estado. Si se corta en medio queda un caso `registrada` sin sus días — que la lista marca
y que reintentar termina. Al revés quedaría un caso `anulada` cuyos días la planilla sigue contando
como ausencia: un error que no se ve y que cuesta dinero. Entre dos formas de fallar, la que se nota.

#### Tres decisiones que el plan no tenía

**1. No se puede registrar una incapacidad que se solape con otra vigente.**

No es una regla inventada: `rrhh_ausencias` tiene `unique (employee_id, fecha, tipo)`, así que dos
casos que compartan un día se pelearían por la misma fila. El segundo quedaría con menos días de los
que le corresponden y marcado como incompleto **para siempre**, porque repararlo significaría
robarle el día al primero. Vale más rechazarlo nombrando el caso que estorba. El solapamiento sólo
mira las **registradas**: una anulada ya devolvió sus días, y bloquear por ella impediría corregir
una captura mala — que es justo para lo que existe la anulación.

**2. NO se escribe en `activity_log`.**

Los procesos de onboarding y offboarding sí lo hacen, porque IT trabaja en ellos. Una incapacidad no:
`activity_log` es el feed que se muestra en IT Manager (`components/it-manager/activity-feed.tsx`,
que rotula por `type` con un fallback al texto crudo), así que una línea que diga "incapacidad por
enfermedad del 3 al 12" pondría un dato de salud delante de una audiencia que no tiene por qué verlo.
La trazabilidad no se pierde: cambia de tabla, a una que el alcance de RRHH protege.

**3. El cortafuegos del diagnóstico.**

El alcance decide qué FILAS; el diagnóstico decide qué COLUMNAS. Es el cortafuegos del salario
aplicado al otro dato sensible que este incremento introduce. Una jefatura necesita saber que alguien
está incapacitado y hasta cuándo —eso es lo que le desarma el equipo esta semana— y no necesita saber
de qué. Lo ven RRHH (alcance sobre todo el padrón) y la propia persona sobre sí misma; una jefatura
no.

La protección está en la lista de columnas del `select`, no en un `if` de la pantalla: un filtro en el
componente lo desarma cualquiera que agregue otro componente después, y **lo que no se pide no puede
filtrarse**. La pantalla recibe además `verDiagnostico`, para poder decir "diagnóstico reservado" en
vez de pintar un vacío — "no lo puedo ver" y "nadie lo escribió" se ven igual y no son lo mismo.

`getIncapacidad` es la excepción y trae la fila entera: no es una lectura de pantalla, es la relectura
que hacen las acciones desde la base antes de escribir.

#### Y una diferencia deliberada con las vacaciones

**Los feriados no bloquean registrar una incapacidad, y sí bloquean crear vacaciones.** No es un
descuido: unas vacaciones **consumen un saldo**, así que un conteo inflado por feriados sin cargar le
roba días a una persona y hay que detenerlo. Una incapacidad no consume nada — es un hecho médico que
ya ocurrió, y negarse a registrarlo porque falta cargar la Semana Morazánica sería peor que
registrarlo con un aviso. El aviso viaja en el conteo, y el reparto sí se niega cuando de verdad
depende de eso (`feriados_incompletos`).

#### Lo que la pantalla dice cuando no puede calcular

Cada uno de los cinco motivos tiene su propio texto, con el nombre de lo que falta y quién lo
arregla, porque cada uno se arregla distinto. Y arriba de la lista hay un aviso agregado que nombra
las **claves exactas** a cargar y para cuántos casos, en vez de repetir "falta el parámetro" en cada
fila.

#### Pruebas estructurales, todas verificadas rompiéndolas

Ocho mutaciones deliberadas, las ocho detectadas: invertir el orden de la anulación; volver a
escribir en `activity_log`; ignorar duplicados al materializar los días; borrar los días por rango de
fechas en vez de por `incapacidad_id`; quitar el `canEdit` de `repararDias`; meter `diagnostico` en la
lista base de columnas; hacer que `columnas()` lo mande siempre; y que `getIncapacidadesDe` pida la
fila entera.

**Lo que NO cubren, anotado en cada prueba:** que el `upsert` adopte de verdad la fila vieja, y que el
`delete` acierte con las filas. Las dos necesitan una base con datos.


> ## ⏸ El bloque de asistencia queda diferido (decisión de MPL, 2026-08-24)
>
> MPL decidió dejar el importador del reloj para después. Eso difiere **las Tasks 4, 5, 6, 7 y 8
> completas**, no sólo la 6, y conviene dejar escrito por qué:
>
> - **Tasks 4 y 5** (la migración y el motor) se podrían escribir hoy, y serían un diseño a ciegas.
>   El particionado de `rrhh_marcajes`, la columna `crudo` y la columna `employees.codigo_reloj`
>   dependen del formato real del archivo y de con qué número el reloj identifica a cada persona.
>   El spec §10 pide particionar desde el diseño precisamente porque rehacerlo después es caro — y
>   eso vale también para acertarle a la primera.
> - **Task 7** (la bandeja) no tiene qué mostrar sin marcas.
> - **Task 8** (horas extra a mano) es lo único que no necesita el reloj, y aun así se difiere: se
>   modela a propósito como una incidencia en `rrhh_incidencias`, la tabla de la Task 4, para usar la
>   misma bandeja, la misma máquina de estados y el mismo alcance. Sacarla aparte significaría
>   diseñar esa tabla igual, sin el archivo, o construirle una segunda cola con sus propias reglas —
>   que es exactamente lo que el plan evita.
>
> **Para retomarlo hace falta:** un archivo de muestra del reloj (aunque sea de un día), saber con qué
> número identifica a cada persona, y los turnos y la tolerancia reales de MPL (pregunta abierta 3).
>
> La **Task 9** no depende de nada de esto y se hace ahora. La Task 1 ya dejó `evaluacion` y
> `amonestacion` admitidos en el CHECK de `rrhh_documentos`.

### Task 4: La migración de asistencia ⏸ DIFERIDA

**Files:**
- Create: `supabase/migrations/20260824000001_rrhh_asistencia.sql`

- [ ] **Step 1: `rrhh_turnos` — sin turno no hay contra qué comparar**

El catálogo: `nombre`, `hora_entrada`, `hora_salida`, `minutos_almuerzo`, `tolerancia_minutos`, `dias_semana` (qué días aplica), `activo`. Más `employees.turno_id` (nullable) para asignarlo.

Es lo que el demo de Legadmi señaló como faltante: una marca sin turno no dice nada. La **tolerancia** es un parámetro del turno y no una constante: cuántos minutos de gracia hay antes de que una llegada sea tarde es política de MPL.

- [ ] **Step 2: `rrhh_marcajes` — la marca CRUDA, con particionado**

`employee_id`, `fecha`, `hora`, `tipo` (`entrada` | `salida`), `origen` (`reloj` | `manual`), `lote_id` (qué importación la trajo), `crudo` (la línea original del archivo, tal cual).

Particionado por año desde el diseño y con índice por `(employee_id, fecha)` — es el riesgo que el spec §10 nombra. Se implementa como tabla particionada por rango sobre `fecha`, con las particiones de 2026 y 2027 creadas, y se documenta cómo se agrega la del año siguiente.

**`crudo` existe para poder auditar el importador.** Cuando una incidencia se vea rara, la pregunta va a ser "¿qué decía el archivo?", y sin esa columna la respuesta es "no sé".

`unique (employee_id, fecha, hora, tipo)`: reimportar el mismo archivo no duplica marcas. Es lo que hace el reintento seguro, igual que el `unique` de las ausencias.

- [ ] **Step 3: `rrhh_lotes_importacion` — de dónde salió cada marca**

`archivo`, `hash`, `importado_por_email`, `filas_leidas`, `filas_aceptadas`, `filas_rechazadas`, `estado`, `detalle_rechazos`.

El `hash` es lo que permite avisar "este archivo ya se importó el martes" en vez de importarlo dos veces en silencio. Y las filas rechazadas se **guardan**: un importador que descarta líneas sin decir cuáles es un importador en el que no se puede confiar.

- [ ] **Step 4: `rrhh_incidencias` — la INTERPRETACIÓN, separada de la marca**

`employee_id`, `fecha`, `tipo` (`llegada_tarde` | `salida_temprana` | `sin_marca_entrada` | `sin_marca_salida` | `ausencia_sin_justificar` | `horas_extra`), `minutos`, `estado` (`propuesta` | `confirmada` | `ajustada` | `descartada`), `minutos_ajustados`, `justificacion`, `resuelto_por_email`, `resuelto_el`, `marcaje_entrada_id`, `marcaje_salida_id`.

Es la entidad de §12.4. La propuesta la hace el motor; el estado lo mueve una persona. `unique (employee_id, fecha, tipo)` para que recalcular no duplique propuestas.

- [ ] **Step 5: RLS, grants y probar contra un Postgres real**

Además de lo de siempre: comprobar que el **particionado funciona** —insertar en 2026 y en 2027 y ver que caen en particiones distintas—, que una fecha fuera de las particiones creadas **falla de forma visible** en vez de perderse, y que el `unique` sobrevive al particionado (en Postgres, un unique sobre una tabla particionada tiene que incluir la clave de partición).

---

### Task 5: El motor puro de la asistencia ⏸ DIFERIDA

**Files:**
- Create: `lib/rrhh/asistencia.ts`, `lib/rrhh/asistencia.test.ts`

- [ ] **Step 1: Los tests que fallan primero**

Casos obligatorios: entrada puntual; entrada dentro de la tolerancia; entrada tarde por un minuto sobre la tolerancia; salida temprana; **falta la marca de entrada**; falta la de salida; **cuatro marcas en un día** (salió a almorzar y marcó); marcas fuera de orden; una marca a medianoche; un día que **no es laborable según el turno**; un día con **ausencia aprobada** (vacaciones, permiso, incapacidad) — que no puede generar incidencia; un feriado; una persona **sin turno asignado**.

- [ ] **Step 2: `evaluarDia(marcas, turno, contexto)`**

Puro. Devuelve las incidencias **propuestas** de un día, o ninguna. `contexto` lleva los feriados y **las ausencias ya aprobadas de esa persona ese día**.

Esa última parte es la que evita el error más obvio y más caro: **proponer "ausencia sin justificar" a alguien que está de vacaciones aprobadas.** Si eso ocurriera una vez, nadie volvería a confiar en la bandeja.

Sin turno asignado no propone nada y lo dice: `sin_turno`. No es lo mismo que "todo en orden", y confundirlos dejaría a media empresa sin control de asistencia sin que nadie lo note.

- [ ] **Step 3: `emparejar(marcas)` — el par entrada/salida**

Con cuatro marcas hay que decidir cuál es la entrada del día y cuál la salida. La regla: **la primera entrada y la última salida**, y las de en medio se guardan como información pero no mueven la incidencia. Es la regla que menos supone: cualquier otra —pares consecutivos, descontar el almuerzo por las marcas— exige saber cosas del turno que el archivo del reloj no dice.

Marcas fuera de orden (una salida antes de la primera entrada) producen una incidencia de **dato inconsistente**, no un cálculo. Es un problema del reloj o del importador, y esconderlo detrás de un número sería peor.

- [ ] **Step 4: `resumirPeriodo(incidencias)`**

Los totales que la planilla del Incremento 5 va a consumir: minutos de llegada tarde confirmados, faltas confirmadas, horas extra aprobadas. **Solo cuenta lo confirmado o ajustado** — una propuesta pendiente no es un hecho, y sumarla haría que el total cambiara solo por el paso del tiempo.

---

### Task 6: El importador del reloj ⏸ DIFERIDA

**Files:**
- Create: `lib/rrhh/importar-marcajes.ts` + test, `lib/rrhh/marcajes-actions.ts`, `components/rrhh/importar-marcajes-view.tsx`, `app/portales/rrhh/asistencia/importar/page.tsx`

**Bloqueada por el archivo de muestra.** Lo de abajo se puede escribir sin él salvo el Step 2, que es el que necesita el formato real.

- [ ] **Step 1: `detectarFormato(texto)` — reconocer o rechazar, nunca suponer**

Devuelve el formato reconocido o `null`. Un archivo que no se reconoce **no se importa**: la pantalla dice qué se esperaba y muestra las primeras líneas de lo que llegó. Adivinar el orden de las columnas es cómo un importador convierte 45 personas puntuales en 45 llegadas tarde.

- [ ] **Step 2: El parser del formato real** — con el archivo de muestra de MPL en la mano, y con ese archivo convertido en caso de test.

- [ ] **Step 3: `conciliarImportacion(marcas, padron)`**

Antes de escribir nada, la pantalla muestra: cuántas marcas trae, de cuántas personas, qué **identificadores del reloj no coinciden con nadie** del padrón, y qué fechas cubre. Es la misma pantalla de conciliación de la carga de saldos del Incremento 2, y existe por el mismo motivo: un error de importación tiene que verse **antes** de escribir, no después.

El vínculo persona ↔ reloj es el punto flojo: el reloj identifica por un número que no es el `employee_id`. Hace falta una columna `employees.codigo_reloj` y una pantalla para mapear los que no cuadren.

- [ ] **Step 4: `importar(lote)` con el hash**

Escribe el lote, después las marcas con `on conflict do nothing`, y al final recalcula las incidencias propuestas del rango importado. Si el hash ya existe, avisa y no reimporta.

---

### Task 7: La bandeja de incidencias ⏸ DIFERIDA

**Files:**
- Create: `lib/rrhh/incidencias-actions.ts` + test, `components/rrhh/incidencias-view.tsx`, `app/portales/rrhh/asistencia/page.tsx`

- [ ] **Step 1: Confirmar, ajustar o descartar** — las tres con justificación obligatoria salvo confirmar sin cambios.

Ajustar guarda `minutos_ajustados` **junto** al valor propuesto, no encima: la pregunta "¿qué dijo el reloj y qué decidió RRHH?" tiene que poder responderse, y con un solo campo se pierde la mitad.

- [ ] **Step 2: La marca original a la vista**, con su hora y su línea cruda. Quien decide tiene que poder ver la evidencia sin salir de la pantalla.

- [ ] **Step 3: Alcance.** Una jefatura ve y resuelve las incidencias de su equipo; RRHH todas. Es el mismo `aplicarAlcance` del resto del módulo.

- [ ] **Step 4: Confirmar en lote lo evidente**, con un aviso de cuántas y de qué tipo. Sin esto, 45 personas × 20 días son cientos de clics y la bandeja se abandona — y una bandeja abandonada es peor que no tenerla.

---

### Task 8: Horas extra de la jefatura ⏸ DIFERIDA

**Files:**
- Modify: `lib/rrhh/incidencias-actions.ts`, `components/rrhh/incidencias-view.tsx`

- [ ] **Step 1: La jefatura carga horas extra** sobre alguien de su equipo, y **pasa por aprobación**. Es el pedido explícito del demo (§12).

Se modela como una incidencia de tipo `horas_extra` en estado `propuesta`, creada por la jefatura en vez de por el motor. Así usa la misma bandeja, la misma máquina de estados y el mismo alcance — en vez de una segunda cola con sus propias reglas.

- [ ] **Step 2: Quien las carga no las aprueba.** Es la misma regla que "nadie resuelve su propia solicitud" del Incremento 2, y por el mismo motivo: son horas que se pagan.

---

### Task 9: Evaluaciones y disciplina ✅

**Files:**
- Created: `supabase/migrations/20260824000001_rrhh_desempeno.sql`, `lib/rrhh/desempeno.ts` + test, `lib/rrhh/desempeno-server.ts`, `lib/rrhh/desempeno-actions.ts` + test, `components/rrhh/evaluaciones-view.tsx`, `components/rrhh/amonestaciones-view.tsx`, `components/rrhh/desempeno-de-la-ficha.tsx`, `app/portales/rrhh/desempeno/page.tsx`
- Modified: `app/portales/rrhh/layout.tsx`, `lib/navegacion.ts`, `app/portales/rrhh/colaboradores/[id]/page.tsx`, `lib/rrhh/documentos-actions.ts`

- [x] **Step 1: `rrhh_evaluaciones` + `rrhh_evaluacion_respuestas`**

Cabecera: `employee_id`, `periodo`, `evaluador_email`, `estado` (`borrador` | `enviada` | `firmada`), `calificacion_global`, `plan_accion`, `firmada_el`. Detalle: una fila por competencia, con su peso y su calificación.

La **firma del colaborador** dentro del portal, como pide el spec: es la trazabilidad de que la vio, y sin ella una evaluación es un documento que nadie puede probar que se entregó.

El catálogo de competencias va en tabla, no en código: cambia por puesto y por año.

- [x] **Step 2: `rrhh_amonestaciones`**

`tipo` (`verbal` | `escrita` | `suspension`), `fecha`, `motivo`, `descargo` (lo que dijo la persona), `documento_id`, `dias_suspension`, `registrado_por_email`.

En Honduras la constancia escrita es lo que sostiene un despido con causa justificada, así que el documento adjunto no es opcional para las de tipo `escrita` y `suspension` — un CHECK lo exige.

El **descargo** existe porque una amonestación sin la versión de la persona es la mitad del expediente, y es la mitad que un juzgado va a pedir.

- [x] **Step 3: Permisos — la pregunta que hay que decidir**

Una jefatura **evalúa** a su equipo, pero hoy `jefatura` no tiene `canEdit`. La propuesta: evaluar exige `canCreate` (que jefatura sí tiene) más el alcance, que la limita a su equipo. Amonestar exige `canEdit` — es RRHH quien la registra, aunque el hecho lo reporte la jefatura. Ver Preguntas abiertas.

- [x] **Step 4: Las dos pantallas**, y las dos en la ficha del colaborador.

---

#### Cierre de la Task 9

646 pruebas en 36 archivos (eran 588), `npx tsc --noEmit` exit 0, `npm run build` exit 0 con la ruta
`/portales/rrhh/desempeno` registrada.

#### La pregunta abierta 4, resuelta — con un agujero que apareció al mirar la matriz

La propuesta del plan era: evaluar con `canCreate` + alcance, amonestar con `canEdit`. Se cumple. Pero
`colaborador` **también** tiene `canCreate` desde el Incremento 2 —para pedir sus vacaciones— con
alcance `propio`, así que exigir sólo eso dejaba que alguien se evaluara y firmara su propia
evaluación.

Se agregan **dos compuertas que ningún permiso salta**, de la misma clase que "nadie aprueba su propia
solicitud":

1. **Nadie se evalúa a sí mismo**, ni un administrador. Y el correo con el que se compara sale del
   PADRÓN, no de la pantalla: recibirlo por parámetro dejaría que el cliente eligiera contra qué se
   compara, que es la forma más simple de saltarse la compuerta.
2. **Sólo el evaluado firma.** Se compara el correo de la sesión con el del padrón; `canEdit` no
   alcanza, y no alcanzar es el punto — una evaluación que el evaluador puede marcar como firmada no
   prueba nada.

#### Dos veces que la pantalla NO rellena un hueco

**No hay etiqueta para la calificación.** Un 4.2 se muestra como "4.2 de 5", nunca como "Destacado".
Un rótulo así es una rúbrica y MPL no la definió; inventarla sería dejar en el expediente de alguien un
veredicto que el sistema se sacó de encima. Lo que sí lleva la pantalla es la leyenda de la escala
(1 = muy por debajo … 5 = muy por encima), que es lo que cualquier formulario de 1 a 5 necesita para
poder llenarse — el significado de la escala, no un veredicto sobre el resultado.

**No hay recomendación de sanción.** `historialDisciplinario` devuelve conteos: los de una ventana
reciente y los históricos, los dos, porque sólo la ventana esconde el antecedente viejo y sólo el
histórico hace que algo de hace seis años pese igual que lo de ayer. La escalada disciplinaria es
política de MPL y no está definida; un umbral inventado acá aparecería como recomendación del sistema
en un expediente que después va a un juzgado.

Es la misma disciplina que los feriados móviles y los días del IHSS, aplicada dos veces más.

#### Un conflicto de esquema encontrado probando, no leyendo

`rrhh_amonestaciones.documento_id` estaba con `on delete set null`, y eso **pelea con el CHECK** que
exige la constancia: al borrar el documento, Postgres intenta poner la columna en null y el CHECK lo
rechaza. El resultado era que la constancia no se podía borrar NUNCA, con un error de constraint que
nadie entiende.

Quedó en `on delete restrict`, que dice lo mismo de frente —la constancia de una amonestación escrita
es la evidencia, no un documento que se borre— y `eliminarDocumento` traduce el `23503` a una frase.
Verificado después el riesgo real del `restrict`: `deleteEmployee` sigue borrando en cascada con una
amonestación escrita y su constancia colgando.

#### Un bug silencioso que encontré antes de commitear

`getEvaluaciones` (la lista) medía el progreso contra el catálogo **general**, y `getEvaluacion` (el
detalle) contra el del **puesto**. Los dos números se veían plausibles, y las consecuencias eran dos:
una competencia de puesto no se podía calificar desde la lista, y el promedio que la lista mostraba
salía de menos competencias de las que correspondían.

Peor: la pantalla tenía un respaldo al catálogo general cuando el de la evaluación venía vacío — y ese
respaldo era justamente lo que hacía que el hueco no se notara.

Arreglado sacando el filtro a una función pura, `aplicablesA(puestoId, todas)`, que usan la lista y el
detalle. Una sola consulta trae el catálogo completo y el filtro corre por fila, en memoria. El
respaldo de la pantalla se eliminó. La prueba que faltaba y ahora existe: **el progreso de una
evaluación es el mismo se mida por lista o por detalle.**

#### Decisiones de alcance y de permisos que conviene que MPL confirme

- **Un borrador no se le muestra al evaluado.** Es la única regla de visibilidad que el alcance no
  expresa solo, y se filtra en la CONSULTA (`alcance.tipo === 'propio'` → `estado <> 'borrador'`), no
  en la pantalla.
- **Una jefatura ve las amonestaciones de su equipo**, por el `aplicarAlcance` de siempre. Si MPL
  prefiere que la disciplina sea sólo de RRHH, es una línea.
- **El descargo lo puede escribir RRHH o la propia persona.** Las dos vías, por el mismo motivo que
  las solicitudes de vacaciones se habilitaron por las dos.
- **Borrar una amonestación exige `canDelete`** — sólo el admin de RRHH. No se "anula" como una
  incapacidad porque no tiene efectos que revertir; lo que tiene es peso en un expediente.

#### Pruebas estructurales, verificadas rompiéndolas

Ocho mutaciones deliberadas sobre las acciones, las ocho detectadas: quitar la compuerta de
`puedeEvaluar`; firmar por permiso en vez de por identidad; enviar creyéndole a un parámetro en vez de
a la base; permitir editar una evaluación ya enviada; amonestar con `canCreate`; validar la
amonestación después de insertar; recibir el correo del cliente en vez de leerlo del padrón; y borrar
amonestaciones con `canEdit`.


### Task 10: Verificación y cierre ✅

Reescrita al cerrar: cuatro de sus comprobaciones eran del bloque de asistencia, que quedó diferido.
Las de `rrhh_marcajes` y la reimportación se mueven al plan de ese bloque cuando llegue el archivo del
reloj; la de "una ausencia aprobada nunca genera una incidencia" también, porque no hay incidencias
todavía. Queda lo que sí se puede verificar hoy.

- [x] **La tríada.** 646 pruebas en 36 archivos (eran 523 al cerrar el Incremento 3),
  `npx tsc --noEmit` exit 0, `npm run build` exit 0. Los tres `Error: supabaseUrl is required` del
  build son de rutas de IT Manager que prerenderizan sin variables de entorno, preexistentes y
  ajenas a este incremento — comprobado en el rastro de pila, que nombra
  `api/it-manager/*` y `portales/it-manager/employees`.

- [x] **Las migraciones desde cero contra un Postgres 16 real, tres pasadas.** Base vacía más un
  stub de lo que Supabase administra (`auth.users`, `storage.buckets`, la publicación
  `supabase_realtime`, el rol `service_role`).

  Resultado, y hay que leerlo con precisión:

  | | Pasada 1 | Pasadas 2 y 3 |
  | --- | --- | --- |
  | Las **doce** migraciones de RRHH (`20260821*` → `20260824*`) | limpias | **limpias** |
  | Las dos de reclamos (`20260720`, `20260729`) | limpias | limpias |
  | Cinco migraciones VIEJAS (`init`, `activity_entity_ids`, `tickets`, `portal_users`, `portal_roles`) | limpias | **fallan** |
  | `20260707_fase0` | falla | falla |

  **Las doce de RRHH son idempotentes; las cinco viejas no lo son y nunca lo fueron.** El motivo es
  concreto y no tiene arreglo bonito: Postgres no tiene `create policy if not exists`, así que
  `init.sql` explota en la segunda pasada al recrear la política `allow_all`. Es de antes de este
  trabajo, no afecta a producción —ahí se corrieron una vez— y queda anotado en `PENDIENTES.md`
  §12-quinquies.

  `20260707_fase0` falla por `auth.uid()`, que es una función real de Supabase que el stub no tiene.
  Limitación del stub, no de la migración.

- [x] **La cascada de `deleteEmployee`, con todo colgando.** Sobre la base creada desde cero: una
  persona con 2 documentos, 1 incapacidad con su boleta, 5 días de ausencia, 1 amonestación **escrita
  con su constancia** (la del `on delete restrict`, que era el riesgo real), 1 evaluación con sus 7
  respuestas y 1 proceso abierto. Un solo `delete from employees` — lo único que hace
  `deleteEmployee` de IT Manager — y **todo queda en cero, sin un error**. Son **15 tablas satélite**
  con `on delete cascade` sobre `employees`, contadas desde `pg_constraint`.

  Los catálogos sobreviven, como debe ser: las 7 competencias y los 3 parámetros legales no son de
  nadie en particular.

- [x] **El reparto NO muestra un número mientras el parámetro no esté cargado.** Verificado en las dos
  puntas: en la base creada desde cero las tres claves están sembradas con `valor` nulo, y el motor
  puro tiene su prueba dedicada de que eso devuelve `sin_parametro` y no un cero. La pantalla imprime
  el motivo y la clave que falta cargar.

- [x] **23 tablas `rrhh_*` creadas desde cero**, y los datos sembrados en su sitio: 3 parámetros
  legales sin valor, 7 competencias (peso total 9), y los 17 pasos de la plantilla de procesos
  (10 de onboarding, 7 de offboarding).

- [x] **`PENDIENTES.md` actualizado** con las secciones §1 a §12-quinquies: las dos migraciones, los
  parámetros que faltan, la matriz de permisos confirmada por MPL, y dos recorridos de estreno de
  9 pasos cada uno.

#### Lo que NO se pudo verificar, y por qué

**El recorrido de no-regresión en el navegador.** Hace falta la aplicación corriendo contra una base
real con sesión de Google, y eso no existe en este entorno. Los recorridos están escritos paso a paso
en `PENDIENTES.md` §11-quinquies y §5-quinquies para que alguien los haga; lo que las pruebas
estructurales cubren es que el dato llegue a la vista, no que se pinte.

**Las dos compuertas contra datos reales.** Que "nadie se evalúa a sí mismo" y "sólo el evaluado
firma" están probadas como propiedades del código —y cada una con su mutación deliberada que las
rompe— pero no ejecutadas contra dos sesiones distintas. El paso 3 y el 6 del recorrido de
§11-quinquies existen para eso.

---

## Preguntas abiertas

> **Estado al cerrar el incremento.** MPL confirmó las tres decisiones de la Task 9: las siete
> competencias sembradas quedan como están para empezar; la jefatura evalúa y NO amonesta; y la
> jefatura SÍ ve las amonestaciones de su equipo. Las preguntas 4 y las de visibilidad quedan
> cerradas. Siguen abiertas la 1, la 2, la 3 y la 5.

1. **Los días a cargo del empleador y del IHSS, por tipo de incapacidad.** El parámetro queda creado y sin valor: hay que confirmarlo con el contador, con la cita del decreto o el artículo. Hasta entonces la pantalla registra la incapacidad y avisa que no puede calcular el reparto.
2. **El archivo del reloj.** Hace falta una muestra real, aunque sea de un día, y saber con qué número identifica a cada persona — de eso depende la columna `employees.codigo_reloj` y todo el mapeo.
3. **La tolerancia de llegada tarde y los turnos reales.** ¿Cuántos minutos de gracia? ¿Todos tienen el mismo horario, o hay turnos por sede? El sistema lo trata como parámetro del turno; el valor es de MPL.
4. **¿Quién evalúa y quién amonesta?** ~~Pregunta~~ → **resuelta en la Task 9 con la propuesta del plan, más un agujero que apareció al mirar la matriz.** Evaluar exige `canCreate` + alcance, amonestar exige `canEdit`. Pero `colaborador` TAMBIÉN tiene `canCreate` (para pedir sus vacaciones, desde el Incremento 2) con alcance `propio`, así que "canCreate + alcance" a secas dejaba que alguien se evaluara a sí mismo y firmara su propia evaluación. Se agrega la regla dura, la misma que "nadie aprueba su propia solicitud": **nadie se evalúa a sí mismo, ni un administrador.** Si MPL quiere autoevaluación, es una casilla aparte y explícita, no un efecto secundario de un permiso que existe para otra cosa. Si MPL quiere que la jefatura amoneste directamente, sigue siendo un permiso nuevo en la matriz.
5. **¿Qué se hace con las horas extra?** ¿Se pagan, se compensan con tiempo, o se registran nada más? Cambia lo que el Incremento 5 tiene que leer de la bandeja, no lo que este incremento construye.
