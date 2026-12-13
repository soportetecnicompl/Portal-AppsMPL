# Evaluaciones 360, parte 3b: resultados anónimos de la evaluación al líder

Esta guía explica qué entrega la parte 3b de las evaluaciones 360, quién ve qué y cuándo, qué riesgos
quedan y cómo probarla. Complementa a `evaluaciones-360-parte1.md` (banco y ciclos),
`evaluaciones-360-parte2.md` (responder) y `evaluaciones-360-parte3a.md` (evaluación hacia abajo y
firma), que siguen vigentes.

## Qué entrega la parte 3b, y qué no

Cuando un ciclo se **cierra**, cada líder puede ver **lo que su equipo dijo de él** en la evaluación al
líder (`tipo = 'lider'`), y RRHH puede ver lo mismo por líder y ciclo. Siempre sin nombres, y solo si
respondieron **al menos 3 personas**.

**No hay migración.** Esta parte solo lee tablas que ya existen desde las partes 1 a 3a. No hay nada que
correr en el SQL Editor antes de desplegar, ni fila nueva en `docs/operacion/migraciones-corridas.md`.

**Todavía no hay** (es la parte 4, o queda fuera):

- el **retiro** del flujo de desempeño anterior;
- una vista de RRHH de la **evaluación hacia abajo** (lo que escribió cada líder, el plan de acción, la
  firma y el comentario de la persona al firmar). Esta parte solo trae los resultados de la evaluación
  **al** líder;
- comparaciones entre ciclos, notas globales, exportaciones o PDF;
- cualquier aviso por correo de que ya hay resultados.

## Qué ve cada quien, y cuándo

### Regla general

| Momento | El líder | RRHH (quien administra evaluaciones) |
|---|---|---|
| Ciclo en borrador o abierto | Nada. No tiene enlace; si abre la dirección a mano, ve «Los resultados se publican cuando el ciclo se cierra». | El enlace «Resultados» no aparece. Si abre la dirección a mano, la lista sale vacía con el mismo aviso; el detalle de un líder, también. |
| Ciclo cerrado, 0 a 2 evaluaciones enviadas sobre ese líder | Solo el aviso «Aún no hay suficientes respuestas para proteger el anonimato». | El líder aparece con la insignia «Sin suficientes respuestas», sin enlace «Ver». Si abre el detalle a mano, el mismo aviso. |
| Ciclo cerrado, 3 o más enviadas | Los resultados (abajo). | El líder aparece con «Con resultados» y «Ver»; el detalle es la misma vista que ve el líder. |

**Con el ciclo sin cerrar no hay números ni conteos en ningún sitio.** El servidor ni siquiera consulta
las asignaciones `lider` ni las respuestas: devuelve el aviso antes. Lo que cuenta es el estado del
ciclo, **no su fecha de cierre**: un ciclo cuya fecha ya pasó pero que nadie cerró sigue sin mostrar
nada (ver «Publicar: cerrar el ciclo»).

**Con menos de 3 enviadas no sale ningún número, ni siquiera cuántas son.** El líder y RRHH no pueden
distinguir 0 de 1 o de 2. Solo cuentan las evaluaciones **enviadas**: una a medio llenar no suma.

### El líder

- **Dónde:** en «Mis evaluaciones» aparece la sección **«Lo que tu equipo opina de tu liderazgo»**, con
  una tarjeta por ciclo cerrado y el botón **«Ver resultados»**, que lleva a
  `/portales/rrhh/mis-evaluaciones/liderazgo/<id del ciclo>`.
- **Qué ciclos salen en la lista:** los ciclos **cerrados** de su empresa en los que ella tiene
  asignadas evaluaciones de **equipo** propias como evaluadora. Basta con tener la asignación: no
  importa que la haya enviado o no. La lista se arma solo con esas asignaciones suyas; nunca lee las
  evaluaciones al líder. Por eso la tarjeta sale **aunque nadie la haya evaluado**: al abrirla verá el
  aviso. Y al revés, un líder que recibió evaluaciones pero no tuvo ninguna asignación de equipo propia
  en ese ciclo no ve la tarjeta, aunque la dirección directa sí le funciona.
- **Solo los suyos.** De la dirección solo sale el ciclo; el líder siempre es la persona que inició
  sesión (se busca por su correo en el padrón). No hay forma de pedir los de otra persona por esa ruta.
  Un ciclo inexistente o de otra empresa da «no encontrada».
