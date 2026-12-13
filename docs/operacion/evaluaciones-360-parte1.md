# Evaluaciones 360, parte 1: banco de preguntas y ciclos

Esta guía explica qué entrega la parte 1 de las evaluaciones 360, cómo se usa y qué hay que hacer
para desplegarla. La primera mitad es para quien administra en RRHH; la segunda, «Para quien
despliega», es para quien corre la migración.

## Qué entrega la parte 1, y qué no

La parte 1 es **solo para la administración**. Con ella puedes:

- armar el **banco de preguntas** (secciones y preguntas), y
- crear, abrir y cerrar **ciclos** de evaluación, que al abrirse deciden quién evalúa a quién.

**Todavía nadie puede responder una evaluación.** Responder es la parte 2. Por eso, hoy un ciclo
abierto genera las asignaciones pero ninguna persona las ve ni las contesta, y las columnas de
«enviadas» quedan en cero.

Lo que ya existe **no cambia**: el flujo de desempeño de siempre (la tabla `rrhh_evaluaciones` y las
demás tablas de desempeño) sigue igual. Las evaluaciones 360 viven en seis tablas nuevas aparte.

## Quién puede usarlo

Solo el rol **admin_rrhh**. El analista de RRHH (`analista_rrhh`) no administra las evaluaciones, ni
tampoco la jefatura, el colaborador o el auditor. Quien no tiene el rol no ve el menú y, si escribe la
dirección a mano, el portal lo manda a su primera pantalla.

Dónde está:

- Menú **Evaluaciones**, en `/portales/rrhh/evaluaciones`: la lista de ciclos.
- Botón **Banco de preguntas** (y su regreso, **Ciclos**): `/portales/rrhh/evaluaciones/banco`.

## El banco de preguntas

El banco es **de una empresa**. Elige la empresa con el selector de empresa del portal. En el
consolidado (varias empresas a la vez) la pantalla del banco solo pide elegir una empresa y no
permite escribir nada.

### Secciones

Una sección agrupa preguntas («Liderazgo», «Trabajo en equipo»). Puedes:

- **Agregar** una sección (hasta 80 caracteres). No se puede repetir el nombre dentro de la empresa,
  ni cambiando mayúsculas, tildes o espacios.
- **Renombrar** una sección.
- **Subir** o **bajar** una sección para cambiar el orden.
- **Desactivar** o **activar** una sección. Una sección desactivada no entra a los ciclos nuevos.

### Preguntas

Dentro de cada sección, **Nueva pregunta**. Cada pregunta tiene:

| Campo | Qué es |
|---|---|
| Texto de la pregunta | Obligatorio, hasta 600 caracteres. |
| Redacción alternativa | Opcional. Es la redacción para cuando se evalúa a **otra persona** (por ejemplo, «Te escucha» en vez de «Escucho a mi equipo»). |
| Tipo de respuesta | **Niveles**, **Escala de 1 a 5** o **Texto libre**. |
| Niveles | Solo para el tipo Niveles: de **2 a 6** etiquetas, de la más baja a la más alta, hasta 60 caracteres cada una, sin vacíos ni repetidas. |
| Aplica a | **Auto** (la persona se evalúa a sí misma), **Líder** (evalúa a su jefe) y **Equipo** (el jefe evalúa a su gente). Hay que marcar **al menos uno**. |
| Obligatoria | Si hay que contestarla. |
| Permite sin información | Deja contestar «sin información». **No existe en Texto libre**: ahí no aparece la casilla, y una pregunta de texto no puede combinar obligatoria con «sin información». |

Cada pregunta se puede **editar**, **subir**, **bajar**, **desactivar** y **activar**.

**Las preguntas y secciones se desactivan; no se borran.** Así los ciclos que ya las usaron no
pierden nada.

### Qué pasa cuando editas una pregunta (versiones)

El **contenido** de una pregunta es: el texto, la redacción alternativa, el tipo, los niveles, si es
obligatoria y si permite «sin información». Eso va en una **versión**.

- Si cambias algo del contenido, el sistema **siempre crea una versión nueva** y deja esa como la
  vigente.
- La versión anterior se **retira solo si ningún ciclo la copió**. Si algún ciclo ya la copió, se
  queda intacta: lo que se preguntó en ese ciclo sigue siendo lo que se preguntó.
- Nunca se reescribe una versión en el lugar.

Lo que **no** versiona y se puede cambiar libremente: la sección de la pregunta, el orden, a quién
aplica (Auto, Líder, Equipo) y si está activa. Un ciclo ya abierto no se entera de esos cambios,
porque guarda su propia copia.

## Los ciclos

Un ciclo es una ronda de evaluación con nombre, fecha de inicio y fecha de cierre. Estados:
**Borrador**, **Abierto** y **Cerrado**.

