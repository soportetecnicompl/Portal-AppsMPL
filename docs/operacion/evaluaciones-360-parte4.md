# Evaluaciones 360, parte 4: las evaluaciones anteriores quedan solo para consulta

Esta guía explica qué hace la parte 4: retira de uso el flujo de evaluaciones de desempeño anterior a las
evaluaciones 360, sin borrar nada. Complementa a `evaluaciones-360-parte1.md` a `evaluaciones-360-parte3b.md`,
que siguen vigentes.

## Qué entrega la parte 4, y qué no

El flujo anterior (evaluar con competencias, enviar, firmar y la autoevaluación vieja) **se conserva para
consultar, pero ya no se puede escribir en él**. Quien quiera evaluar, firmar o hacer su autoevaluación usa
**Mis evaluaciones** (y RRHH administra los ciclos en **Evaluaciones**).

Todo se controla con **una sola constante**, `EVALUACIONES_ANTERIORES_SOLO_LECTURA`, en
`lib/rrhh/desempeno.ts`. Hoy vale `true`.

**No hay migración y no se toca ningún dato.** No hay nada que correr en el SQL Editor antes de desplegar ni
fila nueva en `docs/operacion/migraciones-corridas.md`. Las evaluaciones, respuestas y firmas existentes quedan
tal cual están en la base.

## Qué queda en solo lectura

Siete acciones del servidor devuelven el mensaje de abajo y **no tocan la base** mientras la constante sea
`true`:

- en `lib/rrhh/desempeno-actions.ts`: `crearEvaluacion`, `guardarRespuesta`, `enviarEvaluacion`,
  `firmarEvaluacion` y `eliminarEvaluacion`;
- en `lib/rrhh/autoevaluacion-actions.ts`: `guardarAutoevaluacion` y `enviarAutoevaluacion`.

El bloqueo es lo primero que hace cada acción después de comprobar la sesión, así que aunque alguien llame a
la acción directamente (con la pantalla oculta), sale el mismo fallo.

**El mensaje que ve quien llama una acción vieja:** «Esta evaluación pertenece al flujo anterior y ya no se
puede modificar. Usa Mis evaluaciones.»

## Qué NO cambia

- **Las amonestaciones** (registrar, descargo, constancias) funcionan exactamente igual. Sus acciones no tienen
  bloqueo.
- **Las lecturas.** Se ve el mismo histórico, con el mismo alcance de siempre (cada quien ve lo suyo, las
  jefaturas lo de su equipo, RRHH lo de la empresa).
- **Las firmas que ya existen.** Una evaluación firmada se sigue viendo completa: su fecha de firma, la
  calificación y la comparación entre la jefatura y la persona.
- **El menú.** La entrada «Desempeño» (o «Mi desempeño») conserva su nombre y su lugar, porque ahí viven las
  amonestaciones; ocultarla las dejaría sin acceso. «Mis evaluaciones» sigue donde estaba.
- **La política de autoevaluación visible** (`getPoliticaAutoevaluacion()`), que la usa el cuestionario 360.

## Cómo se ve

### Pantalla Desempeño

- La pestaña «Evaluaciones» ahora se llama **«Evaluaciones anteriores»**; «Amonestaciones» queda igual.
- Arriba de la lista sale el aviso: «Las evaluaciones anteriores se conservan solo para consulta. Para evaluar,
  firmar o hacer tu autoevaluación usa Mis evaluaciones», con el enlace a `/portales/rrhh/mis-evaluaciones`. Solo
  quien administra evaluaciones (`puedeAdministrarEvaluaciones`) ve además el enlace a
  `/portales/rrhh/evaluaciones`.
- **No hay botones de escribir:** ni «Nueva evaluación», ni calificar (la escala se ve pero no se puede pulsar),
  ni «Enviar al colaborador», ni «Borrar borrador», ni «Firmar mi evaluación».
