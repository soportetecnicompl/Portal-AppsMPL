# Vacaciones y Permisos guiado — Plan de implementación

> **Para quien ejecute:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans. Los pasos usan casillas `- [ ]`.

**Meta:** una sola pantalla guiada, rápida y móvil para pedir Vacaciones, Home Office, Diligencia personal y Salgo por trabajo, con aprobación en dos etapas donde corresponde y los eventos en Google Calendar (personal y compartido).

**Arquitectura:** se reutiliza `rrhh_solicitudes` con tipos, columnas y estados nuevos (y una marca `flujo` para no tocar lo ya cargado); la lógica de etapas es un módulo puro con tests; las acciones nuevas viven en archivos propios y no alteran `crearSolicitud`/`resolverSolicitud` (siguen sirviendo al `flujo = 1`); Google Calendar vive en `lib/google/calendario.ts` más una cola con reintento que nunca bloquea al colaborador.

**Stack:** Next.js 16 App Router, React 19, TypeScript, zod 4, Vitest 4 + Testing Library + jsdom, Supabase (service role + `clienteConAmbito`), Google Calendar API v3 por delegación de dominio, Resend (`lib/correo.ts`).

**Spec:** `docs/superpowers/specs/2026-10-22-vacaciones-permisos-guiado-design.md` (incluye §10b con las llamadas resueltas del autor).

## Entrega en tres PRs apilados

| PR | Rama | Tasks | Contenido |
|---|---|---|---|
| 1 | `feat/permisos-datos` | 1–6 | Migración, reglas puras, acciones y avisos. Sin pantallas nuevas. |
| 2 | `feat/permisos-pantalla` | 7–11 | Menú, flujo guiado, historial y bandeja adaptada. |
| 3 | `feat/permisos-calendario` | 12–16 | Google Calendar, cola, cron y configuración. |

Cada PR sale de la rama del anterior y apunta a ella. **No se mergea ninguno sin autorización explícita.** Para mergear en orden: `gh pr merge N --merge` del padre y `gh pr edit HIJO --base main`.

## Global Constraints

