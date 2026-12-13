# Evaluaciones 360, parte 3a: evaluación hacia abajo y firma

Esta guía explica qué entrega la parte 3a de las evaluaciones 360, cómo se usa y qué hay que hacer
para desplegarla. La primera mitad es para RRHH; la segunda, «Para quien despliega», es para quien
corre la migración. Complementa a `evaluaciones-360-parte1.md` (banco de preguntas y ciclos) y a
`evaluaciones-360-parte2.md` (responder), que siguen vigentes.

## Qué entrega la parte 3a, y qué no

La parte 3a cierra el circuito de la **evaluación hacia abajo**, la que un líder hace sobre cada persona
de su equipo:

- el líder, además de sus respuestas, escribe un **comentario** y un **plan de acción** para la persona;
- el líder ve, al lado de cada pregunta, lo que la persona respondió de sí misma, **si la política de
  RRHH lo permite**;
- la persona ve **en pantalla, lado a lado**, su autoevaluación y la evaluación de su líder;
- la persona **firma** la evaluación, con un comentario opcional; al firmar, quedan fijas.

**Todavía no hay** (son la parte 3b y la 4):

- los **resultados anónimos de la evaluación al líder** (al cerrar el ciclo, con mínimo de 3),
- la **vista de RRHH** por líder y ciclo (hoy RRHH no tiene ninguna pantalla que muestre lo que el
  líder escribió, ni quién firmó, ni el comentario de la firma),
- el **retiro** del flujo de desempeño anterior.

**El PDF se retiró.** El diseño original pedía un «PDF con las dos columnas en el expediente». El dueño
lo retiró: la firma es un **cambio de estado**, igual que la firma de evaluaciones que ya existía, y no
genera PDF ni archivo. La persona ve las dos columnas en pantalla y la firma queda registrada en la
propia evaluación (cuándo, con qué cuenta y el comentario opcional).

## Dónde vive cada cosa

La evaluación hacia abajo **es la asignación `tipo = 'equipo'`** del ciclo (evaluador = el líder,
evaluado = la persona). No hay tabla nueva: esa asignación ganó cinco columnas: `comentario_jefatura`,
`plan_accion`, `firmada_el`, `firmada_por_email` y `comentario_colaborador`. «Firmada» quiere decir
`firmada_el` con fecha; el estado de la asignación sigue siendo `enviada`.

## Lo que hace el líder

El líder abre la evaluación de una persona de su equipo desde «Mis evaluaciones», sección «Evalúa a tu
equipo», como en la parte 2. Lo nuevo, **solo en las evaluaciones de equipo** (en la autoevaluación y en
la evaluación al líder no aparece nada de esto):

- **La autoevaluación de la persona, debajo de cada pregunta**, en un bloque discreto: «<nombre>
  respondió: …» con la etiqueta del nivel, su comentario o «No cuento con información suficiente». Sale
  solo cuando la política lo permite (ver la regla más abajo); si no, no aparece nada.
- **Al final, dos campos fijos:** «Tu comentario para <nombre>» y «Plan de acción». Son **opcionales**,
  de hasta **2000 caracteres** cada uno (con contador), y se guardan recortados (sin espacios al
  principio ni al final).
- **Se guardan al salir del campo**, como los comentarios de la parte 2. Si el guardado falla, el aviso
  sale en la barra de acciones y el texto no se pierde; antes de enviar o de salir con «Guardar y
  volver» se reintentan, y si el reintento falla no deja seguir.
- **Se pueden escribir antes de enviar.** Mientras la evaluación no se envía, la persona no ve nada
  (ni respuestas ni notas).
- **«Enviar evaluación» no exige las notas:** solo las preguntas obligatorias del banco.
- **Después de enviar**, con el ciclo abierto y dentro de su fecha, «Editar mis respuestas» funciona como
  en la parte 2 (copia local, «Guardar cambios», «Cancelar»), y ahora incluye el comentario y el plan:
  se mandan juntos en «Guardar cambios». El servidor valida respuestas y notas **antes** de escribir
  nada; después guarda respuestas, quita las vaciadas y por último guarda las notas. Si las respuestas
  se guardan y las notas no, la pantalla lo dice («Se guardaron tus respuestas, pero no…»).
