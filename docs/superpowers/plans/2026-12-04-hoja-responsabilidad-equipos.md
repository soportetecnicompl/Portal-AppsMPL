# Hoja de responsabilidad de equipos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al asignar un equipo en el IT Manager (o con un botón), generar la «Hoja de Responsabilidad para la Entrega de Equipos de IT» con los datos del equipo y mandarla a firmar por el enlace de firma existente, al correo corporativo de la persona.

**Architecture:** El texto vive en `rrhh_plantillas_documento` (versionado, con marcadores). Una función pura arma los bloques y un renderizador `pdf-lib` produce el PDF; ese PDF se sube a `rrhh-firmas` y entra al flujo existente como una `CopiaPlantilla` (`emitir`). Un módulo servidor sin `'use server'` orquesta (idempotencia por equipo, destinatario, anulación al salir el equipo) y lo llaman tres puntos del IT Manager y un botón.

**Tech Stack:** Next.js 16 server actions, Supabase (Postgres + Storage `rrhh-firmas`), `pdf-lib`, Resend vía `lib/correo.ts`, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-descargos-equipo-design.md`

## Global Constraints

- Una sola plantilla global `codigo = 'hoja_responsabilidad_equipos'`; título «Hoja de Responsabilidad para la Entrega de Equipos de IT»; el texto del spec §6 va **sin cambios de redacción**.
- `{{departamento_cobro}}` es siempre «Departamento de IT». Marcadores permitidos (lista cerrada): `{{fecha}}`, `{{persona_nombre}}`, `{{empresa_nombre}}`, `{{departamento_cobro}}`, `{{equipos}}`, `{{encargado_nombre}}`.
- Destinatario: **solo `employees.email` (corporativo)**; nunca `correo_personal`. Sin correo válido → estado `sin_correo`, no se crea solicitud.
- La asignación/devolución **nunca** falla ni se revierte por culpa de la hoja: todo error de la hoja se devuelve como estado, no se lanza.
- Los equipos ya asignados no reciben nada; ninguna migración dispara envíos.
- `{{fecha}}` = fecha de emisión (hoy, Honduras, dd/mm/aaaa); cada equipo muestra su `assigned_date`.
- Condición del equipo: `assets.condicion` ∈ `nueva|buena|usada|reacondicionada`, nullable; vacía se imprime «Sin especificar».
- Tipos en español: `laptop`→Laptop, `desktop`→Computadora de escritorio, `monitor`→Monitor, `phone`→Teléfono, `accessory`→Accesorio, `other`→Equipo.
- Un archivo `'use server'` solo puede exportar acciones públicas: la lógica compartida va en módulos **sin** `'use server'` (patrón de `lib/firma/server.ts`, `lib/it-manager/activity.ts`).
- Multiempresa: la empresa de la solicitud es la de la PERSONA; toda lectura/escritura por `clienteConAmbito`.
- Las migraciones se corren a mano en el SQL Editor; cada una lleva su `verificar-*.sql` y una fila en `docs/operacion/migraciones-corridas.md` (estado «falta» hasta que se corra).

## Review Focus

1. Persona sin correo corporativo (vacío o inválido): la asignación queda hecha y el aviso dice `sin_correo`.
2. Datos del equipo vacíos o raros (modelo/serie vacíos → «—»; marca con caracteres que WinAnsi no codifica): el PDF se genera, no truena.
3. Texto con marcador desconocido (alguien edita el SQL mal): la generación falla con error claro y la asignación sigue intacta.
4. Persona con muchos equipos y accesorios (40 líneas): el bloque continúa en otra página y las dos columnas de firma no se montan sobre el texto.
5. Equipo reasignado, devuelto o dado de baja con la hoja pendiente: esa solicitud queda `anulada`; la firmada no se toca.

---

## File Structure

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20261205000000_hoja_equipos.sql` (+ `verificar-20261205-hoja-equipos.sql`) | `assets.condicion`, `rrhh_plantillas_documento` (+ semilla v1), `rrhh_solicitud_equipos` |
| `lib/firma/hoja-equipos.ts` | Puro: tipos, etiquetas, fechas, nombre de la solicitud, `armarBloques` (marcadores → bloques) |
| `lib/firma/hoja-equipos-pdf.ts` | `renderizarHoja` con `pdf-lib` |
| `lib/firma/emision.ts` | Extraído de `actions.ts`: `emitir`, `liberarPendientes` y sus tipos (sin `'use server'`) |
| `lib/firma/hoja-equipos-server.ts` | Orquestación: `solicitarHojaEquipos`, `anularHojasPendientesDeEquipos` |
| `lib/firma/hoja-equipos-actions.ts` | `'use server'`: `pedirHojaEquipos` (botón, permisos IT) |
| `lib/it-manager/actions.ts` | Engancha asignar / asignar-con-vinculados / onboarding / devolución / offboarding |
| `lib/it-manager/{types,schemas}.ts`, `components/it-manager/{assets-view,employees-view}.tsx` | Condición del equipo; botón y avisos |
| `lib/empresas/tablas.ts` | Registrar `rrhh_solicitud_equipos` |
| `docs/operacion/hoja-equipos-editar-texto.md`, `docs/operacion/migraciones-corridas.md` | SQL para versionar el texto; fila de la migración |

