# Casos de RRHH: quejas y denuncias confidenciales (C3) — diseño

Fecha: 2026-10-21. Alcance: portal RRHH (`app/portales/rrhh`, `components/rrhh`, `lib/rrhh`) y las tablas nuevas de Supabase.

## 1. Qué es y por qué

Hoy el portal tiene amonestaciones, procesos de ingreso y baja, incapacidades y trámites, pero no tiene dónde ir cuando alguien quiere reportar algo delicado: una queja, un conflicto entre personas, un acoso, una denuncia. Esas cosas hoy se cuentan en persona o por mensajes sueltos, sin seguimiento ni discreción garantizada.

Un **caso** es un expediente **confidencial** sobre un tema delicado, abierto por un colaborador desde su celular, que solo ven las personas de RRHH **designadas para ese caso**, y que lleva una cronología, documentos y una resolución.

Éxito: un colaborador puede reportar algo con tranquilidad (incluso sin dar su nombre) y recibir respuesta; RRHH lo atiende con orden y dejando rastro; y **nadie que no deba, incluido otro de RRHH, puede ver el caso**.

## 2. Decisiones del usuario (2026-10-21)

- **Solo quejas y denuncias confidenciales** (acoso, conflictos, quejas). Las amonestaciones, los despidos y las incapacidades siguen donde están; no se migran.
- **Cualquier colaborador abre un caso desde su celular.**
- **Anónimo con opción de dar nombre:** si reporta de forma anónima, el portal **no guarda quién fue**; recibe un **código de seguimiento** con el que ve el estado y las respuestas. Si reporta con nombre, RRHH lo ve.
- **Solo las personas designadas por caso** ven y atienden ese caso. No todo RRHH.
- **Una lista de receptores, configurada en Catálogos:** solo ellas ven un caso nuevo y una de ellas designa a quien lo atiende.
- **Si nadie puede ver un caso** (no hay receptores, todos están involucrados, o los designados ya no están): **RRHH** hace de respaldo. Cualquier `admin_rrhh` que no esté involucrado actúa como receptor de ese caso (ve la lista mínima y designa), y cada acción queda en el rastro. No es el super admin.
- **Adjuntos en reportes anónimos: sí se permiten**, con una advertencia visible de que el archivo puede llevar datos que identifiquen a quien lo sube (la primera versión no limpia metadatos).
- **La lista de receptores solo la edita el super admin** (administrador global del portal), y cada cambio queda registrado. Un administrador de RRHH no puede agregarse como receptor.
- **Anónimo solo si la empresa tiene al menos 5 personas activas** (como Pulse); con menos, el reporte es con nombre.

## 3. Objetivos, no objetivos y anti-objetivos

Objetivos
1. Formulario corto de reporte, usable en 375px, para cualquier colaborador con acceso a RRHH.
2. Anonimato real: ni la pantalla, ni los avisos, ni las tablas de la aplicación deben permitir ligar un reporte anónimo con la persona.
3. Visibilidad por caso (no por rol): ver un caso exige estar designado, receptor (solo caso nuevo) o ser quien lo reportó con nombre.
4. Cronología con notas internas, mensajes a quien reportó, documentos privados y una resolución escrita por RRHH.
5. Rastro de quién abrió cada caso, sin contenido.

No objetivos
- No recomienda sanciones ni escribe texto legal o de resolución: lo escribe RRHH.
- No migra ni reemplaza amonestaciones, despidos ni incapacidades.
- No es un canal de denuncias anónimo de cara al público: solo para quien ya tiene acceso al portal.
- No hay asignación automática, plazos legales ni escalamiento automático (se puede agregar después).

Anti-objetivos (haría fallar el proyecto aunque "funcione")
- Que un reporte anónimo se pueda atribuir a una persona por cualquier camino de la aplicación.
- Que un caso sea visible para alguien de RRHH que no está designado, o para la persona involucrada o su jefatura.
- Que un aviso, correo, búsqueda (Ctrl+K), contador, analítica o registro del servidor lleve nombres, contenido o el tipo del caso.

## 4. Quién ve qué

| Quién | Qué ve |
|---|---|
| Quien reporta **con nombre** | Sus propios casos: estado, mensajes que RRHH le dirige, y puede responder. No ve notas internas. |
| Quien reporta **anónimo** | Solo con su código de seguimiento: estado y mensajes que RRHH le dirige, y puede responder con el código. |
| **Receptor** (lista en Catálogos) | Los casos nuevos de su empresa, sin designar, para designar a quien los atiende. Una vez designado el caso, un receptor que no fue designado ya no lo ve. |
| **Designado** en un caso | Ese caso completo (cronología, notas internas, documentos, identidad de quien reportó si fue con nombre). |
| Todos los demás (incluidos `admin_rrhh`, `analista_rrhh`, jefatura, auditor, la persona involucrada) | Nada de los casos. Ni siquiera que existen. |

