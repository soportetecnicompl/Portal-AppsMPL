# Evaluaciones 360: diseño

Fecha: 2026-12-11. Estado: borrador para aprobación.

## Intención y por qué

El portal de RRHH tiene hoy una evaluación en un solo sentido: la jefatura califica a su gente por competencias (escala 1 a 5, con peso) y la persona firma. La autoevaluación es una columna aparte, pequeña, dentro de Desempeño.

El dueño del portal quiere que la experiencia sea como la de otra plataforma (Growth Check, de Bold), que vio en un video: una pantalla de entrada con progreso, un cuestionario por secciones con tarjetas de opciones, barra de avance fija, confirmación al enviar, pantalla final, lista de completadas y edición posterior. Pidió: copiar todo el flujo, mejorar la apariencia sobre la base visual del portal (no copiar el degradado ni los colores de la otra plataforma), **reemplazar** la evaluación actual con **un solo flujo**, y que RRHH pueda agregar, quitar y cambiar las preguntas.

## Decisiones del dueño (tal como las tomó)

1. Cada persona responde, en cada ciclo, tres tipos de evaluación: **autoevaluación**, **evaluación a su líder** y **evaluación a cada persona de su equipo** (el líder evalúa a todo su equipo).
2. **Evaluación al líder anónima.** Lo que cada persona dice de su líder se guarda sin su nombre. El líder y RRHH ven solo promedios por pregunta y comentarios sin nombre, y solo cuando respondieron al menos 3 personas. Con menos: «Aún no hay suficientes respuestas para proteger el anonimato».
3. **Evaluación hacia abajo con firma, como hoy.** Autoevaluación y evaluación del líder al colaborador se muestran lado a lado, con comentario y plan de acción de la jefatura, y la persona firma. La firma queda en su expediente igual que ahora.
4. **Un banco de preguntas editable por RRHH.** Una sola lista; cada pregunta tiene sección, a qué tipos aplica (Auto, Líder, Equipo), redacción propia opcional al evaluar a otra persona, tipo de respuesta (niveles con etiqueta, número 1 a 5, o texto abierto opcional/obligatorio), opción «No cuento con información suficiente», y se puede agregar, reordenar, desactivar y editar. Desactivar, no borrar. Un cambio de texto en una pregunta ya respondida crea una versión nueva; lo ya respondido conserva el texto que vio la persona.
5. **Ciclos.** RRHH crea un ciclo (nombre, fecha de inicio, fecha de cierre, empresas incluidas). Al abrirlo se generan las evaluaciones pendientes a partir de `employees.jefe_id`. Quien se activa después recibe las suyas. Si cambia el líder a mitad de ciclo, lo ya respondido se conserva. Al cierre no se puede responder, todo queda consultable.
6. **Editar después de enviar** mientras el ciclo esté abierto y antes de que la persona firme. Cada cambio pide confirmación («Vas a reemplazar tus respuestas anteriores»). Al firmar o al cerrar el ciclo todo queda fijo.
7. **Datos antiguos** quedan intactos como «Evaluaciones anteriores», solo lectura. No se convierten al banco nuevo. El catálogo de competencias actual deja de usarse en ciclos nuevos pero no se borra.
8. **Anonimato**: total dentro del portal, no criptográfico. Para poder editar, la base guarda quién respondió; ninguna pantalla ni consulta del portal lo expone. El dueño conoce y aceptó esta limitación.

## Metas, no metas, anti-metas

Metas: flujo equivalente al del video en cada pantalla (entrada, cuestionario, confirmación, éxito, solo lectura, edición); banco editable; anonimato real dentro del portal; la firma y el expediente siguen funcionando.

No metas: copiar el aspecto visual de la otra plataforma; convertir evaluaciones viejas; anonimato criptográfico; reportes analíticos más allá de promedios por pregunta y por líder; notificaciones por correo (el dominio de Resend no está verificado, ver memoria del proyecto).

