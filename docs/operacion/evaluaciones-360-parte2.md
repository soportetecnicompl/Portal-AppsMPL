# Evaluaciones 360, parte 2: responder

Esta guía explica qué entrega la parte 2 de las evaluaciones 360, cómo se usa y qué hay que hacer
para desplegarla. La primera mitad es para RRHH; la segunda, «Para quien despliega», es para quien
corre la migración. Complementa a `evaluaciones-360-parte1.md` (banco de preguntas y ciclos), que
sigue vigente.

## Qué entrega la parte 2, y qué no

La parte 2 es **la pantalla de quien responde**. Cualquier persona con una evaluación asignada **y acceso
al portal de RRHH** puede verla, contestarla, enviarla y, mientras el ciclo siga abierto, corregirla.
Sin acceso al portal la persona es redirigida y sus asignaciones quedan pendientes (ver «Quién puede
responder»).

**Todavía no hay** (son las partes 3 y 4):

- la **firma** de la evaluación,
- los **resultados** (promedios, comparaciones, el informe de cada persona),
- el **retiro** del flujo de desempeño anterior.

Por eso hoy lo que la gente contesta se **guarda**, pero nadie, ni RRHH, ve resultados.

## Quién puede responder

**Cualquier persona que esté en el padrón y tenga una evaluación asignada**, sea cual sea su rol:
colaborador, jefatura, analista, auditor o admin. Lo que habilita responder no es un permiso: es **ser
la persona que evalúa** en esa asignación.

- **Responder también exige entrar al portal de RRHH.** Las pantallas y las acciones pasan por
  `requireRrhhPerms`, que pide: un usuario activo en `portal_users`, una fila en `user_portal_access`
  para el portal `rrhh` (o ser super admin) y al menos una empresa asignada a ese usuario. Sin acceso al
  portal la persona es **redirigida** a `/portales?sin_acceso=rrhh`; sin empresa asignada ve un aviso de
  configuración. En ambos casos sus asignaciones **quedan pendientes** y nadie recibe error. **RRHH debe
  revisar el acceso al portal de cada evaluador antes de abrir un ciclo.**

- La persona se reconoce por el **correo con el que entró** al portal, buscado en el padrón. La
  empresa sale de esa persona, nunca de lo que se escriba en la pantalla.
- **Un administrador no responde por nadie.** Ni el admin de RRHH ni un super admin pueden abrir,
  llenar o enviar la evaluación de otra persona.
- Si una cuenta de administración no tiene fila propia en el padrón, «Mis evaluaciones» lo explica
  («Tu usuario no está vinculado a un colaborador del padrón») y no hay nada que responder. El resto
  del módulo funciona igual.
- Una evaluación que no es tuya, que es de otra empresa o que no existe se ve igual: «no encontrada».
  No se distingue, para no revelar qué ids existen.

## Dónde está

Menú **Expediente**, entrada **Mis evaluaciones**, justo debajo de «Mi desempeño»:
`/portales/rrhh/mis-evaluaciones`. Sale para los cinco roles.

## La pantalla «Mis evaluaciones»

Muestra el **ciclo abierto de tu empresa** (si no hay uno abierto, el último cerrado) y **solo tus
asignaciones**, nunca las de otras personas. Si no hay ningún ciclo abierto ni cerrado, dice «No hay
una evaluación abierta por ahora». Un ciclo que sigue en borrador no se muestra.

- **Resumen:** un anillo con el porcentaje de evaluaciones completadas, «X de Y», y las cuentas de
  completadas y pendientes. Con el ciclo abierto, arriba dice cuántas tienes pendientes.
- **Filtros:** Todas, Mi autoevaluación, Mi equipo y Mi líder, cada uno con su cuenta.
- **Secciones** (lo que aún no enviaste): «Tu autoevaluación», «Evalúa a tu líder» (con la nota «Tus
  respuestas sobre tu líder son anónimas») y «Evalúa a tu equipo». Cada tarjeta muestra a la persona,
  su puesto, las preguntas obligatorias respondidas (por ejemplo, 3/8) y un botón: **Empezar** si no has
  tocado nada, **Continuar** si ya empezaste.
