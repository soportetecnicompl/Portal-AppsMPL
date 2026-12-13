# Documentos y firma en onboarding y offboarding — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el expediente acepte subidas sin ambigüedad, que las tareas de onboarding/offboarding exijan documento o firma, que los descargos se firmen a distancia con enlace por correo, y que los accesos de Google lleguen al correo personal.

**Architecture:** Cuatro PRs independientes, en este orden. Se extiende el motor puro de procesos (`lib/rrhh/procesos.ts`) con dos clases de tarea derivadas de la realidad (`subida`, `firma`), y se agrega un módulo `lib/firma/` con lógica pura (token, estado, sellado de PDF) separada de las server actions y de la página pública `/firmar/[token]`.

**Tech Stack:** Next.js 16 (App Router, server actions), Supabase (Postgres + Storage), `pdf-lib` 1.17.1 (ya instalado), `resend` vía `lib/correo.ts`, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-04-firma-documentos-onboarding-design.md`

## Global Constraints

- Toda tabla nueva lleva `empresa_id` (la de la PERSONA, vía `empresaDelColaborador`), se lee y escribe por `clienteConAmbito(ambito)`, y toda acción que escribe llama `motivoSinEmpresaActiva(ambito)` antes de leer o calcular.
- Las migraciones se corren a mano en el SQL Editor: cada una con su `supabase/migrations/verificar-*.sql` y una fila en `docs/operacion/migraciones-corridas.md`. Un paso de la migración que no se pueda repetir sin daño es un defecto (se corren con `if not exists` / idempotentes).
- Variable de entorno nueva ⇒ entrada en `lib/operacion/variables.ts` **y** en `.env.example` con valor vacío (la guardia `lib/operacion/variables.test.ts` lo exige). Archivos con CRLF.
- El token de firma: 256 bits aleatorios (`randomBytes(32)`), en la base solo su SHA-256, un solo uso, caduca a los 7 días. Respuesta idéntica para token inexistente, vencido, usado o anulado.
- Los PDFs firmados y `rrhh_firmas` no admiten UPDATE ni DELETE (trigger). Un firmado no se revoca: se reemplaza con una solicitud nueva.
- El correo de accesos **no** lleva enlace al portal salvo que el interruptor esté encendido (apagado por defecto). El enlace de **firma** es la excepción y usa `FIRMA_URL_BASE` (hoy la URL de Vercel).
- Permisos: crear, reenviar, anular y ver la bandeja requieren `perms.canEdit`; administrar plantillas de firma requiere además `alcance.tipo === 'todos'`.
- No se muestra la contraseña temporal en pantalla salvo si el correo de accesos falla (una sola vez).

## Review Focus

- Dos envíos simultáneos de la misma firma (doble clic): solo uno escribe `rrhh_firmas`; el otro recibe la respuesta genérica de "enlace no válido".
- La plantilla cambia después de crear la solicitud: se sella el PDF **copiado** en la solicitud, no la versión viva.
- Imagen de firma que no es un PNG en data URL, o que pesa de más: se rechaza antes de tocar el PDF.
- `correo_personal` vacío, mal formado o igual al corporativo: la solicitud de firma se bloquea con un mensaje que dice qué falta.
- Estás en el consolidado o sin permiso de editar: el expediente explica por qué no se puede subir (hoy el cartel desaparece a los 5 s).

---

# PR 1 — Subida al expediente

### Task 1: Explicar por qué no se puede subir

**Files:**
- Modify: `lib/rrhh/documentos.ts` (agregar la función pura)
- Modify: `components/rrhh/documentos-drop.tsx` (prop nueva, aviso persistente)
- Modify: `components/rrhh/ficha-view.tsx` y `app/portales/rrhh/colaboradores/[id]/page.tsx` (pasar `consolidado`)
- Test: `lib/rrhh/documentos.test.ts`, `components/rrhh/documentos-drop.test.tsx`

**Interfaces:**
- Produces: `motivoSubidaBloqueada(p: { puedeEditar: boolean; consolidado: boolean }): string | null` en `lib/rrhh/documentos.ts`. `DocumentosDrop` recibe la prop nueva `consolidado: boolean`.

- [ ] **Step 1: Pruebas.** En `documentos.test.ts`: `motivoSubidaBloqueada({puedeEditar:false, consolidado:false})` devuelve un texto que contiene "permiso"; `{puedeEditar:true, consolidado:true}` devuelve un texto que contiene "empresa"; `{puedeEditar:true, consolidado:false}` devuelve `null`; con `puedeEditar:false` y `consolidado:true` gana el de permiso. En `documentos-drop.test.tsx`: con `consolidado` se ve el motivo (`role="note"`) y el botón de subir está deshabilitado; sin `puedeEditar` se ve el motivo y no hay formulario; un error de `crearUrlSubida` (mock) queda visible tras 6 s con timers falsos hasta pulsar "Cerrar".
- [ ] **Step 2: Correr y ver que fallan:** `npx vitest run lib/rrhh/documentos.test.ts components/rrhh/documentos-drop.test.tsx` → FAIL.
- [ ] **Step 3: Implementar.** La función pura según las pruebas. En `DocumentosDrop`: mostrar el motivo como bloque fijo (no el `mostrar()` de 5 s) y deshabilitar subir; los avisos de error dejan de auto-borrarse (solo los de éxito conservan los 5 s) y llevan botón "Cerrar". `page.tsx` calcula `consolidado = ambito.tipo === 'varias'` y lo pasa por `FichaView`.
- [ ] **Step 4: Correr:** mismos tests → PASS; luego `npx tsc --noEmit` limpio.
- [ ] **Step 5: Reproducir el fallo real** con una sesión de RRHH en local o en el despliegue y anotar la causa en la descripción del PR. Si la causa no es ninguna de las dos cubiertas arriba (p. ej. el bucket), abrir la corrección aparte antes de dar el PR por bueno.
- [ ] **Step 6: Commit** `fix(rrhh): el expediente dice por qué no se puede subir un documento`.

---

# PR 2 — Tareas con documento y correo personal

### Task 2: Migración de clases de tarea y correo personal

**Files:**
- Create: `supabase/migrations/20261204000000_rrhh_tareas_documento.sql`, `supabase/migrations/verificar-20261204-rrhh-tareas-documento.sql`
- Modify: `docs/operacion/migraciones-corridas.md`

**Interfaces:**
- Produces (columnas): `employees.correo_personal text` (nullable); en `rrhh_plantilla_tareas` y `rrhh_proceso_tareas`, `tipo_documento text not null default ''`; `rrhh_documentos.proceso_tarea_id uuid null references rrhh_proceso_tareas(id) on delete set null`; el CHECK de `clase` pasa a `('derivada','ticket','declarativa','subida','firma')`.

- [ ] **Step 1: Escribir la migración** idempotente: columnas con `add column if not exists`; reemplazar el CHECK de `clase` en ambas tablas por el ampliado (mismo nombre de constraint, `drop constraint if exists` + `add`); CHECK nuevo en `rrhh_proceso_tareas`: `clase not in ('subida','firma') or completada = false` (no se marcan a mano); CHECK en plantilla: `clase <> 'subida' or tipo_documento <> ''`; índice en `rrhh_documentos(proceso_tarea_id)`.
- [ ] **Step 2: Verificador** con un chequeo por cambio, imprimiendo OK/FALLA como los demás `verificar-*.sql`.
- [ ] **Step 3: Registrar** la fila en `migraciones-corridas.md` con estado "pendiente de correr".
- [ ] **Step 4: Commit** `feat(rrhh): migración de tareas con documento y correo personal`.

### Task 3: El motor reconoce `subida` y `firma`

**Files:**
- Modify: `lib/rrhh/procesos.ts`
- Test: `lib/rrhh/procesos.test.ts`

**Interfaces:**
- Consumes: tipos actuales `ClaseTarea`, `TareaProceso`, `Realidad`, `resolverTareas`.
- Produces: `ClaseTarea` gana `'subida' | 'firma'`; `TareaProceso` gana `tipoDocumento: string`; `Realidad` gana `tareasConDocumento: readonly string[]` (ids de tarea con ≥1 documento ligado) y `tareasFirmadas: readonly string[]` (ids de tarea con solicitud `firmada`). `resolverTareas`: `subida` → `completada` si su id está en `tareasConDocumento`, si no `pendiente`; `firma` análogo con `tareasFirmadas`.

- [ ] **Step 1: Pruebas** (nombres): "una tarea de subida sin documento está pendiente", "…con documento está completada", "una de firma sin solicitud firmada está pendiente", "…firmada está completada", "las de subida y firma no cuentan como no_comprobable", "puedeCerrar bloquea si queda una subida obligatoria pendiente".
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/procesos.test.ts` → FAIL.
- [ ] **Step 3: Implementar** en el motor; cualquier `switch` sobre `ClaseTarea` debe quedar exhaustivo (el compilador lo exige).
- [ ] **Step 4: Correr** → PASS y `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat(rrhh): el motor de procesos reconoce tareas de subida y firma`.

