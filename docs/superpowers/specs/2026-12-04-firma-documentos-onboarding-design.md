# Documentos y firma en onboarding y offboarding — diseño

**Fecha:** 2026-12-04
**Estado:** diseño aprobado en conversación; pendiente de revisión escrita
**Antecedentes:** procesos (onboarding/offboarding unificados con TI), `lib/rrhh/documentos*` (expediente), `lib/it-manager/google-actions.ts` (cuentas de Google), `lib/correo.ts` (Resend).

---

## 1. Intención y por qué

Hoy el onboarding y el offboarding son una checklist de casillas: nada obliga a que exista un
documento que respalde cada paso, los descargos de responsabilidad se firman fuera del sistema,
y las credenciales de una cuenta nueva solo se le muestran al administrador en pantalla.

RRHH pidió tres cosas, más una que se descubrió al revisar:

1. **Subir documentos** al expediente de cada empleado. La función existe (pestaña *Documentos* de
   la ficha) pero en producción había **1 solo documento** al 30-nov: algo en la experiencia la hace
   inutilizable (§5.1).
2. **Tareas de proceso que exijan un documento** como confirmación (carta de renuncia, constancias,
   descargo de devolución de equipos, etc.).
3. **Firma digital de los descargos de responsabilidad**, a distancia, con enlace por correo y una
   ventana como la de DocuSign: dibujar con mouse/dedo/trackpad o, si no puede, escribir el nombre.
4. **Accesos por correo personal**: al crear la cuenta de Google Workspace, usuario y contraseña
   temporal llegan al correo personal del colaborador.

## 2. Metas, no-metas y anti-metas

**Metas**
- Cada tarea de proceso puede exigir un archivo o una firma antes de darse por cumplida.
- Un descargo se firma desde cualquier dispositivo, sin cuenta en el portal, y queda en el
  expediente como PDF firmado con evidencia verificable.
- La contraseña temporal deja de mostrarse en pantalla (salvo el respaldo de §5.4).

**No-metas**
- Firma electrónica avanzada/cualificada, certificados digitales o verificación de identidad con
  documento: se decidió **firma simple con evidencia**.
- Un servicio externo de firma (DocuSign y similares): descartado por costo y porque los datos
  salen del portal.
- Plantillas con campos rellenados (nombre, equipo): los descargos son **PDFs fijos, iguales para
  todos**.
- Enviar el enlace del portal en el correo: queda detrás de un interruptor apagado hasta que el
  dominio sea el correcto.
- Otros sistemas además de Google Workspace en el correo de accesos.

**Anti-metas** (fracaso aunque "funcione")
- Un enlace de firma adivinable, reutilizable o que no caduque.
- Un documento firmado que pueda modificarse después sin que se note.
- Fugas entre empresas: todo lo nuevo respeta `empresa_id` y el ámbito.
- Ocultar el motivo cuando una subida o un envío fallan.

## 3. Restricciones

- Multiempresa: toda tabla nueva lleva `empresa_id` (la de la PERSONA, no la de la franja activa),
  se lee/escribe por `clienteConAmbito`, y las acciones que escriben llaman `motivoSinEmpresaActiva`.
- Migraciones: se corren a mano en el SQL Editor con su archivo `verificar-*.sql`, y cada una se
  registra en `docs/operacion/migraciones-corridas.md`.
- Toda variable de entorno nueva va en `lib/operacion/variables.ts` y en `.env.example` (vacía).
- `proxy.ts` no cubre `/api` y exige sesión bajo `/portales`: la página de firma es **pública**
  y debe quedar fuera de ese corte a propósito, con sus propias defensas (§5.3).
- Archivos con CRLF; el portal ya usa Resend (`lib/correo.ts`), Supabase Storage por URL firmada y
  el patrón de tres pasos (URL de subida → subida directa → registro verificado).
- El dominio del portal aún no es el definitivo: ningún correo puede depender de un enlace al portal.

## 4. Enfoques considerados

| | Enfoque | Costo | Resultado |
|---|---|---|---|
| A | Extender la checklist: tareas de tipo subida y firma sobre el expediente existente; firma atada al flujo de procesos | Bajo | Descartado por RRHH: la firma quedaría atada a los procesos |
| **B** | **Módulo independiente de documentos por firmar** (plantillas, solicitudes, evidencia, bandeja); las tareas solo apuntan a él | Medio-alto | **Elegido**: sirve para cualquier firma futura (políticas, contratos) |
| C | Servicio externo (DocuSign) | Costo por documento | Descartado |

