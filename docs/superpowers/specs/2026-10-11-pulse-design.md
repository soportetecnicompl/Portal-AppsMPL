# Pulse: encuestas de clima anónimas (B2) — diseño

Fecha: 2026-10-11. Paquete B2 del brainstorm de mejoras de RRHH (`2026-10-10-rrhh-peopleforce-brainstorm.md`).

## 1. Qué es y qué no es

El **Pulse** es una ronda corta de preguntas a los colaboradores sobre el clima (relación con su equipo y su jefatura, carga, ganas de recomendar la empresa). Es **anónimo** y solo se ve **en grupo**.

No es la evaluación de desempeño. Esa mide a **una persona**, va con nombre, la firma y queda en el expediente. Son cosas distintas y no se funden: si el Pulse llevara nombre, la gente no respondería con franqueza, y si el desempeño fuera anónimo, no serviría como antecedente.

**Lo que se comparte con el desempeño es el código, no las tablas:** el control de escala 1 a 5, el cálculo de promedios por grupo y el patrón de rondas con fechas. Las tablas van separadas porque el anonimato exige que una respuesta no pueda enlazarse a una persona, y porque las competencias del desempeño llevan peso y puesto, que el Pulse no necesita. El desempeño no se toca.

## 2. Decisiones del usuario (2026-10-11)

- Mismo motor, Pulse anónimo aparte (no se fusiona con el desempeño).
- **Anónimo con opción de dar nombre:** por defecto anónimo; en una pregunta de contacto la persona puede pedir que RRHH la contacte, con nombre.
- **Quién ve:** RRHH (`admin_rrhh`, `analista_rrhh`) toda la empresa por departamento y sede; cada jefatura solo su equipo y solo si respondieron 5 o más personas. Los comentarios abiertos salen sin nombre. Las solicitudes de contacto llegan solo a RRHH.
- **Preguntas configurables por RRHH**, con cuatro tipos: escala 1 a 5, comentario abierto, eNPS 0 a 10 y solicitud de contacto.
- **Rondas manuales con fechas** (RRHH crea, elige preguntas y destino, abre y cierra). Lo recurrente automático queda fuera de esta versión.

## 3. Datos

Todas las tablas con RLS activada y `grant all` solo a `service_role` (el patrón del resto de RRHH: el servidor accede con la service role y el control es el guard, no RLS).

- **`rrhh_pulse_preguntas`** (catálogo, editable): `id`, `texto`, `tipo` (`escala` | `abierta` | `enps` | `contacto`), `categoria` (texto corto, para agrupar), `orden`, `activo`, `created_at`. Se desactiva, no se borra.
- **`rrhh_pulse_rondas`**: `id`, `nombre`, `estado` (`borrador` | `abierta` | `cerrada`), `abre` y `cierra` (fechas ISO de Honduras), destino (`empresa_id` obligatorio; `departamento_id` y `sede` opcionales: nulo = todos), `creada_por`, `created_at`. Una ronda abierta sin preguntas no es válida (se comprueba al abrir).
- **`rrhh_pulse_ronda_preguntas`**: `ronda_id`, `orden`, `texto` y `tipo` **copiados** al crear la ronda (editar el catálogo después no cambia una ronda hecha).
- **`rrhh_pulse_participacion`**: `ronda_id`, `employee_id`, `fecha` (día, sin hora). `unique (ronda_id, employee_id)`. **No guarda qué respondió.** Sirve para no repetir y para saber la tasa de respuesta.
- **`rrhh_pulse_respuestas`**: `id`, `ronda_id`, `orden_pregunta`, `valor` (entero para escala y eNPS) o `texto` (abierta), y el **grupo** (`empresa_id`, `departamento_id`, `sede`) tal como estaba al responder. **Sin `employee_id`, sin hora y sin fecha** (el grupo incluye además `jefe_id`, la jefatura directa al responder, para el corte de equipo), para que no se pueda cruzar con la participación por orden ni por marca de tiempo. Ver 3b para lo que esto no cubre. Las filas de una persona se insertan en orden aleatorio.
- **`rrhh_pulse_contactos`**: `id`, `ronda_id`, `employee_id`, `mensaje`, `estado` (`nuevo` | `atendido`), `created_at`, `atendido_por`. Con nombre, a propósito. Solo lo ve RRHH.

Restricciones: `valor` entre 1 y 5 para escala y entre 0 y 10 para eNPS (`check` por tipo); `texto` con un tope de longitud.

## 4. Reglas de privacidad (el corazón del diseño)