### Task 4: Leer y rechazar el marcado manual

**Files:**
- Modify: `lib/rrhh/procesos-server.ts` (`getTareas`, `getRealidad`, `getPlantilla`), `lib/rrhh/procesos-actions.ts` (`completarTarea`, `iniciarProceso`)
- Test: `lib/rrhh/procesos-actions.test.ts`

**Interfaces:**
- Consumes: columnas de la Task 2 y `Realidad` de la Task 3.
- Produces: `completarTarea` devuelve `{ ok:false, error }` para clase `subida` ("se cierra subiendo el documento…") y `firma` ("se cierra cuando la persona firma…"); `iniciarProceso` copia `tipo_documento` y la clase desde la plantilla; `getRealidad` llena `tareasConDocumento` y `tareasFirmadas` (la segunda queda vacía hasta el PR 3).

- [ ] **Step 1: Pruebas:** `completarTarea` sobre una tarea `subida` y sobre una `firma` falla con el mensaje y no escribe; `iniciarProceso` copia `tipo_documento`; `getRealidad` marca `tareasConDocumento` con los ids que tienen documento.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(rrhh): subida y firma no se marcan a mano`.

### Task 5: Subir el documento desde la tarea

**Files:**
- Modify: `lib/rrhh/documentos-actions.ts` (`registrarDocumento` acepta `procesoTareaId?`), la vista de detalle de proceso (`app/portales/rrhh/procesos/[id]/page.tsx` y su componente de tareas)
- Create: `components/rrhh/tarea-subida.tsx`
- Test: `lib/rrhh/documentos-actions.test.ts`, `components/rrhh/tarea-subida.test.tsx`

**Interfaces:**
- Consumes: `crearUrlSubida(employeeId, nombre, tipoMime, bytes)`, `registrarDocumento(employeeId, datos)` existentes; `motivoSubidaBloqueada` (Task 1).
- Produces: `registrarDocumento(employeeId, datos & { procesoTareaId?: string })` guarda `proceso_tarea_id` solo si esa tarea pertenece a un proceso de **ese** colaborador y es de clase `subida`; si no, `{ ok:false, error }`. `<TareaSubida tarea employeeId puedeEditar consolidado />` muestra el tipo de documento pedido, sube el archivo con el flujo de tres pasos y refresca.

- [ ] **Step 1: Pruebas:** `registrarDocumento` con `procesoTareaId` de otro colaborador falla y no inserta; con tarea no `subida` falla; con tarea válida inserta con `proceso_tarea_id` y `tipo` igual a `tipo_documento`. `TareaSubida` muestra el motivo bloqueado en consolidado, y tras subir llama a refrescar.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** reutilizando el flujo existente, sin duplicar la validación de archivo. **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(rrhh): las tareas de proceso piden su documento`.

