# Reforma del onboarding (RRHH + IT) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un tablero de altas compartido por RRHH e IT, con soporte comprobable en cada paso, tareas de IT hechas desde la tarjeta de la persona, tickets automáticos y avisos de plazo.

**Architecture:** Se conserva el motor puro `lib/rrhh/procesos.ts` («el avance se deriva, no se declara»). Se agregan filtros de pestaña, una columna `valor` en las tareas, una clave derivada de RRHH y acciones de servidor que completan la tarea y el ticket juntos. La pantalla de IT deja de ser un asistente y pasa a ser una lista de tarjetas con acciones.

**Tech Stack:** Next.js 16, Supabase (migraciones SQL, RLS por service_role), vitest, Tailwind 3.4.

**Spec:** `docs/superpowers/specs/2026-12-15-reforma-onboarding-design.md`

## Global Constraints

- Textos en español con tuteo («tú»); sin voseo («tenés», «elegí») en textos nuevos.
- Celular: campos de 44 px y 16 px de letra (`min-h-11 md:min-h-0`, `text-base md:text-sm`), `Button tamano="tactil"`.
- IT solo ve su carril: nunca RTN, banco, números de IHSS/RAP (ver `getProcesosAbiertosParaIt`).
- Las lecturas enumeran columnas; nada de `select('*')`.
- Los procesos ya abiertos conservan sus tareas; sin backfill.
- Migraciones: archivo nuevo `supabase/migrations/2026121X…sql` + `verificar-…sql` + `reverso-…sql` si cambia un CHECK, como las existentes; **no se aplican a producción desde aquí** (las corre Jeffrey).
- Tests estructurales leen el código fuente como texto: no cambiar literales sin revisar `*.test.ts` vecinos.
- Commits con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; un PR por entrega; no fusionar sin orden.
- Cada entrega muestra una maqueta y espera aprobación antes de implementar su pantalla.

## Review Focus

- Persona con ingreso pasado y todo completo pero proceso sin cerrar → sigue en «Entra pronto» hasta que RRHH cierra (Task 1).
- Proceso sin `fecha_objetivo` → va a «En curso», nunca rompe el orden (Task 1).
- Subir comprobante de IHSS sin escribir el número → se rechaza y no queda documento (Task 4).
- Ticket creado a mano antes + creación automática → no se duplica (Task 8).
- Completar la tarea de IT cuando el ticket ya está resuelto o cancelado → error claro, sin doble escritura (Task 7).
- IT abre su tarjeta de una persona con datos de RRHH incompletos → no ve ningún dato de RRHH (Task 6).

---

## Entrega 1: Altas

### Task 1: Pestañas de Altas en el motor

**Files:**
- Modify: `lib/rrhh/procesos.ts` (junto a `FILTROS_PROCESO`, `agruparProcesos`)
- Test: `lib/rrhh/procesos.test.ts`

**Interfaces:**
- Produces: `PESTANAS_ALTA = ['entra_pronto','en_curso','cerradas'] as const`, `type PestanaAlta`, `ETIQUETA_PESTANA_ALTA: Record<PestanaAlta,string>` («Entra pronto», «En curso», «Cerradas»), `esPestanaAlta(v: string | undefined): v is PestanaAlta`, `agruparAltas<T extends AltaClasificable>(altas: readonly T[], hoy: string, verTodas?: boolean): Record<PestanaAlta, T[]>` con `AltaClasificable = { tipo: 'onboarding'|'offboarding'; estadoReal: EstadoProceso; diasRestantes: number | null; cerrado_el: string | null }`.

- [ ] **Step 1: Write the failing tests** en `procesos.test.ts`, describe «agruparAltas»:
  - ignora `offboarding`;
  - `entra_pronto`: abierto/bloqueado con `diasRestantes <= 14` (incluye negativos), aunque todas sus tareas estén completas;
  - `en_curso`: abierto/bloqueado con `diasRestantes > 14` o `null`;
  - `cerradas`: completado/cancelado con `cerrado_el` dentro de 90 días de `hoy`; con `verTodas = true` incluye los más viejos;
  - orden: dentro de cada pestaña, `diasRestantes` ascendente y `null` al final.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/procesos.test.ts` → FAIL (`agruparAltas` no existe).
- [ ] **Step 3: Implement** las exportaciones de arriba; la diferencia de días se calcula con la utilidad de fechas existente (`diasHastaObjetivo`), sin `new Date()` dentro de la función.
- [ ] **Step 4: Run** el mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(rrhh): pestañas de Altas en el motor de procesos`.