1. **Umbral de 5.** Ningún corte (empresa, departamento, sede, equipo de una jefatura) se muestra con menos de 5 respuestas. Se informa "grupo menor al mínimo", sin cifra.
2. **Supresión complementaria.** Si ocultar un grupo permitiría deducirlo restando de un total mostrado, se oculta también el siguiente más pequeño del mismo nivel. Es una función pura con tests propios.
3. **Un solo nivel de corte por ronda (decisión de ejecución, 2026-10-11).** Publicar departamento y sede de las mismas respuestas permite restar un nivel del otro y aislar grupos de menos de 5 (demostrado por fuerza bruta: no hay regla simple y sólida entre niveles). Por eso cada ronda tiene un `corte` (`departamento` o `sede`, por defecto departamento), que se elige al crearla, se copia al duplicarla y **no cambia una vez publicada ni vuelve a borrador** (lo impone un trigger). Los resultados muestran solo ese nivel más el total; con un solo nivel la supresión complementaria del punto 2 es suficiente. Para ver el otro corte hay que abrir otra ronda. Quien administra y a la vez es jefatura ve **solo** la vista de RRHH, nunca la de equipo junto a la de corte.
3b. **Mezcla de las respuestas al terminar.** Escribir participación y respuestas en una misma transacción deja el mismo `xmin` en ambas y `ctid` contiguos: cualquiera con SQL podría cruzarlas. Al terminar la ronda, `rrhh_pulse_mezclar` reescribe solo las respuestas en otra transacción (orden aleatorio, ids nuevos). Los resultados no se muestran hasta que la ronda terminó **y** se mezcló. Las respuestas ya no llevan fecha. **Cuándo se mezcla:** al cerrar a mano ("Cerrar" o "Reintentar mezcla"), al abrir los resultados de la ronda, y cada vez que alguien de RRHH abre la página del Pulse (se mezclan, sin bloquear la página, todas las rondas terminadas del ámbito). Una ronda que termina **por fecha** (abierta con `cierra` ya pasado; la lista la rotula "Terminada") no se mezcla sola: hasta que pase una de esas tres cosas, por SQL su participación y sus respuestas siguen enlazables por `xmin`. Regla operativa: cerrar las rondas a mano o visitar la página al vencer; se recomienda un trabajo programado que llame a `rrhh_pulse_mezclar` para las rondas terminadas sin mezclar. **Alcance real del anonimato:** protege frente a RRHH y las jefaturas **a través del portal** (agregados, umbral, un solo corte). **No** protege frente a quien lee la base por SQL, ni siquiera con la ronda mezclada: (1) cada respuesta guarda `departamento_id + sede + jefe_id`, un cuasi-identificador; con unas 60 personas muchas combinaciones corresponden a una sola, y un `JOIN` con `employees` puede reidentificar respuestas; (2) la llamada a `rrhh_pulse_responder` lleva `p_employee_id` y las respuestas en el mismo cuerpo, así que cualquier registro que guarde los parámetros de las sentencias (`log_min_duration_statement`, `log_statement`, pgaudit) las enlazaría; (3) tuplas muertas hasta el `VACUUM`, WAL, respaldos y PITR. Ver los riesgos residuales en §9.
4. **Escribir participación y respuestas va en una sola transacción** (función SQL), para que ni un fallo a mitad ni un reintento dejen una respuesta sin participación o al revés, y para no depender de orden de inserción.
5. **Comentarios abiertos:** sin nombre y sin el grupo más fino que el umbral permita; se muestran mezclados, no ordenados por persona.
6. **Contacto:** la casilla es explícita y separada; el mensaje y el nombre van a `rrhh_pulse_contactos`, nunca a las respuestas. La respuesta anónima y la solicitud no se enlazan.
7. **Nada de esto viaja al cliente sin pasar por el umbral:** el servidor calcula los agregados ya suprimidos; el navegador nunca recibe respuestas crudas.

## 5. Acceso

- **Responder:** cualquier colaborador activo cuyo grupo esté en el destino de una ronda `abierta`, una sola vez. Se valida en el servidor: ronda abierta y dentro de fechas, persona en el destino, sin participación previa.
- **Resultados de toda la empresa, crear y administrar rondas, catálogo, contactos:** solo `admin_rrhh` y `analista_rrhh` (misma fuente única que la analítica, extendida con una función propia `puedeAdministrarPulse(role)`).
- **Resultados del equipo:** jefatura (`alcance: equipo`), solo de su equipo y con el umbral.
- **Auditor y colaborador:** sin resultados.
- Las páginas, las acciones y cualquier ruta de descarga se guardan cada una; el layout no es la puerta.

## 6. Pantallas