### Task 6: Correo personal capturado y validado

**Files:**
- Create: `lib/rrhh/correo-personal.ts`
- Modify: `lib/rrhh/procesos-actions.ts` (`iniciarProceso`), el formulario de inicio de proceso, `lib/rrhh/edicion.ts` y la ficha (campo editable)
- Test: `lib/rrhh/correo-personal.test.ts`, `lib/rrhh/procesos-actions.test.ts`

**Interfaces:**
- Produces: `validarCorreoPersonal(correo: string, corporativo: string): { ok: true; correo: string } | { ok: false; error: string }` (recorta y pasa a minúsculas; rechaza vacío, formato inválido y igual al corporativo). `iniciarProceso` exige `correoPersonal` solo para `tipo === 'onboarding'` y lo guarda en `employees.correo_personal`.

- [ ] **Step 1: Pruebas:** vacío → error; "sin-arroba" → error; igual al corporativo (ignorando mayúsculas) → error; válido → recortado en minúsculas; `iniciarProceso` de onboarding sin correo falla y no crea el proceso; de offboarding no lo exige.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(rrhh): correo personal del colaborador`.

---

# PR 3 — Módulo de firma

### Task 7: Migración del módulo de firma

**Files:**
- Create: `supabase/migrations/20261204000001_rrhh_firma.sql`, `supabase/migrations/verificar-20261204-rrhh-firma.sql`
- Modify: `docs/operacion/migraciones-corridas.md`

**Interfaces:**
- Produces: tablas `rrhh_plantillas_firma(id, empresa_id, nombre, storage_path, sha256, version, activa, created_at)`, `rrhh_solicitudes_firma(id, empresa_id, employee_id, plantilla_nombre, plantilla_storage_path, plantilla_sha256, plantilla_version, token_hash unique, estado check in ('pendiente','firmada','vencida','anulada'), caduca_el, proceso_tarea_id null, creada_por_email, created_at)`, `rrhh_firmas(id, empresa_id, solicitud_id unique, metodo check in ('dibujada','escrita'), nombre_firmante, imagen_firma_path null, sha256_original, sha256_firmado, ip, user_agent, firmado_el, pdf_firmado_path)`, `rrhh_firma_intentos(ip, ventana, cuenta, primary key (ip, ventana))`; `rrhh_plantilla_tareas`/`rrhh_proceso_tareas` ganan `plantilla_firma_id uuid null`; bucket privado `rrhh-firmas`. Triggers `before update or delete` en `rrhh_firmas` que lanzan excepción.

- [ ] **Step 1: Escribir la migración** idempotente, con RLS activa y `grant all … to service_role` como las demás, el CHECK `clase <> 'firma' or plantilla_firma_id is not null` en la plantilla, e índice parcial único de solicitud `pendiente` por (`employee_id`, `proceso_tarea_id`).
- [ ] **Step 2: Verificador:** un chequeo por tabla, por trigger (que un UPDATE a `rrhh_firmas` falle dentro de un bloque con rollback) y por bucket.
- [ ] **Step 3: Registrar** en `migraciones-corridas.md` y **Step 4: Commit** `feat(firma): migración del módulo de firma`.

### Task 8: Token y estado de la solicitud (lógica pura)

**Files:**
- Create: `lib/firma/token.ts`, `lib/firma/solicitud.ts`
- Test: `lib/firma/token.test.ts`, `lib/firma/solicitud.test.ts`

**Interfaces:**
- Produces: `generarToken(): { token: string; hash: string }` (token base64url de 32 bytes, `hash` = SHA-256 hex); `hashToken(token: string): string`; `estadoEfectivo(s: { estado: EstadoSolicitud; caduca_el: string }, ahora: Date): EstadoSolicitud` (una `pendiente` vencida es `vencida`); `type EstadoSolicitud = 'pendiente'|'firmada'|'vencida'|'anulada'`; `puedeFirmar(estado): boolean` (solo `pendiente`).

- [ ] **Step 1: Pruebas:** dos tokens generados difieren; `hashToken(token)` iguala el hash devuelto; el hash no contiene el token; `estadoEfectivo` pasa a `vencida` exactamente en `caduca_el`; `firmada` y `anulada` no cambian con el tiempo; `puedeFirmar` solo true para `pendiente`.
- [ ] **Step 2: Correr** `npx vitest run lib/firma` → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(firma): token y estado de la solicitud`.

