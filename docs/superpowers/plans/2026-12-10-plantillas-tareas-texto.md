# Plantillas de texto en las tareas de proceso (2c) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que una tarea de firma de la checklist pueda apuntar a una plantilla de texto libre del catálogo, y que al iniciar el proceso (o «Reemitir») se genere el PDF de cada persona y se pida la firma.

**Architecture:** La tarea (`rrhh_plantilla_tareas` y su copia `rrhh_proceso_tareas`) guarda `plantilla_firma_tipo` ('pdf'|'texto') y `plantilla_firma_codigo`. Una función pura `tareaTieneDocumento` decide si la tarea tiene documento. `crearSolicitudFirma` con tarea de texto reutiliza el render de 2a (`aplicar-server.ts`) y emite con la tarea.

**Tech Stack:** Next.js 16 (App Router, `'use server'` solo exporta async), Supabase (migración a mano + verificador), Vitest, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-10-plantillas-tareas-texto-design.md`

## Global Constraints

- Rama `feat/plantillas-tareas-texto`, apilada sobre `feat/plantillas-checklist-firmas` (2b). No push, no PR, nada contra producción; la migración la corre el usuario a mano ANTES del deploy.
- Las filas existentes quedan `plantilla_firma_tipo = 'pdf'`; el comportamiento con PDF no cambia (las pruebas actuales siguen en verde sin editarse).
- Solo plantillas **libres** (`codigo` empieza por `libre_`, `esDeSistema(codigo)` es falso) y sin `{{equipos}}` (`armarBloques(..., { equipos: 'prohibido' })`).
- La plantilla se resuelve en la **empresa de la persona** (`activa = true`), y la versión queda copiada en la solicitud (`plantilla_nombre` = título, `plantilla_version`).
- La checklist la edita solo `admin_rrhh`. Los PDF de texto van como en 2a a `plantillas-aplicadas/<empresaId>/<uuid>.pdf` en el bucket `rrhh-firmas`.
- `client` no importa de módulos `server-only`. Todo texto visible en español con tuteo.
- Commits: `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn commit ... -m "..." -m "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"`.

## Review Focus

- Empresa de la persona sin esa plantilla de texto activa: no se pide la firma, mensaje claro, ningún PDF subido (Task 5).
- Persona sin correo personal válido: error antes de generar nada (Task 5).
- Falla después de subir el PDF: se borra el PDF huérfano y no queda solicitud (Task 5).
- Nueva versión del texto entre dos emisiones: lo emitido conserva su versión; «Reemitir» usa la vigente (Task 5).
- Plantilla de texto desactivada tras crear la tarea: la checklist la marca «ya no existe» y la firma falla con mensaje claro, sin romper el proceso (Tasks 3, 5, 6).
- Tarea de texto nunca debe verse como «sin documento» en ningún lugar (Tasks 2, 4, 6).

---

### Task 1: Migración, verificador y registro

**Files:**
- Create: `supabase/migrations/20261210200000_checklist_firma_texto.sql`
- Create: `supabase/migrations/verificar-20261210c-checklist-firma-texto.sql`
- Modify: `supabase/migrations/verificar-estado-base.sql` (fila testigo de la columna `plantilla_firma_tipo` en `rrhh_plantilla_tareas`, con el mismo formato que las demás; sin esa fila falla `lib/operacion/verificador-estado.test.ts`)
- Modify: `docs/operacion/migraciones-corridas.md` (fila nueva, estado «falta»)
- Test: `lib/operacion/verificador-estado.test.ts` (ya existente)

**Interfaces:**
- Produces: columnas `plantilla_firma_tipo text not null default 'pdf'` y `plantilla_firma_codigo text` en `rrhh_plantilla_tareas` y `rrhh_proceso_tareas`; CHECK `rrhh_plantilla_firma_tipo_ck` / `rrhh_proceso_firma_tipo_ck` (`tipo in ('pdf','texto')`); CHECK `rrhh_plantilla_firma_exige_documento` en `rrhh_plantilla_tareas` que reemplaza a `rrhh_plantilla_firma_exige_nombre`.

- [ ] **Step 1: Escribir la migración** (una transacción, idempotente, mismo estilo y comentarios de decisiones que `20261210000000_checklist_firma_nombre.sql`): `add column if not exists` en ambas tablas; `drop constraint if exists` + `add constraint` del CHECK de tipo en ambas; CHECK de `rrhh_plantilla_tareas`: `clase <> 'firma' or (plantilla_firma_tipo = 'pdf' and nombre no vacío) or (plantilla_firma_tipo = 'texto' and plantilla_firma_codigo like 'libre\_%' escape '\')`. Antes de agregarlo, un bloque `do $$` que aborte con mensaje claro si alguna fila de clase firma no cumple (todas las existentes cumplen como `pdf`).
- [ ] **Step 2: Escribir `verificar-20261210c-*.sql`** con el patrón de los verificadores anteriores: existen las 4 columnas con tipo y default correctos, los 3 CHECK existen y están validados, ninguna fila existente tiene tipo distinto de `pdf`, y el CHECK rechaza una fila de ejemplo (dentro de un bloque que hace rollback o con `do $$` que atrapa la excepción).
- [ ] **Step 3: Fila testigo en `verificar-estado-base.sql` y fila «falta» en `migraciones-corridas.md`.**
- [ ] **Step 4: Run** `npx vitest run lib/operacion` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(plantillas): migración de tipo y código del documento en las tareas de firma`.

### Task 2: Regla pura `tareaTieneDocumento` y validación con tipo

**Files:**
- Modify: `lib/rrhh/checklist-firmas.ts`
- Test: `lib/rrhh/checklist-firmas.test.ts`

**Interfaces:**
- Produces (todo sin imports de servidor):
  - `export type TipoDocumentoTarea = 'pdf' | 'texto'`
  - `export function tareaTieneDocumento(t: { plantilla_firma_tipo?: string | null; plantilla_firma_nombre?: string | null; plantilla_firma_codigo?: string | null; plantilla_firma_id?: string | null }): boolean` — `texto` → código que empieza por `libre_`; todo lo demás (incluido tipo ausente) → nombre no vacío **o** `plantilla_firma_id` (legado).
  - `TareaFirmaChecklist` y `EntradaTareaFirma` ganan `plantillaTipo: TipoDocumentoTarea` y `plantillaCodigo: string`.
  - `export interface TextoDelCatalogo { codigo: string; titulo: string; empresas: string[]; faltaEn: string[] }`
  - `validarTareaFirma`: sin `plantillaTipo` se asume `'pdf'` (las pruebas actuales no cambian); `pdf` exige `plantillaNombre` no vacío y devuelve `plantillaCodigo: ''`; `texto` exige `plantillaCodigo` que empiece por `libre_` (error «Elige la plantilla de texto.») y devuelve `plantillaNombre: ''`; otro tipo → «Tipo de documento inválido.».

- [ ] **Step 1: Escribir las pruebas que fallan** en `checklist-firmas.test.ts`: `tareaTieneDocumento` — pdf con nombre → true; pdf vacío → false; pdf solo con `plantilla_firma_id` → true; texto con `libre_politica_ti` → true; texto con código vacío o `hoja_responsabilidad_equipos` → false; tipo `'texto'` con nombre pero sin código → false. `validarTareaFirma` — texto válido devuelve `plantillaNombre: ''`; texto con código de sistema → error; tipo `'otro'` → error; entrada sin `plantillaTipo` sigue válida como pdf.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/checklist-firmas.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implementar** lo de Interfaces en `checklist-firmas.ts`.
- [ ] **Step 4: Run** el mismo comando más `npx tsc --noEmit` — Expected: PASS (los usos de `TareaFirmaChecklist`/`EntradaTareaFirma` en otros archivos se corrigen en sus tasks; si `tsc` falla solo por eso, anótalo y sigue).
- [ ] **Step 5: Commit** `feat(plantillas): la tarea de firma distingue PDF de texto`.

### Task 3: Checklist del lado servidor (lectura, catálogo de textos, acciones)

**Files:**
- Modify: `lib/rrhh/checklist-firmas-server.ts`, `lib/rrhh/checklist-firmas-actions.ts`
- Test: `lib/rrhh/checklist-firmas-server.test.ts`, `lib/rrhh/checklist-firmas-actions.test.ts`

**Interfaces:**
- Consumes: `TextoDelCatalogo`, `TipoDocumentoTarea` (Task 2); `TABLA_PLANTILLAS` de `lib/plantillas/server.ts`.
- Produces:
  - `getTareasFirmaChecklist()` lee `plantilla_firma_tipo` y `plantilla_firma_codigo` y rellena `plantillaTipo`/`plantillaCodigo` (tipo ausente → `'pdf'`, código ausente → `''`).
  - `getCatalogoTextos(): Promise<{ ok: true; textos: TextoDelCatalogo[] } | { ok: false; error: string }>` — plantillas de `rrhh_plantillas_documento` con `activa = true` y `codigo like 'libre_%'` de empresas activas, agrupadas por código; `titulo` = el de la primera empresa por nombre; `empresas` y `faltaEn` como en `getCatalogoNombres`; ordenadas por título.
  - `crearTareaFirma` / `actualizarTareaFirma` aceptan `plantillaTipo`: con `texto` validan que el código esté en `getCatalogoTextos` (error `'No hay ninguna plantilla de texto activa con ese código'`) y guardan `plantilla_firma_tipo`, `plantilla_firma_codigo` y `plantilla_firma_nombre: null`; con `pdf` guardan `plantilla_firma_tipo: 'pdf'`, `plantilla_firma_codigo: null` y el nombre. Al cambiar de tipo, el otro campo se limpia.

- [ ] **Step 1: Escribir las pruebas que fallan.** Server: lectura de una fila `texto` devuelve `plantillaTipo: 'texto'` y `plantillaCodigo: 'libre_politica_ti'`; `getCatalogoTextos` agrupa dos empresas con el mismo código y marca `faltaEn` la tercera, ignora códigos de sistema y plantillas inactivas. Acciones (mismo molde de mocks que las pruebas existentes): crear texto válido inserta `{ plantilla_firma_tipo: 'texto', plantilla_firma_codigo: 'libre_politica_ti', plantilla_firma_nombre: null }`; crear con un código que no está en el catálogo → error y sin insert; actualizar de pdf a texto limpia el nombre; actualizar de texto a pdf limpia el código; no-admin sigue rechazado.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/checklist-firmas-server.test.ts lib/rrhh/checklist-firmas-actions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implementar** lo de Interfaces.
- [ ] **Step 4: Run** los mismos tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(plantillas): la checklist guarda tareas de firma con plantilla de texto`.

### Task 4: Copia de la tarea al proceso y aviso «sin documento»

**Files:**
- Modify: `lib/rrhh/procesos-server.ts` (`COL_TAREA`, `FilaPlantilla`, `getPlantilla`), `lib/rrhh/procesos.ts` (`TareaProceso`), `lib/rrhh/procesos-actions.ts` (`asegurarChecklist`, `pedirFirmasDelProceso`)
- Test: `lib/rrhh/procesos-actions.test.ts`

**Interfaces:**
- Consumes: `tareaTieneDocumento` (Task 2).
- Produces: `FilaPlantilla` y `TareaProceso` ganan `plantilla_firma_tipo` y `plantilla_firma_codigo`; `asegurarChecklist` los copia; `pedirFirmasDelProceso` lee los dos campos y usa `tareaTieneDocumento` en lugar de `!nombre && !id`, y llama `crearSolicitudFirma(employeeId, t.plantilla_firma_id ?? '', t.id)` igual que hoy.

- [ ] **Step 1: Escribir las pruebas que fallan** en `procesos-actions.test.ts`: `asegurarChecklist` (vía `iniciarProceso`) copia `plantilla_firma_tipo: 'texto'` y `plantilla_firma_codigo: 'libre_politica_ti'` a las filas insertadas; `pedirFirmasDelProceso` con una tarea de texto con código **sí** llama `crearSolicitudFirma` (no emite el aviso «no tiene un documento asignado»); una tarea de texto sin código sí emite ese aviso.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/procesos-actions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implementar** lo de Interfaces.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh` — Expected: PASS (salvo los fallos de saltos de línea CRLF que ya existen en `edicion*`, `contratos-documento-server` y `documentos-server`).
- [ ] **Step 5: Commit** `feat(plantillas): el proceso copia el tipo y el código del documento de firma`.

### Task 5: Generar la firma de una tarea de texto

**Files:**
- Modify: `lib/plantillas/aplicar-server.ts` (extraer el render), `lib/firma/actions.ts` (`crearSolicitudFirma`, `tareaDeFirma`)
- Test: `lib/plantillas/aplicar-server.test.ts`, `lib/firma/actions.test.ts`

**Interfaces:**
- Produces en `aplicar-server.ts` (no `'use server'`; exportada, nunca lanza):
  `export async function generarPdfDeTexto(ctx: ContextoRrhh, empresaId: string, codigo: string, persona: { first_name: string | null; last_name: string | null }): Promise<{ ok: true; nombre: string; version: number; path: string; sha256: string } | { ok: false; error: string }>` — resuelve la plantilla activa del código en la empresa (mismas validaciones que `resolverPlantilla`: libre, no de sistema, `validarTexto`), lee nombre de empresa y encargado como `aplicarAPersonas`, renderiza y sube a `plantillas-aplicadas/<empresaId>/<uuid>.pdf`. `aplicarA` pasa a usar la misma pieza interna de render y subida (sin cambiar su comportamiento: sus pruebas actuales no se editan).
- `tareaDeFirma` devuelve `{ ok: true; documento: { tipo: 'pdf'; nombre: string } | { tipo: 'texto'; codigo: string } }`; lee `plantilla_firma_tipo` y `plantilla_firma_codigo` (tipo ausente → `pdf`). Mismo mensaje `noSirve` para una tarea de texto sin código.
- `crearSolicitudFirma` con tarea de texto: `tareaYaFirmada`; `generarPdfDeTexto`; `liberarPendientes(db, employeeId, path, procesoTareaId)`; `emitir(..., { nombre, path, sha256, version }, procesoTareaId, base.base)`. Si `liberarPendientes` o `emitir` fallan sin dejar solicitud, se borra el PDF subido del bucket. Sin plantilla en la empresa: error `«No hay una plantilla de texto «<código>» activa en esta empresa»`.

- [ ] **Step 1: Escribir las pruebas que fallan** en `actions.test.ts` (mocks de `aplicar-server` como las demás dependencias): tarea de texto → llama `generarPdfDeTexto` con empresa de la persona y código de la tarea, y `emitir` recibe el `path`/`sha256`/`version` devueltos y el `procesoTareaId`; `generarPdfDeTexto` devuelve error (empresa sin plantilla) → `crearSolicitudFirma` devuelve ese error, no llama `emitir` y no sube nada; persona sin correo personal válido → error y `generarPdfDeTexto` **no** se llama; `emitir` falla sin `solicitudId` → se borra el PDF (`storage.remove` con el `path`); tarea de texto ya firmada → «Esa tarea ya está firmada» sin generar; la ruta PDF existente no llama `generarPdfDeTexto`. En `aplicar-server.test.ts`: `generarPdfDeTexto` con código de sistema → error; con plantilla activa → sube un PDF a `plantillas-aplicadas/<empresa>/` y devuelve hash de 64 hex; con una nueva versión activa usa la nueva `version`.
- [ ] **Step 2: Run** `npx vitest run lib/firma/actions.test.ts lib/plantillas/aplicar-server.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implementar** lo de Interfaces.
- [ ] **Step 4: Run** `npx vitest run lib/firma lib/plantillas` y `npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(firma): las tareas de texto generan el PDF por persona al pedir la firma`.

### Task 6: Pantallas y documentación

**Files:**
- Modify: `components/rrhh/checklist-firmas-form.tsx`, `components/rrhh/checklist-firmas.tsx`, `app/portales/rrhh/procesos/checklist/page.tsx`, `components/firma/tarea-firma.tsx`
- Modify: `docs/operacion/firma-configurar-tareas.md` (sección «Tarea con plantilla de texto»: cómo se crea desde la checklist, qué pasa si una empresa no tiene el texto, migración previa)
- Test: `components/rrhh/checklist-firmas.test.tsx`, `components/firma/tarea-firma.test.tsx`, `app/portales/rrhh/procesos/checklist/page.test.ts`

**Interfaces:**
- Consumes: `getCatalogoTextos`, `TextoDelCatalogo`, `tareaTieneDocumento`, `crearTareaFirma`/`actualizarTareaFirma` con `plantillaTipo`.
- Produces: la página lee `getCatalogoTextos()` junto a `getCatalogoNombres()` y pasa `textos` a `ChecklistFirmas` y `FormularioTareaFirma`; el selector «Documento» tiene dos `<optgroup>`: «PDF subidos» y «Textos redactados», cada opción con el aviso «Falta en: X, Y» (`etiquetaDocumento` para PDF y una equivalente para texto); elegir una opción define el tipo, y el valor del `select` distingue los dos grupos (por ejemplo `pdf:<nombre>` / `texto:<codigo>`). Un documento guardado que ya no está en su catálogo vacía el selector y muestra `DOCUMENTO_PERDIDO`. La lista de la checklist muestra el título del texto (o el código si ya no existe) y el aviso de «no existe». `TareaFirma` usa `tareaTieneDocumento` para `sinDocumento` y acepta `plantilla_firma_tipo` y `plantilla_firma_codigo`.

- [ ] **Step 1: Escribir las pruebas que fallan:** selector con dos grupos y etiqueta «Falta en» en un texto; elegir un texto y guardar llama `crearTareaFirma` con `plantillaTipo: 'texto'` y `plantillaCodigo`; editar una tarea de texto cuyo código ya no existe muestra `DOCUMENTO_PERDIDO` y bloquea guardar; la lista muestra el título del texto; `TareaFirma` con una tarea de texto con código **no** muestra «no tiene un documento asignado» y el botón «Reemitir» no queda deshabilitado; la página pasa `textos` al componente.
- [ ] **Step 2: Run** `npx vitest run components/rrhh/checklist-firmas.test.tsx components/firma/tarea-firma.test.tsx app/portales/rrhh/procesos/checklist` — Expected: FAIL.
- [ ] **Step 3: Implementar** lo de Interfaces y la sección de la doc operativa.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh lib/firma lib/plantillas lib/operacion components/rrhh components/firma app/portales/rrhh/procesos`, `npx tsc --noEmit` y `npx eslint` sobre los archivos tocados — Expected: PASS (salvo los fallos de entorno ya conocidos: `localStorage.clear` con Node 26 y los 6 de CRLF).
- [ ] **Step 5: Commit** `feat(plantillas): selector de textos en la checklist y documentación`.