## 5. Diseño

### 5.1 Subida al expediente (arreglo)
Código existente: `crearUrlSubida` → PUT al bucket `rrhh-documentos` → `registrarDocumento`.
Causas probables de que "no se pueda": (a) vista **consolidada**: el servidor rechaza escribir y el
cartel desaparece a los 5 s mientras el formulario sigue visible; (b) sin `canEdit` el formulario no
aparece y no hay explicación; (c) por confirmar en una sesión real. Cambios:
- En consolidado, el formulario se muestra deshabilitado con el motivo visible y permanente.
- Sin permiso, un texto que dice por qué no hay botón.
- Los errores de subida persisten hasta cerrarse (no 5 s).
- El constructor debe **reproducir** el fallo con una sesión de RRHH antes de dar el arreglo por bueno.

### 5.2 Tareas con documento
`rrhh_plantilla_tareas` / `rrhh_proceso_tareas` ganan dos clases: `subida` (se cumple cuando hay al
menos un `rrhh_documentos` del tipo pedido ligado a la tarea) y `firma` (apunta a una plantilla de
firma, §5.3, y se cumple cuando la solicitud queda `firmada`). Como las `derivada`, **no se marcan a
mano**: la base lo impide con CHECK. El documento subido o firmado queda en el expediente y la
tarea lo enlaza. Al iniciar el proceso las tareas de firma generan su solicitud (§5.3).

### 5.3 Módulo de firma
Tablas (todas con `empresa_id`, RLS activa, `service_role`):
- `rrhh_plantillas_firma`: nombre, PDF en bucket, `sha256` del PDF, versión, activa.
- `rrhh_solicitudes_firma`: `employee_id`, plantilla (se **copia** la versión y el hash, no se
  referencia viva), `token_hash` (SHA-256 del token; el token en claro solo viaja en el correo),
  estado `pendiente|firmada|vencida|anulada`, `caduca_el` (7 días), `proceso_tarea_id` opcional.
- `rrhh_firmas`: una por solicitud firmada: método (`dibujada|escrita`), imagen de la firma o el
  nombre escrito, nombre completo tecleado, `sha256` del PDF original y del firmado, IP, user
  agent, fecha, ruta del PDF firmado.

Flujo: RRHH crea la solicitud (o la crea una tarea de firma) → el sistema envía al **correo
personal** un enlace `/firmar/<token>` (token aleatorio de 256 bits, un solo uso, caduca) →
la persona lee el PDF completo → ventana con pestañas **Dibujar** (canvas, mouse/dedo/trackpad,
botón borrar) y **Escribir** (nombre en letra manuscrita), casilla de aceptación y **Firmar y
aceptar** → el servidor estampa firma y fecha en el PDF (copia nueva; el original no se toca),
guarda el PDF firmado en el bucket, lo registra en `rrhh_documentos` (tipo `descargo_firmado`),
escribe la evidencia y marca la solicitud `firmada`. Comprobante descargable para la persona y
para RRHH. RRHH ve una **bandeja** con estado, y puede reenviar o anular.

Defensas de la página pública: sin sesión y fuera del corte de `proxy.ts`; token comparado por
hash en tiempo constante; límite de intentos por IP; el token se invalida al firmar, al caducar o
al anular; respuesta idéntica para token inexistente, vencido o usado; nada de la persona se
muestra antes de abrir un enlace válido salvo su nombre; la subida del PDF firmado la hace el
servidor, no el navegador. El PDF original y su hash quedan fijos: cambiar la plantilla después
**no** altera lo ya firmado.

### 5.4 Accesos por correo personal
- Nueva columna `employees.correo_personal`, capturada al iniciar un onboarding (obligatoria para
  ese flujo) y editable en la ficha. Con validación de formato y distinta del correo corporativo.
- Al crear la cuenta de Google desde IT Manager, tras el éxito se envía por Resend al correo
  personal: usuario y contraseña temporal. La contraseña **no se muestra en pantalla ni se
  guarda**; se mantiene `changePasswordAtNextLogin` activo.
- El enlace al portal va detrás de un interruptor de entorno **apagado** por defecto.
- *Mi decisión (ver §5.6):* si el correo falla, se muestra la contraseña **una sola vez** al
  administrador con una advertencia clara, para no dejar la cuenta inaccesible.