Estilo de pruebas: seguir `lib/firma/firmar.test.ts` (base en memoria con tablas y objetos de Storage falsos) y `lib/firma/sellar.test.ts`.

---

### Task 1: Migración — condición, plantilla de texto y vínculo solicitud↔equipos

**Files:**
- Create: `supabase/migrations/20261205000000_hoja_equipos.sql`, `supabase/migrations/verificar-20261205-hoja-equipos.sql`
- Modify: `lib/empresas/tablas.ts` (agregar `'rrhh_solicitud_equipos'` a la lista y `rrhh_solicitud_equipos: ID` al mapa de identidad), `docs/operacion/migraciones-corridas.md`
- Test: `lib/empresas/tablas.test.ts`, `lib/empresas/rls-tablas-nuevas.test.ts` (ya existen: deben seguir verdes; si exigen declarar tablas globales nuevas, declarar `rrhh_plantillas_documento` como global siguiendo la nota de `rrhh_plantilla_tareas`)

**Interfaces:**
- Produces (SQL): `assets.condicion text null check (condicion in ('nueva','buena','usada','reacondicionada'))`; `rrhh_plantillas_documento(id uuid pk, codigo text, version int, titulo text, texto text, activa bool, created_at)` con `unique(codigo, version)` e índice único parcial `(codigo) where activa`; `rrhh_solicitud_equipos(id uuid pk, empresa_id uuid not null → rrhh_empresas, solicitud_id uuid not null → rrhh_solicitudes_firma on delete restrict, asset_id uuid not null → assets on delete restrict, datos jsonb not null)` con `unique(solicitud_id, asset_id)` e índice en `asset_id`.

- [ ] **Step 1:** Escribir `verificar-20261205-hoja-equipos.sql` primero (patrón de `verificar-20261204-rrhh-firma.sql`: cada chequeo imprime OK/FALLA): columna `assets.condicion` y su CHECK; las dos tablas existen; RLS activo y sin permisos para `anon`/`authenticated`; la plantilla `hoja_responsabilidad_equipos` v1 existe, está activa y contiene los seis marcadores del spec; hay exactamente una activa por `codigo`.
- [ ] **Step 2:** Escribir la migración idempotente (`if not exists`, `drop constraint if exists`), `enable row level security`, `revoke all … from anon, authenticated`, `grant all … to service_role`. Sembrar la v1 con el texto del spec §6 (`insert … on conflict (codigo, version) do nothing`), con `**…**` marcando la negrita. `rrhh_solicitud_equipos.empresa_id` NOT NULL (la tabla entra al registro multiempresa).
- [ ] **Step 3:** Registrar la tabla en `lib/empresas/tablas.ts` y correr `npx vitest run lib/empresas`. Expected: PASS.
- [ ] **Step 4:** Agregar la fila de la migración en `docs/operacion/migraciones-corridas.md` con estado «falta» (misma forma que las filas 143–146; explicar que se corre ANTES del deploy del código que lee `condicion`).
- [ ] **Step 5:** Commit `feat(equipos): migración de la hoja de responsabilidad`.

