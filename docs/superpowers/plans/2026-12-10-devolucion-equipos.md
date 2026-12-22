# Devolución de equipos con firma (parte 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al devolver equipos en IT Manager, pedir a quien los devuelve que firme una constancia de devolución (PDF por persona, enlace de un solo uso a su correo personal), con el mismo mecanismo que la hoja de responsabilidad.

**Architecture:** `rrhh_solicitud_equipos` gana una columna `tipo` (`hoja` | `devolucion`); `lib/firma/hoja-equipos-server.ts` acepta el tipo y comparte armado de PDF, subida, emisión, vínculo y limpieza; `lib/it-manager/actions.ts` lee los equipos ANTES de liberarlos y pide la constancia DESPUÉS, en sus tres caminos de liberación. La plantilla `devolucion_equipos` es de sistema y se edita en Plantillas.

**Tech Stack:** Next.js 16 (server actions), Supabase (migración a mano + verificador SQL), `pdf-lib` vía `renderizarHoja`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-devolucion-equipos-design.md` (antecedentes: `2026-12-04-descargos-equipo-design.md`, `2026-12-09-modulo-plantillas-documentos-design.md`).

## Global Constraints

- Rama `feat/plantillas-devolucion-equipos` (sale de `origin/main`; no depende de 2a ni 2b). Commits con `git -c user.name=soportetecnicompl -c user.email=soportetecnico@mpl.hn` y el trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Migración: idempotente, a mano en el SQL Editor, ANTES del deploy, con `verificar-20261210b-*.sql` de una fila por chequeo. El archivo de migración se llama `20261210100000_devolucion_equipos.sql` (posterior a `20261210000000`, que vive en otra rama).
- La devolución **nunca bloquea ni revierte**: toda falla (correo personal ausente, sin texto activo, PDF, correo) vuelve como estado `RespuestaHoja` con mensaje en español y `console.error`; nunca lanza hacia la acción de IT.
- `tipo` por defecto es `hoja` en todas las funciones públicas de `hoja-equipos-server.ts`: los llamadores actuales y todas sus pruebas existentes siguen pasando SIN cambios.
- Destinatario de la constancia: `employees.correo_personal` validado con `validarCorreoPersonal(correo_personal, email)` (el de 2a/firmas). Sin correo personal válido → estado `sin_correo`; NUNCA se manda al correo corporativo.
- En un archivo `'use server'` todo export es una función `async`; las funciones internas no se exportan.
- Una devolución **firmada** nunca bloquea otra devolución del mismo equipo y persona (se puede devolver, reasignar y devolver otra vez); una devolución **pendiente** de la misma persona sobre alguno de los mismos equipos se reemplaza (se anula entera y sus otros equipos entran a la nueva).
- Hoja y devolución no se afectan: las lecturas de cobertura, «pendientes de otros» y anulación de la hoja filtran `tipo = 'hoja'`; las de la devolución, `tipo = 'devolucion'`. Reasignar o dar de baja un equipo no anula devoluciones.
- Marcadores válidos de `devolucion_equipos`: `fecha`, `persona_nombre`, `empresa_nombre`, `equipos`, `encargado_nombre`; exige `{{equipos}}` una vez; `departamento_cobro` NO es válido. Título `Constancia de devolución de equipos`. El borrador sembrado empieza con un párrafo «BORRADOR — a revisar por Legal antes de usarse».
- Copy en español de Honduras; avisos de la devolución distintos de los de la hoja.

## Review Focus

- Devolver, firmar, reasignar a la misma persona y devolver otra vez: la segunda constancia sale (la firmada no bloquea) y la hoja nueva también (la devolución no cuenta como cobertura de hoja). Test en Task 3.
- Dos devoluciones seguidas del mismo equipo sin firmar: la segunda reemplaza (anula) a la primera. Task 3.
- Persona sin correo personal válido: `sin_correo`, no se crea solicitud ni se sube PDF, la devolución del equipo queda hecha. Task 3 y Task 4.
- Empresa sin texto activo de `devolucion_equipos`: aviso «Cárgalo en Plantillas», la devolución del equipo queda hecha. Task 3.
- Reasignar a otra persona un equipo con devolución pendiente de la anterior: la devolución sigue pendiente (no se anula). Task 3.
- Conjunto (padre + hijos): una sola constancia por titular, con los accesorios dentro de su principal. Task 3 y Task 4.
- El `assigned_date` (fecha de asignación) se pierde al liberar: la constancia debe usar el valor leído antes. Task 4.

---

### Task 1: Migración, verificador y registro

**Files:**
- Create: `supabase/migrations/20261210100000_devolucion_equipos.sql`
- Create: `supabase/migrations/verificar-20261210b-devolucion-equipos.sql`
- Modify: `docs/operacion/migraciones-corridas.md` (fila nueva, estado `falta`)

**Interfaces:**
- Produces: columna `rrhh_solicitud_equipos.tipo text not null default 'hoja'` con `check (tipo in ('hoja','devolucion'))` (nombre `rrhh_solicitud_equipos_tipo_ck`); versión 1 activa de `devolucion_equipos` en `rrhh_plantillas_documento` por cada fila de `rrhh_empresas`.

- [ ] **Step 1: Escribir la migración** con cabecera de decisiones (formato de `20261209000000_plantillas_modulo.sql`), en una transacción: `add column if not exists tipo …`; `drop constraint if exists` + `add constraint rrhh_solicitud_equipos_tipo_ck`; índice `rrhh_solicitud_equipos_tipo_asset_idx on (tipo, asset_id)` con `if not exists`; siembra `insert into rrhh_plantillas_documento (empresa_id, codigo, version, titulo, texto, activa) select e.id, 'devolucion_equipos', 1, 'Constancia de devolución de equipos', <borrador>, true from rrhh_empresas e where not exists (select 1 from rrhh_plantillas_documento x where x.empresa_id = e.id and x.codigo = 'devolucion_equipos')`. El borrador usa solo los marcadores válidos, el párrafo de BORRADOR al principio, `**negrita**` y `{{equipos}}` solo en su párrafo; no incluye título ni líneas de firma (los pone el PDF).
- [ ] **Step 2: Escribir el verificador** (una fila por chequeo, solo lee; formato de `verificar-20261209-plantillas.sql`): columna `tipo` existe NOT NULL con default `'hoja'`; el CHECK existe y está validado; ninguna fila con `tipo` nulo; cada empresa de `rrhh_empresas` tiene exactamente una versión activa de `devolucion_equipos`; las filas de `hoja_responsabilidad_equipos` no cambiaron (conteo por empresa ≥ 1 se mantiene); informativo (`esperado` null): cuántas filas hay por `tipo`.
- [ ] **Step 3: Agregar la fila** a `docs/operacion/migraciones-corridas.md`: qué crea, correr ANTES del deploy, el verificador debe dar todo OK, y que una empresa creada después no tiene texto hasta que un admin lo cargue en Plantillas.
- [ ] **Step 4: Comprobar** releyendo ambos SQL contra `20261205000000_hoja_equipos.sql` y `20261209000000_plantillas_modulo.sql` (nombres de tabla, columnas `empresa_id/codigo/version/titulo/texto/activa`, índices únicos). No hay base local: la corre el usuario.
- [ ] **Step 5: Commit** `feat(devolucion): migración del tipo de documento y borrador de la constancia`.

---

### Task 2: La plantilla de sistema en el módulo Plantillas

**Files:**
- Modify: `lib/plantillas/texto.ts`, `lib/plantillas/server.ts`
- Test: `lib/plantillas/texto.test.ts`, `lib/plantillas/server.test.ts` (o el archivo de pruebas existente de esa lectura)

**Interfaces:**
- Produces: `CODIGOS_SISTEMA` = `['hoja_responsabilidad_equipos', 'devolucion_equipos']`; `marcadoresDe('devolucion_equipos')` = `['fecha','persona_nombre','empresa_nombre','equipos','encargado_nombre']`; `validarTexto('devolucion_equipos', titulo, texto)` exige `{{equipos}}` exactamente una vez, rechaza `{{departamento_cobro}}` con el mensaje de marcador inexistente y lista los permitidos; título de sistema `Constancia de devolución de equipos` en `TITULO_DE_SISTEMA`.

- [ ] **Step 1: Escribir las pruebas que fallan.** `texto.test.ts`: `esDeSistema('devolucion_equipos')` es true; `marcadoresDe` devuelve la lista exacta; un texto válido con `{{equipos}}` solo en su párrafo da `[]`; sin `{{equipos}}` da error «no tiene el marcador {{equipos}}» (traducido: «El texto no tiene…»); con `{{equipos}}` dos veces da error; con `{{departamento_cobro}}` da el error de marcador que no existe en esta plantilla; la hoja sigue aceptando `departamento_cobro`; un código `libre_x` sigue prohibiendo `{{equipos}}`. Lectura de plantillas: un código de sistema sin versión en la base aparece igual con su título de sistema.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/plantillas/texto.test.ts lib/plantillas/server.test.ts` y confirmar que falla por lo nuevo.
- [ ] **Step 3: Implementar.** En `validarTexto`, generalizar `esHoja` en dos conceptos: la validación de marcadores contra `marcadoresDe(codigo)` se aplica a todo código que NO sea la hoja, y `armarBloques(..., { equipos: esDeSistema(codigo) ? 'exigido' : 'prohibido' })`. Agregar el código y el título de sistema.
- [ ] **Step 4: Ejecutar** las pruebas, más `npx vitest run lib/plantillas components/plantillas` y `npx tsc --noEmit`. Expected: pasan.
- [ ] **Step 5: Commit** `feat(plantillas): devolucion_equipos como plantilla de sistema`.

