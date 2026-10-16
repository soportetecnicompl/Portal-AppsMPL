# Trámites: formularios de solicitud con aprobación de RRHH (C2) — diseño

Fecha: 2026-10-15. Subproyecto C2 del paquete C («Autoservicio») del brainstorm de mejoras de RRHH (`2026-10-10-rrhh-peopleforce-brainstorm.md`). C1 (experiencia del colaborador: móvil, Ctrl+K, campana) y C3 (casos de RRHH) tienen cada uno su spec.

## 1. Qué es

**Trámites** es una bandeja de formularios con aprobación: el colaborador crea un trámite desde *Mis trámites* y RRHH lo atiende. Hoy RRHH recibe estas peticiones por correo o mensajería, sin rastro ni estado.

Tres tipos en la primera versión:

1. **Constancia de trabajo**, en dos modelos: **sin sueldo** y **con sueldo**. Al aprobar, el portal genera el PDF.
2. **Solicitud libre a RRHH**: asunto, descripción y adjunto opcional, para lo que no tenga formulario propio. Es el puente hacia los casos de RRHH (C3).
3. **Permiso especial** (matrimonio, duelo, etc.): tipificado con los días que fija la política de RRHH; al aprobar crea la ausencia en el calendario.

**Fuera de esta versión:** cambio de datos personales (queda para después, necesita reglas por campo y auditoría), aviso por correo (Resend no está configurado; el aviso será la campana de C1) y cualquier cambio automático al expediente.

Reutiliza lo que ya existe: la máquina de estados de las solicitudes (`lib/rrhh/estados-solicitud.ts`), el hilo de comentarios (`rrhh_comentarios`), los documentos del expediente (`rrhh_documentos` y el bucket privado `rrhh-documentos`) y las políticas de RRHH (`rrhh_politicas`).

## 2. Decisiones del usuario (2026-10-15)

- Al aprobar una constancia, **el portal genera el PDF**.
- **Dos modelos de constancia:** sin sueldo y con sueldo. La de sueldo solo puede aprobarla quien ya tiene `canSeeCompensation`, y deja rastro de quién la emitió y cuándo.
- Formularios de la primera versión: **constancia, solicitud libre y permiso especial**. Todos los aprueba RRHH. El cambio de datos personales queda fuera.

## 3. Principio del texto legal

Igual que con los contratos (`lib/rrhh/contrato-documento.ts`), **el sistema no redacta texto legal**. RRHH pega el modelo que ya tiene aprobado y marca los datos variables con `{{marcadores}}`; el sistema solo resuelve marcadores.

- Un marcador sin dato **nunca sale en blanco**: la emisión se niega y se informa qué falta.
- Un marcador que el sistema no conoce tampoco se deja pasar como literal.
- Marcadores de la constancia: `{{nombre}}`, `{{identidad}}`, `{{puesto}}`, `{{departamento}}`, `{{empresa}}`, `{{fecha_ingreso}}`, `{{fecha_emision}}`, `{{numero}}` y, solo en el modelo con sueldo, `{{sueldo}}` (monto y moneda tal como están en el expediente).
- Sin plantilla activa del modelo pedido, no se puede aprobar esa constancia (mensaje claro a RRHH).
- El módulo que resuelve marcadores es puro, sin IO ni `new Date()`, con tests propios (el patrón de `contrato-documento.ts` se reutiliza o se generaliza, sin copiar y pegar).

## 4. Datos

Todas las tablas con RLS activada y `grant all` solo a `service_role` (el patrón de RRHH: el servidor accede con la service role y el control es el guard).