- **Catálogos > Preguntas de Pulse:** alta, edición, orden y desactivación de preguntas.
- **Pulse (RRHH):** lista de rondas; crear (preguntas, destino, fechas), duplicar una anterior, abrir y cerrar; resultados por ronda con tasa de respuesta, promedios por pregunta, eNPS (promotores 9-10 menos detractores 0-6), comentarios y bandeja de contactos.
- **Inicio del colaborador:** el pendiente "Tienes una encuesta Pulse abierta" mientras la ronda esté abierta y no haya respondido; abre la pantalla de respuesta.
- **Pulse (jefatura):** resultados de su equipo cuando alcanza el umbral.
- Sin correo en esta versión (Resend aún no está configurado): el aviso es solo el pendiente en Inicio.

## 7. Módulos (lógica pura primero)

- `lib/rrhh/pulse/agregados.ts` (puro): promedios, eNPS, tasa de respuesta por corte.
- `lib/rrhh/pulse/privacidad.ts` (puro): umbral y supresión complementaria.
- `lib/rrhh/pulse/destino.ts` (puro): si una persona está en el destino de una ronda.
- `lib/rrhh/pulse/pulse-server.ts`: lecturas y escritura (única capa con IO), con dobles de Supabase en los tests.
- `lib/rrhh/pulse/pulse-actions.ts`: acciones de servidor; cada una con su guard y `revalidatePath('/portales/rrhh','layout')`.
- Componentes en `components/rrhh/pulse/`.
- Migración SQL a mano (el MCP de Supabase no alcanza el proyecto del portal): tablas, restricciones y la función transaccional. Se prueba en Docker Postgres con fixture, tres corridas y camino de datos sucios (regla del repo).

## 8. Entrega en tres PRs apilados

1. **Datos y reglas:** migración, módulos puros (agregados, privacidad, destino) con sus tests.
2. **Responder:** acción de respuesta, pantalla del colaborador, pendiente en Inicio.
3. **Administrar y ver resultados:** catálogo, rondas, resultados RRHH y de jefatura, contactos.

## 9. Riesgos

- **Reidentificación por cruce:** hora, orden de inserción, grupos muy finos, o diferencias entre cortes. Mitigación: sin hora ni `employee_id` en respuestas, inserción en orden aleatorio, umbral de 5 y supresión complementaria, todo con tests.
- **Grupo pequeño de una empresa nueva** (hoy AISA y ACC tienen cero empleados): sus rondas simplemente no mostrarán cifras; es el comportamiento esperado, no un error.
- **Cambio de departamento o sede después de responder:** el grupo queda tal como estaba al responder; los cortes históricos no se reescriben.
- **Una persona con dos cuentas o reintento:** la restricción única de participación y la transacción lo impiden.
- **Ronda terminada por fecha sin mezclar:** no hay ningún proceso que la mezcle al vencer. Se mezcla al cerrarla, al ver sus resultados o cuando RRHH abre la página del Pulse; mientras tanto el cruce por `xmin` sigue posible por SQL. Mitigación operativa: cerrar a mano o visitar la página; recomendado, un trabajo programado (p. ej. diario) que llame a `rrhh_pulse_mezclar` para las rondas terminadas sin mezclar.
- **Riesgos residuales frente a quien lee la base por SQL** (aceptados por ahora; sin cambio de esquema en esta versión):
  1. **Cuasi-identificador en las respuestas:** `departamento_id + sede + jefe_id` señala a una sola persona en muchas combinaciones (unas 60 personas); un `JOIN` con `employees` reidentifica respuestas aun después de mezclar.
  2. **Parámetros registrados:** `rrhh_pulse_responder` recibe `p_employee_id` junto con las respuestas; un registro de sentencias con parámetros (`log_min_duration_statement`, `log_statement`, pgaudit) los enlazaría. Acción: revisar la configuración de registros de Supabase y dejar apagado el registro de parámetros.
  3. **Almacenamiento:** tuplas muertas hasta el `VACUUM`, WAL, respaldos y PITR conservan el estado previo a la mezcla.
  4. **Ronda terminada por fecha sin mezclar:** el cruce por `xmin` sigue vigente hasta que se mezcle (ver el punto anterior).
- **Estado latente de lecturas sin ámbito de empresa** (`rrhh-lecturas-sin-ambito-incremento-3`): todas las lecturas de Pulse llevan el ámbito de empresa desde el primer día.

## 10. Fuera de alcance

Rondas recurrentes automáticas; avisos por correo; cruzar clima con desempeño en la analítica (queda como mejora posterior, con su propio umbral); preguntas condicionales; exportación a Excel de los resultados.