---

### Task 3: La orquestación acepta el tipo `devolucion`

**Files:**
- Modify: `lib/firma/hoja-equipos-server.ts`
- Test: `lib/firma/hoja-equipos-server.test.ts` (las pruebas existentes NO se tocan; se agregan las nuevas)

**Interfaces:**
- Consumes: columna `tipo` (Task 1); `devolucion_equipos` (Task 2); `validarCorreoPersonal` (el módulo que ya usa `lib/plantillas/aplicar-server.ts`); `emitir`, `liberarPendientes`, `renderizarHoja`, `armarBloques` como hoy.
- Produces (exports nuevos, sin tocar los existentes):
  ```ts
  export type TipoDocumentoEquipos = 'hoja' | 'devolucion'
  export interface EquipoDevuelto { id: string; asignadoEl: string | null } // asignadoEl leído ANTES de liberar
  export async function solicitarConstanciaDevolucion(
    ctx: Contexto, employeeId: string, equipos: EquipoDevuelto[],
  ): Promise<RespuestaHoja>
  ```
  `solicitarHojaEquipos` y `anularHojasPendientesDeEquipos` conservan firma y comportamiento (tipo `hoja`); sus lecturas de `rrhh_solicitud_equipos` filtran `tipo = 'hoja'` y los inserts de la hoja escriben `tipo: 'hoja'`.

