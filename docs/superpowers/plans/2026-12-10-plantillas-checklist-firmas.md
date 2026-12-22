# Selector de plantillas en la checklist de procesos (2b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que `admin_rrhh` vea, agregue, edite y desactive las tareas de firma de la checklist de onboarding/offboarding desde el portal, eligiendo el documento por nombre del catálogo de plantillas PDF.

**Architecture:** Las tareas (`rrhh_plantilla_tareas` y su copia `rrhh_proceso_tareas`) guardan `plantilla_firma_nombre`; el flujo de firma ya resuelve por nombre dentro de la empresa de la persona, así que la tarea deja de depender del id de una empresa. Una página nueva (`procesos/checklist`) con acciones de servidor solo para `admin_rrhh` edita la checklist global.

**Tech Stack:** Next.js 16 App Router (server actions), Supabase (service role, migración a mano + verificador SQL), Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-10-plantillas-checklist-firmas-design.md`

## Global Constraints

- Migraciones: idempotentes, corridas a mano en el SQL Editor, con `verificar-<fecha>-*.sql` que devuelve una fila por chequeo; migración ANTES del deploy.
- `rrhh_plantilla_tareas` es un catálogo GLOBAL (sin `empresa_id`, fuera de `lib/empresas/tablas.ts`): se lee y escribe con `getSupabase()` (service role) y no con `clienteConAmbito`. Por eso cada acción comprueba el rol ella misma.
- En un archivo `'use server'` todo export es una función `async`. Los componentes cliente solo hacen `import type` de módulos `server-only`.
- Solo `admin_rrhh` edita la checklist (`ctx.perms.role === 'admin_rrhh'`, como `habilitarGestor`). Cada acción llama `requireRrhhPerms()` antes de tocar la base.
- Solo se editan tareas de clase `firma`; `ticket`, `subida`, `derivada` y `declarativa` no se tocan. No se borran filas: solo `activo=false`.
- Copy de pantalla: aviso fijo «Los cambios aplican a los procesos que se inicien después». Textos en español de Honduras, tuteo como el resto de las pantallas de plantillas.
- `plantilla_firma_id` queda como columna heredada: no se borra y las pantallas nuevas no la escriben.
- Commits con `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn` y la línea `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Rama: `feat/plantillas-checklist-firmas`.

## Review Focus

- Una tarea apunta a un nombre que falta en alguna empresa: la pantalla dice en cuáles falta (test en Task 3 y Task 5).
- Dos tareas con el mismo título generan la misma `clave` y chocan con `unique (tipo_proceso, clave)`: el usuario recibe un mensaje claro, no un error de base (Task 4).
- Alguien que no es `admin_rrhh` llama la acción directamente: se rechaza sin leer ni escribir (Task 4).
- Una tarea de proceso creada con el código viejo después de la migración tiene `plantilla_firma_id` y no tiene nombre: la firma sigue saliendo (Task 2).
- Nombre con espacios al borde o vacío, título vacío o de más de 120 caracteres, `orden` no entero: se rechaza con mensaje (Task 4).

---

### Task 1: Migración, verificador y registro

**Files:**
- Create: `supabase/migrations/20261210000000_checklist_firma_nombre.sql`
- Create: `supabase/migrations/verificar-20261210-checklist-firma-nombre.sql`
- Modify: `docs/operacion/migraciones-corridas.md` (agregar fila «falta» al final de la tabla, con el modo de correrla)

**Interfaces:**
- Produces: columnas `plantilla_firma_nombre text` (nullable) en `rrhh_plantilla_tareas` y `rrhh_proceso_tareas`; CHECK `rrhh_plantilla_firma_exige_nombre` en `rrhh_plantilla_tareas`: `clase <> 'firma' or (plantilla_firma_nombre is not null and btrim(plantilla_firma_nombre) <> '')`. Desaparece `rrhh_plantilla_firma_exige_plantilla`.