Conflicto de interés: una persona **involucrada** en un caso nunca puede ser receptora ni designada de ese caso, y el sistema se lo impide por sí mismo, aunque sea receptora en general (decisión del autor, ver sección 9). Tampoco puede ser designada la **jefatura** (cadena de mando) de una persona involucrada. Como el nombre libre no se puede cruzar solo, quien abre un caso nuevo debe marcar "no estoy involucrado/a" antes de verlo (si marca que sí, queda fuera de ese caso y el aviso va a otra persona).

**Respaldo (solo ante un hueco):** si un caso no tiene ningún receptor válido ni designado vigente, cualquier `admin_rrhh` no involucrado actúa como receptor de ese caso: ve la lista mínima y designa a quien lo atienda. No lee el contenido salvo que lo designen. Cada apertura o designación queda en el rastro. El super admin **no** tiene acceso a casos por ser super admin: solo edita la lista de receptores.

## 5. Datos (propuesta; el constructor decide nombres exactos)

Todas las tablas con RLS activada y permisos solo para `service_role`, como el resto de RRHH (el control es el guard del servidor). Tablas con `empresa_id` entran en `TABLAS_CON_EMPRESA` y se leen con `clienteConAmbito`. Migración idempotente con verificador, probada en Docker Postgres, con orden de despliegue: migración antes del código.

- **`rrhh_casos`**: `id`, `empresa_id`, `tipo` (queja, conflicto, acoso, otro), `estado` (nuevo, en_atencion, resuelto, archivado), `descripcion`, `fecha_hechos` (día), `reportado_por_employee_id` **solo si fue con nombre** (NULL si anónimo), `codigo_hash` (hash del código de seguimiento, **solo si fue anónimo**), `creado_dia` (día, **sin hora**, para que la hora no delate al anónimo), `resolucion`, `resuelto_dia`, `updated_at`. Un CHECK: o hay `reportado_por_employee_id` o hay `codigo_hash`, nunca los dos ni ninguno.
- **`rrhh_caso_involucrados`**: `caso_id`, `employee_id` (opcional) o `nombre_libre`.
- **`rrhh_caso_designados`**: `caso_id`, `employee_id` (o correo del portal), `designado_por`, `created_at`. Quien está aquí ve el caso completo.
- **`rrhh_caso_mensajes`**: `id`, `caso_id`, `tipo` (`nota_interna` | `a_quien_reporta` | `de_quien_reporta`), `texto`, `autor_employee_id` (NULL en lo que escribe el anónimo), `created_at`.
- **`rrhh_caso_documentos`**: archivos privados en el bucket `rrhh-documentos` con `caso_id` (como `tramite_id` en trámites); **nunca** aparecen en el expediente de la persona.
- **`rrhh_caso_accesos`**: registro sin contenido de quién abrió un caso y cuándo (inmutable, solo inserta).
- **Receptores:** una lista por empresa en Catálogos (tabla propia o política; el constructor decide). **Solo el super admin la edita**, cada cambio queda en un registro inmutable, y la lista solo la ven el super admin y los propios receptores.
- **Anonimato en lo que se guarda:** para un reporte anónimo, **todas** las marcas de tiempo de sus filas (caso, mensajes, documentos, designaciones) se guardan solo con el día, y los ids son UUID aleatorios (nada secuencial). Los adjuntos del anónimo se guardan con un nombre de objeto aleatorio (sin el nombre original) y sin vínculo con el usuario en la metadata del almacenamiento. Las filas con nombre pueden llevar hora exacta.

El código de seguimiento se genera en el servidor con alta entropía, se muestra **una sola vez** y solo se guarda su **hash**. La consulta por código se limita en cantidad de intentos.

## 6. Flujos

1. **Reportar (colaborador, celular):** formulario con tipo, qué pasó, cuándo, a quién involucra (opcional, de la lista o texto libre), adjuntos opcionales, y un interruptor "anónimo / con mi nombre". Anónimo → pantalla de confirmación con el código y la advertencia de guardarlo. Con nombre → el caso aparece en "Mis casos".
2. **Recibir y designar (receptor):** lista de casos nuevos de su empresa (solo tipo, fecha y "con nombre / anónimo", sin descripción hasta abrirlo, y cada apertura queda en el rastro). Designa a una o más personas (nunca a un involucrado). El caso pasa a `en_atencion`.
3. **Atender (designados):** cronología con notas internas y mensajes a quien reportó, documentos privados, y cambio de estado. Cierre con resolución escrita por RRHH → `resuelto`; después `archivado`. Nada se borra por la interfaz.
4. **Seguimiento (quien reportó):** con nombre, en "Mis casos"; anónimo, ingresando su código en una pantalla simple. Ve estado y mensajes dirigidos a él/ella y puede responder.
5. **Avisos:** a los designados, "tienes un caso asignado" (campana y correo, genéricos); a quien reportó con nombre, "hay una respuesta en tu caso". Al anónimo no se le puede avisar (revisa con su código). Ningún aviso lleva nombres, tipo, ni contenido.