### Task 9: Sellar el PDF

**Files:**
- Create: `lib/firma/sellar.ts`, `lib/firma/imagen-firma.ts`
- Test: `lib/firma/sellar.test.ts`, `lib/firma/imagen-firma.test.ts`

**Interfaces:**
- Produces: `validarImagenFirma(dataUrl: string): { ok: true; bytes: Uint8Array } | { ok: false; error: string }` (solo `data:image/png;base64,`, máximo 200 KB, firma PNG válida); `sellarPdf(original: Uint8Array, firma: { nombre: string; metodo: 'dibujada'|'escrita'; imagenPng?: Uint8Array; fecha: Date; hashOriginal: string }): Promise<Uint8Array>` agrega **una hoja final** con nombre, firma (imagen o el nombre en cursiva), fecha y los primeros 16 caracteres del hash; el original no se modifica; devuelve un PDF con una página más.

- [ ] **Step 1: Pruebas:** `sellarPdf` sobre un PDF de 2 páginas generado con `pdf-lib` devuelve 3 páginas y deja el contenido de las 2 primeras igual; con método `escrita` no exige imagen; `validarImagenFirma` rechaza `data:image/jpeg`, texto sin prefijo, base64 inválido y una imagen de más de 200 KB, y acepta un PNG mínimo válido.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** con `pdf-lib` (`PDFDocument.load`, `addPage`, `embedPng`, `StandardFonts.HelveticaOblique`). **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(firma): sellado de PDF con hoja de firma`.

### Task 10: Acciones de RRHH (plantillas, solicitudes, bandeja)

**Files:**
- Create: `lib/firma/actions.ts` (`'use server'`), `lib/firma/server.ts`, `lib/firma/correo.ts`
- Modify: `lib/operacion/variables.ts`, `.env.example` (variable `FIRMA_URL_BASE`)
- Test: `lib/firma/actions.test.ts`, `lib/firma/correo.test.ts`

**Interfaces:**
- Consumes: `generarToken`, `hashToken` (Task 8); `validarCorreoPersonal` (Task 6); `enviarCorreo` de `lib/correo.ts`; `exigir` según el molde de `documentos-actions.ts` (permiso → alcance → ámbito).
- Produces: `crearPlantillaFirma(nombre, storagePath, bytes, sha256)`, `crearSolicitudFirma(employeeId, plantillaId, procesoTareaId?)`, `reenviarSolicitudFirma(solicitudId)` (emite token nuevo e invalida el anterior), `anularSolicitudFirma(solicitudId)`, `getBandejaFirmas(ambito)`; todas devuelven `{ ok:true… } | { ok:false; error }`. `armarCorreoFirma(p: { nombre: string; enlace: string; caduca: Date }): Correo`. La solicitud **copia** nombre, ruta, hash y versión de la plantilla.

- [ ] **Step 1: Pruebas:** sin `canEdit` → error y nada escrito; crear plantilla sin alcance `todos` → error; `crearSolicitudFirma` sin `correo_personal` → error que dice "correo personal"; con consolidado → el motivo de `motivoSinEmpresaActiva`; crea con `token_hash` (el token en claro solo va al correo, nunca a la base ni a la respuesta); `reenviar` cambia `token_hash` y el token viejo deja de resolver; `anular` pasa a `anulada`; el enlace del correo empieza con `FIRMA_URL_BASE`; si falta `FIRMA_URL_BASE` la acción falla con el nombre de la variable.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar**; si el envío del correo falla, la solicitud queda creada y la acción devuelve el error del correo para que RRHH reenvíe. **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(firma): plantillas, solicitudes y bandeja`.