- [ ] **Step 1: Escribir las pruebas que fallan** (nuevas, con el doble de la suite existente). Constancia: (a) caso feliz: con persona de empresa E, correo personal válido y texto activo `devolucion_equipos`, sube el PDF a `devoluciones/<empresa>/<uuid>.pdf`, emite a su `correo_personal`, vincula con `tipo: 'devolucion'` y `datos` con marca, modelo, serie, etiqueta y la fecha de asignación recibida (`asignadoEl`); devuelve `solicitado` con `solicitudId`; (b) sin `correo_personal` válido → `sin_correo`, sin subir PDF ni insertar; nunca usa `email` corporativo; (c) sin texto activo → `error` con «Cárgalo en Plantillas»; (d) equipos de otra empresa o inexistentes o retirados se descartan; sin ninguno válido → `no_aplica`; (e) hijo cuyo principal también va: se imprime dentro del principal; (f) devolución pendiente de la misma persona sobre alguno de los equipos → se anula entera y sus otros equipos entran a la nueva (`emitir` con `reemplaza`); (g) una devolución FIRMADA previa del mismo equipo no bloquea (sale otra); (h) una HOJA pendiente o firmada que cubre el equipo no cuenta como devolución viva, y una devolución no cuenta como cobertura de la hoja: `solicitarHojaEquipos` sobre el mismo equipo sigue emitiendo; (i) `anularHojasPendientesDeEquipos` no anula una devolución pendiente; (j) falla de vínculo anula la solicitud nueva y devuelve `error`; (k) excepciones internas → `error` sin lanzar y el PDF subido se borra.
- [ ] **Step 2: Ejecutar** `npx vitest run lib/firma/hoja-equipos-server.test.ts` y confirmar que las nuevas fallan y las existentes siguen verdes.
- [ ] **Step 3: Implementar `solicitarConstanciaDevolucion`.** Extraer de `solicitar` las piezas comunes (lectura de persona por el ámbito, texto de la plantilla por empresa, nombre de la empresa, encargado, armado de `DatosHoja`, render, subida con limpieza, `liberarPendientes`, `emitir`, vínculo y rollback) a funciones compartidas, de modo que `solicitar` (hoja) se comporte igual; la constancia tiene su propia cabeza: lee los equipos por id acotados por empresa y `neq('status','retired')` SIN filtrar por titular, toma `asignadoEl` del parámetro, agrupa hijos entre los ids recibidos, trata como reemplazables las devoluciones `pendiente` de esa persona que cubren esos equipos y no considera las firmadas; el destinatario sale de `correo_personal`. Nombre de la solicitud: «Devolución de equipos: <resumen>» (como `nombreSolicitud` pero con ese prefijo). Filtrar `tipo` en `coberturas`, `pendientesDeOtros` y en `anularHojasPendientesDeEquipos`.
- [ ] **Step 4: Ejecutar** `npx vitest run lib/firma` y `npx tsc --noEmit`. Expected: todas las pruebas de la hoja y las nuevas pasan.
- [ ] **Step 5: Commit** `feat(firma): constancia de devolución de equipos con la misma orquestación que la hoja`.