- **Completadas:** lo que ya enviaste, abajo. El botón es **Ver mis respuestas**.
- **Ciclo cerrado:** una franja avisa «El ciclo ya cerró». Todas las tarjetas, enviadas o no, quedan con
  **solo «Ver mis respuestas»**: se puede revisar, no editar ni terminar. Lo mismo ocurre si el ciclo
  sigue en estado abierto pero **ya pasó su fecha de cierre**: se trata como cerrado.

## El cuestionario

Se abre desde una tarjeta: `/portales/rrhh/mis-evaluaciones/<id de la evaluación>`.

**Responder**

- Las preguntas son las **que el ciclo congeló al abrirse**, con su redacción y niveles de entonces.
  Editar el banco después no cambia lo que se contesta. Para evaluar a otra persona (líder o equipo)
  se usa la «redacción alternativa» de la pregunta si existe; en la autoevaluación, el texto normal.
- **Cada opción se guarda al elegirla** (guardado automático). Si el guardado falla, la opción vuelve a
  como estaba y aparece un aviso en rojo.
- Las preguntas de **texto libre** guardan **al salir del campo** (cuando haces clic fuera o pasas al
  siguiente). El tope es **2000 caracteres** y la pantalla muestra el contador. Las preguntas de texto
  **opcionales** se pueden dejar en blanco; una pregunta de texto **obligatoria** debe tener texto antes
  de enviar.
- **«No cuento con la información suficiente para responder esta pregunta»** solo aparece en las
  preguntas del banco que lo permiten. No existe en las de texto libre.
- Arriba hay un anillo con las obligatorias respondidas y mensajes de ánimo. Abajo, la barra con números
  para saltar a cualquier pregunta muestra también los avisos al llegar al 25, 50, 75 y 100 %.
- **Guardar y volver** sale de la pantalla (antes espera a que se guarde todo lo pendiente) y regresa a
  la lista. Se puede volver más tarde para terminar.
- **Enviar evaluación:** solo con **todas las preguntas obligatorias** respondidas; si faltan, la
  pantalla lo dice (por ejemplo, «Te faltan 2 preguntas obligatorias para poder enviar») y no envía.
  Al pulsarlo pide **confirmación** («¿Enviar tu evaluación?»). El diálogo de la evaluación al líder
  añade que es **anónima**: «nadie verá que la enviaste tú».
- **Pantalla de éxito:** «Listo, gracias por tu evaluación», cuántas te quedan pendientes y los botones
  «Ver lo que respondí» y «Ver mis evaluaciones».

**Solo lectura y edición**

- Una evaluación **ya enviada**, o una de un ciclo que ya cerró, se abre en **solo lectura**, con la
  fecha de envío («Enviada el …»). Una de ciclo cerrado que nunca se envió dice «Esta evaluación no se
  envió».
- Mientras el ciclo esté **abierto y no haya pasado su fecha de cierre**, una evaluación enviada tiene
  el botón **Editar mis respuestas**. Al editar:
  - trabajas sobre una **copia local**: **nada cambia en el servidor hasta que pulses «Guardar
    cambios»**, y no hay guardado automático;
  - sigue valiendo que todas las obligatorias estén respondidas;
  - al guardar pide confirmación («Vas a reemplazar tus respuestas anteriores»);
  - **reemplaza** las respuestas anteriores. El estado sigue «enviada» y la fecha de envío no cambia;
  - **Cancelar** descarta la copia.
- Pasada la fecha de cierre, o con el ciclo cerrado, ya no se puede editar y el servidor también lo
  rechaza (no depende solo de que la pantalla oculte el botón).

## Quién entra al ciclo y cuándo

Quien ingresa tarde o cambia de jefe **entra solo**: cada vez que **alguien** abre «Mis evaluaciones»
con el ciclo de su empresa abierto (y dentro de su fecha), el portal vuelve a calcular las asignaciones
y **agrega las que falten** (`sincronizarCiclo`). Ya no hace falta pulsar «Actualizar asignaciones»,
aunque ese botón sigue existiendo en la pantalla de Evaluaciones de RRHH.

- **Solo agrega.** Nunca borra ni cambia asignaciones existentes. Si alguien cambió de jefe, las
  asignaciones viejas se quedan.