### Task 11: Firma pública por token

**Files:**
- Create: `lib/firma/firmar.ts` (`'use server'`), `lib/firma/limite.ts`, `app/firmar/[token]/page.tsx`, `components/firma/ventana-firma.tsx`, `components/firma/lienzo-firma.tsx`
- Modify: `proxy.ts` solo si la prueba de la Step 1 demuestra que hace falta
- Test: `lib/firma/firmar.test.ts`, `lib/firma/limite.test.ts`, `components/firma/ventana-firma.test.tsx`

**Interfaces:**
- Consumes: `hashToken`, `estadoEfectivo`, `puedeFirmar` (Task 8); `sellarPdf`, `validarImagenFirma` (Task 9).
- Produces: `obtenerSolicitudPublica(token: string): Promise<{ ok: true; nombre: string; pdfUrl: string } | { ok: false }>` (la respuesta negativa es **idéntica** para todo motivo); `firmarPorToken(token: string, datos: { metodo: 'dibujada'|'escrita'; nombre: string; imagenPng?: string; acepto: true }, ctx: { ip: string; userAgent: string }): Promise<{ ok: true } | { ok: false }>`; `registrarIntento(ip: string, ahora: Date): Promise<{ permitido: boolean }>` (contador por IP y ventana de 15 minutos en `rrhh_firma_intentos`, tope 10).