---

### Task 4: IT Manager pide la constancia al liberar equipos

**Files:**
- Modify: `lib/it-manager/actions.ts` (`assignAsset`, `asignarConVinculados`, `confirmOffboarding`, tipo `Resultado`)
- Test: `lib/it-manager/actions-consolidado.test.ts` o el archivo de pruebas de `actions.ts` que ya simula `solicitarHojaEquipos` (agregar `solicitarConstanciaDevolucion` al mock)

**Interfaces:**
- Consumes: `solicitarConstanciaDevolucion`, `EquipoDevuelto`, `RespuestaHoja` (Task 3).
- Produces: `Resultado` gana `devolucion?: RespuestaHoja` (campo propio, distinto de `descargo`); función interna `pedirDevolucion(ctx, employeeId, equipos): Promise<RespuestaHoja | undefined>` con try/catch como `pedirHoja`.

- [ ] **Step 1: Escribir las pruebas que fallan.** `assignAsset(id, null)` sobre un equipo asignado a P: tras escribir, llama `solicitarConstanciaDevolucion(ctx, 'P', [{ id, asignadoEl: <assigned_date leído antes> }])` y devuelve `{ success: true, devolucion }`; sin titular previo no la pide; `assignAsset(id, Q)` (cambio de titular) NO la pide y sigue anulando la hoja de P; `asignarConVinculados(id, null)`: una sola llamada por titular previo con todos los ids del conjunto asignados a él, con su `asignadoEl` de antes de la escritura; `confirmOffboarding(P, ids, …)`: lee antes de la RPC los equipos de `ids` asignados a P, y tras la RPC pide la constancia con ellos; falla de la RPC → no la pide; si `solicitarConstanciaDevolucion` lanza, la acción devuelve éxito igual y registra el error; `devolucion` nunca altera `success`.
- [ ] **Step 2: Ejecutar** el archivo de pruebas de esas acciones y confirmar que falla por lo nuevo.
- [ ] **Step 3: Implementar.** En cada camino, la lectura de `assigned_to_id` y `assigned_date` de los equipos que se liberan va ANTES de la escritura (en `assignAsset` y `asignarConVinculados` ya se lee la fila; ampliar columnas con `assigned_date`); la petición va DESPUÉS de `revalidate()` y de `anularHoja`, y solo cuando el destino es `null` (liberación). No tocar `updateAsset`.
- [ ] **Step 4: Ejecutar** `npx vitest run lib/it-manager` y `npx tsc --noEmit`. Expected: pasan.
- [ ] **Step 5: Commit** `feat(it-manager): pedir la constancia de devolución al liberar equipos`.