### Task 2: «Qué falta y de quién» en la lista

**Files:**
- Modify: `lib/rrhh/procesos-server.ts` (`ProcesoEnLista`, `getProcesos`)
- Test: `lib/rrhh/procesos-server.test.ts` (crear si no existe, mismo estilo de doble que `procesos.test.ts`/tests de server de la carpeta)

**Interfaces:**
- Consumes: `resolverTareas`, `avance` (`lib/rrhh/procesos.ts`).
- Produces: `ProcesoEnLista` gana `faltan: { rrhh: number; it: number }` (tareas obligatorias no completadas por carril).

- [ ] **Step 1: Write the failing test**: dado un conjunto de tareas resueltas, `faltanPorCarril(tareas: readonly TareaResuelta[]): { rrhh: number; it: number }` cuenta solo obligatorias con `estado !== 'completada'` (función pura nueva en `procesos.ts`; el test va en `procesos.test.ts`).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** `faltanPorCarril` y llamarla en `getProcesos` para llenar `faltan`.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/procesos.test.ts lib/rrhh/procesos` → PASS.
- [ ] **Step 5: Commit**.

### Task 3: Pantalla Altas (maqueta → implementación)

**Files:**
- Modify: `app/portales/rrhh/procesos/page.tsx`, `components/rrhh/procesos-view.tsx`
- Test: `components/rrhh/procesos-view.test.tsx` (crear si falta)

**Interfaces:**
- Consumes: `agruparAltas`, `esPestanaAlta`, `ProcesoEnLista.faltan`.
- Produces: la ruta sigue siendo `/portales/rrhh/procesos`; parámetro `?pestana=entra_pronto|en_curso|cerradas` y `?ver=todas` para cerradas viejas. Las bajas siguen en su filtro actual (`?ver=salidas`).

- [ ] **Step 1: Mostrar la maqueta** (celular) de la pantalla y esperar aprobación.
- [ ] **Step 2: Write the failing tests**: renderiza tres pestañas con su cuenta; la fila muestra «ingresa en 3 días» / «ingresó hace 2 días» en rojo, la barra y «Falta: 2 de RRHH, 1 de IT»; por defecto abre «Entra pronto» si tiene filas y si no «En curso».
- [ ] **Step 3: Implement** reemplazando el filtro de ingresos por las pestañas nuevas; mantener el botón «Nuevo ingreso» y «Iniciar una baja» actuales; tocar-objetivos de 44 px.
- [ ] **Step 4: Run** `npx vitest run components/rrhh lib/rrhh` → solo fallan las pruebas base conocidas (CRLF).
- [ ] **Step 5: Commit** + PR «feat(rrhh): entrega 1 de la reforma del onboarding, pantalla Altas».

---

## Entrega 2: Soportes

### Task 4: Subida con número obligatorio (IHSS y RAP)

**Files:**
- Modify: `lib/rrhh/documentos-actions.ts` (`registrarDocumento`), `components/rrhh/tarea-subida.tsx`
- Test: `lib/rrhh/documentos-actions.test.ts`, `components/rrhh/tarea-subida.test.tsx`

**Interfaces:**
- Produces: `registrarDocumento` acepta `datoRequerido?: { campo: 'num_ihss' | 'num_rap'; valor: string }`; si la tarea de proceso pide un dato (ver Task 5, columna `dato_requerido`) y falta, devuelve `{ ok:false, error:'Escribe el número de afiliación' }` **antes** de crear el documento; si llega, lo guarda en la tabla del expediente (`rrhh_expediente`, columnas `num_ihss`/`num_rap`) en la misma operación.

- [ ] **Step 1: Write the failing tests**: (a) tarea con `dato_requerido='num_ihss'` y sin valor → error y 0 filas en `documentos`; (b) con valor → documento creado y `num_ihss` guardado; (c) el componente muestra un campo «Número de afiliación» obligatorio cuando la tarea lo pide y lo bloquea el botón de subir mientras esté vacío.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** según las firmas de arriba; el valor se valida (no vacío, máx. 30 caracteres, sin espacios al borde).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit**.

### Task 5: Migración de plantilla y tareas

**Files:**
- Create: `supabase/migrations/20261216000000_rrhh_onboarding_soportes.sql`, `supabase/migrations/verificar-20261216-rrhh-onboarding-soportes.sql`, `supabase/migrations/reverso-20261216-rrhh-onboarding-soportes.sql`

- [ ] **Step 1: Escribir la migración** (idempotente, como `20261204000000_rrhh_tareas_documento.sql`):
  - `rrhh_plantilla_tareas` y `rrhh_proceso_tareas`: `add column if not exists dato_requerido text not null default ''` (valores `''|'num_ihss'|'num_rap'`, con CHECK) y, solo en `rrhh_proceso_tareas`, `valor text not null default ''` (dato anotado por IT: cuenta de correo o lista de accesos).
  - Soltar y recrear `rrhh_plantilla_derivada_es_de_it` y `rrhh_tarea_derivada_es_de_it` para **permitir derivadas de RRHH** (el reverso las restaura).
  - Resembrar los pasos de RRHH del onboarding con `insert … on conflict (tipo_proceso, clave) do update`: `expediente_completo` → derivada; `contrato_firmado` → firma (`tipo_documento='contrato'`); `alta_ihss` → subida (`tipo_documento='carnet_ihss'`, `dato_requerido='num_ihss'`); `alta_rap` → subida (`tipo_documento='constancia'`, `dato_requerido='num_rap'`); `induccion` se queda declarativa. Solo afecta procesos nuevos.
- [ ] **Step 2: Escribir el verificador** (cuenta de filas esperadas por clase y las columnas nuevas) y el reverso.
- [ ] **Step 3: Verify** localmente: aplicar con el stack de pruebas (`npm run pruebas:db`; recordar los frenos deliberados de 0065/0067, ver notas del repo) y correr el verificador → todo «ok».
- [ ] **Step 4: Commit**. **No aplicar a producción.**

### Task 6: Clave derivada `expediente_completo` (carril RRHH)

**Files:**
- Modify: `lib/rrhh/procesos.ts` (`CLAVES_DERIVADAS`, `COMPROBACIONES`, `TEXTO_COMPROBACION`, `Realidad`), `lib/rrhh/procesos-server.ts` (`getRealidad`)
- Test: `lib/rrhh/procesos.test.ts`, `lib/rrhh/procesos-server.test.ts`

**Interfaces:**
- Produces: `Realidad.expedienteCompleto: boolean` (obligatorio en el tipo); `comprobarDerivada('expediente_completo', r)` es `completada` ⇔ `r.expedienteCompleto`.
- `getRealidad` calcula `expedienteCompleto` con identidad, RTN, banco y cuenta, y contacto de emergencia (nombre y teléfono) **no vacíos**, leyendo solo esas columnas; el valor viaja solo en procesos del lado RRHH (`getProcesosAbiertosParaIt` lo descarta junto con las tareas de RRHH).

- [ ] **Step 1: Write the failing tests**: derivada `expediente_completo` pendiente si `expedienteCompleto=false`, completada si `true`; texto de comprobación «Faltan datos en la ficha» / «Ficha completa»; `getRealidad` marca `false` si falta cualquiera de los cinco campos y `true` si están todos; la salida de `getProcesosAbiertosParaIt` no contiene ninguna tarea de RRHH.
- [ ] **Step 2: Run** → FAIL (el `Record` completo no compila hasta agregar la clave).
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** `npx tsc --noEmit -p . && npx vitest run lib/rrhh/procesos` → PASS.
- [ ] **Step 5: Commit**.

### Task 7: Editor de plantilla

**Files:**
- Create: `app/portales/rrhh/plantillas-proceso/page.tsx`, `components/rrhh/plantilla-proceso-editor.tsx`, `lib/rrhh/plantilla-proceso-actions.ts`
- Modify: `lib/rrhh/menu.ts`, `lib/rrhh/menu-espacios.ts` (entrada en «Ajustes y analítica», solo `canEdit`)
- Test: `lib/rrhh/plantilla-proceso-actions.test.ts`, `components/rrhh/plantilla-proceso-editor.test.tsx`

**Interfaces:**
- Produces: `guardarTareaPlantilla(input: { id?: string; tipo_proceso: 'onboarding'|'offboarding'; clave: string; titulo: string; carril: Carril; clase: ClaseTarea; orden: number; obligatoria: boolean; tipo_documento: string; dato_requerido: string; activo: boolean }): Promise<Resultado>` y `getPlantillaCompleta(tipo)` (incluye inactivas).
- Reglas del servidor (tests): solo `canEdit`; rechaza `derivada` con clave no conocida (`esClaveDerivada`), `ticket` sin `ticket_type`, `subida`/`firma` sin `tipo_documento`; nunca modifica `rrhh_proceso_tareas` (procesos abiertos).

- [ ] **Step 1: Write the failing tests** para cada regla anterior y para «un rol sin `canEdit` no guarda».
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** acción y pantalla (lista ordenada con editar/desactivar; campos de 44 px); mostrar maqueta antes de la pantalla.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** + PR «feat(rrhh): entrega 2 de la reforma del onboarding, soportes y editor de plantilla».

---

## Entrega 3: Tarjeta de IT

### Task 8: Tickets automáticos al iniciar el proceso

**Files:**
- Modify: `lib/rrhh/procesos-actions.ts` (`iniciarProceso`, `materializarTickets`), `components/rrhh/proceso-detalle-view.tsx`
- Test: `lib/rrhh/procesos-actions.test.ts`

**Interfaces:**
- Produces: función interna `crearTicketsPendientes(procesoId: string): Promise<Resultado<{ creados: number }>>` extraída de `materializarTickets`; `iniciarProceso` la llama al crear un onboarding nuevo (con o sin fecha) y no falla si la creación falla (devuelve el aviso en `avisos`); `getProceso` reintenta la creación si encuentra tareas `ticket` sin `ticket_id` (solo en el servidor al abrir el detalle). El botón «Abrir los tickets» se conserva como reintento.

- [ ] **Step 1: Write the failing tests**: (a) iniciar onboarding crea un ticket por cada tarea `ticket` sin ticket; (b) repetir la llamada no duplica; (c) una tarea que ya tenía ticket manual no se toca; (d) si la inserción de tickets falla, el proceso queda creado y `avisos` lo dice; (e) sin `fecha_objetivo` también crea y el ticket dice «Sin fecha de ingreso definida».
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/procesos-actions.test.ts` → FAIL.
- [ ] **Step 3: Implement**; reutilizar el cuerpo actual de `materializarTickets` sin cambiar su comportamiento para quien lo llame a mano.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit**.