- Quien administra RRHH y también es líder ve los suyos por esta misma ruta, como cualquier líder.
- Requiere entrar al portal de RRHH y estar en el padrón con correo, igual que responder (parte 2).

### RRHH

- **Quién:** solo el rol que administra evaluaciones (`puedeAdministrarEvaluaciones`: hoy, `admin_rrhh`).
  Cualquier otra persona que abra una de estas direcciones es **redirigida** a su pantalla de inicio
  **antes** de que se lea nada.
- **Dónde:** en **Evaluaciones**, cada ciclo **cerrado** tiene el botón **«Resultados»** (también en el
  consolidado), que lleva a `/portales/rrhh/evaluaciones/<id del ciclo>/resultados`: la lista de
  líderes del ciclo.
- **La lista:** los líderes que recibieron al menos una evaluación al líder en ese ciclo (enviada o no),
  en orden alfabético, cada uno con **«Con resultados»** (3 o más enviadas) o **«Sin suficientes
  respuestas»**. **Nunca dice cuántas respuestas hay.** Solo los que tienen resultados llevan «Ver».
- **Ciclo cerrado sin ninguna evaluación al líder:** la lista sale vacía con el aviso «Nadie evaluó a un
  líder en este ciclo». Con el ciclo sin cerrar, el aviso es «Los resultados se publican cuando el ciclo
  se cierra».
- **El detalle** (`…/resultados/<id del líder>`) es la misma vista que ve el líder.
- El ciclo tiene que estar en el ámbito de quien consulta; si no, «no encontrada». En el consolidado,
  cada ciclo se resuelve con la empresa de su propia fila.

## Qué se muestra cuando hay resultados

- **«N personas respondieron»**: las evaluaciones al líder enviadas en ese ciclo.
- **Por sección:** «Promedio de la sección», que es el promedio de los promedios de sus preguntas que
  tienen datos, con un decimal. Si ninguna tiene, «sin datos suficientes». **No hay nota global.**
- **Por pregunta** (las de la copia congelada del ciclo marcadas para Líder, con su texto de líder, en
  el orden de la copia):
  - en las de **niveles** o **escala**: «Promedio: X» con un decimal y una barra por cada nivel con su
    cantidad («Nivel <etiqueta>: n»), incluidos los niveles que nadie eligió (con 0);
  - si la pregunta tiene **menos de 3 respuestas con valor** (por ejemplo porque los demás eligieron
    «No cuento con información suficiente»), dice **«Sin datos suficientes»** y no muestra ni promedio
    ni barras, aunque el ciclo tenga 3 o más enviadas. Las demás preguntas sí se muestran;
  - «No cuento con información suficiente» **no entra** ni al promedio ni a las barras;
  - en las de **texto**: «Las respuestas escritas están en Comentarios».
- **«Comentarios»**: los textos escritos, agrupados por pregunta, con la nota «Se muestran sin nombre y
  en orden aleatorio». Se descartan los vacíos y se recortan los espacios de los extremos; el resto se
  muestra tal cual (hasta 2000 caracteres). El orden se **baraja en el servidor cada vez que se abre la
  pantalla**, así que puede cambiar de una visita a otra: es a propósito.

Ningún dato de la vista dice quién respondió, cuándo, ni en qué orden.

## Qué se lee de la base, y qué nunca

Las lecturas de esta parte (`lib/rrhh/evaluaciones/resultados-server.ts`) piden solo esto:

- **Asignaciones al líder** (`rrhh_eval_asignaciones` con `tipo = 'lider'`): solo `id, evaluado_id,
  ciclo_id, estado`. Para los resultados, además se filtra en la base por ciclo, por el líder y por
  `estado = 'enviada'`.
- **Respuestas** de esas asignaciones (`rrhh_eval_respuestas`): solo `ciclo_pregunta_id, valor,
  sin_info, comentario`, pedidas por la lista de ids de asignación.

**Nunca se leen** `evaluador_id`, `enviada_el`, `created_at` ni `updated_at` de las asignaciones al
líder, ni `asignacion_id`, `created_at` ni `updated_at` de sus respuestas. Sin `asignacion_id` en la
respuesta leída, el código no las vuelve a juntar por persona. Los ids de asignación
se usan solo dentro del servidor para pedir las respuestas y no llegan a la pantalla. Hay pruebas que
fallan si alguna de esas lecturas pide otra columna (sobre lo que recibe el doble de Supabase y sobre
el código fuente).