- [ ] **Step 1: Escribir la migración** con cabecera de decisiones como la de `20261204000001_rrhh_firma.sql`: `add column if not exists` en ambas tablas; relleno `update … set plantilla_firma_nombre = p.nombre from rrhh_plantillas_firma p where p.id = t.plantilla_firma_id and t.plantilla_firma_nombre is null` en las dos tablas; se detiene con `raise exception` si tras el relleno queda alguna fila de `rrhh_plantilla_tareas` con `clase='firma'` sin nombre; `drop constraint if exists rrhh_plantilla_firma_exige_plantilla` y luego `add constraint rrhh_plantilla_firma_exige_nombre` (el `drop` previo del nuevo, por idempotencia). Todo en una transacción.
- [ ] **Step 2: Escribir el verificador** en el mismo formato que `verificar-20261209-plantillas.sql` (una tabla con `orden, chequeo, obtenido, esperado, por_que`; solo lee). Chequeos: la columna existe en las dos tablas; ninguna tarea de plantilla de clase `firma` sin nombre; ninguna fila con `plantilla_firma_id` y sin nombre en `rrhh_plantilla_tareas` ni en `rrhh_proceso_tareas`; existe `rrhh_plantilla_firma_exige_nombre`; ya no existe `rrhh_plantilla_firma_exige_plantilla`; informativo: cuántas tareas de firma hay y con qué nombres (`esperado` null).
- [ ] **Step 3: Agregar la fila** a `docs/operacion/migraciones-corridas.md` con estado `falta`, qué crea, «correr ANTES del deploy» y que el verificador debe dar todo OK.
- [ ] **Step 4: Comprobar** releyendo ambos SQL contra `rrhh_plantilla_tareas` (columnas y CHECK reales de `20260823000000_rrhh_procesos.sql` y `20261204000001_rrhh_firma.sql`). No hay base local: la corre el usuario. Expected: sin referencias a columnas inexistentes.
- [ ] **Step 5: Commit** `feat(plantillas): migración de la checklist de firma por nombre`.

---

### Task 2: El flujo de firma usa el nombre de la tarea

**Files:**
- Modify: `lib/rrhh/procesos-server.ts` (`COL_TAREA`, `FilaPlantilla`, `getPlantilla`: agregar `plantilla_firma_nombre`)
- Modify: `lib/rrhh/procesos.ts:101` (tipo de la tarea: `plantilla_firma_nombre?: string | null`)
- Modify: `lib/rrhh/procesos-actions.ts` (`asegurarChecklist` copia `plantilla_firma_nombre`; `pedirFirmasDelProceso` lee y respeta nombre o id)
- Modify: `lib/firma/actions.ts` (`tareaDeFirma`, `crearSolicitudFirma`)
- Modify: `components/firma/tarea-firma.tsx`
- Test: `lib/firma/actions.test.ts`, `lib/rrhh/procesos-actions.test.ts` (o el archivo de pruebas existente de esas acciones), `components/firma/tarea-firma.test.tsx`

**Interfaces:**
- Consumes: columna `plantilla_firma_nombre` (Task 1).
- Produces: `crearSolicitudFirma(employeeId: string, plantillaId: string, procesoTareaId?: string)` — firma igual. **Con `procesoTareaId`, el documento es la plantilla activa cuyo nombre es `plantilla_firma_nombre` de la tarea; si ese campo es null se usa el nombre de la plantilla de `plantilla_firma_id` (relleno para tareas creadas por código viejo); `plantillaId` se ignora.** `tareaDeFirma` devuelve `{ ok: true; nombre: string } | { ok: false; error: string }`.