### Task 9: Completar una tarea de IT desde la tarjeta

**Files:**
- Create: `lib/it-manager/onboarding-tarjeta-actions.ts`
- Test: `lib/it-manager/onboarding-tarjeta-actions.test.ts`

**Interfaces:**
- Produces:
  - `completarTareaIt(tareaId: string, valor: string): Promise<Resultado>` para tareas `ticket` de IT (correo, accesos): exige `valor` no vacío, lo guarda en `rrhh_proceso_tareas.valor`, comenta el valor en el ticket y lo marca `resuelto`; si el ticket ya está `resuelto` o `cancelado` devuelve error sin escribir.
  - `asignarEquipoIt(procesoId: string, assetIds: string[])` y `asignarLicenciasIt(procesoId: string, licenseIds: string[])` que delegan en `asignarConVinculados` / `assignLicense` existentes (`lib/it-manager/actions.ts`) y no escriben estado de tarea (las derivadas se comprueban solas).
- Permisos: rol con acceso a IT Manager (`requireITManagerPerms`); la tarea debe pertenecer a un proceso de una empresa del ámbito.

- [ ] **Step 1: Write the failing tests**: valor vacío → error; ticket resuelto/cancelado → error y 0 escrituras; flujo feliz → tarea con `valor`, ticket resuelto con comentario; tarea de otra empresa → «fuera de tu ámbito»; tarea de carril `rrhh` → rechazada.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**. Si una de las dos escrituras falla, no se da la tarea por hecha: el estado sigue derivándose del ticket.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit**.