---

### Task 2: Datos y texto de la hoja (módulo puro)

**Files:**
- Create: `lib/firma/hoja-equipos.ts`
- Test: `lib/firma/hoja-equipos.test.ts`

**Interfaces:**
- Produces:
```ts
export type TipoEquipo = 'laptop' | 'desktop' | 'monitor' | 'phone' | 'accessory' | 'other'
export type Condicion = 'nueva' | 'buena' | 'usada' | 'reacondicionada'
export interface EquipoHoja {
  tipo: TipoEquipo; marca: string; modelo: string; serie: string; etiquetaIt: string
  condicion: Condicion | null; asignadoEl: string | null   // 'aaaa-mm-dd'
  accesorios: string[]                                       // «Marca Modelo» de cada hijo
}
export interface DatosHoja {
  fecha: string; personaNombre: string; empresaNombre: string
  encargadoNombre: string; emitidoPor: string; emitidoEl: string   // fecha y hora ya formateadas
  equipos: EquipoHoja[]
}
export type Segmento = { texto: string; negrita: boolean }
export type BloqueHoja = { tipo: 'parrafo'; segmentos: Segmento[] } | { tipo: 'equipos' }
export const DEPARTAMENTO_COBRO = 'Departamento de IT'
export class ErrorHoja extends Error {}
export function etiquetaTipo(t: TipoEquipo): string
export function lineaMarca(e: EquipoHoja): string          // «Laptop Lenovo»
export function etiquetaCondicion(c: Condicion | null): string  // «Nueva» … o «Sin especificar»
export function fechaCorta(d: Date): string                 // dd/mm/aaaa, Honduras
export function fechaHoraCorta(d: Date): string             // dd/mm/aaaa hh:mm, Honduras
export function nombreSolicitud(equipos: EquipoHoja[]): string
  // «Hoja de responsabilidad — Laptop Lenovo V15 G4 (serie X)»; con varios: « y N más»
export function armarBloques(texto: string, datos: DatosHoja): BloqueHoja[]
```

- [ ] **Step 1: Tests (fallan).** `armarBloques` con el texto del spec devuelve un bloque `equipos` donde estaba `{{equipos}}`; reemplaza `{{persona_nombre}}`, `{{empresa_nombre}}` y `{{fecha}}`; `**…**` produce segmentos `negrita: true`; **un marcador desconocido** (`{{otra_cosa}}`) lanza `ErrorHoja` cuyo mensaje nombra el marcador; un `{{equipos}}` dentro de un párrafo con otro texto lanza `ErrorHoja` (debe ir solo en su párrafo); `lineaMarca({tipo:'laptop',marca:'Lenovo',…})` es `'Laptop Lenovo'`; `etiquetaCondicion(null)` es `'Sin especificar'`; `nombreSolicitud` con un equipo incluye la serie y con tres termina en `' y 2 más'`; `fechaCorta(new Date('2026-12-05T03:00:00Z'))` es `'04/12/2026'` (hora de Honduras, UTC-6).
- [ ] **Step 2:** `npx vitest run lib/firma/hoja-equipos.test.ts` → FAIL.
- [ ] **Step 3:** Implementar el módulo con los nombres de arriba. Fechas con `Intl.DateTimeFormat('es', { timeZone: 'America/Tegucigalpa' })` como `lib/firma/correo.ts`. Valores vacíos de modelo/serie/etiqueta se muestran «—».
- [ ] **Step 4:** Tests → PASS. Commit `feat(firma): datos y marcadores de la hoja de equipos`.

---

### Task 3: PDF de la hoja

**Files:**
- Create: `lib/firma/hoja-equipos-pdf.ts`
- Test: `lib/firma/hoja-equipos-pdf.test.ts`

**Interfaces:**
- Consumes: `BloqueHoja`, `DatosHoja`, `EquipoHoja`, `etiquetaTipo`, `lineaMarca`, `etiquetaCondicion` de la Task 2.
- Produces: `export async function renderizarHoja(args: { titulo: string; bloques: BloqueHoja[]; datos: DatosHoja }): Promise<Uint8Array>`