- **Hasta que la persona firme.** Firmada la evaluación, el cuestionario queda en solo lectura con el
  aviso «La persona ya firmó esta evaluación: no se puede cambiar» y sin «Editar mis respuestas». El
  servidor también lo rechaza («Esta evaluación ya se firmó y no se puede cambiar»), y desde esta parte
  la base lo rechaza por su cuenta (ver «El respaldo en la base»).
- **El líder no ve el comentario que la persona escribe al firmar**, ni la fecha de la firma: solo que
  ya firmó.
- Con el ciclo cerrado, o pasada su fecha de cierre, el líder ya no puede cambiar respuestas ni notas.

## La regla de la autoevaluación visible para el líder

Es la **política que ya existía** en el portal (`getPoliticaAutoevaluacion()` en
`lib/rrhh/politicas.ts`, la misma del flujo de desempeño), con sus dos interruptores:

- **apagada** (`activa = false`): el líder **nunca** ve la autoevaluación;
- **encendida, sin «visible antes»**: el líder la ve **solo cuando la persona ya la envió**;
- **encendida, con «visible antes»**: el líder la ve **desde que la persona empieza a responderla**, aunque
  no la haya enviado (lo que lleve guardado en ese momento).

Si la persona no tiene autoevaluación en el ciclo, no hay nada que ver. La regla se evalúa cada vez que
el líder abre el cuestionario: no hay copia guardada. Si las filas de la política no existen en
`rrhh_politicas`, cuenta como apagada. Si la lectura de la política da error, el cuestionario del líder
no carga (no se muestra la autoevaluación «por si acaso»).

**Un líder anterior también la ve.** Si la persona cambió de jefe a mitad de ciclo, el líder anterior
conserva su asignación `equipo` y, al abrirla, ve la autoevaluación con la **misma regla**. Es una
decisión tomada a propósito (no se le retira lo que ya tenía).

## Lo que ve la persona, y cuándo

**Solo ve la evaluación de su líder cuando el líder la envió** (`estado = 'enviada'`). Nunca ve
borradores, ni respuestas a medio llenar, ni notas de una evaluación sin enviar.

**En «Mis evaluaciones»** aparece la sección **«Evaluación de tu líder sobre ti»**, con una tarjeta por
evaluación recibida: el nombre del líder, la fecha de envío, la insignia «Firmada» si ya firmó y un
botón **«Ver y firmar»** (si es la más reciente del ciclo y no está firmada) o **«Ver»** (en los demás
casos). Sin evaluaciones recibidas la sección no aparece. La sección muestra:

- las del ciclo que se está mostrando (el abierto o, si no hay, el último cerrado), firmadas o no;
- y además las **enviadas y sin firmar de ciclos anteriores**: nadie pierde la posibilidad de firmar
  porque el ciclo se cerró o se abrió uno nuevo. Una de un ciclo anterior **sale de la lista al
  firmarse** (sigue abriéndose por su enlace).

**La pantalla «Tu evaluación»** (`/portales/rrhh/mis-evaluaciones/recibida/<id de la evaluación>`):

- encabezado con el nombre y el puesto del líder, el ciclo y la fecha de envío;
- **«Resumen por sección»:** por cada sección, el promedio de **«Tu autoevaluación»** y el de **«Tu
  líder»**. Promedia solo los niveles numéricos (sin las respuestas «No cuento con información
  suficiente» ni las preguntas de texto), con un decimal; sin datos dice «Sin datos». **No hay nota
  global**;
- **«Pregunta por pregunta»:** cada pregunta con las dos columnas lado a lado (en el celular, una debajo
  de la otra): la etiqueta del nivel o el texto, «No cuento con información suficiente», «Sin
  respuesta», o «No aplica» cuando ese lado no tiene ninguna respuesta guardada para la pregunta (sea
  porque la pregunta no era de ese lado o porque no se respondió). Salen las preguntas de la
  autoevaluación y las de equipo, con el texto en primera persona de la copia congelada del ciclo;
- **«Comentario de tu líder»** y **«Plan de acción»** («Sin comentarios» si están vacíos);
- **«Tu firma»:** el campo para firmar, el motivo por el que todavía no se puede, o la firma ya hecha.

La columna de la autoevaluación muestra lo que la persona tenga guardado, aunque no la haya enviado.

Una evaluación que no es suya, de otra empresa, de otro tipo, sin enviar o que no existe da «no
encontrada», sin distinguir el motivo.