### Crear

En **Nuevo ciclo** pones el nombre (hasta 120 caracteres), el inicio, el cierre (no puede ser anterior
al inicio) y marcas las empresas.

- **Cada ciclo es de una sola empresa.** Si marcas varias empresas, se crea **un ciclo por empresa**,
  con el mismo nombre y fechas, todos en borrador.
- Solo puedes marcar empresas a las que tienes acceso.
- Si falla a la mitad, el mensaje dice cuántos se alcanzaron a crear. **Revisa la lista antes de
  reintentar**, para no duplicarlos.

### Abrir

**Abrir ciclo** (pide confirmación). Al abrir, el sistema hace dos cosas:

1. **Congela el banco.** Copia al ciclo las preguntas **activas** de las secciones **activas**, en su
   versión vigente, con el nombre y el orden de la sección. Lo que cambies en el banco después no
   toca este ciclo.
2. **Genera las asignaciones.** Parte de la jefatura registrada en el padrón (`jefe_id`) y toma a los
   colaboradores **activos y con correo** de la empresa del ciclo:
   - cada persona tiene su **autoevaluación**;
   - si su jefe también participa, ella lo evalúa a él (**líder**) y él la evalúa a ella (**equipo**).

El sistema **rechaza** abrir (sin escribir nada) cuando:

- el ciclo no está en borrador;
- la fecha de cierre **ya pasó** («La fecha de cierre de este ciclo ya pasó»);
- ya hay **otro ciclo abierto en esa empresa**;
- la empresa **no tiene colaboradores activos con correo**;
- hay asignaciones de un tipo (autoevaluación, líder o equipo) y **ninguna pregunta activa aplica a ese
  tipo**. El mensaje dice cuál tipo falta.

Solo puede haber **un ciclo abierto por empresa**, y la base de datos también lo impone.

**Si abrir falla a medias, se puede reintentar sin riesgo.** Mientras el ciclo sigue en borrador, el
sistema borra lo que dejó el intento anterior (copias de preguntas y asignaciones; en borrador nadie
pudo contestar nada) y lo vuelve a generar con el banco y el padrón de ese momento. El ciclo pasa a
abierto al final, así que nunca queda abierto a medias.

### Actualizar asignaciones

**Actualizar asignaciones** solo funciona en un ciclo **abierto** y **solo agrega**: suma las
asignaciones que faltan (por ejemplo, alguien que entró después o cambió de jefe). **Nunca borra ni
modifica** las que ya existen. Dice cuántas nuevas agregó. Si algún tipo nuevo no tiene preguntas en
la copia que el ciclo congeló, lo rechaza.

### Cerrar

**Cerrar ciclo** (pide confirmación) solo en un ciclo abierto. **No se puede deshacer.** Cerrar
libera a la empresa para abrir otro ciclo.

### En el consolidado

Con el selector en varias empresas (consolidado):

- La lista de ciclos se **ve**, con el nombre de la empresa en cada uno, y se pueden **crear** ciclos
  marcando empresas.
- **Abrir, Actualizar asignaciones y Cerrar piden una sola empresa.** En esa vista los botones no
  aparecen y cada ciclo dice «Elige una empresa para abrir o cerrar este ciclo».
- El **banco** también pide una sola empresa.

## Límites que conviene conocer

- **Nadie recibe aviso.** Abrir un ciclo no manda correos ni notificaciones. Hasta la parte 2 nadie
  puede además contestar.
- **Quien ingresa tarde o cambia de jefe no entra solo.** Hay que pulsar **Actualizar asignaciones**
  en el ciclo abierto. Está previsto que la parte 2 lo llame automáticamente.
- **Cambiar de jefe no quita asignaciones.** Actualizar solo agrega: las asignaciones viejas se quedan.
- Las evaluaciones y los ciclos de una empresa **nunca se mezclan** con los de otra.

## Para quien despliega

### Orden

1. En el SQL Editor de Supabase, correr entera
   `supabase/migrations/20261211000000_evaluaciones360_banco_ciclos.sql`.
2. Correr `supabase/migrations/verificar-20261211-evaluaciones360-banco-ciclos.sql`. Es de solo
   lectura y devuelve una tabla. **Esperado: 19 chequeos en OK** (más 2 informativos, ambos en 0 si
   nadie sembró nada). Cualquier `>>> FALLA <<<` se resuelve antes de seguir.
3. **Después**, desplegar el código.

La migración **debe correr antes del despliegue**: las pantallas nuevas leen estas tablas y fallarían
sin ellas. Desplegar sin migrar rompe solo las pantallas de Evaluaciones; el resto del portal no
depende de ellas.