## 7. Restricciones

- Next.js 16, React 19, TypeScript, zod 4, Vitest + Testing Library; `fechaEnHonduras()`; archivos `'use server'` solo exportan funciones async.
- Toda lectura pasa por un guard propio de casos (visibilidad por designación), **separado** del guard de roles de RRHH: tener `admin_rrhh` no abre ningún caso.
- Los casos **no entran** en el buscador (Ctrl+K), en la campana con contenido, en la analítica, en el contador de Pendientes con detalle, ni en exportaciones. Si el contador de la barra suma algo, solo es "tienes casos asignados" sin desglose.
- El servidor no registra (logs) el contenido de un reporte ni el código; las acciones del anónimo no guardan IP, usuario ni hora exacta.
- Limitación a documentar: quien tenga acceso directo a la base (Supabase) puede leer todo; el anonimato protege de la aplicación, no de SQL, igual que en Pulse. La hora exacta del reporte anónimo se omite a propósito para dificultar la correlación con los registros de acceso.
- Móvil primero: formulario y pantalla de seguimiento usables en 375px, botones de 44px, y el flujo de caso funciona sin el escritorio.
- PRs abiertos y nunca mergeados sin autorización; migración se corre a mano antes de desplegar.

## 8. Lo que se deja al constructor

Nombres exactos de tablas y columnas, la forma de guardar la lista de receptores, la longitud y el alfabeto del código, la política de intentos y bloqueo del seguimiento, cómo se prueba el anonimato (test que recorra todas las tablas y los avisos buscando el id de la persona), el orden y la división en PRs, y el diseño visual de las pantallas.

## 9. Llamadas del autor (a confirmar por el usuario)

- Una persona **involucrada** y la **jefatura** de una persona involucrada se excluyen solas de ser receptoras o designadas de ese caso; quien abre un caso nuevo marca "no estoy involucrado/a".
- Los receptores ven los casos nuevos de su empresa solo como lista mínima: **tipo**, **anónimo o con nombre** y la **semana** del reporte (no el día exacto), hasta que abren uno. Cada apertura queda en `rrhh_caso_accesos` (que registra quién **vio** el caso, nunca quién lo reportó).
- El caso pertenece a la **empresa de la ficha** de quien reporta (se toma al enviar). Es una fuga aceptada de "de qué empresa viene", por eso el anónimo exige al menos 5 personas activas.
- Anónimo: solo el día, UUID aleatorios, código guardado como hash. El código tiene alta entropía y se muestra una sola vez; un código perdido **no se recupera**.
- La pantalla de seguimiento por código **requiere sesión del portal** (no es pública); no se guarda IP ni se registra la consulta; el límite de intentos usa un contador sin referencia a ningún caso (cómo lo implementa es del constructor).
- Las acciones de casos **no pasan por `logActivity`** ni por ninguna auditoría que guarde usuario y contenido; los registros de ejecución de Vercel (IP, hora, ruta) quedan fuera del alcance y se documentan como límite.
- Un caso no se borra; solo se archiva. Si una persona deja la empresa, las referencias a su ficha se conservan sin borrar el caso (sin borrado en cascada) y no hay purga ni plazo de retención en la primera versión.
- Quien reporta con nombre ve "Mis casos", no ve las notas internas ni quién está designado, y no puede editar ni retirar el reporte en la primera versión (puede responder).
- **Avisos:** campana (genérica: "tienes una novedad en un caso") y, si se usa correo, con **asunto genérico** "Tienes una novedad en el portal de RRHH", sin la palabra "caso", sin nombres, tipo ni contenido. Quien reporta anónimo no recibe avisos (consulta con su código). Las filas de avisos no llevan `caso_id` visible para otros roles.
- Nada de esto aparece en el buscador, la analítica, los contadores con detalle ni las exportaciones.
- Un `rrhh_caso_designados` removido o reemplazado lo hace un receptor (o, en un hueco, un `admin_rrhh` no involucrado), y queda en el rastro.
- Defensa en profundidad (una función o vista SQL limitada por designación) es opcional; el mínimo es el guard de aplicación con tests que prueben que un rol de RRHH sin designación no lee nada. El constructor decide si añade la capa SQL.
- Los patrones de Pulse (hash, conteos mínimos de grupo, separación de tablas) se reutilizan donde apliquen; los casos tienen su propio guard.