- Una evaluación que **no está firmada** (borrador o enviada) muestra la etiqueta **«Sin completar (flujo
  anterior)»** en lugar de botones. En una enviada, esa etiqueta **reemplaza** al chip «Enviada — pendiente de
  firma», porque ya nadie puede firmarla. Lo mismo en el panorama «En qué van»: la fila de enviadas dice «Sin
  completar (flujo anterior)».
- La pestaña ya no muestra el contador de «pendientes de firma».
- Ya no aparece el bloque de autoevaluación abierta encima de la lista, y ni siquiera se consultan las autoevaluaciones abiertas.

### Ficha de la persona

El bloque pasa a llamarse **«Evaluaciones anteriores»**. El enlace «Ver todas» solo aparece si hay evaluaciones
(ya no existe «Crear una»). Las enviadas muestran «Sin completar (flujo anterior)» en lugar del chip de pendiente
de firma. Las amonestaciones y el historial disciplinario no cambian.

## Qué se apagó, y por qué

- **El recordatorio diario de firma por correo** (`correrRecordatoriosDeFirma`, en `lib/rrhh/avisos-server.ts`).
  Con la constante activa sale de inmediato, antes de leer la base o el padrón, y devuelve ceros (enviados 0,
  fallidos y omitidos vacíos, evaluados 0). Se apagó porque pediría firmar algo que ya no se puede firmar. El
  cron de avisos diarios sigue corriendo sin error, y los otros avisos (vencimiento de vacaciones, Pulse, purga,
  casos) siguen igual. El botón de «avisos ahora» de la pantalla de solicitudes también corre esa misma función.
- **El aviso inmediato de «evaluación enviada»** deja de salir solo, porque `enviarEvaluacion` está bloqueada.
- **El pendiente «Autoevaluación pendiente»** de Inicio y de la página Pendientes (la campana nunca contó autoevaluaciones). Con la constante activa ni siquiera
  se consulta la base de autoevaluaciones (`lib/rrhh/pendientes-server.ts`) y `pendientesDe`
  (`lib/rrhh/tablero.ts`) no lo incluye. Se apagó porque nadie puede ya escribir esa autoevaluación.

## Evaluaciones viejas a medio hacer

Los borradores y las enviadas sin firmar **quedan como están**: se ven, pero no avanzan. No se borran, no se
migran y no se cierran por nadie. Mientras la constante esté activa:

- un borrador no se puede completar ni enviar ni borrar;
- una enviada no se puede firmar.

## Cómo reactivar el flujo anterior

1. En `lib/rrhh/desempeno.ts`, cambiar `EVALUACIONES_ANTERIORES_SOLO_LECTURA` a `false`.
2. Redesplegar.

Con eso vuelven las acciones, los botones, los recordatorios, los pendientes y el bloque de autoevaluación abierta de Desempeño (con su consulta), y los textos vuelven a los de antes («Evaluaciones», «Crear una», el aviso del recordatorio de firma). El recordatorio, el tablero y la
ficha reciben el valor como un parámetro opcional al final que, si no se pasa, toma la constante; por eso no hay
otro sitio que tocar. No hace falta ninguna migración para ir ni para volver.

## Riesgos y límites, dicho con honestidad

1. **Hay evaluaciones enviadas sin firmar que nadie podrá firmar** mientras la constante esté activa. Siguen
   enviadas en la base y se ven con la etiqueta «Sin completar (flujo anterior)». Es una decisión del dueño:
   si hiciera falta que alguien las firme, hay que reactivar la constante.
2. **La tarjeta de analítica «Sin firmar hace más de 30 días» no se tocó** (decisión del dueño, pendiente). En
   `components/rrhh/analitica/analitica-view.tsx` (línea 346), alimentada por `evaluacionesSinFirmar` en
   `lib/rrhh/analitica/contratos.ts`, `sinFirmar30` en `detalle.ts`, y `listas.ts` y `resumen.ts`, **sigue
   contando las evaluaciones viejas enviadas** que nadie puede firmar ahora. Con el tiempo ese número solo
   crece y puede leerse como una alerta que ya no tiene salida.