## Cómo se firma

**La firma es un cambio de estado**, sin PDF ni archivo. En «Tu firma»:

1. La persona escribe, si quiere, **«Tu comentario (opcional)»** (hasta 2000 caracteres, con contador).
2. Pulsa **«Firmar mi evaluación»**. Sale el diálogo **«¿Firmar tu evaluación?»**: «Al firmar, tu
   autoevaluación y la de tu líder quedan fijas.» con «Volver» y «Sí, firmar».
3. Al confirmar, la evaluación guarda `firmada_el` (la hora del servidor), `firmada_por_email` (el
   correo de la sesión, nunca uno que venga en la petición) y `comentario_colaborador` (recortado). La
   pantalla pasa a «Firmada» con la fecha y el comentario en solo lectura.

**Solo se puede firmar si se cumple todo esto** (si no, la pantalla dice el motivo en lugar del botón):

- la persona de la sesión es **la evaluada** (un administrador no firma por nadie, y el líder no firma
  la suya);
- es una evaluación de **equipo**, **enviada** y **sin firmar**;
- es **la más reciente** del ciclo para esa persona (ver «Cambio de líder»);
- la persona **ya envió su autoevaluación** de ese ciclo («Envía primero tu autoevaluación para poder
  firmar»);
- el ciclo **no está en borrador**. Con el ciclo **abierto o cerrado sí se puede firmar**, también pasada
  la fecha de cierre. (En la práctica un ciclo en borrador no tiene asignaciones, así que ese caso no
  debería verse nunca.)

**Una sola firma.** La escritura lleva en su condición `estado = 'enviada'` y `firmada_el is null`: un
doble clic, dos pestañas o dos firmas casi simultáneas dejan **una** firma y la otra recibe «Esta
evaluación ya se firmó». La pantalla además no deja pulsar dos veces.

**No se puede deshacer desde el portal.** No hay botón para quitar una firma.

## Qué queda fijo al firmar

Firmada la evaluación hacia abajo de la persona en un ciclo, quedan fijas:

- **esa evaluación de equipo**: sus respuestas, el comentario y el plan de acción del líder;
- **la autoevaluación de la persona en ese mismo ciclo**: ni guardar, ni enviar, ni editar, aunque el
  ciclo siga abierto («Esta evaluación ya se firmó y no se puede cambiar»).

**No quedan fijas:**

- las **evaluaciones al líder** (`lider`) que la persona haya hecho: firmar no las toca y, con el ciclo
  abierto, se siguen pudiendo responder y editar como en la parte 2;
- las evaluaciones que **la persona hace** a su propio equipo, si también es líder;
- una **evaluación de equipo anterior** del mismo ciclo (de un líder anterior) que no se firmó: su
  líder la puede seguir editando mientras el ciclo esté abierto, aunque ya no se pueda firmar.

## Cambio de líder a mitad de ciclo

Si la persona cambió de jefe, en el ciclo puede haber **dos o más evaluaciones de equipo** sobre ella
(la parte 2 solo agrega asignaciones, nunca las borra). Entonces:

- **se firma la más reciente**: la enviada con la fecha de envío mayor (si empatan, decide el id). Esa
  tiene «Ver y firmar»;
- **las anteriores se consultan pero no se firman**: tienen «Ver», y la pantalla explica «Esta
  evaluación ya fue reemplazada por una más reciente; firma la última»;
- «la más reciente» se calcula **entre las enviadas** cada vez: si el líder nuevo todavía no envió la
  suya, la del anterior es la más reciente y se puede firmar. Si se firma esa y después el líder nuevo
  envía, la nueva pasa a ser la más reciente y también se puede firmar;
- las **enviadas sin firmar de ciclos anteriores** siguen en la lista hasta que se firmen.

## Nadie recibe aviso por correo

Ni enviar la evaluación hacia abajo, ni firmarla, mandan correos ni notificaciones: ni a la persona, ni
al líder, ni a RRHH. La persona se entera entrando a «Mis evaluaciones», y el líder viendo que su
cuestionario quedó en solo lectura. Si se quiere avisar, hay que hacerlo por otro medio. (Además, los
correos del portal no salen hasta verificar el dominio en Resend.)

## El respaldo en la base