- Todo en español; interfaz en "tú"; mobile-first 375 px; botones `min-h-11 md:min-h-0`; tarjetas, sin tablas en el flujo nuevo; errores con `role="alert"` y lo escrito se conserva.
- Fechas con `fechaEnHonduras()` de `@/lib/fechas`; horas en `America/Tegucigalpa`; en SQL `(now() at time zone 'America/Tegucigalpa')::date`. Nunca `new Date()` sin argumento para "hoy".
- `components/portal-sidebar.tsx` y los props de `RrhhSidebar` no se tocan.
- Un archivo `'use server'` exporta solo funciones async (tipos con `export type`); helpers de servidor van en módulos `server-only`.
- Lecturas de tablas de tenant con `clienteConAmbito`; toda tabla nueva con `empresa_id` entra en `lib/empresas/tablas.ts` y `lib/empresas/tablas.test.ts` debe quedar verde.
- zod 4: sin `.default()` ni `.partial()` en esquemas de edición; usar `primerError` de `lib/rrhh/casos/esquemas.ts` solo si se importa (si no, devolver un mensaje fijo): nunca devolver `parsed.error` al cliente ni `error.message` de la base.
- Migraciones: SQL corrido a mano en Supabase ANTES de desplegar; probar con Docker Postgres (fixture + 3 corridas + verificador que FALLA si se debilita). Nunca tocar el proyecto Supabase real desde agentes.
- Tests que leen fuentes toleran CRLF (partir por `/\r?\n/`, quitar comentarios, nunca por `\n\n`); archivos CRLF existentes se editan con Edit y se verifica `git diff --stat`; archivos nuevos con Write (nunca heredoc con `\`).
- Conocidos y ajenos: 4 tests de `lib/rrhh/edicion*` fallan siempre; `fechas`, `embebidos`, `boton-solo-icono`, `shell-movil` pueden fallar bajo carga (repetir aislados).
- Las solicitudes ya cargadas conservan su flujo de una etapa (`flujo = 1`).
- Con/sin sueldo: el colaborador nunca lo elige ni lo envía (el servidor ignora/rechaza el campo si viene del solicitante).

## Review Focus (lo que ninguna task prueba por sí sola)

1. **El colaborador intenta saltarse las reglas llamando la acción directo:** enviar `sueldoPropuesto`, un tipo `permiso_con_sueldo`, una solicitud de otra persona o horas en Vacaciones debe fallar en el servidor con un error genérico y sin escribir nada.
2. **Horas límite:** fin igual o anterior al inicio; diligencia de 4 h y 1 min; "mañana" a las 23:59 de Honduras; hora que ya pasó (solo `salida_trabajo` la admite); cruce de medianoche rechazado.
3. **Migración sobre datos viejos:** una solicitud `pendiente` de vacaciones ya cargada debe quedar en `flujo = 1` y seguir resolviéndose en una etapa; una `aprobada` no cambia.
4. **Calendario:** nada en Google si la solicitud no quedó aprobada del todo; cancelar tras crear el evento borra de los dos calendarios (y si borrar falla, reintenta); el calendario compartido nunca lleva motivo; sin el scope autorizado todo lo demás sigue andando.
5. **Quien no tiene jefe vigente:** la solicitud no queda atascada ni la resuelve el propio solicitante; si el solicitante es `admin_rrhh` la resuelve otro `admin_rrhh`, y si no existe otro queda a la vista de la bandeja sin aprobar sola.

---

# PR 1 — Datos y reglas (`feat/permisos-datos`, sale de `main`)

### Task 1: Migración, verificador y tablas con empresa

**Files:**
- Create: `supabase/migrations/20261023000000_rrhh_permisos_guiado.sql`, `supabase/migrations/verificar-20261023-permisos.sql`, `lib/rrhh/permisos-guiado/migracion.test.ts`
- Modify: `lib/empresas/tablas.ts` (agregar `rrhh_eventos_calendario` y `google_calendarios`), `lib/rrhh/notificaciones.ts` (`TIPOS_NOTIFICACION` + `solicitud_paso_rrhh`, `salida_registrada`, `claseDe`), `lib/rrhh/migracion-notificaciones.test.ts` si la lista de tipos está fijada ahí.

**Interfaces:**
- Produces (SQL): en `rrhh_solicitudes`: `hora_desde time null`, `hora_hasta time null`, `destino text null`, `sueldo_propuesto text null`, `sueldo_confirmado text null` (CHECK en `con_sueldo`/`sin_sueldo`), `jefe_aprobo_email text null`, `jefe_resolvio_el timestamptz null`, `flujo smallint not null default 1 check (flujo in (1,2))`; el CHECK de `tipo` suma `diligencia_personal` y `salida_trabajo`; el CHECK de `estado` suma `pendiente_rrhh` y `registrada`; CHECK de coherencia (horas solo en los dos tipos por horas, `hora_hasta > hora_desde`, `destino` solo en `salida_trabajo`, `desde = hasta` en los tipos por horas). `rrhh_ausencias`: `tipo` suma `diligencia_personal` y `salida_trabajo`, columnas `hora_desde time null`, `hora_hasta time null`. Tabla `rrhh_eventos_calendario(id uuid pk, solicitud_id uuid fk, empresa_id uuid not null, destino text check in ('personal','compartido'), google_event_id text null, calendar_id text null, estado text check in ('pendiente','creado','borrar','borrado','error'), intentos int not null default 0, ultimo_error text null, creado_el, actualizado_el)` con unique `(solicitud_id, destino)`. Tabla `google_calendarios(empresa_id uuid pk fk, calendar_id text not null, activo boolean not null default true)`. Clave de política `diligencia.max_horas` (valor por defecto 4) leída por código, sin fila obligatoria.
- Todas las tablas nuevas: RLS habilitada sin políticas, privilegios mínimos solo a `service_role`.

- [ ] **Step 1: Tests que fallan** — `migracion.test.ts` lee la migración (tolerando CRLF) y afirma: los CHECK nuevos, `flujo` con default 1, la unicidad `(solicitud_id, destino)`, RLS sin políticas en las dos tablas nuevas, que las dos tablas estén en `TABLAS_CON_EMPRESA`, y que `TIPOS_NOTIFICACION` incluya los dos tipos nuevos y estén en el CHECK de `rrhh_notificaciones` (recreado en la misma migración con TODOS los tipos previos, incluido `caso_novedad` si ya existe en `main`; verificar con `git log`/el archivo vigente).
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/permisos-guiado/migracion.test.ts lib/empresas/tablas.test.ts` → FAIL.
- [ ] **Step 3: Implementar** la migración idempotente (`if not exists`, `drop constraint if exists` + recrear) y `verificar-20261023-permisos.sql` con un `OK`/`FALLA` por chequeo (columnas y tipos exactos, CHECKs por definición completa, defaults, privilegios con `has_table_privilege`, RLS). Debe fallar si se debilita un CHECK o se quita `flujo`.
- [ ] **Step 4: Docker** — procedimiento "Probar migraciones con Docker Postgres": fixture con solicitudes `pendiente`/`aprobada` viejas, 3 corridas sin error, las viejas quedan `flujo = 1`, verificador todo `OK`, y una debilitación por chequeo que lo hace fallar. Guardar las salidas en el reporte.
- [ ] **Step 5: Correr** los tests → PASS; commit `feat(rrhh): migración de permisos guiados (horas, sueldo, etapas, eventos de calendario)`.

### Task 2: Estados, tipos y reglas de etapa (módulo puro)

**Files:**
- Modify: `lib/rrhh/estados-solicitud.ts`, `lib/rrhh/estados-solicitud.test.ts`
- Create: `lib/rrhh/permisos-guiado/etapas.ts`, `lib/rrhh/permisos-guiado/etapas.test.ts`

**Interfaces:**
- `EstadoSolicitud` suma `'pendiente_rrhh' | 'registrada'`; `TIPOS_AUSENCIA`/`TIPO_AUSENCIA_META` suman `diligencia_personal` ("Diligencia personal") y `salida_trabajo` ("Salida por trabajo"); `ESTADO_SOLICITUD_META` suma las etiquetas. `TIPOS_SOLICITABLES` NO cambia (la pantalla nueva usa `TIPOS_GUIADOS`).
- `etapas.ts` (puro):
  - `export const TIPOS_GUIADOS = ['vacaciones','home_office','diligencia_personal','salida_trabajo'] as const; export type TipoGuiado`
  - `export function reglasDe(tipo: TipoGuiado): { aprueba: 'jefe_y_rrhh' | 'solo_jefe' | 'ninguno'; porHoras: boolean; usaSueldo: boolean; consumeSaldo: boolean; exigeAnticipacion: boolean }`
  - `export function estadoInicial(tipo: TipoGuiado): 'pendiente' | 'registrada'`
  - `export function siguienteTrasJefe(tipo: TipoGuiado): 'pendiente_rrhh' | 'aprobada'`
  - `export function puedeResolverEtapa(args: { tipo: string; flujo: 1 | 2; estado: EstadoSolicitud; actor: { email: string; role: RrhhRole; canApprove: boolean }; solicitanteEmail: string; jefeVigente: boolean }): { ok: true; etapa: 'jefe' | 'rrhh' } | { ok: false; error: string }` — `flujo 1` delega en `puedeAccionar` actual; en `flujo 2`, `pendiente` → etapa `jefe` (cualquier `canApprove` dentro del alcance, y `admin_rrhh` solo si `jefeVigente` es false o es la cadena de mando), `pendiente_rrhh` → etapa `rrhh` solo `role === 'admin_rrhh'`; nadie resuelve la propia (incluida la primera etapa); mensajes en español.
  - `export function puedeCancelar(args: { estado: EstadoSolicitud; tipo: string; flujo: 1 | 2; actor: { email: string; role: RrhhRole }; solicitanteEmail: string }): boolean` — el solicitante cancela en `pendiente`/`pendiente_rrhh`; una `aprobada` solo `admin_rrhh` (y el jefe resolutor en `diligencia_personal`).
  - `export function sueldoEditable(args: { estado; role: RrhhRole; fase: 'proponer' | 'confirmar' }): boolean` — proponer solo `canApprove` no `admin_rrhh` en etapa jefe… (ver test); confirmar solo `admin_rrhh`.

- [ ] **Step 1: Tests que fallan** (nombres exactos, con aserciones de la tabla del spec §2/§6): `vacaciones: pasa por jefe y luego rrhh`, `diligencia_personal: la aprueba solo el jefe y RRHH no la resuelve pero sí confirma el sueldo`, `salida_trabajo nace registrada y no tiene etapas`, `flujo 1 se resuelve en una etapa como siempre`, `nadie resuelve la propia ni en la primera etapa`, `sin jefe vigente la primera etapa la resuelve admin_rrhh`, `analista_rrhh no resuelve ninguna etapa`, `el solicitante cancela pendiente y pendiente_rrhh; una aprobada solo admin_rrhh`, `el colaborador nunca puede fijar sueldo`.
- [ ] **Step 2: Correr** `npx vitest run lib/rrhh/estados-solicitud.test.ts lib/rrhh/permisos-guiado/etapas.test.ts` → FAIL.
- [ ] **Step 3: Implementar** con tablas explícitas (nada de cadenas de negaciones) y un `Record<TipoGuiado, …>` para `reglasDe`. Los estados nuevos entran en `TRANSICIONES` (`pendiente → pendiente_rrhh|aprobada|rechazada|cancelada`, `pendiente_rrhh → aprobada|rechazada|cancelada`, `registrada` sin salidas salvo `cancelada` por el solicitante el mismo día).
- [ ] **Step 4: Correr** → PASS, y `npx vitest run lib/rrhh` sin fallos nuevos; commit `feat(rrhh): etapas, tipos y estados de los permisos guiados (módulo puro)`.

### Task 3: Validación de horas y de la ventana hoy/mañana (puro)

**Files:** Create `lib/rrhh/permisos-guiado/horas.ts`, `lib/rrhh/permisos-guiado/horas.test.ts`.

**Interfaces:**
- `export function validarPorHoras(args: { tipo: 'diligencia_personal' | 'salida_trabajo'; dia: string; horaDesde: string; horaHasta: string; ahora: Date; maxHorasDiligencia: number }): { ok: true; minutos: number } | { ok: false; error: string }` — formato `HH:mm` 24 h; fin > inicio; sin cruce de medianoche; `dia` solo hoy o mañana según `fechaEnHonduras(ahora)`; `diligencia_personal` no admite una hora de inicio ya pasada ni más de `maxHorasDiligencia`; `salida_trabajo` sí admite inicio ya pasado el mismo día.
- `export function maxHorasDeDiligencia(valorPolitica: string | undefined): number` — 4 por defecto; entero 1–12; valor inválido → 4.
- `export function hoyYMañana(ahora: Date): { hoy: string; manana: string }` usando `fechaEnHonduras`.

- [ ] **Step 1: Tests que fallan:** `fin igual al inicio falla`, `4 h exactas pasan y 4 h 1 min fallan`, `cruce de medianoche falla`, `mañana a las 23:30 de Honduras es válido y pasado mañana no`, `una diligencia con inicio pasado falla pero una salida por trabajo con inicio pasado pasa`, `valor de política inválido vuelve a 4`, `a las 23:30 hora de Honduras (05:30 UTC del día siguiente) "hoy" sigue siendo el día de Honduras`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS; commit `feat(rrhh): validación de horas y ventana hoy/mañana`.

### Task 4: Crear la solicitud guiada (acción y lectura de contexto)

**Files:** Create `lib/rrhh/permisos-guiado/guiadas-actions.ts` (`'use server'`), `lib/rrhh/permisos-guiado/guiadas-server.ts` (`server-only`), `lib/rrhh/permisos-guiado/esquemas.ts`, y sus tests (`guiadas-actions.test.ts`, `esquemas.test.ts`).

**Interfaces:**
- Consumes: `requireRrhhPerms`, `miColaboradorId`, `getAristasMando`/`cadenaDeMando` (`lib/rrhh/guard.ts`, `lib/rrhh/alcance.ts`), `diasDelRango`/`getDisponible`/`revisarAnticipacion`/`CONSUME_SALDO` (los helpers que ya usa `crearSolicitud`; si no se exportan, extraerlos a un módulo compartido SIN cambiar su comportamiento y con sus tests actuales verdes), `validarPorHoras` (Task 3), `reglasDe`/`estadoInicial` (Task 2), `notificar` (`lib/rrhh/notificaciones-server.ts`).
- Produces:
  - `export async function crearSolicitudGuiada(entrada: unknown): Promise<{ ok: true; id: string; estado: 'pendiente' | 'registrada' } | { ok: false; error: string }>` — la persona es SIEMPRE quien tiene la sesión (se ignora cualquier `employeeId` de la entrada); esquema estricto por tipo (unión discriminada por `tipo`); vacaciones/home office: `desde`, `hasta`, `motivo`/`nota`; por horas: `dia: 'hoy' | 'manana'` (el servidor lo traduce a fecha), `horaDesde`, `horaHasta`, `motivo` (diligencia) o `destino` (salida). Rechaza claves de sueldo o de otra persona (`strict`).
  - `export async function opcionesGuiadas(): Promise<{ ok: true; saldo: number; tiposDisponibles: TipoGuiado[]; maxHorasDiligencia: number; hoy: string; manana: string; tieneJefe: boolean } | { ok: false; error: string }>` — para el formulario.
- Comportamiento: `vacaciones` valida saldo y anticipación como hoy; `home_office` y `diligencia_personal` suben `sueldo_propuesto = null`; `solicitud nace con flujo = 2`; `salida_trabajo` nace `registrada` y avisa; al crear avisa por `notificar` con aviso genérico (sin motivo).

- [ ] **Step 1: Tests que fallan** (cubren el Review Focus 1 y 2): `ignora el employeeId de la entrada y usa la sesión`, `rechaza sueldoPropuesto/sueldoConfirmado enviados por el solicitante`, `rechaza un tipo permiso_con_sueldo`, `rechaza horas en vacaciones y fechas rango en diligencia`, `diligencia de 4 h 1 min falla`, `salida_trabajo nace registrada y avisa al jefe y a RRHH`, `vacaciones sin saldo falla con el mismo mensaje que hoy`, `un error de la base no sale al cliente`, `sin ficha en el padrón da un error claro`, `nace con flujo 2 y estado pendiente`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS; commit `feat(rrhh): crear solicitudes guiadas con validación en el servidor`.

### Task 5: Resolver por etapas, confirmar sueldo y cancelar

**Files:** Create `lib/rrhh/permisos-guiado/etapas-actions.ts` (`'use server'`), `lib/rrhh/permisos-guiado/etapas-server.ts` (`server-only`), tests.

**Interfaces:**
- Consumes: `puedeResolverEtapa`, `puedeCancelar`, `siguienteTrasJefe`, `sueldoEditable` (Task 2); la materialización de ausencias de `resolverSolicitud` (extraer a un helper compartido `materializarAusencias(solicitud)` con `rrhh_ausencias` por día y, en los tipos por horas, `hora_desde/hora_hasta`, sin cambiar el comportamiento del `flujo 1`).
- Produces (todas `Promise<{ ok: true } | { ok: false; error: string }>`):
  - `aprobarComoJefe(solicitudId: string, sueldoPropuesto?: 'con_sueldo' | 'sin_sueldo'): Promise<…>` — `pendiente` → `siguienteTrasJefe(tipo)`; registra `jefe_aprobo_email` y `jefe_resolvio_el`; `diligencia_personal` pasa a `aprobada` y materializa; avisa a RRHH.
  - `aprobarComoRrhh(solicitudId: string, sueldoConfirmado?: 'con_sueldo' | 'sin_sueldo'): Promise<…>` — solo `admin_rrhh`, `pendiente_rrhh` → `aprobada`; en `home_office` exige sueldo confirmado (por defecto el propuesto o `con_sueldo`); materializa (revalida saldo en vacaciones).
  - `confirmarSueldo(solicitudId: string, valor: 'con_sueldo' | 'sin_sueldo'): Promise<…>` — solo `admin_rrhh`, para diligencias aprobadas; no cambia el estado.
  - `rechazarGuiada(solicitudId: string, motivo: string): Promise<…>` — motivo obligatorio; en `pendiente`/`pendiente_rrhh` según la etapa.
  - `cancelarGuiada(solicitudId: string): Promise<…>` — según `puedeCancelar`; si estaba aprobada revierte ausencias.
- Cada acción lee con el alcance del actor; una solicitud ajena o inexistente da el mismo error; el estado se escribe con condición (`.eq('estado', <esperado>)`) para que dos resoluciones simultáneas no pisen; las ausencias van antes del estado (idempotente) como hoy.

- [ ] **Step 1: Tests que fallan** (Review Focus 3 y 5): `jefe aprueba vacaciones y queda pendiente_rrhh`, `rrhh aprueba y materializa las ausencias y no antes`, `una solicitud flujo 1 se sigue resolviendo en una etapa`, `diligencia aprobada por el jefe materializa ausencias por horas sin consumir saldo`, `RRHH confirma el sueldo de una diligencia sin cambiar el estado`, `analista no resuelve`, `nadie resuelve la propia`, `dos resoluciones simultáneas: solo una gana`, `rechazar exige motivo`, `cancelar una aprobada revierte las ausencias`, `sin jefe vigente resuelve admin_rrhh y si el solicitante es admin_rrhh lo resuelve otro`, `una solicitud ajena y una inexistente dan el mismo error`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** **Step 4: Correr** → PASS más `npx vitest run lib/rrhh/solicitudes-actions.test.ts` (sin cambios); commit `feat(rrhh): aprobación por etapas, confirmación de sueldo y cancelación de permisos guiados`.

### Task 6: Avisos y pendientes de RRHH

**Files:** Modify `lib/rrhh/notificaciones.ts` (`hrefDe`, `destinatariosDe` para `solicitud_paso_rrhh` y `salida_registrada`), `lib/rrhh/notificaciones.test.ts`; create `lib/rrhh/permisos-guiado/pendientes.ts` y test.

**Interfaces:**
- Produces: `export async function getConfirmacionesPendientes(): Promise<{ id: string; colaborador: string; tipo: TipoGuiado; dia: string }[]>` (diligencias aprobadas con `sueldo_confirmado` nulo y solicitudes en `pendiente_rrhh`, con alcance de RRHH; falla cerrado si la lectura se trunca al `max_rows` de PostgREST).
- `destinatariosDe`: `solicitud_paso_rrhh` → `admin_rrhh` de la empresa; `salida_registrada` → jefatura por cadena de mando y `admin_rrhh` (respaldo); sin texto libre en el aviso.

- [ ] **Step 1: Tests que fallan:** `el aviso de paso a RRHH solo llega a admin_rrhh`, `la salida registrada llega al jefe y a RRHH y nunca lleva el destino`, `las confirmaciones pendientes no incluyen solicitudes ya confirmadas ni de otra empresa`, `falla cerrado si la lectura llega al tope de filas`.
- [ ] **Step 2–5:** correr FAIL, implementar, PASS; commit `feat(rrhh): avisos y pendientes de los permisos guiados`. Verificación del PR 1 (procedimiento de verificación al final) y apertura del PR 1.

---

# PR 2 — Pantalla guiada (`feat/permisos-pantalla`, sale de `feat/permisos-datos`)

### Task 7: Menú "Vacaciones y Permisos"

**Files:** Modify `lib/rrhh/menu.ts` (labels de `mis-vacaciones` en los dos menús, líneas con `Mis vacaciones`), `lib/navegacion.ts` (`NOMBRES['mis-vacaciones']`), `lib/rrhh/menu.test.ts`, y cualquier test que busque la etiqueta antigua (`grep -rn "Mis vacaciones"` en `lib/` y `components/`).

- [ ] **Step 1: Tests que fallan:** `la entrada de autoservicio se llama "Vacaciones y Permisos" con la misma ruta`, `la Migaja de /mis-vacaciones dice "Vacaciones y Permisos"`, y el buscador (`lib/rrhh/buscador.test.ts`) encuentra la pantalla por "permisos".
- [ ] **Step 2–5:** FAIL → cambiar labels (la clave `mis-vacaciones` y el `href` NO cambian) → PASS; commit `feat(rrhh): el menú dice "Vacaciones y Permisos"`.

### Task 8: `/mis-vacaciones/nueva` y el paso 1 (tarjetas)

**Files:** Create `app/portales/rrhh/mis-vacaciones/nueva/page.tsx`, `components/rrhh/permisos/nueva-solicitud-flujo.tsx`, `components/rrhh/permisos/tarjetas-tipo.tsx`, tests de componentes (jsdom) y `lib/rrhh/permisos-guiado/rutas.test.ts` (lee fuentes).

**Interfaces:**
- `TarjetasTipo({ tipos, onElegir }: { tipos: TipoGuiado[]; onElegir: (t: TipoGuiado) => void })` — cuatro tarjetas con ícono de línea sin fondo (lucide: `Palmtree`, `Home`, `Clock`, `MapPin`; trazo 1.5), título y una línea de ayuda; botón `min-h-11 md:min-h-0`; teclado y foco visibles.
- `NuevaSolicitudFlujo({ opciones }: { opciones: OpcionesGuiadas })` — estado del paso; volver sin perder lo escrito; **no** muestra el nombre del colaborador.
- `page.tsx`: `requireRrhhPerms`, lee `opcionesGuiadas()`, `Migaja`, `p-4 sm:p-6`; sin ficha en el padrón da el mismo mensaje claro que `mis-vacaciones`.

- [ ] **Step 1: Tests que fallan:** `cuatro tarjetas con nombre accesible y ayuda`, `elegir una tarjeta avanza al paso 2 y deja volver`, `ningún texto de la pantalla incluye el nombre de la persona`, `rutas.test: la página llama a requireRrhhPerms y a opcionesGuiadas`.
- [ ] **Step 2–5:** FAIL → implementar → PASS; commit `feat(rrhh): pantalla guiada de nueva solicitud (paso 1)`.

### Task 9: Paso 2 — los cuatro formularios

**Files:** Create `components/rrhh/permisos/forms/{vacaciones,home-office,diligencia,salida}-form.tsx`, `components/rrhh/permisos/selector-dia-horas.tsx` y tests.

**Interfaces:**
- Cada form recibe `{ opciones: OpcionesGuiadas; onVolver: () => void }` y llama a `crearSolicitudGuiada`; muestra al pie una línea con quién lo aprueba ("Lo aprueba tu jefe y luego RRHH" / "Solo lo aprueba tu jefe. RRHH lo ve como registro." / "No necesita aprobación: avisa a tu jefe y se anota en tu calendario.").
- `SelectorDiaHoras({ onChange, maxHoras }: …)` — botones Hoy/Mañana, `<input type="time">` de inicio y fin; calcula y muestra la duración.
- `vacaciones-form`: desde/hasta, días hábiles y saldo restante al vuelo (solo informativo; el servidor decide), nota opcional.
- Éxito: pantalla de confirmación con el estado ("Enviada a tu jefe" / "Registrada") y enlace a Vacaciones y Permisos. Error: `role="alert"` y lo escrito se conserva.

- [ ] **Step 1: Tests que fallan:** `vacaciones muestra los días y el saldo restante`, `diligencia no deja enviar con más horas que el máximo y lo dice`, `salida por trabajo pide a dónde o por qué`, `cada form dice quién lo aprueba`, `un error de la acción se anuncia y conserva el texto`, `el formulario no tiene ningún campo de sueldo ni de nombre`, `enviar dos veces seguidas llama la acción una sola vez`.
- [ ] **Step 2–5:** FAIL → implementar → PASS; commit `feat(rrhh): formularios del paso 2 de Vacaciones y Permisos`.

### Task 10: Historial propio y bandeja del jefe/RRHH

**Files:** Modify `components/rrhh/mis-vacaciones-view.tsx` (botón "Nueva solicitud", tipos y estados nuevos, cancelar con `cancelarGuiada`), `components/rrhh/solicitudes-view.tsx` y `app/portales/rrhh/vacaciones/page.tsx` (la bandeja usa `aprobarComoJefe`/`aprobarComoRrhh`/`rechazarGuiada` para `flujo 2` y las acciones actuales para `flujo 1`; columna/etiqueta de sueldo propuesto y confirmado; sección "Por confirmar sueldo" de `getConfirmacionesPendientes`), tests.

- [ ] **Step 1: Tests que fallan:** `el historial muestra Diligencia, Salida y los estados Pendiente de RRHH y Registrada`, `una solicitud flujo 1 muestra los botones de siempre y una flujo 2 los de su etapa`, `el jefe propone el sueldo al aprobar una diligencia y RRHH lo confirma`, `el botón Nueva solicitud lleva a /mis-vacaciones/nueva`, `el colaborador no ve controles de sueldo`.
- [ ] **Step 2–5:** FAIL → implementar (cambios mínimos; no reescribir `solicitudes-view.tsx`, 567 líneas: extraer a componentes nuevos lo que se agregue) → PASS; commit `feat(rrhh): historial y bandeja con etapas y sueldo`.

### Task 11: Recorrido en navegador y verificación del PR 2

- [ ] **Step 1:** con el acceso de pruebas local (`npm run pruebas:db:reiniciar`, `npm run pruebas:dev`), recorrer en 375 px: colab1 pide cada uno de los cuatro; jefatura aprueba vacaciones/Home Office/diligencia; admin confirma; una cancelación; rechazo con motivo. Capturas y hallazgos al reporte; arreglar lo que falle con tests.
- [ ] **Step 2:** procedimiento de verificación sobre `feat/permisos-pantalla`; abrir el PR 2 apuntando a `feat/permisos-datos`.

---

# PR 3 — Google Calendar (`feat/permisos-calendario`, sale de `feat/permisos-pantalla`)

### Task 12: Scope y cliente de Calendar

**Files:** Modify `lib/google/llave.ts` (`SCOPES` suma `https://www.googleapis.com/auth/calendar.events`; actualizar el comentario "los únicos tres scopes" y el test que fija la lista), `lib/google/cliente.ts` (`tokenPara(tenant, subject?: string)`: la caché se indexa por `subject ?? admin_subject`; el scope de Calendar solo se pide cuando `subject` es un colaborador). Create `lib/google/calendario.ts` (`server-only`) y `lib/google/calendario.test.ts`.

**Interfaces:**
- `export async function crearEvento(args: { tenant: TenantGoogle; propietario: string; calendarId: string; evento: EventoCalendario }): Promise<{ ok: true; id: string } | { ok: false; error: string; sinPermiso: boolean }>` — `propietario` es el correo cuyo calendario se escribe (el colaborador para `primary`, `tenant.admin_subject` para el compartido); `sinPermiso` es `true` cuando Google responde que el scope no está autorizado (para apagar el módulo con aviso, no para fallar).
- `export async function borrarEvento(args: { tenant; propietario; calendarId; eventId }): Promise<{ ok: true } | { ok: false; error: string }>` — un 404/410 cuenta como ya borrado.
- `export interface EventoCalendario { titulo: string; descripcion?: string; diaCompleto?: { desde: string; hasta: string }; conHora?: { dia: string; horaDesde: string; horaHasta: string } }` — `diaCompleto.hasta` inclusive (Google quiere fin exclusivo: el cliente suma un día); horas con zona `America/Tegucigalpa`.
- Los errores de Google no incluyen cuerpos ni tokens en mensajes ni logs.

- [ ] **Step 1: Tests que fallan** (con `fetch` simulado): `el evento de día completo manda fin exclusivo`, `el evento con hora manda la zona de Honduras`, `403 de scope no autorizado devuelve sinPermiso`, `404 al borrar cuenta como borrado`, `el token se cachea por correo suplantado, no solo por admin_subject`, `ningún mensaje de error incluye el token`.
- [ ] **Step 2–5:** FAIL → implementar → PASS; `npx vitest run lib/google` verde; commit `feat(google): cliente de Calendar con suplantación por colaborador`.

### Task 13: Qué se escribe y cuándo (módulo puro) y la cola

**Files:** Create `lib/rrhh/permisos-guiado/eventos.ts` (puro), `lib/rrhh/permisos-guiado/eventos.test.ts`, `lib/rrhh/permisos-guiado/eventos-server.ts` (`server-only`), `lib/rrhh/permisos-guiado/eventos-server.test.ts`.

**Interfaces:**
- `export function eventosDe(solicitud: { tipo: TipoGuiado; estado: EstadoSolicitud; colaborador: string; desde: string; hasta: string; horaDesde?: string | null; horaHasta?: string | null; motivo?: string | null; destino?: string | null }): { personal: EventoCalendario; compartido: EventoCalendario } | null` — `null` si la solicitud no está lista (solo `aprobada` o `registrada`). Personal: título "Vacaciones" | "Home Office" | "Diligencia personal" | "Fuera: <destino>", con motivo en la descripción. Compartido: "<Nombre>, <tipo>" **sin motivo**; en `salida_trabajo` el destino va en el título.
- `export async function sincronizarEventos(solicitudId: string): Promise<void>` (nunca lanza; registra solo la etapa en `registrarFallo`-equivalente sin datos): lee la solicitud y el tenant/`google_calendarios` de la empresa; si la solicitud quedó aprobada del todo/registrada, inserta filas `pendiente` en `rrhh_eventos_calendario` y llama a `crearEvento` por cada destino (marca `creado` con `google_event_id`); si quedó cancelada/rechazada, pasa las filas creadas a `borrar` y llama `borrarEvento`; sin tenant, sin calendario compartido configurado o sin permiso de Google: deja `pendiente`/`error` sin lanzar.
- `export async function reintentarEventos(limite: number): Promise<{ procesados: number }>` — toma filas `pendiente`/`borrar`/`error` con `intentos < 8`, de a `limite`, con tope de filas leídas y falla cerrado si se trunca.
- Se invoca con `after()` de `next/server` desde `aprobarComoRrhh`, `aprobarComoJefe` (solo diligencia), `crearSolicitudGuiada` (solo `salida_trabajo`), `rechazarGuiada` y `cancelarGuiada`.

- [ ] **Step 1: Tests que fallan** (Review Focus 4): `no hay eventos si la solicitud está pendiente o pendiente_rrhh`, `el compartido nunca contiene el motivo`, `el compartido de salida por trabajo lleva el destino`, `el personal lleva el motivo`, `vacaciones es día completo con fin inclusivo y diligencia es con hora`, `cancelar tras crear borra de los dos calendarios`, `si borrar falla queda en borrar y se reintenta`, `google apagado no hace fallar la solicitud ni la acción`, `sin calendario compartido configurado solo se crea el personal`, `sin tenant no hace nada y no lanza`, `el reintento respeta el tope de intentos`.
- [ ] **Step 2–5:** FAIL → implementar → PASS; conectar los `after()` en las acciones de la Task 4/5 con tests que comprueben que se programan solo en los estados correctos; commit `feat(rrhh): cola de eventos de Google Calendar para los permisos`.

### Task 14: Cron diario de reintento

**Files:** Create `app/api/rrhh/eventos-calendario/route.ts` (patrón idéntico al cron de Pulse del repo: verificación de secreto del cron, método, sin datos en la respuesta), `lib/rrhh/permisos-guiado/cron.test.ts`; Modify `vercel.json` (agregar el cron diario; leer primero cómo está definido el de Pulse) y `lib/rrhh/casos/aislamiento.test.ts` NO se toca.

- [ ] **Step 1: Tests que fallan:** `sin el secreto del cron responde 401`, `con el secreto procesa y devuelve solo un conteo`, `un error interno no filtra detalles`.
- [ ] **Step 2–5:** FAIL → implementar → PASS; commit `feat(rrhh): reintento diario de eventos de calendario`. Decir en el PR que la variable del secreto ya existe (la usa Pulse) o cuál falta.

### Task 15: Configuración del calendario compartido por empresa

**Files:** Create `lib/rrhh/permisos-guiado/calendario-config-actions.ts` (`'use server'`), `calendario-config-server.ts`, `components/rrhh/permisos/calendario-config.tsx`, tests; Modify la pantalla de Catálogos solo para montar el componente (solo super admin, con `esSuperAdminActivo`).

**Interfaces:**
- `guardarCalendarioCompartido(empresaId: string, calendarId: string): Promise<{ ok: true } | { ok: false; error: string }>` — solo super admin; valida el formato del id; registra el cambio con `logActivity` (aquí sí: es configuración, no un dato personal); `getCalendarioCompartido(empresaId)`.
- La pantalla muestra estado: "Google Calendar no está autorizado" (si `sinPermiso`) con el texto de qué debe hacer el administrador de Google (autorizar el scope `calendar.events` en la consola, delegación de todo el dominio) y el campo del id del calendario "Ausencias MPL".

- [ ] **Step 1: Tests que fallan:** `solo el super admin guarda`, `un id vacío o con espacios falla`, `el guardado queda en la bitácora`, `la pantalla explica qué autorizar cuando falta el permiso`.
- [ ] **Step 2–5:** FAIL → implementar → PASS; commit `feat(rrhh): configuración del calendario compartido de ausencias`.

### Task 16: Verificación final y PR 3

- [ ] **Step 1:** procedimiento de verificación sobre `feat/permisos-calendario`.
- [ ] **Step 2:** prueba manual con Google solo si el administrador ya autorizó el scope; si no, dejar la prueba simulada y decirlo en el PR.
- [ ] **Step 3:** abrir el PR 3 apuntando a `feat/permisos-pantalla`. Cuerpo: orden de despliegue (migración a mano y su verificador ANTES; autorizar el scope en la consola de Google; crear y compartir "Ausencias MPL"; cargar su id en Catálogos), llamadas del autor del spec §10b a confirmar, límites y la lista de menores diferidos. **No se mergea.**

---

## Procedimiento de verificación (Tasks 6, 11 y 16)

1. `git branch --show-current` y `git status --short` limpios; `git fetch` y comparar con `origin` (con `env -u GITHUB_TOKEN` y `credential.helper=manager`).
2. `git worktree add --detach C:\Users\IT\wt-permisos-verif <rama>`; ahí un solo `npm ci` (fuera de OneDrive).
3. `npx vitest run` → todo verde salvo los 4 conocidos de `lib/rrhh/edicion*` (los intermitentes se repiten aislados).
4. `npm run lint` → 0 errores. `rm -rf .next && npm run build` → OK; después `npx tsc --noEmit` → 0.
5. `git worktree remove C:\Users\IT\wt-permisos-verif` (el "Permission denied" al podar `.git/worktrees/*` es ruido ajeno).

## Self-review

- **Cobertura del spec:** §2 casos → Tasks 2, 4, 5; §4 pantalla → 7–10; §5 datos → 1; §6 flujo → 2, 5; §7 avisos → 6; §8 Google → 12–15; §9 restricciones → Global Constraints; §10b llamadas → Tasks 1 (`flujo`), 2 (cadena y sin jefe), 3 (horas), 5 (cancelar/rechazar), 13 (cola), 15 (calendario por empresa).
- **Tipos:** `TipoGuiado`, `reglasDe`, `estadoInicial`, `siguienteTrasJefe`, `puedeResolverEtapa`, `puedeCancelar` (Task 2) son los que consumen las Tasks 4, 5, 10 y 13; `OpcionesGuiadas` (Task 4) en 8 y 9; `EventoCalendario` (Task 12) en 13.
- **Proporción:** el plan fija nombres, firmas, reglas y aserciones; los cuerpos los escribe el ejecutor.
- **Riesgo conocido:** `solicitudes-view.tsx` (567 líneas) y `solicitudes-actions.ts` son grandes; las tasks 4, 5 y 10 extraen helpers en vez de crecerlos, y cada extracción debe dejar verdes los tests actuales.