- [ ] **Step 1: Tests (fallan).** El resultado se abre con `PDFDocument.load` y empieza con `%PDF-`; con 1 equipo hay 1 página; con 40 equipos con accesorios hay más de 1 página; una marca con `'Dell 💻 ñandú'` no lanza (el emoji se reemplaza por `?`, la ñ se conserva); `modelo`/`serie` vacíos no lanzan.
- [ ] **Step 2:** Implementar con `pdf-lib` y fuentes estándar Helvetica / Helvetica-Bold. Título centrado en negrita; párrafos justificados con salto de línea por ancho medido con `font.widthOfTextAtSize`; el bloque `equipos` imprime por equipo las cinco líneas numeradas (Marca, Modelo, Serie, Accesorios —«Ninguno» si no hay—, Estado) más «Etiqueta IT» y «Asignado el dd/mm/aaaa» en una línea gris; si no cabe, nueva página. Al final, dos columnas: **Empleado** (línea, «Firma del Empleado», nombre, «Firma electrónica en la hoja final») y **Encargado** (línea, «Firma de Encargado», `encargadoNombre`, «Emitido por {emitidoPor} el {emitidoEl}»); si no caben en la página actual, van en una nueva. Todo texto pasa por el saneado WinAnsi de `sellar.ts` (extraer `textoSeguro` a export compartido si hace falta, sin cambiar su comportamiento).
- [ ] **Step 3:** Tests → PASS; abrir un PDF de muestra y revisarlo a ojo contra `Hoja de Responsabilidad para la Entrega de Equipos de IT - Silvia Pineda.pdf` (misma jerarquía y mismos textos). Commit `feat(firma): PDF de la hoja de responsabilidad`.

---

### Task 4: Condición del equipo en el IT Manager

**Files:**
- Modify: `lib/it-manager/types.ts` (`Asset.condicion: Condicion | null` — importar el tipo de la Task 2 o declararlo igual), `lib/it-manager/schemas.ts` (campo `condicion` en `equipoCampos`: `z.enum([...]).nullable()`, default `null` en crear), `components/it-manager/assets-view.tsx` (selector «Condición» junto a «Tag IT», fila en el detalle, valor en el formulario inicial y en `form` ~línea 162), consultas de `lib/it-manager/queries.ts` que listan columnas de `assets`
- Test: `lib/it-manager/schemas.test.ts`, test de la vista si ya existe para equipos

**Interfaces:**
- Produces: `assets.condicion` legible/escribible por `createAsset`/`updateAsset`; el selector ofrece «Sin especificar» (null), Nueva, Buena, Usada, Reacondicionada.

- [ ] **Step 1: Tests (fallan).** `equipoCrearSchema` acepta `condicion: 'usada'` y `null`, rechaza `'rota'`, y por defecto da `null`; `equipoEditarSchema` acepta `{ condicion: 'nueva' }` solo.
- [ ] **Step 2:** Tests → FAIL. Implementar los cambios de tipos, esquema, consultas y formulario. El detalle muestra «Condición» con `etiquetaCondicion`.
- [ ] **Step 3:** `npx vitest run lib/it-manager components/it-manager` → solo los fallos que ya existían (57 de `localStorage` en `components/it-manager`); ninguno nuevo. Commit `feat(it-manager): condición del equipo`.

---

### Task 5: Extraer `emitir` y `liberarPendientes` de `actions.ts`

Refactor sin cambio de comportamiento: `actions.ts` es `'use server'` y no puede exportar helpers sin volverlos acciones públicas.

**Files:**
- Create: `lib/firma/emision.ts`
- Modify: `lib/firma/actions.ts` (importar desde `./emision` en vez de definirlas)
- Test: `lib/firma/actions.test.ts` y `lib/firma/firmar-accion.test.ts` existentes, sin cambios