- **`rrhh_tramites`**: `id`, `empresa_id` (obligatorio, del ámbito de la persona), `employee_id`, `tipo` (`constancia_sin_sueldo` | `constancia_con_sueldo` | `libre` | `permiso_especial`), `estado` (`pendiente` | `aprobada` | `rechazada` | `cancelada`), `asunto`, `descripcion`, `datos` (jsonb acotado por tipo: p. ej. destinatario de la constancia, o el tipo de permiso y las fechas), `solicitante_email`, `resuelto_por_email`, `resolucion` (texto), `resuelto_el`, `documento_id` (nullable; el PDF emitido), `ausencia_id` (nullable; la ausencia creada), `created_at`, `updated_at`. Restricciones: `datos` con un tope de tamaño; `estado` y `tipo` por `check`; una aprobada o rechazada tiene `resuelto_por_email` y `resuelto_el` (check); un `documento_id` solo en constancias aprobadas; un `ausencia_id` solo en permisos especiales aprobados.
- **`rrhh_tramite_plantillas`**: `id`, `modelo` (`constancia_sin_sueldo` | `constancia_con_sueldo`), `nombre`, `cuerpo` (con marcadores), `activa`, `creada_por_email`, `created_at`. Una sola activa por modelo (índice único parcial). Una plantilla usada no se edita: se crea una nueva versión y se desactiva la anterior (el PDF ya emitido conserva el texto con que se emitió).
- **`rrhh_tramite_numeracion`**: correlativo por empresa y año, asignado en una **función SQL** con bloqueo (`insert … on conflict do update … returning`), para que dos aprobaciones simultáneas nunca repitan número. Formato `AAAA-NNNN` por empresa.
- **`rrhh_comentarios`** (existente): se le agrega `tramite_id` como tercer posible dueño y se actualiza el check «un solo dueño» (`solicitud_id`, `incapacidad_id`, `tramite_id`). La migración es aditiva y se prueba con la fila existente y con filas nuevas.
- **`rrhh_documentos`** (existente): la constancia emitida es un documento del expediente con `tipo = 'constancia'`, `subido_por_email` = quien la emitió, `fecha_emision` y su `storage_path` en el bucket privado.

Permisos especiales: los tipos y sus días salen de `rrhh_politicas` con claves `permiso_especial.<tipo>.dias` (`valor` numérico, `unidad` `dias_habiles` o `dias_calendario`). **No se siembran valores de ley laboral:** RRHH los carga; sin política cargada, ese tipo no se ofrece.

## 5. Estados y flujo

Una máquina propia pequeña, pura y con tests (modelada sobre `estados-solicitud.ts`, sin `borrador`):

- `pendiente → aprobada | rechazada | cancelada`; `aprobada`, `rechazada` y `cancelada` son finales (no hay reabrir).
- El colaborador solo puede **cancelar** un trámite suyo en `pendiente`.
- RRHH **aprueba** o **rechaza** (con motivo obligatorio al rechazar). Las transiciones llevan la precondición de estado en el `WHERE` (carrera segura entre dos RRHH).
- **Constancia:** al aprobar, la acción valida plantilla activa y marcadores, genera el PDF, lo guarda y recién entonces marca la aprobación; si la generación falla, el trámite **sigue pendiente** y RRHH ve el error (nunca queda aprobado sin documento).
- **Permiso especial:** al aprobar, crea la ausencia con `origen = 'directa'` por el mismo camino que ya usa RRHH para ausencias directas (calendario, saldo y analítica la ven igual); si la creación falla, el trámite sigue pendiente.
- **Solicitud libre:** al aprobar, solo se registra la resolución; el adjunto, si hay, es un documento del expediente de tipo `otro` visible para RRHH.

## 6. PDF de la constancia

Generación en el servidor con `pdf-lib` (sin navegador). Una sola maqueta: membrete de la empresa (nombre legal desde `rrhh_empresas`), el cuerpo ya resuelto, número correlativo, fecha de emisión y el nombre de quien emite. Fuente estándar embebida (sin depender de archivos de fuentes en Vercel). El texto resuelto se guarda además en el trámite (`datos`) para poder regenerar o auditar. Prueba de contenido: el test **lee el PDF de vuelta** y comprueba el texto, que no hay `{{` ni la palabra «undefined»/«null», y que el sueldo solo aparece en el modelo con sueldo.

## 7. Acceso (guard en cada pantalla y acción; el layout no es la puerta)

| Rol | Mis trámites | Bandeja de RRHH | Constancia con sueldo | Plantillas |
|---|---|---|---|---|
| colaborador | crea y ve solo los suyos; cancela los suyos pendientes | no | solo puede **pedirla**; ve el PDF de sus propios trámites aprobados | no |
| jefatura | igual que colaborador (como persona) | no | igual | no |
| auditor | no | no | no | no |
| `admin_rrhh`, `analista_rrhh` | además de los suyos | sí, de su ámbito de empresa | aprueban solo si `canSeeCompensation`; si no, la aprueba un rol que lo tenga | administran |

