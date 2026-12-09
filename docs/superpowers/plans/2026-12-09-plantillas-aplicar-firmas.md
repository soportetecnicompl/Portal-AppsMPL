# Aplicar plantillas a personas (parte 2a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Desde RRHH → Plantillas, aplicar una plantilla libre de texto o un PDF subido a personas elegidas de la empresa activa, emitiendo las solicitudes de firma por el flujo existente.

**Architecture:** Un módulo de servidor (`lib/plantillas/aplicar-server.ts`, sin `'use server'`) hace el trabajo y recibe el contexto como parámetro; una acción `'use server'` delgada comprueba el permiso de gestor y la empresa activa y lo llama. La pantalla suma un panel «Aplicar». Sin migración.

**Tech Stack:** Next.js 16 App Router, Supabase (`clienteConAmbito`), pdf-lib (`renderizarHoja`), vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-plantillas-aplicar-firmas-design.md` (y el general `2026-12-09-modulo-plantillas-documentos-design.md`, decisión 3.4).

## Global Constraints

- Un archivo `'use server'` solo exporta funciones `async` (nada de constantes ni tipos de valor): las constantes y tipos viven en `aplicar-server.ts` / `texto.ts`.
- La empresa de toda escritura sale del ámbito del guard (`empresaParaEscribir`), nunca de un parámetro del cliente. Con varias empresas (consolidado) no se aplica: `motivoSinEmpresaActiva(ambito)`.
- Mensajes de error en español, sin tokens ni enlaces dentro. La solicitud usa `emitir` de `lib/firma/emision.ts` (origen por defecto «Recursos Humanos»).
- Tope: `MAX_PERSONAS_POR_PEDIDO = 50`.
- Cada commit termina con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` y se hace con `git -c user.name="soportetecnicompl" -c user.email="soportetecnico@mpl.hn" commit`.

## Review Focus

- Un `employeeId` de otra empresa o fuera del alcance del usuario ⇒ `fuera_de_alcance`, sin PDF subido ni fila creada.
- Entradas raras (no array, ids no string, vacíos, repetidos, más de 50, origen mal formado) ⇒ `{ ok: false }` sin leer ni escribir nada; los repetidos se cuentan una sola vez.
- Persona sin correo personal válido ⇒ `sin_correo` y **no** se sube PDF.
- Persona con una pendiente vigente del mismo nombre de plantilla ⇒ `ya_existia`, sin segundo PDF ni segunda solicitud.
- El insert falla después de subir el PDF ⇒ el PDF se borra de Storage.
- Plantilla de sistema (hoja de equipos), plantilla de otra empresa o PDF reemplazado (no activo) ⇒ rechazado con mensaje.
- El correo falla pero la solicitud se creó ⇒ `no_enviado` (la solicitud queda; se reenvía desde Firmas).

---

### Task 1: Módulo de servidor `aplicarAPersonas` y `getPersonasAplicables`

**Files:**
- Create: `lib/plantillas/aplicar-server.ts`
- Test: `lib/plantillas/aplicar-server.test.ts`

**Interfaces:**
- Consumes: `emitir`, `liberarPendientes`, `YA_HAY_PENDIENTE`, `Contexto` de `lib/firma/emision`; `renderizarHoja` de `lib/firma/hoja-equipos-pdf`; `armarBloques`, `fechaCorta`, `fechaHoraCorta`, `type DatosHoja` de `lib/firma/hoja-equipos`; `BUCKET_FIRMAS`, `urlBaseFirma` de `lib/firma/server`; `estadoEfectivo` de `lib/firma/solicitud`; `validarCorreoPersonal` de `lib/rrhh/correo-personal`; `alcanzaA` de `lib/rrhh/alcance`; `esDeSistema`, `validarTexto` de `./texto`; `TABLA_PLANTILLAS` de `./server`; `clienteConAmbito`, `getSupabase`; `type ContextoRrhh` de `lib/rrhh/guard`.
- Produces (los usan la Task 2 y la 3):
  ```ts
  export const MAX_PERSONAS_POR_PEDIDO = 50
  export type OrigenAplicar = { tipo: 'texto'; codigo: string } | { tipo: 'pdf'; plantillaId: string }
  export type EstadoAplicado = 'solicitado' | 'ya_existia' | 'sin_correo' | 'no_enviado' | 'fuera_de_alcance' | 'error'
  export interface ResultadoPersona { employeeId: string; nombre: string; estado: EstadoAplicado; mensaje?: string }
  export interface PersonaAplicable { id: string; nombre: string; tieneCorreoPersonal: boolean }
  export async function getPersonasAplicables(
    ctx: Pick<ContextoRrhh, 'ambito' | 'alcance'>,
  ): Promise<{ ok: true; personas: PersonaAplicable[] } | { ok: false; error: string }>
  export async function aplicarAPersonas(
    ctx: ContextoRrhh, origen: OrigenAplicar, employeeIds: string[],
  ): Promise<{ ok: true; resultados: ResultadoPersona[] } | { ok: false; error: string }>
  ```