Anti-metas: que cualquier consulta o pantalla del portal permita deducir quién dijo qué sobre un líder (incluido un líder con 3 respuestas donde una persona se pueda identificar por otro dato); tocar una evaluación o firma ya existente; perder la firma como documento de expediente.

## Restricciones

- Multi-empresa: todo se resuelve con el ámbito de empresa existente (`clienteConAmbito`, rol `admin_rrhh`); el banco de preguntas es por empresa. Ciclos incluyen las empresas que RRHH marque.
- Stack existente: Next.js 16 App Router, Supabase (service role en servidor), RLS habilitada con acceso solo vía service role, tests con Vitest. Un archivo `'use server'` exporta solo funciones async. Los componentes cliente solo `import type` de módulos `server-only`.
- Las migraciones las corre el dueño a mano, con un `verificar-*.sql`, antes del despliegue. Se registran en `docs/operacion/migraciones-corridas.md` y en `verificar-estado-base.sql`.
- Nunca push, PR ni merge sin orden explícita del dueño. Nada contra producción.
- Visual: componentes y tokens del portal (marcas `brand-*`, `ink-*`, `success-*`), no los de la otra plataforma.
- El módulo actual (`evaluaciones-view`, `mi-autoevaluacion-view`, `comparacion-evaluacion`, `lib/rrhh/desempeno*`, `autoevaluacion*`) sigue funcionando intacto hasta la parte 4.

## Enfoques considerados

1. **Módulo nuevo al lado del actual y cambio al final (elegido).** Tablas nuevas, ninguna evaluación firmada se toca. Cuesta más y conviven dos flujos un tiempo.
2. Transformar las tablas actuales: evita duplicar, pero obliga a migrar evidencia firmada; un error daña documentos. Descartado.
3. Todo en un solo cambio: imposible de revisar y un fallo bloquea todo. Descartado.

## Entrega en cuatro partes (un PR por parte, ramas apiladas)

1. **Banco y ciclos.** Tablas nuevas: secciones, preguntas (con versiones), ciclos, evaluaciones generadas. Editor de RRHH (agregar, reordenar, editar, desactivar). Abrir un ciclo genera las evaluaciones pendientes desde `jefe_id`; altas posteriores y cambios de líder se manejan como en la decisión 5.
2. **Responder.** Pantalla «Mis evaluaciones» (saludo, anillo de progreso, filtros Todas / Mi autoevaluación / Mi equipo / Mi líder, tarjetas Empezar/Continuar, completadas) y cuestionario (secciones, tarjetas de opciones, barra fija con progreso y números clicables, «Guardar y volver», confirmación, pantalla final, modo solo lectura, edición con confirmación). Avance se guarda solo.
3. **Resultados y firma.** Vista de dos columnas (auto vs. líder) con comentario y plan de acción de la jefatura, firma en el expediente reutilizando el flujo de firma existente; promedios y comentarios anónimos del líder con mínimo 3; vista de RRHH por líder y ciclo.
4. **Retiro de lo viejo.** Ocultar el flujo actual del menú, dejar «Evaluaciones anteriores» solo lectura. Puede quedar como decisión separada cuando todo esté probado.

## Detalles de comportamiento acordados

- Pantalla de entrada: saludo, resumen «N pendientes», anillo de progreso, filtros y tarjetas; debajo, completadas con «Ver mis respuestas».
- Cuestionario: encabezado con avatar y tipo; secciones con contador; «Pregunta n de N», «Respondida ✓», «Opcional»; barra fija con «n de N respondidas», texto de ayuda, puntos numerados que llevan a la pregunta; «Enviar evaluación» solo con todo lo obligatorio respondido; mensajes de ánimo y avisos en 25, 50, 75 y 100 %; comentario abierto con contador (límite 2000).
- «No cuento con información suficiente» solo aparece en preguntas que lo permiten, normalmente al evaluar a otra persona; cuenta como respondida y no entra al promedio.
- Texto de la pregunta: redacción propia al evaluar a otra persona si existe; si no, la general.

## Decisiones del redactor (a revisar por el dueño)

Surgieron de la revisión del constructor; son mías, no del dueño.