- Si la sincronización falla (por ejemplo, un tipo de evaluación nuevo sin preguntas en la copia del
  ciclo), la pantalla sigue con lo que ya existe y el motivo queda solo en el registro del servidor.
- Entra al ciclo quien, al momento de entrar, sea colaborador **activo y con correo** en el padrón: tiene
  su autoevaluación, y las de líder y equipo si su jefe registrado también participa. La persona nueva
  ve su evaluación la próxima vez que abra la pantalla.

## Nadie recibe aviso por correo

Abrir un ciclo no manda correos ni notificaciones, y enviar una evaluación tampoco. La gente se entera
porque entra a «Mis evaluaciones». Si se quiere que se enteren, hay que avisarles por otro medio. (Además,
los correos del portal no salen hasta verificar el dominio en Resend.)

## Anonimato: qué se guarda y qué se muestra

Tal como está construido:

- **Qué se guarda.** Cada asignación guarda **quién evalúa y a quién** (`evaluador_id`, `evaluado_id`),
  **también en las evaluaciones al líder** (`tipo = 'lider'`). Las respuestas (`rrhh_eval_respuestas`)
  no llevan el nombre de nadie: cuelgan de la asignación, y la asignación sí sabe quién la contestó.
  Por eso la base **sabe** quién dijo qué.
- **Qué no muestra ninguna pantalla ni consulta del portal.** La única lectura de respuestas es la del
  propio autor, pedida por el id de sus asignaciones ya comprobadas como suyas. Ninguna pantalla enseña
  a un jefe, a RRHH ni a un admin lo que alguien contestó sobre su líder, ni quién lo envió. Las
  cuentas de «enviadas» de la lista de ciclos de RRHH **no incluyen** las evaluaciones al líder.
- **Honestidad:** esto es una **regla de lectura**, no criptografía. Quien tenga acceso directo a la
  base (por ejemplo, con la llave de servicio) podría cruzar asignaciones y respuestas. Lo que se
  promete es que el **portal** no lo muestra. A los colaboradores, la pantalla les dice «anónima».
- **Lo que viene en la parte 3:** los resultados. Ahí se aplicará el mínimo de **3 respuestas** antes de
  mostrar nada agregado sobre un líder, y las lecturas serán solo agregadas (sin ids, sin fechas por
  fila, comentarios sin orden de envío).

## Límites que conviene conocer

- **Un guardado pegado a un envío puede caer dentro de la evaluación ya enviada.** Si alguien envía y,
  en el mismo instante, otro guardado automático (por ejemplo desde otra pestaña) llega después, esa
  respuesta se queda en la evaluación enviada. Es una respuesta suya, ya validada, y el ciclo sigue
  abierto, así que se aceptó en vez de borrar o revertir a ciegas. No daña nada.
- **«Guardar cambios» no es una transacción.** Primero guarda todas las respuestas y después borra las
  que ya no vienen. Si el borrado fallara, lo nuevo queda guardado y a lo más sobra un comentario
  opcional viejo; la pantalla lo dice («Se guardaron tus respuestas, pero no se pudieron quitar las
  vaciadas… Vuelve a guardar») y guardar de nuevo lo corrige.
- **La barra de acciones del cuestionario no se ha verificado en un navegador real**, ni en celular ni
  en escritorio. Está pensada pegada al borde inferior sin tapar el menú inferior del celular, pero solo
  la comprobaron las pruebas automáticas. Es lo primero que conviene mirar en la prueba de humo.
- **No hay firma, resultados ni retiro de lo viejo** (partes 3 y 4).

## Para quien despliega

### Orden

1. La migración de la parte 1, `20261211000000_evaluaciones360_banco_ciclos.sql`, y su verificador
   `verificar-20261211-evaluaciones360-banco-ciclos.sql`: **ya corridos** (ver
   `docs/operacion/evaluaciones-360-parte1.md`). Esta migración depende de ellos.
2. En el SQL Editor de Supabase, correr entera
   `supabase/migrations/20261211000001_evaluaciones360_respuestas.sql`. Crea `rrhh_eval_respuestas`,
   añade a `rrhh_eval_asignaciones` el único `(id, empresa_id)` y la llave foránea compuesta. Es
   idempotente.