- [ ] **Step 1: Escribir las pruebas que fallan** (`aplicar-server.test.ts`, con mocks como `hoja-equipos-server.test.ts` y `lib/plantillas/actions.test.ts`): una prueba por cada línea del Review Focus (nombres en español, p. ej. `una persona de otra empresa sale fuera_de_alcance sin subir nada`, `sin correo personal no sube PDF`, `una pendiente vigente da ya_existia sin segundo PDF`, `si el insert falla se borra el PDF subido`, `la plantilla de sistema se rechaza`, `ids repetidos cuentan una vez`, `más de 50 personas se rechaza sin tocar nada`, `un PDF no activo se rechaza`, `el correo que falla da no_enviado`), más los caminos felices: texto libre → un PDF subido a `plantillas-aplicadas/<empresa>/<uuid>.pdf` y `emitir` con la copia (nombre = título, ruta, sha256 del PDF, versión); PDF subido → `emitir` con nombre, ruta, hash y versión de la plantilla activa y SIN subir nada. `getPersonasAplicables`: solo personas del alcance dentro del ámbito, con `tieneCorreoPersonal`.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/plantillas/aplicar-server.test.ts` — Expected: FAIL (módulo no existe).
- [ ] **Step 3: Implementar `aplicar-server.ts`** con las firmas de arriba. Orden de `aplicarAPersonas`: validar entradas (ids únicos, 1..50, origen válido) → `motivoSinEmpresaActiva` → `urlBaseFirma()` → resolver la plantilla UNA vez (texto: versión activa del código en la empresa por `clienteConAmbito(...).tabla(TABLA_PLANTILLAS,'version,titulo,texto')` con `eq('empresa_id', empresaId)`, rechazando códigos de sistema y `validarTexto` con error; PDF: fila de `rrhh_plantillas_firma` por id dentro del ámbito, exigir `activa`) → nombre de la empresa (`rrhh_empresas`) y del encargado (quien pide; el correo si no hay nombre) → por persona, en serie y sin lanzar: alcance (`alcanzaA`) y lectura por el ámbito de `employees` (`empresa_id,first_name,last_name,email,correo_personal`) con un solo mensaje para fuera de alcance/otra empresa → `validarCorreoPersonal(correo_personal, email)` → control de duplicado (pendientes sin tarea con ese `plantilla_nombre`: una vigente según `estadoEfectivo` ⇒ `ya_existia`; las vencidas por fecha se marcan `vencida` con `db.escribir(..., { estado: 'pendiente' })`) → texto: renderizar y subir, PDF: `liberarPendientes(db, id, ruta, null)` → `emitir(ctx, empresaId, id, persona, copia, null, base.base)`; si no hay `solicitudId` y se subió PDF, borrarlo (con `console.error` si el borrado falla); el estado `no_enviado` cuando `emitir` devuelve `solicitudId`. Cualquier excepción por persona se vuelve `estado: 'error'` y se sigue con la siguiente.
- [ ] **Step 4: Ejecutar** `npx vitest run lib/plantillas/aplicar-server.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(plantillas): aplicar una plantilla a personas elegidas (servidor)`.

---

### Task 2: Acción `aplicarPlantilla` y lectura de personas para la página

**Files:**
- Create: `lib/plantillas/aplicar-actions.ts` (`'use server'`)
- Test: `lib/plantillas/aplicar-actions.test.ts`

**Interfaces:**
- Consumes: de la Task 1 `aplicarAPersonas`, `MAX_PERSONAS_POR_PEDIDO`, tipos; `exigirGestorPlantillas` de `./gestores-server`; `Resultado` de `lib/firma/emision`.
- Produces:
  ```ts
  export async function aplicarPlantilla(
    origen: unknown, employeeIds: unknown,
  ): Promise<Resultado<{ resultados: ResultadoPersona[] }>>
  ```

- [ ] **Step 1: Escribir las pruebas que fallan**: sin permiso de gestor ⇒ `{ ok:false, error: SIN_PERMISO_PLANTILLAS }` y `aplicarAPersonas` no se llama; consolidado (`ambito.tipo === 'varias'`) ⇒ el motivo de `motivoSinEmpresaActiva`; `origen` mal formado (null, `{tipo:'x'}`, `codigo` no string, `plantillaId` no string) y `employeeIds` no array o con no-strings ⇒ `{ ok:false }` sin llamar; entradas válidas ⇒ se llama `aplicarAPersonas(ctx, origen normalizado, ids)` y se devuelve su resultado; se revalida `/portales/rrhh` (layout).
- [ ] **Step 2: Ejecutar** `npx vitest run lib/plantillas/aplicar-actions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implementar `aplicarPlantilla`** normalizando `origen` y `employeeIds` en locales antes de usarlos (patrón de `lib/plantillas/actions.ts`): `exigirGestorPlantillas` → `motivoSinEmpresaActiva(ctx.ambito)` → validar → `aplicarAPersonas` → `revalidatePath('/portales/rrhh', 'layout')`. Solo se exporta esa función.
- [ ] **Step 4: Ejecutar** `npx vitest run lib/plantillas/aplicar-actions.test.ts lib/plantillas/aplicar-server.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(plantillas): acción para aplicar una plantilla a personas`.

