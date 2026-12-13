# Módulo de plantillas — PR 1: cimientos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una pantalla «Plantillas» en RRHH donde, por empresa, se redactan textos con marcadores (con vista previa en PDF y versiones) y donde un permiso por usuario decide quién puede editarlos; la hoja de equipos pasa a leer su texto por empresa.

**Architecture:** `rrhh_plantillas_documento` gana `empresa_id` (se copia la v1 de la hoja a cada empresa) y se agrega `rrhh_plantillas_gestores` (permiso por usuario y empresa). Una función SQL crea versiones de forma atómica. La lógica pura vive en `lib/plantillas/`; las lecturas y acciones siguen el patrón de `lib/firma/*` (`server.ts` para lecturas, `actions.ts` `'use server'` para escrituras, `clienteConAmbito` y `requireRrhhPerms`). Los PDF subidos siguen en la bandeja Firmas; este PR solo enlaza a ella.

**Tech Stack:** Next.js 16 App Router, Supabase (SQL a mano en el SQL Editor + verificador), pdf-lib, vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-modulo-plantillas-documentos-design.md` (decisiones 3.1 a 3.5 y parte 1 de la sección 5).

## Global Constraints

- Idioma de la interfaz y de los mensajes: español, tuteo, como el resto de RRHH.
- Toda tabla nueva: `enable row level security`, `revoke all ... from anon, authenticated`, `grant all ... to service_role` (lo exige `lib/empresas/rls-tablas-nuevas.test.ts`).
- Toda tabla con `empresa_id` entra a `TABLAS_CON_EMPRESA` y a `IDENTIDAD_DE_LA_TABLA` en `lib/empresas/tablas.ts`; las consultas de aplicación usan `clienteConAmbito`, nunca `getSupabase()` directo sobre ellas.
- Una versión de plantilla nunca se edita: solo cambia `activa`. Un trigger lo impone.
- Una sola versión activa por `(empresa_id, codigo)`.
- Sin texto de respaldo global: empresa sin plantilla activa = ese documento no se genera, y la asignación de equipos nunca se bloquea.
- `admin_rrhh` siempre puede gestionar plantillas, sin depender de ninguna fila de `rrhh_plantillas_gestores`.
- Las acciones `'use server'` solo exportan funciones async (regla de Next); los tipos y helpers puros van en otros archivos.
- La migración es idempotente y se corre a mano; ver el verificador `verificar-20261209-plantillas.sql` (todo debe decir OK).

## Review Focus

- Empresa sin plantilla activa de la hoja: la asignación de equipos sigue funcionando y se avisa, no se rompe.
- Dos personas guardan una versión nueva del mismo texto a la vez: no quedan dos activas ni se repite el número de versión.
- Texto con marcador desconocido, `**` sin cerrar o `{{}}` vacío: se rechaza al guardar, nunca llega a un PDF.
- Un gestor habilitado en la empresa A intenta editar o ver plantillas de la empresa B.
- `admin_rrhh` sin fila en gestores puede entrar; un analista deshabilitado no.
- Intentar editar el `texto` de una versión ya guardada (por la API o por SQL): se rechaza.

---

### Task 1: Migración, verificador y registro multiempresa

**Files:**
- Create: `supabase/migrations/20261209000000_plantillas_modulo.sql`
- Create: `supabase/migrations/verificar-20261209-plantillas.sql`
- Modify: `lib/empresas/tablas.ts` (las dos tablas entran con su identidad)
- Modify: `supabase/migrations/verificar-20261205-hoja-equipos.sql` (nota al inicio: los chequeos 11, 12, 14 y 15 quedan superados por el verificador nuevo, igual que se hizo con otros verificadores)

**Interfaces:**
- Produces (SQL):
  - `rrhh_plantillas_documento` con `empresa_id uuid not null references rrhh_empresas(id)`; únicos `(empresa_id, codigo, version)` y parcial `(empresa_id, codigo) where activa`.
  - `rrhh_plantillas_gestores(id, empresa_id, email, habilitado boolean default true, creado_por text, updated_at)` único `(empresa_id, lower(email))`.
  - `rrhh_plantilla_nueva_version(p_empresa uuid, p_codigo text, p_titulo text, p_texto text) returns integer`: bloquea por `(empresa, codigo)`, desactiva la activa, inserta la versión siguiente activa y devuelve el número.
  - Trigger: en `rrhh_plantillas_documento` solo se puede actualizar `activa`; no se borra.

- [ ] **Step 1:** Escribir la migración en el estilo de `20261205000000_hoja_equipos.sql` (cabecera con precondiciones y decisiones, `begin/commit`, idempotente). Pasos: agregar `empresa_id` nullable; por cada fila global (`empresa_id is null`) insertar una copia por empresa de `rrhh_empresas`; borrar las globales; `set not null`; reemplazar los dos índices/únicos; crear gestores, función y trigger; RLS/revoke/grant en la tabla nueva.
- [ ] **Step 2:** Escribir `verificar-20261209-plantillas.sql` (una tabla de chequeos, solo lectura, con acta al final): columna `empresa_id` not null, únicos nuevos, una activa por empresa y código, que cada empresa tenga la hoja v1 activa, RLS y privilegios en las dos tablas, función existente, trigger existente, gestores único por empresa y correo.
- [ ] **Step 3:** En `lib/empresas/tablas.ts` agregar `'rrhh_plantillas_documento'` y `'rrhh_plantillas_gestores'` a `TABLAS_CON_EMPRESA` e `IDENTIDAD_DE_LA_TABLA` (ID para la primera; para la segunda, la clave natural si el tipo lo pide — ver cómo lo hace `rrhh_solicitud_equipos`), y actualizar el comentario que decía que la tabla de texto era global.
- [ ] **Step 4:** Run: `npx vitest run lib/empresas` — Expected: PASS (incluye el guardián de RLS y la coherencia del registro).
- [ ] **Step 5:** Commit.

### Task 2: Reglas puras del texto de una plantilla

**Files:**
- Create: `lib/plantillas/texto.ts`, `lib/plantillas/texto.test.ts`
- Modify: `lib/firma/hoja-equipos.ts` (`armarBloques` acepta una opción para plantillas sin equipos), `lib/firma/hoja-equipos.test.ts`

**Interfaces:**
- Produces:
  - `CODIGOS_SISTEMA = ['hoja_responsabilidad_equipos'] as const` y `esDeSistema(codigo: string): boolean`.
  - `marcadoresDe(codigo: string): string[]` — para la hoja: `fecha, persona_nombre, empresa_nombre, departamento_cobro, equipos, encargado_nombre`; para el resto: `fecha, persona_nombre, empresa_nombre`.
  - `validarTexto(codigo: string, titulo: string, texto: string): string[]` — lista de errores en español (vacía = válido). Rechaza: título o texto vacío, texto de más de 20 000 caracteres, `**` sin cerrar, marcador vacío o desconocido para ese código, y, solo para la hoja, `{{equipos}}` ausente, repetido o no solo en su párrafo.
  - `codigoLibre(nombre: string): string` — `libre_` + slug en minúsculas sin tildes ni símbolos, máx. 60 caracteres; lanza si queda vacío.
  - `DATOS_DE_MUESTRA: DatosHoja` — persona, empresa y un equipo de ejemplo para la vista previa.
- Changes: `armarBloques(texto, datos, opciones?: { equipos?: 'exigido' | 'prohibido' })`; por defecto `'exigido'` (comportamiento actual); con `'prohibido'` un `{{equipos}}` es error y no se exige.

- [ ] **Step 1:** Tests de `validarTexto` (un caso por regla, incluyendo el texto real de la hoja v1 como válido y un marcador de hoja usado en un texto libre como inválido), de `codigoLibre` (tildes, símbolos, vacío) y de `armarBloques` con `'prohibido'`.
- [ ] **Step 2:** Run: `npx vitest run lib/plantillas lib/firma/hoja-equipos.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar. `validarTexto` reutiliza `armarBloques` con `DATOS_DE_MUESTRA` y traduce sus `ErrorHoja` a mensajes; no duplica las reglas.
- [ ] **Step 4:** Run lo mismo — Expected: PASS. Luego `npx tsc --noEmit`.
- [ ] **Step 5:** Commit.