- [ ] **Step 1: Escribir las pruebas que fallan.** En `actions.test.ts` (casos de `crearSolicitudFirma` con tarea): (a) tarea con `plantilla_firma_nombre='Reglamento'` y `plantillaId` de otro nombre → la solicitud se crea con la plantilla activa «Reglamento» de la empresa de la persona (antes error «Esa tarea pide otro documento»); (b) tarea con solo `plantilla_firma_id` → mismo resultado por el nombre de esa plantilla; (c) tarea sin nombre ni id → error «Esa tarea no existe, no es de este colaborador o no pide una firma»; (d) no hay plantilla activa con ese nombre en la empresa → «No hay una plantilla de firma «Reglamento» en esta empresa». En `tarea-firma.test.tsx`: tarea con `plantilla_firma_nombre` y sin `plantilla_firma_id` y sin solicitud → el botón «Reemitir» está habilitado y llama `crearSolicitudFirma(empleado, '', 't1')`; sin nombre ni id → muestra «La tarea no tiene un documento asignado» y el botón deshabilitado. En procesos-actions: `asegurarChecklist` copia `plantilla_firma_nombre`; `pedirFirmasDelProceso` pide la firma si la tarea tiene nombre aunque no tenga id y avisa solo cuando no tiene ninguno.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/firma/actions.test.ts components/firma/tarea-firma.test.tsx lib/rrhh` y confirmar que fallan por lo nuevo.
- [ ] **Step 3: Implementar.** `tareaDeFirma` selecciona `clase,plantilla_firma_id,plantilla_firma_nombre,proceso:rrhh_procesos(employee_id)`, resuelve el nombre (columna, o `nombreDePlantilla` del id) y devuelve `nombre`. En `crearSolicitudFirma` con tarea se elimina la comparación `pedido` vs `deLaTarea`: `leerPlantilla(db, { nombreActivo: tarea.nombre })`. `TareaFirma`: prop `plantilla_firma_nombre?: string | null`; `sinDocumento` solo si faltan nombre e id; la llamada pasa `tarea.plantilla_firma_id ?? ''`.
- [ ] **Step 4: Ejecutar** las mismas pruebas y `npx tsc --noEmit`. Expected: pasan y 0 errores.
- [ ] **Step 5: Commit** `feat(firma): la tarea de firma resuelve su documento por nombre`.

---

### Task 3: Lecturas y reglas puras de la checklist

**Files:**
- Create: `lib/rrhh/checklist-firmas.ts` (puro, apto para cliente)
- Create: `lib/rrhh/checklist-firmas-server.ts` (`import 'server-only'`)
- Test: `lib/rrhh/checklist-firmas.test.ts`, `lib/rrhh/checklist-firmas-server.test.ts`

**Interfaces:**
- Produces (puro):
  ```ts
  export type TipoProcesoChecklist = 'onboarding' | 'offboarding'
  export interface TareaFirmaChecklist {
    id: string; tipo: TipoProcesoChecklist; carril: 'rrhh' | 'it'; clave: string; titulo: string
    descripcion: string; orden: number; obligatoria: boolean; bloqueaCierre: boolean
    activo: boolean; plantillaNombre: string
  }
  export interface NombreDelCatalogo { nombre: string; empresas: string[]; faltaEn: string[] }
  export const MAX_TITULO = 120
  export function claveDesdeTitulo(titulo: string): string   // «Firma del reglamento» → 'firma_del_reglamento'
  export function validarTareaFirma(e: unknown): { ok: true; valor: EntradaTareaFirma } | { ok: false; error: string }
  ```
  `EntradaTareaFirma` = `{ tipo, carril, titulo, descripcion, orden, obligatoria, bloqueaCierre, plantillaNombre }`.
- Produces (server):
  `getTareasFirmaChecklist(): Promise<{ ok: true; tareas: TareaFirmaChecklist[] } | { ok: false; error: string }>` y `getCatalogoNombres(): Promise<{ ok: true; nombres: NombreDelCatalogo[] } | { ok: false; error: string }>`. Ambas con `getSupabase()`; el catálogo une `rrhh_plantillas_firma` (`activa = true`) con `rrhh_empresas` y calcula `faltaEn` contra todas las empresas.

- [ ] **Step 1: Escribir las pruebas que fallan.** `claveDesdeTitulo`: pasa a minúsculas, quita acentos y símbolos, guion bajo entre palabras, máximo 60 caracteres, `'  Firma del Reglamento (2026) '` → `'firma_del_reglamento_2026'`, título solo de símbolos → `''`. `validarTareaFirma`: acepta una entrada completa; rechaza título vacío o de más de `MAX_TITULO`, `tipo` fuera de los dos valores, `orden` no entero o negativo, `plantillaNombre` vacío o solo espacios, `carril` distinto de `rrhh`/`it`; recorta espacios de título, descripción y nombre. Server: con dos empresas y una plantilla «Reglamento» activa solo en la primera, devuelve `faltaEn` con la segunda; un nombre presente en las dos tiene `faltaEn: []`; una plantilla inactiva no entra al catálogo; error de Supabase → `{ ok: false, error }`.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/rrhh/checklist-firmas` y confirmar que falla.
- [ ] **Step 3: Implementar** los dos archivos. Las lecturas ordenan tareas por `tipo_proceso, carril, orden` y solo traen `clase = 'firma'`.
- [ ] **Step 4: Ejecutar** las pruebas y `npx tsc --noEmit`. Expected: pasan.
- [ ] **Step 5: Commit** `feat(plantillas): lecturas y reglas de la checklist de firmas`.