3. Correr `supabase/migrations/verificar-20261211b-evaluaciones360-respuestas.sql`. Es de solo lectura
   y devuelve una tabla. **Esperado: 15 chequeos en OK** (más 1 informativo, el número de respuestas,
   que debe dar 0). Cualquier `>>> FALLA <<<` se resuelve antes de seguir.
4. **Después**, desplegar el código.

La migración **debe correr antes del despliegue**: «Mis evaluaciones» y el cuestionario leen y
escriben esa tabla y fallarían sin ella. Desplegar sin migrar solo rompe esas pantallas.

Después de correrla, llenar su fila en `docs/operacion/migraciones-corridas.md` (hoy dice «falta») con
fecha, quién y lo que observó el verificador.

### Advertencias sobre las pruebas

- **Ni la migración ni el verificador se han corrido nunca contra un Postgres real.** Las pruebas del
  código no ejercitan ese SQL. La primera corrida en el SQL Editor es la prueba real: léela con calma.
- **Ojo con los chequeos 11, 12 y 13 del verificador.** A diferencia de los de la parte 1, aquí se
  compara el texto exacto que devuelve Postgres para cada `check` (`pg_get_constraintdef`), por
  ejemplo `CHECK ((char_length(comentario) <= 2000))`. Ese texto es el que se **espera** que Postgres
  devuelva, sin haberlo visto salir de uno real. Si alguno da FALLA, **compara primero la definición
  real** (`select pg_get_constraintdef(oid) from pg_constraint where conname = '…'`) con la que espera
  el verificador: puede ser solo una diferencia de formato y no un defecto de la migración. Si la
  definición real dice lo mismo con otra forma, ajusta el verificador, no la migración.
- Si el verificador no da todo en OK por otra razón, no despliegues.

### Prueba de humo después del despliegue

Conviene hacerla en una empresa de prueba, o en una donde se pueda dejar el ciclo borrado después, porque
el ciclo se abre de verdad y genera asignaciones reales. Necesitas una persona de prueba **con jefe
registrado**, **con acceso al portal de RRHH** (fila en `user_portal_access` para `rrhh` y empresa
asignada) y poder entrar al portal como ella.

1. En **Banco de preguntas**, tener al menos una pregunta aplicada a Auto y a Líder (por ejemplo, una de
   Niveles obligatoria y una de Texto libre opcional).
2. Crear un ciclo de prueba con cierre futuro y **abrirlo**.
3. Entrar como la persona con jefe y abrir **Mis evaluaciones** (menú Expediente). Deben verse su
   autoevaluación y «Evalúa a tu líder».
4. **Autoevaluación:** elegir una opción (se guarda sola); escribir un comentario en una pregunta de
   texto y salir del campo; probar **Enviar** con una obligatoria sin responder (debe negarse) y luego
   completarla y enviar. Debe pedir confirmación y llegar a la pantalla de éxito.
5. **Editar:** volver a abrir la autoevaluación (solo lectura), pulsar **Editar mis respuestas**, cambiar
   una respuesta, **Cancelar** y comprobar que nada cambió; repetir y pulsar **Guardar cambios**: debe
   reemplazar la respuesta anterior.
6. **Evaluación al líder:** responder y enviar. El diálogo debe decir que es anónima.
7. Mirar la barra inferior del cuestionario en **celular y en escritorio** (es lo que no está verificado
   en un navegador real): que quede pegada al borde, sin tapar el menú inferior del celular, y que los
   botones se puedan pulsar.
8. Como admin, en **Evaluaciones**, **cerrar** el ciclo. Volver a entrar como la persona: todo debe
   quedar en solo lectura, con «Ver mis respuestas».
9. **Quitar el ciclo de prueba** (abajo).

#### Cómo quitar el ciclo de prueba

Desde la parte 2 las respuestas apuntan a la asignación y a la pregunta del ciclo con `ON DELETE
RESTRICT`. Por eso **borrar el ciclo directamente falla** si alguien respondió algo: primero hay que
borrar las respuestas del ciclo y después el ciclo. En el SQL Editor, por cada ciclo de prueba,
reemplazando `<id del ciclo>`:

```sql
begin;

-- 1. Las respuestas del ciclo, acotadas por las asignaciones de ESE ciclo.
delete from rrhh_eval_respuestas
 where asignacion_id in (
   select id from rrhh_eval_asignaciones where ciclo_id = '<id del ciclo>'
 );

-- 2. El ciclo. Arrastra en cascada sus preguntas copiadas y sus asignaciones.
delete from rrhh_eval_ciclos where id = '<id del ciclo>';

commit;
```

Por qué funciona en ese orden:

- `rrhh_eval_respuestas` tiene llaves `restrict` hacia `rrhh_eval_asignaciones (asignacion_id,
  empresa_id)` y hacia `rrhh_eval_ciclo_preguntas (ciclo_pregunta_id)`.
- `rrhh_eval_asignaciones.ciclo_id` y `rrhh_eval_ciclo_preguntas.ciclo_id` son `on delete cascade`
  hacia el ciclo (migración de la parte 1), así que borrar el ciclo se lleva ambas tablas, pero esa
  cascada choca con el `restrict` si todavía hay respuestas. Con las respuestas ya borradas, no choca.
- Las versiones de pregunta del banco **no** se tocan: solo se borra la copia que hizo el ciclo.

Para comprobar antes de borrar: `select count(*) from rrhh_eval_respuestas where asignacion_id in
(select id from rrhh_eval_asignaciones where ciclo_id = '<id del ciclo>');`. El borrado de personas del
padrón también se frena si tienen respuestas (misma regla `restrict`): es a propósito.

La nota de «Cómo quitar el ciclo de prueba» de la parte 1 (un solo `delete` del ciclo) **ya no basta**
en cuanto hay respuestas; usa estas dos sentencias.

## Notas de la parte 1 para la parte 2: cuáles quedaron cumplidas

Las seis notas del final de `evaluaciones-360-parte1.md`:

1. **Respuestas sobre un líder solo con consultas agregadas:** la parte 2 no tiene ninguna lectura de
   respuestas ajenas (solo el autor lee las suyas), así que no hizo falta. **Queda para la parte 3**,
   cuando existan los resultados.
2. **Estado y `enviada_el` del líder no se muestran:** se mantiene. `getCiclos` sigue sin contar las del
   líder, y el estado de una asignación solo lo ve su autor. **Vigila la parte 3.**
3. **`rrhh_eval_respuestas` con `ON DELETE RESTRICT` hacia las asignaciones:** **cumplida** (con una
   llave compuesta que además ata la respuesta a la empresa de su asignación). Sigue pendiente lo de
   hacer «abrir» una sola transacción de Postgres (carrera entre dos aperturas simultáneas): no se tocó.
4. **`employees(id)` en cascada:** **resuelta de forma explícita.** Como las respuestas son `restrict`
   hacia la asignación, no se puede borrar a una persona que ya respondió o recibió respuestas; el
   borrado falla en vez de llevarse las respuestas en silencio.
5. **`sincronizarAsignaciones` se bloquea por completo si un tipo no tiene preguntas:** **sigue igual.**
   Ya la llama «Mis evaluaciones» automáticamente, pero la pantalla ignora el fallo y sigue con lo que
   hay (queda en el registro). Falta que inserte los tipos que sí tienen preguntas. **Partes 3/4.**
6. **Lecturas del banco sin paginar:** **sigue pendiente.** (Las lecturas nuevas de la parte 2 sí
   paginan.)

## Para la parte 3

- `puedeResponder(asignación, ciclo, hoy, firmada)` ya acepta `firmada`, pero hoy el guard de las
  acciones (`exigirMiAsignacion`) le pasa siempre `false` («nada se firma todavía»), y el botón
  **Editar** de la pantalla tampoco lo considera. Cuando exista la firma hay que pasar el valor real en
  ambos sitios; el mensaje «Esta evaluación ya se firmó y no se puede cambiar» ya está listo.
- La regla de anonimato de arriba (solo agregados, mínimo de 3 respuestas, sin ids ni orden de envío) la
  tiene que cumplir la lectura de resultados.
- El retiro del flujo de desempeño anterior es de la parte 4.