**Relación con otras migraciones pendientes: es independiente.** Esta migración solo depende de
`rrhh_empresas`, `employees` y de la función `rrhh_normalizar_nombre`, que ya existen en `main`. Se
puede correr antes o después de cualquier otra pendiente (por ejemplo, las dos de «quitar default»,
que van en su propio momento). Es idempotente: si dudas, se puede volver a correr.

Después de correrla, llenar su fila en `docs/operacion/migraciones-corridas.md` (hoy dice «falta») con
fecha, quién y lo que observó el verificador.

### Advertencias sobre las pruebas

- **El SQL nunca se corrió contra un Postgres real** durante el desarrollo. Las pruebas del código
  no ejercitan ese SQL. Por eso la primera corrida en el SQL Editor es la prueba real: léela con calma
  y, si el verificador no da todo en OK, no despliegues.
- **Los chequeos 8 y 13 del verificador son flojos.** Buscan el índice o el check por su **nombre**
  y que su definición mencione ciertas palabras (`abierto`, `jsonb_array_length`); no comparan la
  definición exacta. Un OK ahí dice que existen, no que estén perfectos. La prueba de humo de abajo
  cubre lo que importa de ambos: que no se pueda abrir un segundo ciclo y que los niveles se validen.

### Prueba de humo después del despliegue

Con una empresa de prueba o una que no moleste (el ciclo de prueba se abre de verdad y queda
registrado):

1. En **Banco de preguntas**, crear una **sección** y una **pregunta** (por ejemplo, tipo Niveles con
   dos niveles, aplicada a Auto, Líder y Equipo).
2. En **Evaluaciones**, **crear** un ciclo de prueba con cierre en una fecha futura.
3. **Abrirlo.** Debe decir «Ciclo abierto» y mostrar la cuenta de autoevaluaciones, al líder y al
   equipo.
4. **Crear un segundo ciclo** de la misma empresa (queda en borrador) e intentar **abrirlo**: debe
   rechazarse con «Ya hay un ciclo abierto…».
5. **Cerrar** el primer ciclo. Debe quedar en Cerrado.
6. **Borrar los ciclos de prueba** (ver abajo).

Si la empresa tiene gente real activa y con correo, la prueba generará asignaciones reales (nadie las
ve ni recibe aviso, pero quedan guardadas en el ciclo cerrado).

#### Cómo quitar el ciclo de prueba

En el SQL Editor, por cada ciclo de prueba:

```sql
delete from rrhh_eval_ciclos where id = '<id>';
```

Esto borra en cascada sus copias de preguntas y sus asignaciones. **Desde la parte 2 esto ya no basta
si alguien respondió algo:** hay que borrar primero las respuestas del ciclo (ver
`docs/operacion/evaluaciones-360-parte2.md`, «Cómo quitar el ciclo de prueba»). Conviene hacerlo porque en la parte 2
las personas verán los ciclos cerrados: una evaluación de prueba sin contestar aparecería en su
historial. La alternativa es hacer la prueba con una empresa de prueba y dejarla ahí.

## Para la parte 2

Notas para quien construya la parte 2 (respuestas y contestar).

1. **Las respuestas sobre un líder se leen solo con consultas agregadas.** Esas consultas nunca
   devuelven `asignacion_id`, `evaluador_id`, `enviada_el` ni marcas de tiempo por fila, y los
   comentarios salen sin ids y **sin el orden en que se enviaron**. Si no, se podría deducir quién dijo qué.
2. **El estado y `enviada_el` de las asignaciones `tipo='lider'` no se muestran nunca mientras el ciclo
   está abierto**, ni siquiera a RRHH. Por eso `getCiclos` ya no cuenta las del líder en «enviadas».
3. **La tabla de respuestas debe referenciar `rrhh_eval_asignaciones` con `ON DELETE RESTRICT`.**
   `limpiarCicloEnBorrador` borra por `ciclo_id` sin comprobar que el estado sea `borrador`: dos
   aperturas simultáneas podrían hacer que la segunda borre las filas vivas de un ciclo que la primera
   acaba de abrir. Lo mejor es que «abrir» pase a ser una sola función/transacción de Postgres.
4. **`employees(id)` es `ON DELETE CASCADE`** desde `evaluador_id` y `evaluado_id`: borrar de verdad a
   un empleado borraría sus asignaciones (y sus respuestas, si estas también cascadean). La parte 2
   debe decidir esto de forma explícita.
5. **`sincronizarAsignaciones` se bloquea por completo** si algún tipo no tiene preguntas congeladas en
   el ciclo. Debería insertar los tipos que sí tienen preguntas e informar de los demás. Importa en
   cuanto la parte 2 lo llame automáticamente.
6. **Las lecturas del banco** (`getSecciones`, `getPreguntas`, `getVersiones`) no están paginadas y
   cortarían en silencio pasadas las 1000 filas.