- [ ] **Step 1: Pruebas.** `/firmar/<token>` sin sesión no redirige (`proxy` no toca esa ruta; si lo hiciera, agregar la excepción). `obtenerSolicitudPublica` y `firmarPorToken` devuelven el mismo `{ ok:false }` para token inexistente, vencido, ya firmado y anulado. Firma válida: sella el **PDF copiado en la solicitud** (aunque la plantilla viva cambió), sube el firmado a `rrhh-firmas`, inserta `rrhh_documentos` tipo `descargo_firmado` con `proceso_tarea_id`, inserta `rrhh_firmas` con ambos hashes e IP, y marca `firmada`. Doble envío simultáneo (dos llamadas en paralelo) deja **una** fila en `rrhh_firmas`. Nombre vacío o `acepto` distinto de `true` → `{ ok:false }` sin escribir. Imagen inválida → `{ ok:false }`. Con 11 intentos de la misma IP en la ventana, `registrarIntento` devuelve `permitido:false`. `VentanaFirma`: pestañas Dibujar/Escribir; **Firmar** deshabilitado hasta aceptar y hasta que haya trazo o nombre; en Escribir muestra el nombre en letra manuscrita.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** La unicidad la garantiza `solicitud_id unique` de `rrhh_firmas` (el segundo insert falla y se responde igual que un enlace inválido). El lienzo usa eventos `pointer` (mouse, dedo y trackpad), exporta PNG y tiene botón Borrar. La IP sale del encabezado `x-forwarded-for` (primer valor). La subida del PDF firmado la hace el servidor.
- [ ] **Step 4: Correr** → PASS, y probar a mano en el navegador un enlace real: dibujar, escribir, token vencido, token reutilizado, en escritorio y a 375 px.
- [ ] **Step 5: Commit** `feat(firma): ventana de firma pública con enlace por correo`.

### Task 12: Tareas de firma y bandeja