### Task 10: Pantalla de IT «Altas» con tarjetas

**Files:**
- Modify: `app/portales/it-manager/onboarding/page.tsx`, `lib/rrhh/procesos-server.ts` (`ProcesoParaIt` gana `tareasIt: TareaItTarjeta[]`)
- Create: `components/it-manager/onboarding-tarjetas.tsx`
- Delete (al final de la tarea): `components/it-manager/onboarding-wizard.tsx` y su test, si ya nada lo importa
- Test: `components/it-manager/onboarding-tarjetas.test.tsx`, `app/portales/it-manager/onboarding/page.test.ts`

**Interfaces:**
- Produces: `TareaItTarjeta = { id: string; clave: string; titulo: string; clase: 'ticket'|'derivada'; estado: EstadoTarea; comprobacion: string; ticket_numero: number | null; valor: string }`. Solo tareas del carril IT.

- [ ] **Step 1: Mostrar la maqueta** de la tarjeta (celular) y esperar aprobación.
- [ ] **Step 2: Write the failing tests**: una tarjeta por persona con fecha y avance de IT; la tarea «Equipo» abre un selector del inventario disponible y llama a `asignarEquipoIt`; «Licencias» conserva el aviso de cupos de Google; «Correo» y «Accesos» piden el valor y llaman a `completarTareaIt`; la tarjeta **no** contiene datos de RRHH (nombre sí; RTN, banco, IHSS no); ya no hay pasos «1 de 4».
- [ ] **Step 3: Implement**; el menú de IT «Onboarding» sigue apuntando a la misma ruta; la cola de Tickets no cambia.
- [ ] **Step 4: Run** `npx vitest run components/it-manager app/portales/it-manager lib/it-manager` → solo fallan las pruebas base conocidas.
- [ ] **Step 5: Commit** + PR «feat(it): entrega 3 de la reforma del onboarding, tarjeta de IT y tickets automáticos».