- Riesgo asumido: una contraseña por correo es legible por quien tenga ese buzón. Se mitiga con el
  cambio obligatorio al primer ingreso; no se puede hacer caducar la contraseña temporal de Google.

### 5.5 Orden de entrega (un PR cada uno, usable solo)
1. Subida al expediente arreglada (§5.1).
2. Tareas con documento: clase `subida` en onboarding y offboarding (§5.2, sin firma aún).
3. Módulo de firma completo y la clase de tarea `firma` (§5.3).
4. Correo personal y contraseña temporal por correo (§5.4).

### 5.6 Decisiones tomadas tras la revisión del constructor (mis llamadas, a revisar)

- **El enlace de firma es la excepción** a "ningún correo depende de un enlace al portal": sin él no
  hay firma a distancia. Usa una URL base configurable (variable de entorno nueva, ver Pendientes).
  Reenviar emite un token nuevo e invalida el anterior (el token en claro no se guarda).
- **Dónde va la firma en el PDF:** se **añade una hoja final de firma** (firma, nombre tecleado,
  fecha y los primeros caracteres del hash). No hay coordenadas ni campos, así que RRHH no coloca
  nada y la plantilla no necesita columnas de posición.
- **Sin correo personal no se envía:** la solicitud se bloquea y pide capturarlo; no hay respaldo al
  correo corporativo (en una baja ya está suspendido). La columna `employees.correo_personal` pasa
  al **PR 2**, para que PR 3 y PR 4 la tengan. Es obligatoria solo al iniciar un onboarding nuevo;
  para bajas de personal existente se captura al crear la solicitud de firma.
- **Clases de tarea:** `subida` y `firma` pueden estar en cualquiera de los dos carriles. No se
  siembran en las plantillas estándar hasta que RRHH entregue su lista (§8). Solo aplican a procesos
  **nuevos**, no a los abiertos. Si una solicitud vence o se anula, la tarea vuelve a pendiente y
  RRHH la reemite desde la propia tarea. No se marcan a mano (CHECK en la base).
- **Límite de intentos por IP:** contador en una tabla de Postgres, sin servicio externo. La IP se
  toma del encabezado de reenvío de Vercel.
- **Inmutabilidad:** triggers que prohíben UPDATE y DELETE sobre `rrhh_firmas` y sobre el PDF
  firmado. Un documento firmado no se revoca: se reemplaza con una solicitud nueva. La retención
  sigue abierta con RRHH (§8).
- **Quién puede qué:** el mismo permiso y alcance del expediente. Crear, reenviar, anular y ver la
  bandeja requieren `canEdit`; administrar plantillas requiere además alcance sobre toda la empresa
  (igual que los Archivos de la empresa). Los PDFs firmados los ve quien ve el expediente.
- **Correo de accesos:** el respaldo de §5.4 queda decidido. El envío no bloquea la creación de la
  cuenta: se reporta aparte, y solo si falla se muestra la contraseña una vez. Si el correo sale
  bien, la contraseña ya no vuelve en la respuesta de `altaGoogle`.
- `/firmar` se excluye de `proxy.ts` con una excepción explícita en su matcher.

## 6. Riesgos
- **Valor probatorio:** la firma simple depende de la evidencia; no equivale a firma cualificada.
  Los descargos no deben presentarse como más de lo que son.
- **Enlace en un buzón ajeno:** quien lea ese correo puede firmar. Mitigación: caducidad corta,
  un solo uso, nombre completo tecleado, IP y fecha registradas.
- **Contraseña por correo:** ver §5.4.
- **Migraciones manuales:** cada PR con SQL necesita su verificador y su registro, como siempre.

## 7. Qué se deja al constructor
Diseño visual fino de las pantallas; librería de dibujo del canvas o implementación propia;
tipografía manuscrita; librería de estampado de PDF; nombres de migraciones y de variables;
límites de intentos y tamaños; textos de los correos; si la bandeja vive en `procesos` o en su
propia ruta.

## 8. Pendientes de RRHH
Entregar los PDFs de los descargos actuales; confirmar el tipo de documento exacto que pide cada
tarea de subida; definir cuánto tiempo se conservan los documentos firmados.

La URL base del enlace de firma (variable de entorno nueva) la define quien administra el despliegue: hoy el dominio definitivo del portal no está listo.