3. **Quien tenía una autoevaluación vieja en una evaluación en borrador ya no puede ver sus propias respuestas.** `getEvaluaciones` esconde los borradores al alcance propio y el bloque de autoevaluación no se muestra mientras el flujo esté en solo lectura. Las respuestas siguen en la base.
4. **La constante** está en `lib/rrhh/desempeno.ts`. Ponerla en `false` restaura acciones, botones,
   recordatorios y pendientes (ver «Cómo reactivar»).
5. **La entrada de menú «Desempeño» se mantiene** por las amonestaciones, aunque la parte de evaluaciones ya sea
   solo de consulta.
6. **El código viejo sigue en el repositorio, a propósito.** Su retiro definitivo es una decisión aparte, para
   cuando las evaluaciones nuevas se hayan usado con datos reales.
7. **Nada de esto se probó en un Postgres real ni en un navegador**, solo con pruebas automáticas. Es lo primero
   que mira la prueba de humo.

## Prueba de humo después del despliegue

1. Entrar a **Desempeño**. Ver el aviso de «Evaluaciones anteriores» con el enlace a Mis evaluaciones (y, con
   `admin_rrhh`, también a Evaluaciones; con otro rol, no).
2. Ver la lista de «Evaluaciones anteriores» y confirmar que **no hay botones de escribir** (nueva, calificar,
   enviar, borrar, firmar), en escritorio y en celular.
3. Abrir una evaluación **firmada**: se ve su fecha de firma y la comparación. Abrir una **enviada**: dice
   «Sin completar (flujo anterior)», sin chip de pendiente de firma y sin botón de firmar; lo mismo en el panorama
   «En qué van».
4. Abrir la **ficha** de una persona: el bloque «Evaluaciones anteriores» y su historial siguen ahí.
5. Registrar una **amonestación de prueba** y confirmar que sigue funcionando (y quitarla después si es una de
   prueba).
6. Entrar como un **colaborador que solo tenía autoevaluaciones abiertas**: no ve el bloque de autoevaluación en
   Desempeño y no recibe «Autoevaluación pendiente» en Inicio ni en la página Pendientes.
7. Como RRHH, pulsar el botón de **avisos diarios** en Solicitudes: el resultado sale sin errores y sin
   recordatorios de firma.
8. Confirmar que el menú conserva «Desempeño» y «Mis evaluaciones».

## Qué revisar antes de borrar el código viejo definitivamente

Esto es una lista, no se hace en esta parte:

- Que las evaluaciones nuevas (partes 1 a 3b) se hayan usado con datos reales y que RRHH ya no necesite ver el
  histórico de la pantalla vieja.
- Qué hacer con los datos históricos: conservarlos en solo lectura en otra vista, exportarlos o migrarlos. No
  borrarlos a ciegas.
- Qué hacer con las evaluaciones enviadas sin firmar (ver «Riesgos y límites», puntos 1 y 2), y con la tarjeta de
  analítica «Sin firmar hace más de 30 días».
- Qué comparte el código viejo con lo nuevo antes de borrarlo: `getPoliticaAutoevaluacion()` en
  `lib/rrhh/politicas.ts` (la usa el cuestionario 360), `lib/rrhh/desempeno.ts` (aloja también las funciones de
  amonestaciones y la constante), `desempeno-server.ts` (también lee amonestaciones) y los componentes de la
  ficha.
- Las tablas y columnas de la base que usa el flujo viejo, y qué otras partes del portal las leen (analítica,
  expediente, documentos firmados).
- El recordatorio de firma, el pendiente de autoevaluación y sus pruebas, que habría que retirar junto con la
  constante.
- Que las amonestaciones y la entrada de menú «Desempeño» sigan teniendo dónde vivir.