---

### Task 4: Acciones de servidor de la checklist

**Files:**
- Create: `lib/rrhh/checklist-firmas-actions.ts` (`'use server'`)
- Test: `lib/rrhh/checklist-firmas-actions.test.ts`

**Interfaces:**
- Consumes: `requireRrhhPerms` (`@/lib/rrhh/guard`), `validarTareaFirma`, `claveDesdeTitulo`, `getCatalogoNombres` (Task 3), `getSupabase`.
- Produces (todas `async`, devuelven `Resultado` = `{ ok: true } | { ok: false; error: string }`, de `@/lib/firma/emision`):
  ```ts
  export async function crearTareaFirma(entrada: unknown): Promise<Resultado<{ id: string }>>
  export async function actualizarTareaFirma(id: string, entrada: unknown): Promise<Resultado>
  export async function cambiarActivaTareaFirma(id: string, activo: boolean): Promise<Resultado>
  ```

- [ ] **Step 1: Escribir las pruebas que fallan.** Para cada acción: rol distinto de `admin_rrhh` → error «Solo el administrador de RRHH puede editar la checklist» y NO se llama a Supabase; `crearTareaFirma`: entrada inválida → el error de `validarTareaFirma`; nombre que no está en el catálogo → error «No hay ninguna plantilla PDF activa con ese nombre»; título que da clave vacía → error; clave repetida (código `23505`) → «Ya hay una tarea con un título parecido en este proceso: cámbiale el título»; éxito → inserta con `clase='firma'`, `ticket_type=''`, `tipo_documento=''`, `activo=true`, `clave` de `claveDesdeTitulo`, y llama `revalidatePath('/portales/rrhh', 'layout')`. `actualizarTareaFirma`: no cambia `clave` ni `tipo_proceso`; una tarea que no es de clase `firma` o no existe → «Esa tarea no existe o no es de firma»; `cambiarActivaTareaFirma` hace solo `update activo`. Errores lanzados por Supabase se devuelven como `{ ok: false }`, no se propagan.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/rrhh/checklist-firmas-actions.test.ts` y confirmar que falla.
- [ ] **Step 3: Implementar** las tres acciones. `actualizarTareaFirma` y `cambiarActivaTareaFirma` leen la fila primero y comprueban `clase = 'firma'` antes de escribir; la escritura incluye `updated_at` solo si la tabla no tiene trigger (sí lo tiene: `set_updated_at`, no se escribe a mano).
- [ ] **Step 4: Ejecutar** las pruebas y `npx tsc --noEmit`. Expected: pasan.
- [ ] **Step 5: Commit** `feat(plantillas): acciones para editar las tareas de firma de la checklist`.

---

### Task 5: Pantalla de la checklist

**Files:**
- Create: `app/portales/rrhh/procesos/checklist/page.tsx`
- Create: `components/rrhh/checklist-firmas.tsx` (cliente)
- Modify: `app/portales/rrhh/procesos/page.tsx` (enlace «Checklist de firmas» solo si `perms.role === 'admin_rrhh'`)
- Test: `app/portales/rrhh/procesos/checklist/page.test.tsx`, `components/rrhh/checklist-firmas.test.tsx`

**Interfaces:**
- Consumes: `getTareasFirmaChecklist`, `getCatalogoNombres` y los tipos (Task 3); `crearTareaFirma`, `actualizarTareaFirma`, `cambiarActivaTareaFirma` (Task 4).
- Produces: `ChecklistFirmas({ tareas: TareaFirmaChecklist[]; catalogo: NombreDelCatalogo[] })`.

- [ ] **Step 1: Escribir las pruebas que fallan.** Página: rol distinto de `admin_rrhh` → muestra «Solo el administrador de RRHH puede editar la checklist» y NO llama a `getTareasFirmaChecklist` ni `getCatalogoNombres`; admin → renderiza el componente con lo leído; error de lectura → `role="alert"` con el texto. Componente: lista las tareas agrupadas por proceso (Onboarding/Offboarding) con título, documento, orden y estado; muestra el aviso fijo; el selector de documento ofrece los nombres del catálogo y, para un nombre con `faltaEn` no vacío, el texto «Falta en: X, Y»; una tarea cuyo `plantillaNombre` ya no está en el catálogo muestra «Este documento ya no existe en el catálogo»; «Agregar tarea» abre el formulario y al guardar llama `crearTareaFirma` con la entrada y muestra el error devuelto en `role="alert"`; «Desactivar»/«Reactivar» llama `cambiarActivaTareaFirma`; no se envía dos veces mientras guarda; acciones que lanzan muestran un mensaje de conexión (try/catch).
- [ ] **Step 2: Ejecutar** `npx vitest run app/portales/rrhh/procesos components/rrhh/checklist-firmas.test.tsx` y confirmar que fallan.
- [ ] **Step 3: Implementar** página y componente con los patrones de `app/portales/rrhh/plantillas/page.tsx` y `components/plantillas/*` (`Migaja`, `EstadoVacio`, `Button`, clases de error iguales). Enlace en la cabecera de Procesos con `Link` a `/portales/rrhh/procesos/checklist`, visible solo para el admin.
- [ ] **Step 4: Ejecutar** las pruebas, `npx tsc --noEmit` y `npx eslint` sobre los archivos nuevos. Expected: pasan y sin errores.
- [ ] **Step 5: Commit** `feat(plantillas): pantalla de la checklist de firmas`.

---

### Task 6: Documentación operativa y cierre

**Files:**
- Modify: `docs/operacion/firma-configurar-tareas.md` (las secciones 1, 2 y 4 pasan a «desde Procesos → Checklist de firmas»; el SQL queda solo como respaldo con `plantilla_firma_nombre`; la limitación 1 se simplifica porque ya no hay id)
- Modify: `docs/superpowers/specs/2026-12-09-modulo-plantillas-documentos-design.md` (línea del roadmap: 2b hecha, 2c pendiente: plantillas de texto en tareas)

- [ ] **Step 1: Actualizar** ambos documentos.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/rrhh lib/firma lib/plantillas components/firma components/plantillas components/rrhh app/portales/rrhh` y `npx tsc --noEmit`. Expected: pasan salvo las fallas que ya tiene `main` (`lib/operacion/verificador-estado.test.ts`); anotar cualquier otra.
- [ ] **Step 3: Commit** `docs(plantillas): operación de la checklist de firmas`.