El nombre del líder sale del padrón de la empresa del ciclo. De quien respondió no se lee nada.

Las cuentas de «enviadas» de la lista de ciclos de RRHH **siguen sin incluir** las evaluaciones al
líder; lo que sí muestra esa lista, como antes, es cuántas asignaciones «al líder» tiene el ciclo en
total.

## Publicar: cerrar el ciclo

Los resultados aparecen **en el momento en que se cierra el ciclo**, sin ningún otro paso: en
**Evaluaciones**, **«Cerrar ciclo»** (pide confirmación: «Ya no se podrá responder y no se puede
deshacer»). Solo se cierra un ciclo abierto, y en el consolidado hay que elegir antes una empresa.

- **El ciclo no se cierra solo.** Pasada la fecha de cierre ya no se puede responder, pero los
  resultados no se publican hasta que alguien pulse «Cerrar ciclo».
- **Un ciclo cerrado no se puede reabrir desde el portal.** En el código, `cerrarCiclo` solo pasa de
  `abierto` a `cerrado` (con el estado en la condición de la escritura) y `abrirCiclo` solo acepta un
  ciclo en `borrador`; no existe ninguna acción que vuelva un ciclo de `cerrado` a `abierto`. Volver
  atrás solo sería posible con SQL directo, y no se recomienda: reabrir dejaría responder y editar de
  nuevo con los resultados ya vistos.
- Cierra el ciclo **cuando ya no esperes más respuestas**: lo que se envíe después ya no se puede, y los
  líderes con menos de 3 enviadas quedan con el aviso para siempre en ese ciclo.

## Riesgos y límites, dicho con honestidad

1. **El anonimato es una regla de lectura, no criptografía.** La base guarda quién contestó cada
   evaluación al líder (`evaluador_id` en la asignación, y la respuesta cuelga de la asignación): hace
   falta para que la persona pueda volver a abrir y editar la suya mientras el ciclo está abierto. Lo que
   se promete es que **el portal** no lo muestra. Quien tenga acceso directo a la base (SQL Editor,
   llave de servicio) puede cruzar asignaciones y respuestas y saber quién dijo qué.
2. **Con exactamente 3 respuestas iguales, la distribución muestra la respuesta de cada persona.** Si
   las 3 eligieron el mismo nivel, el líder sabe lo que contestó cada una (aunque no quién es quién,
   ya sabe que todas dijeron lo mismo). Más en general, comparar las personas de una pregunta (la suma
   de sus barras) con el total de «N personas respondieron» revela cuántas eligieron «No cuento con
   información suficiente» o dejaron una opcional sin responder; en un equipo pequeño eso puede orientar
   la deducción.
3. **Un comentario que identifica a su autor no se puede proteger por código.** Si alguien escribe su
   nombre, un dato personal, un hecho que solo él conoce o con un estilo reconocible, el comentario se
   muestra tal cual. El cuestionario ya avisa que la evaluación es anónima; conviene recordarlo al abrir
   el ciclo.
4. **Equipos de 3 o poco más.** Cumplir el mínimo no basta si el líder puede deducir por otro lado quién
   respondió (por ejemplo, sabe que una de las tres personas estuvo de vacaciones y otra le dijo que ya
   envió). Además, en la lista de RRHH, «Con resultados» en un equipo de 3 significa que respondieron
   los 3. El código no puede evitar esas deducciones.
5. **Con 0 a 2 respuestas no hay ningún dato.** El líder solo ve el aviso y RRHH solo ve «Sin
   suficientes respuestas», **sin conteo**: RRHH no puede saber si nadie respondió o si faltó una sola
   persona, ni seguir desde el portal la participación en las evaluaciones al líder (tampoco antes de
   cerrar). Es lo buscado, pero si se quiere animar a responder hay que hacerlo en general, sin saber
   a quién le falta.
6. **Un líder que ya no está en el padrón de la empresa del ciclo** (por ejemplo, porque pasó a otra
   empresa) sale en la lista de RRHH como «Sin nombre en el padrón», sin «Ver», y su detalle da «no
   encontrada»; él tampoco lo puede ver por su ruta, que busca el ciclo en su empresa actual. Esos
   resultados quedan inaccesibles desde el portal. Lo mismo, solo en la lista, si su fila del padrón no
   tiene nombre ni apellido.