---

## Entrega 4: Avisos

### Task 11: Avisos de plazo

**Files:**
- Modify: `lib/rrhh/avisos.ts`, `lib/rrhh/avisos-server.ts`, `lib/rrhh/procesos-actions.ts`
- Test: `lib/rrhh/avisos.test.ts`

**Interfaces:**
- Produces: nuevos tipos de aviso `proceso_ingreso_pendiente` (RRHH e IT: faltan ≤ 3 días y hay obligatorias sin hacer del carril) y `proceso_ingresa_hoy_sin_listo`; `proceso_fecha_cambiada` (a IT al iniciar o cambiar la fecha). Destinatario = el carril completo (lista de correos de ese rol), no una persona.
- Función pura `avisosDeProceso(proceso: { diasRestantes: number|null; faltan: {rrhh:number;it:number}; estadoReal: EstadoProceso }): Array<{ tipo: string; carril: Carril }>`.

- [ ] **Step 1: Write the failing tests** de `avisosDeProceso`: 3 días con 1 pendiente de IT → aviso solo a IT; 2 días con todo completo → ninguno; hoy con pendientes → `proceso_ingresa_hoy_sin_listo` a los carriles con pendientes; proceso cerrado → ninguno; fecha `null` → ninguno.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** la función y conectar el aviso de fecha cambiada en la acción que hoy edita la fecha del proceso; el envío diario de los de plazo se engancha en el job de avisos que ya existe (si no hay job que recorra procesos, agregarlo en el mismo lugar que los demás avisos programados y documentarlo).
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/avisos.test.ts` → PASS.
- [ ] **Step 5: Commit** + PR «feat(rrhh): entrega 4 de la reforma del onboarding, avisos». Nota: los correos siguen sin salir hasta verificar el dominio en Resend (pendiente a propósito); los avisos in-app sí.

---

## Self-review

- **Cobertura del spec:** pestañas (T1, T3), «falta de quién» (T2), soportes (T4–T6), editor (T7), tickets automáticos (T8), tarjeta de IT (T9–T10), avisos (T11), datos sensibles fuera de IT (T6, T10), procesos abiertos sin backfill (T5, T8). Sin brechas.
- **Consistencia de tipos:** `PestanaAlta`/`agruparAltas` (T1) se consumen en T3; `faltan` (T2) en T3 y T11; `dato_requerido` y `valor` (T5) en T4, T7 y T9; `Realidad.expedienteCompleto` (T6) solo lo lee el motor.
- **Pendiente de validar con Jeffrey antes de la Entrega 2:** los tipos de documento elegidos para IHSS y RAP (`carnet_ihss`, `constancia`); los pasos por confirmar (examen médico, seguro privado, Secretaría de Trabajo) no se siembran.