El código ya rechaza cambiar una evaluación firmada, pero lo decide con una lectura **antes** de
escribir. Entre esa lectura y la escritura de las respuestas puede entrar una firma (por ejemplo, el
líder pulsa «Guardar cambios» justo cuando la persona firma). Para cerrar esa carrera, la migración de
esta parte añade en `rrhh_eval_respuestas` el trigger **`rrhh_eval_respuestas_fijas_al_firmar`**
(antes de insertar, cambiar o borrar cada respuesta), que rechaza la operación si:

- la asignación de la respuesta ya está firmada, o
- la asignación es una autoevaluación y la evaluación de equipo de esa persona en ese ciclo ya está
  firmada.

Las lecturas del trigger bloquean la asignación mientras dura la operación, así que una firma a medio
escribir y un guardado se esperan uno al otro en lugar de cruzarse. Vale también para el servidor
(la llave de servicio se salta RLS, pero no los triggers). Si salta, la persona ve el texto de la base
dentro del aviso rojo («No se pudo guardar: …»).

Las notas del líder no necesitan el trigger: su escritura ya va condicionada a `firmada_el is null`.

**Este trigger nunca se corrió en un Postgres real** (ni la migración entera). Es la parte de la
migración que más conviene mirar en la prueba de humo (pasos 8 y 9).

## Anonimato

Esta parte **no lee, no cuenta y no devuelve nada de las asignaciones de evaluación al líder**
(`tipo = 'lider'`). Las lecturas nuevas piden a la base solo asignaciones `equipo` con la persona como
evaluada, o la autoevaluación de una persona concreta, y lo vuelven a comprobar en memoria. Lo dicho en
la parte 2 sigue igual: la base sabe quién contestó qué, y la promesa es que **el portal** no lo
muestra.

La evaluación hacia abajo **no es anónima**: la persona ve el nombre de su líder y todo lo que escribió.

## Límites que conviene conocer

- **Los diálogos no atrapan el foco.** El de «¿Firmar tu evaluación?» pone el foco en «Volver» al
  abrirse y se cierra con Escape, pero con Tab se puede salir del diálogo hacia la página de atrás. Lo
  mismo los del cuestionario.
- **Sin autoevaluación enviada no hay firma posible después del cierre.** Si la persona no envió su
  autoevaluación antes de que el ciclo cerrara (o venciera), ya no puede enviarla, y por lo tanto nunca
  podrá firmar esa evaluación. La pantalla le dice «Envía primero tu autoevaluación para poder firmar».
  Hoy no hay salida desde el portal.
- **«No aplica» también sale en una pregunta que sí aplicaba pero quedó sin responder** (por ejemplo,
  una opcional): la pantalla no distingue los dos casos.
- **El líder puede cambiar la evaluación después de que la persona la vio**, mientras no la firme y el
  ciclo siga abierto. La fecha de envío no cambia y nadie recibe aviso.
- **Una firma no se deshace desde el portal.** Solo con SQL directo, y entonces hay que quitar a la vez
  `firmada_el` y `firmada_por_email`.
- **El trigger también impide borrar** respuestas de una evaluación firmada (y de la autoevaluación
  ligada). Es a propósito, pero cambia cómo se quita un ciclo de prueba (ver abajo).
- **La pantalla «Tu evaluación» no se ha verificado en un navegador real**, ni en celular ni en
  escritorio; solo con las pruebas automáticas. Igual que la barra de acciones de la parte 2.

## Para quien despliega

### Orden

1. Las migraciones de la parte 1 (`20261211000000_evaluaciones360_banco_ciclos.sql`) y de la parte 2
   (`20261211000001_evaluaciones360_respuestas.sql`), con sus verificadores, **ya corridas** (ver
   `evaluaciones-360-parte1.md` y `evaluaciones-360-parte2.md`). Esta migración depende de las dos:
   añade columnas a `rrhh_eval_asignaciones` y pone el trigger sobre `rrhh_eval_respuestas`.
2. En el SQL Editor de Supabase, correr entera
   `supabase/migrations/20261211000002_evaluaciones360_hacia_abajo_firma.sql`. Añade las cinco
   columnas, los dos CHECK (`rrhh_eval_asignaciones_notas_largo` y
   `rrhh_eval_asignaciones_firma_valida`) y la función y el trigger
   `rrhh_eval_respuestas_fijas_al_firmar`. Es idempotente.