---

### Task 3: Panel «Aplicar» en la pantalla y documentación

**Files:**
- Create: `components/plantillas/aplicar-plantilla.tsx`, `components/plantillas/aplicar-plantilla.test.tsx`
- Modify: `components/plantillas/editor-plantilla.tsx` (botón «Aplicar» en plantillas libres con `version > 0`), `app/portales/rrhh/plantillas/page.tsx` (carga personas y PDF activos solo con una empresa y permiso), su prueba `page.test.ts(x)`, `docs/operacion/` (una nota breve de uso), y el estado en `docs/superpowers/specs/2026-12-09-modulo-plantillas-documentos-design.md` (parte 2 → 2a hecha, 2b pendiente).

**Interfaces:**
- Consumes: `aplicarPlantilla` (Task 2); `PersonaAplicable`, `OrigenAplicar`, `ResultadoPersona`, `getPersonasAplicables` (Task 1); `getPlantillasActivas`/`PlantillaActiva` de `lib/firma/server`.
- Produces:
  ```tsx
  export function AplicarPlantilla(props: {
    origen: OrigenAplicar; nombre: string; personas: PersonaAplicable[]; onCerrar: () => void
  }): JSX.Element
  ```
  y `EditorPlantillas({ plantillas, personas })`.

- [ ] **Step 1: Escribir las pruebas que fallan** (jsdom, como `editor-plantilla.test.tsx`): el panel lista las personas con búsqueda por nombre; marca (deshabilitado + «sin correo personal») a quien no tiene correo personal; «Pedir firma» queda inactivo sin selección y con más de 50 seleccionadas; al enviar llama `aplicarPlantilla` con el origen y los ids y muestra el resultado de CADA persona con un texto distinto por estado (`solicitado`, `ya_existia`, `sin_correo`, `no_enviado`, `fuera_de_alcance`, `error`); un `{ ok:false }` se muestra en un `role="alert"`; una excepción de la acción se captura y se muestra el mensaje. La página: con una empresa y permiso carga personas y la lista de PDF activos; con consolidado o sin permiso no lee personas ni PDF.
- [ ] **Step 2: Ejecutar** los tests nuevos — Expected: FAIL.
- [ ] **Step 3: Implementar** el panel (lista con casillas, buscador, resumen de resultados), el botón en el editor y una sección «PDF subidos» en la página con su botón «Aplicar» (usa `getPlantillasActivas(ambito)`; el enlace a Firmas sigue para subirlos). Con `getPersonasAplicables` fallida la página muestra el error en un `role="alert"` y no el botón.
- [ ] **Step 4: Ejecutar** `npx vitest run components/plantillas app/portales/rrhh/plantillas lib/plantillas` y `npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(plantillas): panel Aplicar en la pantalla de Plantillas`.