7. **Nada de esto se probó en un Postgres real ni en un navegador.** Solo con las pruebas automáticas
   (con un doble de Supabase). Las consultas, la paginación de las lecturas, el aspecto de las barras y
   de la pantalla en celular y escritorio están sin verificar: es lo primero que mira la prueba de humo.

Otros límites menores:

- La tarjeta de «Lo que tu equipo opina de tu liderazgo» depende de tener asignada alguna evaluación de
  equipo en ese ciclo (enviada o no; ver «El líder»), no de haber recibido evaluaciones.
- Un **cambio de líder a mitad de ciclo** da dos conjuntos separados: cada líder ve solo las evaluaciones
  que se hicieron sobre él, con su propio mínimo de 3. No se mezclan ni se suman.
- Nadie recibe aviso de que ya hay resultados (y los correos del portal no salen hasta verificar el
  dominio en Resend).

## Para quien despliega

### Orden

1. Las migraciones de las partes 1, 2 y 3a **ya corridas** (ver sus guías y
   `docs/operacion/migraciones-corridas.md`). Esta parte las necesita todas: lee las columnas de la
   parte 3a desde «Mis evaluaciones».
2. **No hay migración en esta parte.** Desplegar el código.

### Prueba de humo después del despliegue

Conviene hacerla en una empresa de prueba, o en una donde se pueda borrar el ciclo después. Necesitas:

- **un líder** de prueba y **al menos 4 personas** con ese líder como jefe registrado, todas con acceso
  al portal de RRHH (ver la parte 2) y poder entrar como cada una;
- una cuenta con rol **`admin_rrhh`** y otra cuenta **sin** ese rol (por ejemplo, una de las 4 personas).

1. En **Banco de preguntas**, tener al menos una pregunta aplicada a **Líder** de Niveles (mejor si
   permite «No cuento con información suficiente») y una de Texto libre, más lo mínimo que pidan Auto y
   Equipo para que el ciclo abra.
2. Crear un ciclo de prueba con cierre futuro y **abrirlo**.
3. **Desde 4 cuentas del equipo:** abrir «Evalúa a tu líder», responder (que no todas elijan lo mismo;
   escribir algún comentario) y **enviar**.
4. **Con el ciclo abierto, comprobar que no se ve nada ni hay conteos:**
   - como el líder, «Mis evaluaciones» no tiene la sección «Lo que tu equipo opina de tu liderazgo»; y
     abriendo a mano `/portales/rrhh/mis-evaluaciones/liderazgo/<id del ciclo>` sale solo «Los
     resultados se publican cuando el ciclo se cierra»;
   - como RRHH, el ciclo no tiene «Resultados»; abriendo a mano
     `/portales/rrhh/evaluaciones/<id del ciclo>/resultados` sale la lista vacía con el mismo aviso, y
     `…/resultados/<id del líder>` también;
   - en ninguna de esas pantallas aparece un número de respuestas.
5. Como RRHH, **cerrar** el ciclo.
6. **Como el líder:** en «Mis evaluaciones» aparece la sección con «Ver resultados». Abrirla: «4
   personas respondieron», promedios por sección y por pregunta, barras por nivel con sus cantidades y
   los comentarios con la nota de orden aleatorio, sin ningún nombre. Recargar: los comentarios pueden
   cambiar de orden. Mirarla en **celular y en escritorio**.
7. **Como RRHH:** «Resultados» del ciclo: el líder con «Con resultados» y «Ver», sin ningún conteo. «Ver»
   muestra lo mismo que vio el líder.
8. **Permisos:** con la cuenta sin `admin_rrhh`, abrir a mano
   `/portales/rrhh/evaluaciones/<id del ciclo>/resultados` y `…/resultados/<id del líder>`: debe
   **redirigir** a su pantalla de inicio, sin mostrar nada del ciclo.
9. **Con 2 respuestas:** como un ciclo cerrado no se reabre, crear un **segundo ciclo de prueba**,
   abrirlo, enviar la evaluación al líder desde **solo 2** cuentas (si quieres, deja una tercera a medio
   llenar sin enviar: no debe contar) y cerrarlo. Como el líder: **solo** «Aún no hay suficientes
   respuestas para proteger el anonimato», sin números ni comentarios. Como RRHH: el líder con «Sin
   suficientes respuestas», sin «Ver» y sin conteo; el detalle abierto a mano muestra el mismo aviso.
   (Si tienes un segundo líder con su propio equipo, puedes hacer este paso en el primer ciclo con él.)