3. Correr `supabase/migrations/verificar-20261211c-evaluaciones360-hacia-abajo-firma.sql`. Es de solo
   lectura y devuelve una tabla. **Esperado: 11 chequeos en OK** (más 1 informativo, las asignaciones
   firmadas, que debe dar 0). Cualquier `>>> FALLA <<<` se resuelve antes de seguir.
4. **Después**, desplegar el código.

La migración **debe correr antes del despliegue**: «Mis evaluaciones», el cuestionario y «Tu
evaluación» leen las columnas nuevas y fallarían sin ellas.

Después de correrla, llenar su fila en `docs/operacion/migraciones-corridas.md` (hoy dice «falta») con
fecha, quién y lo que observó el verificador.

### Advertencias sobre las pruebas

- **Ni la migración, ni el trigger, ni el verificador se han corrido nunca contra un Postgres real.**
  Las pruebas del código no ejercitan ese SQL. La primera corrida en el SQL Editor es la prueba real.
- **Chequeos 6, 7 y 8:** como en la parte 2, comparan el texto exacto que se espera que devuelva
  `pg_get_constraintdef`. Ante una FALLA ahí, compara primero la definición real (`select
  pg_get_constraintdef(oid) from pg_constraint where conname = '…'`): si dice lo mismo con otra forma,
  ajusta el verificador, no la migración.
- **Chequeos 10 y 11:** la función (devuelve `trigger`, SECURITY INVOKER, `search_path=public`) y el
  trigger (sobre `rrhh_eval_respuestas`, no interno, `tgtype = 31`: por fila, BEFORE, INSERT, UPDATE y
  DELETE, y habilitado). Si el 11 falla, mira `select tgtype, tgenabled from pg_trigger where tgname =
  'rrhh_eval_respuestas_fijas_al_firmar'` antes de culpar a la migración.
- Si el verificador no da todo en OK por otra razón, no despliegues.

### Prueba de humo después del despliegue

Conviene hacerla en una empresa de prueba, o en una donde se pueda borrar el ciclo después. Necesitas
dos personas de prueba con **acceso al portal de RRHH** (ver la parte 2): **la persona**, con jefe
registrado, y **su líder**, y poder entrar como cada una.

1. En **Banco de preguntas**, tener al menos una pregunta aplicada a **Auto** y a **Equipo** (por ejemplo,
   una de Niveles obligatoria y una de Texto libre opcional).
2. Crear un ciclo de prueba con cierre futuro y **abrirlo**.
3. **Como la persona:** responder y **enviar** su autoevaluación.
4. **Como el líder:** abrir «Evalúa a tu equipo», responder, escribir **comentario** y **plan de
   acción** (salir de cada campo para que se guarden) y **enviar**. Si la política de autoevaluación
   está encendida, comprobar que se ve lo que la persona respondió debajo de cada pregunta.
5. **Como la persona:** en «Mis evaluaciones» debe aparecer «Evaluación de tu líder sobre ti» con «Ver y
   firmar». Abrirla: las dos columnas, los promedios por sección, el comentario y el plan. Mirarla en
   **celular y en escritorio**.
6. **Firmar** con un comentario. Debe pedir confirmación y pasar a «Firmada» con fecha y comentario.
7. **Como el líder:** volver a abrir la evaluación. Debe estar en solo lectura, con «La persona ya firmó
   esta evaluación: no se puede cambiar» y sin «Editar mis respuestas».
8. **Como la persona:** abrir su autoevaluación. Debe estar en solo lectura, sin «Editar mis
   respuestas», aunque el ciclo siga abierto.
9. **El trigger:** en el SQL Editor, intentar cambiar una respuesta de esa evaluación firmada, dentro de
   una transacción que se deshace:
   ```sql
   begin;
   update rrhh_eval_respuestas set updated_at = now()
    where asignacion_id = '<id de la evaluación firmada>';
   rollback;
   ```
   Debe fallar con «Esta evaluación ya se firmó y sus respuestas no se pueden cambiar». (Si la evaluación
   no tiene respuestas, el `update` no toca filas y no prueba nada: elige una que sí tenga.)
10. **Quitar el ciclo de prueba** (abajo).

#### Cómo quitar el ciclo de prueba