**Interfaces:**
- Produces (`import 'server-only'`, sin `'use server'`):
```ts
export type Contexto = { email: string; ambito: Ambito }
export interface Persona { correo: string; nombre: string }
export interface CopiaPlantilla { nombre: string; path: string; sha256: string; version: number }
export type Resultado<T = unknown> = ({ ok: true } & T) | { ok: false; error: string }
export async function emitir(ctx: Contexto, empresaId: string, employeeId: string, persona: Persona,
  copia: CopiaPlantilla, procesoTareaId: string | null, base: string, cerroAnterior?: boolean,
  origen?: string): Promise<Resultado<{ id: string; enviadoA: string }>>
export async function liberarPendientes(db: ClienteConAmbito, employeeId: string, plantillaPath: string,
  procesoTareaId: string | null): Promise<{ ok: true } | { ok: false; error: string }>
```
  `origen` (nuevo, opcional, por defecto «Recursos Humanos») entra al correo: `DatosCorreoFirma.origen?: string`, y `armarCorreoFirma` dice «{origen} te pide firmar …». Los textos actuales no cambian.

- [ ] **Step 1: Test (falla).** En `lib/firma/correo.test.ts`: con `origen: 'Tecnología (IT)'` el texto plano y el html dicen «Tecnología (IT) te pide firmar»; sin `origen` siguen diciendo «Recursos Humanos te pide firmar».
- [ ] **Step 2:** Mover las funciones tal cual (más `YA_HAY_PENDIENTE` y lo que usen) a `emision.ts`, agregar `origen`, ajustar `correo.ts`. `actions.ts` importa de `./emision`.
- [ ] **Step 3:** `npx vitest run lib/firma` → todo PASS (las pruebas de firma existentes protegen el refactor). `npx tsc --noEmit`. Commit `refactor(firma): emitir y liberarPendientes fuera del archivo use server`.

---

### Task 6: Orquestación servidor de la hoja

**Files:**
- Create: `lib/firma/hoja-equipos-server.ts`
- Test: `lib/firma/hoja-equipos-server.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 3, 5; `urlBaseFirma`, `BUCKET_FIRMAS` de `./server`; `clienteConAmbito`.
- Produces (`import 'server-only'`, sin `'use server'`):
```ts
export type EstadoHoja = 'solicitado' | 'sin_correo' | 'no_enviado' | 'ya_existia' | 'no_aplica' | 'error'
export interface RespuestaHoja { estado: EstadoHoja; mensaje?: string; solicitudId?: string }
export async function solicitarHojaEquipos(ctx: Contexto, employeeId: string, assetIds: string[],
  opciones?: { reenviar?: boolean }): Promise<RespuestaHoja>          // nunca lanza