**Files:**
- Modify: `lib/rrhh/procesos-server.ts` (`getRealidad` llena `tareasFirmadas`), `lib/rrhh/procesos-actions.ts` (`iniciarProceso` crea la solicitud de las tareas `firma`), componente de tareas del proceso
- Create: `app/portales/rrhh/firmas/page.tsx`, `components/firma/bandeja-firmas.tsx`, entrada en `lib/rrhh/menu.ts`
- Test: `lib/rrhh/procesos-actions.test.ts`, `components/firma/bandeja-firmas.test.tsx`

**Interfaces:**
- Consumes: `crearSolicitudFirma`, `reenviarSolicitudFirma`, `anularSolicitudFirma`, `getBandejaFirmas` (Task 10).
- Produces: una tarea `firma` pasa a `completada` cuando su solicitud está `firmada`; si la solicitud vence o se anula, la tarea vuelve a `pendiente` y se muestra el botón "Reemitir"; la bandeja lista estado efectivo, reenviar y anular, y descarga del firmado.

- [ ] **Step 1: Pruebas:** `iniciarProceso` con una tarea `firma` crea su solicitud y, si falta el correo personal, informa en vez de fallar el proceso entero; una solicitud vencida deja la tarea `pendiente`; la bandeja muestra "vencida" para una `pendiente` pasada de fecha y oculta Reenviar/Anular en las firmadas.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(firma): tareas de firma en procesos y bandeja de RRHH`.

---

# PR 4 — Accesos por correo personal

### Task 13: Correo de accesos al crear la cuenta de Google

**Files:**
- Create: `lib/it-manager/correo-accesos.ts`
- Modify: `lib/it-manager/google-actions.ts` (`altaGoogle`), el formulario de alta y la pantalla que hoy muestra la contraseña, `lib/operacion/variables.ts`, `.env.example` (interruptor `ACCESOS_INCLUIR_ENLACE_PORTAL` y, si se enciende, `FIRMA_URL_BASE` ya existe)
- Test: `lib/it-manager/correo-accesos.test.ts`, `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: `enviarCorreo`, `validarCorreoPersonal` (Task 6), `employees.correo_personal`.
- Produces: `armarCorreoAccesos(p: { nombre: string; correoGoogle: string; contrasena: string; enlacePortal: string | null }): Correo`; `altaGoogle` devuelve `{ correo, generada, correoFicha?, enviadoA?: string, contrasena?: string }` donde `contrasena` solo viene si **no** se pudo enviar el correo (o no hay `correo_personal`), y `enviadoA` solo si salió.

- [ ] **Step 1: Pruebas:** `armarCorreoAccesos` incluye usuario y contraseña y **no** contiene un enlace cuando `enlacePortal` es `null`; con el interruptor apagado `enlacePortal` es `null`; `altaGoogle` con correo enviado no devuelve `contrasena` y sí `enviadoA`; con el envío fallido devuelve `contrasena` y el error del correo, y la cuenta de Google queda creada; sin `correo_personal` devuelve `contrasena` y un aviso que dice "correo personal"; la contraseña nunca se escribe en la base ni en la bitácora (`logActivity`) en ninguno de los casos.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** El envío ocurre después de `crearUsuario` y no revierte la cuenta si falla; se mantiene `changePasswordAtNextLogin`. **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** `feat(it-manager): la contraseña temporal llega al correo personal`.

---

## Verificación final de cada PR

- [ ] `npx tsc --noEmit`, `npx eslint` sobre lo tocado, y `npx vitest run lib/operacion lib/rrhh lib/firma lib/it-manager components/rrhh components/firma` en verde.
- [ ] Las migraciones del PR se corren en el SQL Editor **antes** de desplegar el código que las usa, con su verificador, y se actualiza `migraciones-corridas.md`.
- [ ] Definir en Vercel `FIRMA_URL_BASE` (URL actual de Vercel) antes de usar el PR 3.