Las firmas viven en la propia asignación, así que no hay tabla nueva que borrar. Pero el trigger impide
borrar respuestas de una evaluación firmada, así que **el borrado de la parte 2 ya no basta si alguien
firmó**: primero hay que quitar las firmas del ciclo. En el SQL Editor, por cada ciclo de prueba,
reemplazando `<id del ciclo>`:

```sql
begin;

-- 0. Quitar las firmas del ciclo (si no, el trigger no deja borrar sus respuestas).
update rrhh_eval_asignaciones
   set firmada_el = null, firmada_por_email = null
 where ciclo_id = '<id del ciclo>' and firmada_el is not null;

-- 1. Las respuestas del ciclo, acotadas por las asignaciones de ESE ciclo.
delete from rrhh_eval_respuestas
 where asignacion_id in (
   select id from rrhh_eval_asignaciones where ciclo_id = '<id del ciclo>'
 );

-- 2. El ciclo. Arrastra en cascada sus preguntas copiadas y sus asignaciones.
delete from rrhh_eval_ciclos where id = '<id del ciclo>';

commit;
```

Los pasos 1 y 2 son los mismos de la parte 2 (ver allí por qué van en ese orden). El paso 0 va dentro
de la misma transacción, así que si algo falla después no queda un ciclo «desfirmado» a medias. Las
notas del líder y el comentario de la firma se van con las asignaciones en el paso 2. **Nunca uses el
paso 0 en un ciclo real**: es borrar una firma.

## Notas de la parte 2 para la parte 3: cuáles quedaron cumplidas

1. **`puedeResponder(..., firmada)` recibe el valor real:** **cumplida.** El guard de las acciones le
   pasa si la evaluación quedó fija por la firma (la `equipo` firmada, o la `auto` de quien ya firmó la
   suya; para `lider`, nunca), y la pantalla del cuestionario oculta «Editar» con el mismo dato.
2. **La regla de anonimato en la lectura de resultados:** **sigue pendiente** para la parte 3b, que es
   donde existen los resultados. Esta parte no lee nada de `lider`.
3. **El retiro del flujo anterior:** parte 4.

## Para la parte 3b

Lo que viene: **los resultados anónimos de la evaluación al líder**, que se muestran **solo al cerrar el
ciclo** y **solo con un mínimo de 3 respuestas**, y la **vista de RRHH por líder y ciclo** (y la que vea
cada líder de sus propios resultados). Lo que la parte 3b tiene que respetar del anonimato:

- **Nada puede leer, contar ni devolver el `evaluador_id`, `enviada_el`, `updated_at` ni el estado por
  fila de las asignaciones `lider`.** Ninguna lectura de resultados debe pedir esas columnas, ni
  ordenarlas, ni compararlas, ni contarlas por persona: ni para mostrarlas ni «solo por dentro».
- **Solo agregados:** promedios y cuentas por pregunta o por sección, sobre el conjunto de respuestas
  de un líder en un ciclo. Nada por fila, ningún id de asignación ni de respuesta en lo que llega a la
  pantalla.
- **Mínimo de 3, por líder y ciclo, sobre evaluaciones enviadas.** Con menos de 3, no se muestra nada
  (ni el promedio, ni los comentarios, ni la cuenta exacta: «menos de 3» y nada más). Equipos de 1 o 2
  personas quedan sin resultado: es lo buscado.
- **Cuidado con la deducción:** un dato que identifique a alguien rompe el anonimato aunque se cumpla
  el mínimo (por ejemplo, mostrar resultados filtrados por departamento, o cuántos respondieron «no
  cuento con información», cuando el grupo es pequeño). Ante la duda, no se desglosa.
- **Comentarios de texto mezclados:** sin orden de envío, sin fecha y sin autor. Hay que **barajarlos**
  (no ordenarlos por id, por fecha ni por nada que siga el orden en que se escribieron).
- **Solo con el ciclo cerrado.** Con el ciclo abierto, ver cómo cambian los promedios permite deducir
  quién acaba de responder.
- Las cuentas de «enviadas» de la lista de ciclos de RRHH **siguen sin incluir** las del líder: no
  cambiarlo.
- **Lo de la parte 3a que RRHH todavía no ve:** el comentario y el plan del líder, la firma (quién,
  cuándo) y el comentario de la persona al firmar. La vista de RRHH puede mostrarlos: la evaluación
  hacia abajo **no es anónima**.

Lo que hizo la parte 3b, y cómo probarla, está en `evaluaciones-360-parte3b.md`.