- **Quién resuelve:** una función única `puedeResolverTramites(role)` en `lib/rrhh/permissions.ts` (`admin_rrhh` y `analista_rrhh`, como `puedeAdministrarPulse`). **No** se reutiliza `canApprove`, que hoy es `true` solo para `admin_rrhh` y la jefatura y gobierna las vacaciones; así el analista de RRHH puede atender trámites sin ganar permisos sobre vacaciones y la jefatura queda fuera.
- **Nadie resuelve su propio trámite** (la misma regla de la máquina de estados de las solicitudes): si quien pidió es RRHH, lo resuelve otra persona de RRHH. Si no hay otra persona con permiso, el trámite queda pendiente y la pantalla lo dice. Es una **decisión de implementación para confirmar** con el usuario.
- Un colaborador **nunca** ve la bandeja ni trámites ajenos; la identidad sale de la sesión (`miColaboradorId`), nunca de un parámetro del cliente.
- Todas las lecturas pasan por `clienteConAmbito`; la tabla `rrhh_tramites` entra a `TABLAS_CON_EMPRESA` desde el primer día (doble cerrojo con las tablas sin `empresa_id`).
- Descarga del PDF: URL firmada de corta vida, generada solo tras comprobar que el trámite es de quien pide o de RRHH del ámbito. El bucket sigue privado.
- El sueldo nunca viaja al cliente salvo dentro del PDF ya emitido; la pantalla de la bandeja no lo muestra.
- Un archivo `'use server'` exporta solo funciones `async` (los helpers viven en módulos aparte).

## 8. Pantallas

- **Mis trámites** (autoservicio, junto a *Mis vacaciones*): lista con estado, botón «Nuevo trámite» (elige tipo; formulario por tipo), detalle con el hilo de comentarios y, si hay, descarga del PDF. Sin trámites: estado vacío.
- **Trámites** (menú de gestión, para RRHH): bandeja filtrable por estado y tipo, con solicitante, fecha y antigüedad del pendiente; detalle con aprobar, rechazar (motivo) y, en constancias, vista previa del texto resuelto antes de emitir.
- **Catálogos > Plantillas de constancia** (solo RRHH): alta de una versión, vista previa con datos de ejemplo, activar.
- Textos en español con «tú». Móvil primero para *Mis trámites*; botones solo-icono con `aria-label`.

## 9. Módulos (lógica pura primero)

- `lib/rrhh/tramites/estados.ts` (puro): transiciones y quién puede qué.
- `lib/rrhh/tramites/marcadores.ts` (puro): resolver marcadores de la constancia, informar faltantes.
- `lib/rrhh/tramites/constancia-pdf.ts`: generación con `pdf-lib` (función que recibe texto resuelto y devuelve bytes; sin IO).
- `lib/rrhh/tramites/tramites-server.ts` / `admin-server.ts`: lecturas y escrituras (única capa con IO), con doble de Supabase en los tests.
- `lib/rrhh/tramites/tramites-actions.ts` (colaborador) y `admin-actions.ts` (RRHH), cada una con su guard.
- Migración SQL a mano (el MCP de Supabase no alcanza el proyecto del portal): tablas, restricciones, función de numeración. Se prueba en Docker Postgres con fixture, tres corridas, upgrade sobre el esquema con `rrhh_comentarios` real y camino de datos sucios; incluye un verificador de solo lectura.

## 10. Entrega en tres PRs apilados

1. **Datos y reglas:** migración y verificador, estados, marcadores, permisos, con sus tests.
2. **Colaborador y bandeja:** *Mis trámites*, bandeja de RRHH, aprobar/rechazar/cancelar, comentarios; solicitud libre completa. Sin PDF ni permiso especial todavía (la constancia puede pedirse pero no emitirse).
3. **Emisión:** plantillas, PDF, numeración, descarga firmada y permiso especial que crea la ausencia.

## 11. Riesgos

- **Texto legal de la constancia:** lo aporta RRHH; sin plantilla activa no se emite. Mitigación: vista previa y el rechazo por marcador faltante.
- **Sueldo en la constancia:** solo roles con `canSeeCompensation` aprueban el modelo con sueldo; el monto sale del expediente al emitir y queda en el PDF y en el registro de quién lo emitió. No se muestra en la bandeja.
- **Correlativo concurrente:** función SQL con bloqueo; test de dos emisiones simultáneas.
- **Aprobar sin documento o sin ausencia:** la generación/creación va antes de marcar la aprobación y falla cerrado (el trámite sigue pendiente).
- **Aislamiento entre empresas:** `rrhh_tramites` y la numeración llevan empresa; el correlativo es por empresa; todas las lecturas con ámbito y doble cerrojo.
- **`pdf-lib` en Vercel:** dependencia nueva solo de servidor (MIT, sin binarios); se revisa `npm audit` antes de seguir y se verifica el build.
- **Permiso especial y saldos:** reutiliza el camino de ausencias directas, que ya alimenta calendario y analítica; hay que probar que una ausencia creada así no descuenta vacaciones.

## 12. Fuera de alcance

Cambio de datos personales; correo; firma electrónica de la constancia (solo número, nombre de quien emite y fecha); verificación pública por QR; otros tipos de formulario; aprobadores por jefatura o multinivel; trámites de otras personas (RRHH pidiendo por alguien).