- **Congelado por ciclo.** Al abrir un ciclo se toma una copia del banco de preguntas aplicable. Cambios del banco durante el ciclo valen para el siguiente. Así los promedios nunca mezclan textos distintos.
- **Puntaje.** Cada nivel con etiqueta equivale a un número (1 a N, N = cantidad de niveles de la pregunta). Se promedia por pregunta y por sección. No hay nota global ponderada: el peso de las competencias se retira. «No cuento con información» no entra al promedio.
- **Evaluación hacia abajo.** Comentario y plan de acción de la jefatura son campos fijos de esa evaluación (como hoy), no preguntas del banco. El colaborador la ve solo cuando la jefatura la envía. Firma solo si ya envió su autoevaluación. La jefatura puede editarla hasta que la persona firme; al firmar se genera un PDF con las dos columnas, que es lo que se firma y se guarda en el expediente con el flujo de firma existente. La política actual de si la jefatura ve la autoevaluación antes de enviar la suya se conserva.
- **Cambio de líder a mitad de ciclo.** Hacia abajo: lo enviado por el líder anterior se conserva y consulta; el líder nuevo recibe una evaluación nueva; la persona firma la más reciente enviada. Al líder: lo respondido sobre el líder anterior queda con él; la persona no debe una nueva en ese ciclo.
- **Quiénes participan.** Solo empleados activos con acceso al portal. Equipo = reportes directos por `jefe_id`. Sin reglas de antigüedad.
- **RRHH.** Ve las evaluaciones hacia abajo y autoevaluaciones según su alcance actual (como hoy). Nunca ve quién respondió sobre un líder.

## Decisión del dueño posterior a la revisión

- **Resultados de la evaluación al líder solo al cerrar el ciclo.** Mientras el ciclo está abierto, ni el líder ni RRHH ven promedios ni comentarios, ni siquiera cuántas respuestas hay. Al cierre se muestran si hubo al menos 3 respuestas; si no, «Aún no hay suficientes respuestas para proteger el anonimato». Esto evita deducir respuestas individuales viendo cómo se mueve el promedio.

## Decisiones del dueño durante la parte 3 (2026-12-11)

- **La firma es un cambio de estado, como hoy.** La firma actual de evaluaciones no genera PDF ni archivo: solo marca la evaluación como firmada. Se conserva así. Se retira del diseño el «PDF con las dos columnas en el expediente»; la persona ve las dos columnas en pantalla y la firma queda registrada en la evaluación (quién, cuándo, comentario opcional).
- **La parte 3 se entrega en dos: 3a y 3b.** 3a: evaluación hacia abajo (comentario y plan de acción de la jefatura), vista de dos columnas, firma y bloqueo al firmar. 3b: resultados anónimos de la evaluación al líder (solo al cerrar el ciclo, mínimo 3) y vista de RRHH por líder y ciclo.
- **Decisión del redactor (a revisar):** la firma se permite también después de cerrado el ciclo, porque firmar es dar por enterada a la persona de una evaluación ya fija, no responder; si no, quien no alcanzó a firmar quedaría sin poder hacerlo nunca.

## Lo que queda al constructor

Esquema exacto de tablas y llaves; cómo guardar el vínculo respondiente-respuesta de la evaluación al líder de modo que ninguna lectura del portal lo devuelva (por ejemplo, tabla separada sin acceso desde las consultas de resultados); cómo aplicar el mínimo de 3 y evitar deducción cuando un solo dato identifique a alguien; nombres de rutas; el tratamiento de ciclos con empresas distintas; textos finales; pruebas; documentación operativa y los `verificar-*.sql`.

## Riesgos conocidos

- Equipos de 1 o 2 personas: el mínimo de 3 oculta el resultado; es el comportamiento buscado.
- Líder sin `jefe_id` (por ejemplo, gerencia): no recibe «evaluación a mi líder» y su autoevaluación y su equipo sí se generan.
- Dos flujos conviviendo hasta la parte 4: el menú debe dejar claro cuál es el vigente.