---

### Task 5: Avisos de la devolución en las vistas de IT Manager

**Files:**
- Create: `lib/firma/devolucion-avisos.ts` (puro, sin `'use server'` ni `server-only`)
- Modify: `components/it-manager/assets-view.tsx`, `components/it-manager/employees-view.tsx`, y la vista que dispara `confirmOffboarding` (buscar con `grep -rn "confirmOffboarding" components`)
- Test: `lib/firma/devolucion-avisos.test.ts`, y las pruebas de esas vistas si existen

**Interfaces:**
- Produces: `avisoDevolucion(r: RespuestaHoja, correo?: string): string` y `devolucionSinProblema(r: RespuestaHoja): boolean` (mismos estados que la hoja). Textos exactos: `solicitado` → `Se envió la constancia de devolución a <correo>` (sin correo: `…al correo personal de la persona`); `sin_correo` → `La persona no tiene correo personal: no se pudo enviar la constancia de devolución`; `no_enviado` → `La constancia se creó pero el correo no salió; reenvíala desde Firmas`; `ya_existia` → `Ya tiene una constancia de devolución pendiente`; `no_aplica` → `''`; `error` → `r.mensaje` o `No se pudo pedir la constancia de devolución`.

- [ ] **Step 1: Escribir las pruebas que fallan** de `avisoDevolucion` y `devolucionSinProblema` (un caso por estado, con y sin correo/mensaje) y, donde exista prueba de vista, que tras liberar un equipo se muestre el aviso de la devolución además de «Equipo liberado» y que no marque `hojaPedida`.
- [ ] **Step 2: Ejecutar** las pruebas y confirmar que fallan.
- [ ] **Step 3: Implementar** el módulo puro y conectar las tres vistas: tras `res.devolucion` mostrar `show(avisoDevolucion(...), devolucionSinProblema(...))` si el aviso no está vacío; el correo mostrado es el del campo `correo_personal` si la vista lo tiene, y si no el texto genérico. No mezclar con el estado `hojaPedida`.
- [ ] **Step 4: Ejecutar** `npx vitest run lib/firma components/it-manager` y `npx tsc --noEmit`, y `npx eslint` sobre los archivos tocados. Expected: pasan.
- [ ] **Step 5: Commit** `feat(it-manager): avisos de la constancia de devolución`.

---

### Task 6: Documentación operativa y cierre

**Files:**
- Create: `docs/operacion/devolucion-equipos.md`
- Modify: `docs/operacion/migraciones-corridas.md` solo si el texto de la fila de Task 1 quedó incompleto

- [ ] **Step 1: Escribir** `devolucion-equipos.md`: qué dispara la constancia (los tres caminos y los que NO: cambio de titular y edición de un equipo en el formulario), a quién va (correo personal, nunca el corporativo), qué se congela, cómo se edita el texto en Plantillas (código de sistema, marcadores válidos, borrador a revisar por Legal antes de usarse), qué pasa si falta correo personal o texto, cómo reenviarla (desde Firmas) y cómo verificar en producción (devolver un equipo de prueba con y sin correo personal, ver la solicitud en Firmas, firmar y ver el PDF sellado).
- [ ] **Step 2: Ejecutar** `npx vitest run lib/firma lib/plantillas lib/it-manager components/it-manager components/plantillas app/portales/rrhh/plantillas` y `npx tsc --noEmit`. Expected: pasan salvo las fallas ya conocidas de `main` (pruebas que leen el código fuente y dependen de los saltos de línea de Windows); anotar cualquier otra.
- [ ] **Step 3: Commit** `docs(devolucion): operación de la constancia de devolución de equipos`.