10. **Quitar los ciclos de prueba** (abajo).

#### Cómo quitar el ciclo de prueba

Esta parte no crea tablas ni columnas, así que se usa **el mismo SQL de la parte 3a**: la sección «Cómo
quitar el ciclo de prueba» de `evaluaciones-360-parte3a.md`, con sus tres pasos dentro de una
transacción (paso 0, quitar las firmas del ciclo; paso 1, borrar las respuestas de las asignaciones de
ese ciclo; paso 2, borrar el ciclo, que arrastra en cascada sus preguntas copiadas y sus asignaciones).
Se corre una vez por cada ciclo de prueba. Las evaluaciones al líder nunca se firman, pero el paso 0 hace
falta igual si en el ciclo alguien firmó su evaluación hacia abajo. **Nunca uses ese SQL en un ciclo
real.**

## Notas de la parte 3a para la parte 3b: cuáles quedaron cumplidas

De la sección «Para la parte 3b» de `evaluaciones-360-parte3a.md`:

- **Nada lee, cuenta ni devuelve `evaluador_id`, `enviada_el`, `updated_at` de las asignaciones
  `lider`:** **cumplida**, con pruebas de ejecución y de código fuente. El estado sí se lee, pero solo
  para filtrar las enviadas y contarlas por líder dentro del servidor; nunca llega por fila a la
  pantalla.
- **Solo agregados, sin ids de asignación ni de respuesta en pantalla:** **cumplida.**
- **Mínimo de 3 por líder y ciclo, sobre enviadas, sin la cuenta exacta por debajo:** **cumplida.**
- **Cuidado con la deducción:** sin desgloses por departamento ni por otro dato. Queda el riesgo de la
  distribución en grupos pequeños (ver «Riesgos y límites», puntos 2 y 4).
- **Comentarios barajados, sin orden de envío, fecha ni autor:** **cumplida** (barajado aleatorio en el
  servidor en cada lectura).
- **Solo con el ciclo cerrado:** **cumplida**, y sin leer nada antes.
- **Las cuentas de «enviadas» de RRHH siguen sin incluir las del líder:** **cumplida** (no se tocaron).
- **Lo de la parte 3a que RRHH todavía no ve** (comentario y plan del líder, firma, comentario de la
  persona al firmar): **sigue pendiente**; esta parte no lo trae.

## Para la parte 4 (retiro de lo viejo)

- **Retirar el flujo de desempeño anterior** («Mi desempeño» y sus pantallas, acciones y lecturas) sin
  romper lo que reutiliza la 360: la política de autoevaluación visible (`getPoliticaAutoevaluacion()`
  en `lib/rrhh/politicas.ts`) la usa el cuestionario de la parte 3a. Revisar qué más comparte antes de
  borrar, y qué hacer con los datos históricos del flujo viejo (conservarlos en solo lectura o
  migrarlos; no borrarlos a ciegas).
- **Menú:** quitar las entradas del flujo viejo y dejar «Mis evaluaciones» y «Evaluaciones» como únicas
  puertas (revisar `lib/rrhh/menu` y sus pruebas).
- **Vista de RRHH de la evaluación hacia abajo:** sigue sin existir (ver arriba). Si la parte 4 la trae,
  esa evaluación **no es anónima** y puede mostrar nombres, pero **no debe mezclarse** con la vista de
  resultados del líder ni leer nada de `lider` con columnas de autoría.
- **Si se toca algo de los resultados del líder**, mantener las reglas de esta guía: solo con el ciclo
  cerrado, mínimo de 3 sin conteo por debajo, solo las columnas permitidas, comentarios barajados. Las
  pruebas de columnas de `resultados-server.test.ts` deben seguir pasando sin aflojarlas.
- **Pendientes heredados que siguen abiertos:** `sincronizarAsignaciones` se bloquea por completo si un
  tipo no tiene preguntas; lecturas del banco sin paginar; la carrera entre dos aperturas simultáneas
  de un ciclo; los diálogos que no atrapan el foco; no hay salida para quien no envió su autoevaluación
  antes del cierre (no podrá firmar). Ver las partes 2 y 3a.
- **Antes de llevar todo a producción:** la prueba de humo de las partes 3a y 3b en un Postgres real y
  en un navegador, porque nada de eso se ha hecho.

## Parte 4

Las evaluaciones anteriores quedaron solo para consulta; ver `evaluaciones-360-parte4.md`.