### Task 3: La hoja lee su texto por empresa

**Files:**
- Modify: `lib/firma/hoja-equipos-server.ts` (la lectura de `rrhh_plantillas_documento` filtra por `empresa_id` del ámbito de escritura y, si no hay fila activa, devuelve el estado «sin plantilla» que ya existe, sin bloquear la asignación), `lib/firma/hoja-equipos-server.test.ts`

**Interfaces:**
- Consumes: la columna `empresa_id` de Task 1.
- Produces: ningún cambio de firma pública; sí un mensaje claro cuando la empresa no tiene texto activo: «Tu empresa no tiene un texto activo de la hoja de responsabilidad. Cárgalo en Plantillas».

- [ ] **Step 1:** Test: con dos empresas, cada una con su texto, la hoja de la empresa A usa el texto de A; sin fila activa en la empresa, devuelve error legible y la asignación no se bloquea.
- [ ] **Step 2:** Run: `npx vitest run lib/firma/hoja-equipos-server.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar el filtro por empresa y el mensaje.
- [ ] **Step 4:** Run: `npx vitest run lib/firma lib/it-manager` — Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 4: El permiso por usuario

**Files:**
- Create: `lib/plantillas/permiso.ts`, `lib/plantillas/permiso.test.ts`, `lib/plantillas/gestores-server.ts`, `lib/plantillas/gestores-actions.ts`, `lib/plantillas/gestores-actions.test.ts`

**Interfaces:**
- Produces (puro): `puedeGestionarPlantillas(role: RrhhRole, gestorHabilitado: boolean): boolean` — `true` para `admin_rrhh`; para el resto, solo si `gestorHabilitado`.
- Produces (servidor): `esGestorDePlantillas(ambito, email): Promise<boolean>` y `getGestores(ambito): Promise<{ ok: true; gestores: Gestor[] } | { ok: false; error: string }>` con `Gestor = { email: string; nombre: string; habilitado: boolean }`.
- Produces (`'use server'`): `habilitarGestor(email: string, habilitado: boolean): Promise<Resultado>` — solo `admin_rrhh`, una sola empresa activa, el correo debe pertenecer a un usuario con acceso al portal RRHH (ver `lib/portal-admin/queries.ts`); upsert por `(empresa, lower(email))`; `revalidatePath`.
- Consumes: `requireRrhhPerms`, `empresaParaEscribir`, `clienteConAmbito`.

- [ ] **Step 1:** Tests puros del permiso (los cinco roles × habilitado) y de la acción (sin permiso, con varias empresas, correo sin acceso a RRHH, alta y baja).
- [ ] **Step 2:** Run: `npx vitest run lib/plantillas` — Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Run: igual — Expected: PASS; `npx tsc --noEmit`.
- [ ] **Step 5:** Commit.

### Task 5: Lecturas y acciones de las plantillas de texto

**Files:**
- Create: `lib/plantillas/server.ts`, `lib/plantillas/actions.ts`, `lib/plantillas/actions.test.ts`

**Interfaces:**
- Produces (lectura, no `'use server'`): `getPlantillasTexto(ambito): Promise<{ ok: true; plantillas: PlantillaTexto[] } | { ok: false; error: string }>` con `PlantillaTexto = { codigo: string; titulo: string; texto: string; version: number; deSistema: boolean; versiones: { version: number; activa: boolean; creada: string }[] }`; la lista incluye las de sistema aunque la empresa aún no tenga fila (con `version: 0` y texto vacío).
- Produces (`'use server'`):
  - `guardarVersionTexto(codigo: string, titulo: string, texto: string): Promise<Resultado<{ version: number }>>` — exige `puedeGestionarPlantillas`, una empresa activa, `validarTexto` sin errores, y llama a `rrhh_plantilla_nueva_version`.
  - `crearPlantillaLibre(nombre: string, texto: string): Promise<Resultado<{ codigo: string }>>` — usa `codigoLibre`; error legible si ya existe.
  - `vistaPreviaTexto(codigo: string, titulo: string, texto: string): Promise<Resultado<{ pdfBase64: string }>>` — valida y renderiza con `renderizarHoja` + `armarBloques` y `DATOS_DE_MUESTRA` (`'prohibido'` para códigos libres); no escribe nada.
- Consumes: Task 1 (función SQL), Task 2, Task 4.

- [ ] **Step 1:** Tests de las tres acciones: sin permiso, sin empresa única, texto inválido, éxito (la función SQL se llama con la empresa del ámbito, nunca una enviada por el cliente), libre duplicada, vista previa devuelve un PDF que empieza con `%PDF-`.
- [ ] **Step 2:** Run: `npx vitest run lib/plantillas` — Expected: FAIL.
- [ ] **Step 3:** Implementar. La empresa sale siempre del ámbito del guard.
- [ ] **Step 4:** Run: `npx vitest run lib/plantillas lib/firma` — Expected: PASS; `npx tsc --noEmit`.
- [ ] **Step 5:** Commit.

### Task 6: Pantalla «Plantillas» y entrada de menú

**Files:**
- Create: `app/portales/rrhh/plantillas/page.tsx`, `app/portales/rrhh/plantillas/page.test.ts`, `components/plantillas/editor-plantilla.tsx`, `components/plantillas/panel-gestores.tsx` (con sus tests `.test.tsx` como los de `components/firma`)
- Modify: `lib/rrhh/menu.ts` y `lib/rrhh/menu.test.ts` (entrada «Plantillas» en el grupo Procesos, junto a Firmas); el lugar donde se calculan las `opciones` del menú para pasarle si el usuario es gestor habilitado.

**Interfaces:**
- Consumes: Tasks 4 y 5.
- Produces: ruta `/portales/rrhh/plantillas`. Sin permiso muestra el motivo (patrón de `firmas/page.tsx`) y no lee nada. Con permiso: lista de plantillas de la empresa (título, versión activa, de sistema o libre), editor (título, textarea, lista de marcadores disponibles con botón para insertar, botón «Vista previa» que muestra el PDF, «Guardar nueva versión»), botón «Nueva plantilla de texto», enlace a Firmas para los PDF subidos, y, solo para `admin_rrhh`, el panel de gestores con el interruptor por usuario. Con varias empresas consolidadas muestra el motivo «Elige una empresa en la franja de arriba» y no deja editar.

- [ ] **Step 1:** Tests: la página sin permiso no llama a las lecturas; la entrada de menú aparece solo para quien puede gestionar (admin siempre, otros solo si habilitados); el editor deshabilita guardar con errores y muestra los mensajes de `validarTexto`; el panel de gestores no se renderiza para un no-admin.
- [ ] **Step 2:** Run: `npx vitest run app/portales/rrhh/plantillas components/plantillas lib/rrhh/menu.test.ts` — Expected: FAIL.
- [ ] **Step 3:** Implementar, reutilizando `EstadoVacio`, `Migaja` y el estilo de `components/firma/bandeja-firmas.tsx`.
- [ ] **Step 4:** Run: `npx vitest run` (toda la suite) y `npx tsc --noEmit` y `npm run lint` si existe — Expected: PASS.
- [ ] **Step 5:** Verificar en el navegador contra el servidor de desarrollo (menú, editor, vista previa, guardar versión, panel de gestores) y commit.

## Orden de despliegue

La migración cambia la forma de `rrhh_plantillas_documento`. Entre correrla y desplegar el código de Task 3 la hoja nueva no puede leer su texto (no bloquea la asignación; queda sin hoja y reenviable). Se corre la migración, el verificador y se despliega enseguida.