export async function anularHojasPendientesDeEquipos(ctx: Contexto, assetIds: string[]): Promise<void>  // nunca lanza
```
  Reglas de `solicitarHojaEquipos`: lee a la persona por el ámbito (`first_name,last_name,email,empresa_id`, más cargo/empresa si hacen falta para los marcadores `persona_nombre`/`empresa_nombre`); lee los `assets` pedidos con `assigned_to_id = employeeId`, `status <> 'retired'` y empresa igual a la de la persona, más los hijos (`parent_id`) que se imprimen como accesorios (no como líneas aparte; un accesorio sin `parent_id` es un equipo más); descarta los que ya tienen solicitud viva (`rrhh_solicitud_equipos` cuya solicitud esté `pendiente` no vencida o `firmada`) → si no queda ninguno, `ya_existia` (con `reenviar: true` primero anula las pendientes vigentes que los cubren y sigue); sin `email` válido → `sin_correo`; `urlBaseFirma()` falla → `error`; lee la plantilla activa; `encargadoNombre` = nombre del empleado cuyo `email` es `ctx.email`, o `ctx.email`; arma bloques, renderiza, sube a `descargos/<empresa_id>/<uuid>.pdf` (`upsert: false`, `application/pdf`), calcula `sha256`, llama a `liberarPendientes` y `emitir(... origen: 'Tecnología (IT)')`; con la solicitud creada inserta las filas de `rrhh_solicitud_equipos` con `datos` congelados; si `emitir` falla *después* de crear la fila, devuelve `no_enviado` con el mensaje; si falla antes de crearla, intenta borrar el PDF subido y devuelve `error`. `anularHojasPendientesDeEquipos` pasa a `anulada` (acotado a `pendiente`) las solicitudes cuyo conjunto incluye alguno de `assetIds`, enteras; las `firmada` no se tocan.

- [ ] **Step 1: Tests (fallan)** con base y Storage en memoria: (a) happy path → un PDF subido bajo `descargos/<empresa>/`, una solicitud `pendiente` con `plantilla_nombre` de `nombreSolicitud`, filas en `rrhh_solicitud_equipos` con serie/modelo congelados, correo enviado a `employees.email` y NO a `correo_personal`; (b) persona con `email` vacío → `sin_correo`, sin PDF ni solicitud; (c) segunda llamada con el mismo equipo → `ya_existia`; (d) `reenviar: true` con pendiente → la anterior queda `anulada` y hay una nueva; (e) texto de plantilla con `{{raro}}` → `error` con el nombre del marcador, sin PDF subido; (f) falla de `enviarCorreo` → `no_enviado`, la solicitud queda y se puede reenviar; (g) `anularHojasPendientesDeEquipos` anula una pendiente que cubre dos equipos al pasar solo uno y deja intacta una firmada; (h) equipo de otra empresa que la persona → se ignora.
- [ ] **Step 2:** Tests → FAIL. Implementar.
- [ ] **Step 3:** Tests → PASS. `npx tsc --noEmit`. Commit `feat(firma): orquestación de la hoja de equipos`.

---

### Task 7: Enganchar el IT Manager (automático)

**Files:**
- Modify: `lib/it-manager/actions.ts`
- Test: `lib/it-manager/actions.test.ts` (y `google-actions.test.ts` no se toca)

**Interfaces:**
- Consumes: `solicitarHojaEquipos`, `anularHojasPendientesDeEquipos`, `RespuestaHoja` (Task 6).
- Produces: `Resultado` de `actions.ts` gana `descargo?: RespuestaHoja`; la hoja se pide **después** de `revalidate()` exitoso en: `assignAsset` (cuando `employeeId !== null`), `asignarConVinculados` (con el conjunto), `confirmOnboarding` (con `assetIds`); se anulan pendientes en: `assignAsset` y `asignarConVinculados` cuando el destino es `null` o cambia de persona, y `confirmOffboarding` con `assetIds`. Cada llamada va dentro de `try/catch` y un fallo nunca cambia `success: true`.

- [ ] **Step 1: Tests (fallan).** `assignAsset(id, empleado)` devuelve `{ success: true, descargo: { estado: 'solicitado' } }` y llama a `solicitarHojaEquipos` con el id; si `solicitarHojaEquipos` lanza o devuelve `error`, el resultado sigue siendo `success: true` y la asignación quedó escrita; `assignAsset(id, null)` llama a `anularHojasPendientesDeEquipos` y no a `solicitar…`; reasignar de A a B anula antes de pedir la nueva; `confirmOnboarding` pide hoja para sus `assetIds`; `confirmOffboarding` anula. (Mockear el módulo de la Task 6.)
- [ ] **Step 2:** Tests → FAIL. Implementar los cuatro enganches.
- [ ] **Step 3:** Tests → PASS (sin fallos nuevos). Commit `feat(it-manager): la asignación pide la hoja de responsabilidad`.

---

### Task 8: Botón manual y avisos en pantalla

**Files:**
- Create: `lib/firma/hoja-equipos-actions.ts` (`'use server'`)
- Modify: `lib/firma/actions.ts` (`reenviarSolicitudFirma`: si la solicitud tiene filas en `rrhh_solicitud_equipos`, el destinatario es `employees.email`), `components/it-manager/employees-view.tsx` (sección de equipos de la persona: botón «Pedir hoja de responsabilidad» / «Reenviar»; avisos tras asignar/devolver ~líneas 447-460), `components/it-manager/assets-view.tsx` (avisos tras asignar ~líneas 210-224 y botón en el detalle del equipo asignado)
- Test: `lib/firma/hoja-equipos-actions.test.ts`, `lib/firma/actions.test.ts`

**Interfaces:**
- Produces: `export async function pedirHojaEquipos(employeeId: string, opciones?: { reenviar?: boolean }): Promise<{ ok: true; resultado: RespuestaHoja } | { ok: false; error: string }>` — exige `requireITManagerPerms()` con `perms.canEdit`, valida `idSchema`, y pide la hoja de **todos** los equipos hoy asignados a la persona (`assigned_to_id`, no retirados) llamando a `solicitarHojaEquipos`. Avisos en español por estado: `solicitado` «Se envió la hoja de responsabilidad a {correo}», `sin_correo` «La persona no tiene correo corporativo: no se pudo enviar la hoja», `no_enviado` «La hoja se creó pero el correo no salió; reenvíala desde el botón», `ya_existia` «Ya tiene una hoja pendiente o firmada».

- [ ] **Step 1: Tests (fallan).** `pedirHojaEquipos` sin `canEdit` devuelve `ok: false` y no llama a nada; con permiso llama a `solicitarHojaEquipos` con los equipos asignados; `reenviarSolicitudFirma` sobre una solicitud con filas de equipos manda al `email` corporativo aun con `correo_personal` nulo (y una solicitud sin esas filas sigue usando `correo_personal`).
- [ ] **Step 2:** Tests → FAIL. Implementar la acción, el cambio del destinatario y la UI siguiendo el patrón de avisos que ya usa cada vista (toast/mensaje del `res.error`). El botón solo se ve con `perms.canEdit`.
- [ ] **Step 3:** Tests → PASS. `npx tsc --noEmit`. Commit `feat(it-manager): botón para pedir la hoja de responsabilidad`.

---

### Task 9: Documentación y verificación punta a punta

**Files:**
- Create: `docs/operacion/hoja-equipos-editar-texto.md`
- Modify: `docs/operacion/migraciones-corridas.md` (nota si hace falta)

- [ ] **Step 1:** Escribir `hoja-equipos-editar-texto.md`: SQL para versionar el texto (insertar versión N+1 y pasar la anterior a `activa = false` en una transacción), la lista de marcadores válidos, la regla «el marcador `{{equipos}}` va solo en su párrafo», y cómo consultar qué versión firmó cada quien (`plantilla_version` de la solicitud).
- [ ] **Step 2:** Verificación en el navegador (cuando la migración esté corrida; el correo no sale mientras Resend no tenga dominio verificado, así que se comprueba hasta «la hoja se creó pero el correo no salió»): crear un equipo de prueba con condición «Nueva» y un accesorio hijo, asignarlo a Jeff Demo; comprobar en la bandeja de firmas la solicitud con el nombre `Hoja de responsabilidad — …`; poner un token conocido (SQL) y abrir `/firmar/<token>` para ver el PDF generado contra el formato de Silvia Pineda; firmar; comprobar el documento `descargo_firmado` en el expediente; devolver el equipo con otra hoja pendiente y ver que queda anulada.
- [ ] **Step 3:** Commit `docs(firma): editar el texto de la hoja de equipos`.

---

## Self-review

- **Cobertura del spec:** §5.1 → T1, T2; §5.2/5.3 → T1, T2, T4; §5.4 → T3; §5.5 → T1, T6; §5.6 → T3 (pie) y T6 (`encargadoNombre`); §5.7 automático → T7, manual → T8, cierre de ciclo → T6/T7; §5.8 destinatario corporativo → T6/T8; §5.9 permisos IT → T5/T6/T8; §5.10 reglas → T6; §6 texto → T1. Sin huecos.
- **Decisiones del plan que el spec dejaba abiertas:** (1) no hay unicidad en base para «una solicitud viva por equipo»: la garantía es el chequeo en código; una carrera entre dos asignaciones simultáneas del mismo equipo podría crear dos hojas, riesgo aceptado porque las asignaciones son manuales y la segunda se anula con «Reenviar»; (2) el nombre del encargado se resuelve por `employees.email = ctx.email` con respaldo al correo; (3) `emitir` gana el parámetro `origen` para que el correo no diga «Recursos Humanos» cuando lo pide IT.
- **Consistencia de nombres:** `EquipoHoja`/`DatosHoja`/`BloqueHoja` (T2) los usan T3 y T6; `Contexto`/`CopiaPlantilla`/`emitir` (T5) los usa T6; `RespuestaHoja`/`EstadoHoja` (T6) los usan T7 y T8.
