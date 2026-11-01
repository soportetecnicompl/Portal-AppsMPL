# C1: móvil, buscador (Ctrl+K) y campana — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el portal RRHH se use bien en un celular de 375px para aprobar y para pedir, con una vista "Pendientes", un buscador global (Ctrl+K / botón Buscar) y una campana con contador y un correo por cada solicitud nueva o resuelta.

**Architecture:** Tres PRs independientes, apilados en este orden. (1) Base móvil: la navegación de RRHH (`RrhhSidebar`) envuelve al `PortalSidebar` compartido sin tocarlo y suma una barra inferior bajo `md`; las pantallas de aprobar y pedir pasan a botones táctiles y tarjetas. (2) Buscador: módulo puro + servidor único + una server action con el guard, y un diálogo propio accesible. (3) Pendientes, campana y correo: tabla nueva `rrhh_notificaciones` (lista y rastro de correos), un cálculo en vivo del contador que reutiliza las reglas de permiso existentes, y una única `notificar(...)` llamada desde las acciones que crean y resuelven.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, zod 4, Vitest 4 + Testing Library + jsdom, Supabase (service role, sin RLS de usuario), Resend vía `lib/correo.ts`, Postgres 15 en Docker para probar la migración.

**Spec:** `docs/superpowers/specs/2026-10-16-movil-buscador-campana-design.md` (incluida la sección final "Decisiones del autor tras la revisión", que manda sobre el cuerpo cuando difieren).

## Global Constraints

- Idioma: toda la interfaz, los mensajes de error, los correos y los commits en español.
- Breakpoint móvil: `md` = 768px. Bajo `md` se oculta el menú lateral y aparece la barra inferior de 4 botones (Inicio, Pendientes con contador, Buscar, Menú). En computador "sigue todo igual, más buscador y campana".
- `components/portal-sidebar.tsx` NO cambia (lo comparte IT Manager). Ni una línea: se verifica con `git diff main -- components/portal-sidebar.tsx` vacío al cerrar cada parte.
- `lib/rrhh/menu.test.ts` fija con regex la llamada literal `menuDeAlcance(alcance, { analitica: puedeAnalitica, pulse: puedePulse, tramites: puedeTramites, misTramites: puedeMisTramites })` en `components/rrhh/sidebar.tsx` y los props `puedePulse={puedeVerResultadosPulse(perms.role)}`, `puedeTramites={puedeResolverTramites(perms.role)}`, `puedeMisTramites={puedePedirTramites(perms.role)}` en `app/portales/rrhh/layout.tsx`. Este plan los MANTIENE literales; si una tarea los tuviera que mover, actualiza el regex en el mismo commit.
- Archivos `'use server'`: solo `export async function` (y `export type`). Los helpers van en módulos con `import 'server-only'`.
- Fechas: `fechaEnHonduras()` de `@/lib/fechas`. Nada de `new Date().toISOString().slice(0, 10)` para "hoy".
- Multiempresa: toda lectura nueva de una tabla con `empresa_id` pasa por `clienteConAmbito(ambito)`; las tablas sin `empresa_id` (`rrhh_solicitudes`, `rrhh_incapacidades`) se acotan con `aplicarAlcance(q, alcance, 'employee_id')` Y se filtran en memoria por los ids de `employees` leídos con ámbito. `lib/empresas/tablas.test.ts` sigue verde.
- Buscador: tope 8 resultados por grupo, mínimo 2 caracteres, máximo 60. Nunca devuelve sueldo, motivo médico, diagnóstico, texto de constancias, asunto/descripción de trámites ni comentarios: solo nombre, tipo, estado y fechas.
- Correos: nunca sueldo, diagnóstico, motivo médico, texto de constancia ni comentario libre (`motivo`, `resolucion`, `asunto`, `descripcion`, `notas`). El de incapacidad nueva dice solo "Nueva incapacidad pendiente" + nombre + enlace; ausencias/vacaciones y trámites llevan tipo y fechas.
- Un fallo de correo NO bloquea la acción ni la fila de `rrhh_notificaciones`. Quien pide no se notifica a sí mismo. Si nadie en alcance puede resolver, va a `admin_rrhh` (de esa empresa).
- El contador es en vivo (pendientes reales); `rrhh_notificaciones` alimenta la lista de la campana y el rastro de correos.
- Pulse: se reutiliza `getRondasPendientes`; ninguna marca nueva de "ya respondió".
- Migración: `supabase/migrations/20261018000000_rrhh_notificaciones.sql` + `supabase/migrations/verificar-20261018-notificaciones.sql`; idempotente, RLS activada, anon/authenticated sin NINGÚN permiso, service_role solo select/insert/update/delete, funciones `security invoker` con `set search_path = public`; se corre a mano ANTES de desplegar el PR 3.
- Tests: `// @vitest-environment jsdom` en la primera línea de cada test de componente; tests que leen fuente tolerantes a CRLF (delimitar con `'\n'` simple o regex con `\s*`, nunca `'\n\n'`); zod 4 sin `.default()` ni `.partial()`; uuids v4 válidos (patrón `xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx`, ver `lib/rrhh/tramites/fixtures.ts`).
- Tests flaky conocidos que NO son tuyos: 4 de `lib/rrhh/edicion*`; `fechas`, `embebidos` y `boton-solo-icono` fallan solo bajo carga (reintentar aislados).
- PRs abiertos y nunca mergeados sin autorización. Antes de afirmar que CI pasa: `git worktree add --detach`, `npm ci`, `npm run lint`, `npx vitest run`, `rm -rf .next && npm run build` en el worktree limpio.

## Review Focus

1. **Consultas con caracteres raros** (`%`, `_`, `,`, `(`, comillas, acentos: "jose" debe encontrar "José"; "%" no debe encontrar todo). Se espera: búsqueda literal y sin acentos, nunca un comodín. Test en la Task 7.
2. **La misma persona como destinataria por dos caminos** (super admin con fila de acceso además, el mismo correo en mayúsculas en dos filas, jefatura que además es admin). Se espera: una sola fila y un solo correo. Test en la Task 12.
3. **Quien pide es jefatura o RRHH** (su propia cadena de mando la incluye; un admin_rrhh que pide sus vacaciones). Se espera: no se notifica a sí mismo, le llega a su propio jefe o a otro RRHH, y si no queda nadie va a `admin_rrhh` excluyéndolo. Test en la Task 12.
4. **Una lectura del contador falla** (Pulse sin migración, base en pausa, una de las tres clases da error). Se espera: el layout no se cae, el contador sale con lo que sí se pudo leer y se registra el error. Test en la Task 19.
5. **El panel "Menú" abierto en el celular al navegar o al pulsar Esc**. Se espera: se cierra al elegir un enlace, con Esc y con el fondo, y el foco vuelve al botón Menú. Test en la Task 3.

---

## Mapa de archivos

| Archivo | Parte | Responsabilidad |
|---|---|---|
| `components/ui/button.tsx` (mod) | 1 | Tamaño `tactil` (≥44px) |
| `lib/rrhh/pendientes-server.ts` (nuevo) | 1, 3 | Lo que espera a la persona (P1) y lo que le toca resolver + contador (P3) |
| `app/portales/rrhh/pendientes/page.tsx`, `components/rrhh/pendientes-view.tsx` (nuevos) | 1, 3 | La vista Pendientes |
| `components/rrhh/sidebar.tsx` (mod) | 1 | Navegación RRHH: lateral (≥md) + barra inferior (<md), una sola llamada a `menuDeAlcance` |
| `components/rrhh/barra-inferior.tsx` (nuevo) | 1, 2, 3 | Barra de 4 botones y panel Menú |
| `app/portales/rrhh/layout.tsx`, `app/layout.tsx` (mod) | 1, 2, 3 | Relleno inferior, providers, `theme-color` |
| Vistas de aprobar/pedir (mod) | 1 | Botones táctiles, tarjetas, modales con scroll |
| `lib/rrhh/buscador.ts`, `lib/rrhh/buscador-server.ts`, `lib/rrhh/buscador-actions.ts` (nuevos) | 2 | Regla pura, lecturas, endpoint |
| `components/rrhh/buscador.tsx` (nuevo) | 2 | Provider, Ctrl+K y diálogo |
| `supabase/migrations/20261018000000_rrhh_notificaciones.sql` + verificador (nuevos) | 3 | Tabla, guard de update, purga |
| `lib/rrhh/notificaciones.ts` (nuevo, puro) | 3 | Destinatarios, textos de correo, hrefs |
| `lib/rrhh/pendientes.ts` (nuevo, puro) | 3 | Qué cuenta como "por resolver" |
| `lib/rrhh/notificaciones-server.ts` (nuevo) | 3 | Candidatos, `notificar`, lista y marcado |
| `lib/rrhh/notificaciones-actions.ts` (nuevo, `'use server'`) | 3 | Contador, lista, marcar leída |
| `components/rrhh/notificaciones.tsx` (nuevo) | 3 | Provider del contador y campana |
| `lib/rrhh/guard.ts`, `lib/empresas/tablas.ts` (mod) | 3 | Exportar la composición de permisos y el vínculo; tabla nueva y exención |

---

# Parte 1 — Base móvil (PR 1, sin migración)

Rama: `feat/movil-buscador-campana` (ya existe, con el spec). Título del PR: `feat(rrhh): base móvil — barra inferior, botones táctiles y tarjetas`.

### Task 1: Botón de tamaño táctil — Parte 1 / PR 1

**Files:**
- Modify: `components/ui/button.tsx` (tipo `TamanoBoton` y `TAMANOS`)
- Test: `components/ui/button.test.tsx`

**Interfaces:**
- Produces: `TamanoBoton = 'sm' | 'md' | 'lg' | 'tactil'`; `clasesBoton({ tamano: 'tactil' })` incluye `min-h-11 px-4 text-sm`. `sm` NO cambia (lo usan decenas de vistas en computador).

- [ ] **Step 1: Write the failing test** en `components/ui/button.test.tsx`:

```tsx
it('el tamaño tactil mide al menos 44px de alto, para tocar sin errar', () => {
  render(<Button tamano="tactil">Aprobar</Button>)
  expect(screen.getByRole('button')).toHaveClass('min-h-11', 'px-4', 'text-sm')
})
it('sm sigue igual (computador)', () => {
  render(<Button tamano="sm">X</Button>)
  expect(screen.getByRole('button')).toHaveClass('px-3', 'py-1.5', 'text-xs')
})
```

- [ ] **Step 2: Run** `npx vitest run components/ui/button.test.tsx` — Expected: FAIL (error de tipo/clase `min-h-11` ausente).
- [ ] **Step 3: Implement** — agregar `'tactil'` a `TamanoBoton` y `tactil: 'min-h-11 px-4 py-2 text-sm'` a `TAMANOS`, con un comentario de una línea: botón de acción en pantallas que se usan desde el celular.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add components/ui/button.tsx components/ui/button.test.tsx
git commit -m "feat(ui): tamaño de botón táctil de 44px"
```

### Task 2: Lo que espera a la persona, en un módulo, y la página Pendientes — Parte 1 / PR 1

La página existe desde el PR 1 para que el botón "Pendientes" de la barra no lleve a un 404; en la Parte 3 se le suma "Por resolver".

**Files:**
- Create: `lib/rrhh/pendientes-server.ts`
- Modify: `app/portales/rrhh/inicio/page.tsx:74-125` (reemplaza las cinco lecturas que solo alimentan `pendientesDe` por la función nueva)
- Create: `app/portales/rrhh/pendientes/page.tsx`, `components/rrhh/pendientes-view.tsx`
- Test: `lib/rrhh/pendientes-server.test.ts`, `components/rrhh/pendientes-view.test.tsx`

**Interfaces:**
- Consumes: `pendientesDe` y `Pendiente` de `lib/rrhh/tablero.ts`; `getSolicitudes(alcance, { employeeId })` (`lib/rrhh/solicitudes.ts`); `getIncapacidadesDe(alcance, employeeId)`; `getContratosPendientesDeFirma(alcance, employeeId)`; `getMisAutoevaluaciones(employeeId)`; `getRondasPendientes(ambito, employeeId, hoy)`; `fechaCorta` de `@/lib/formato`.
- Produces:
  - `getMisPendientes(ctx: { ambito: Ambito; alcance: Alcance }, employeeId: string, hoy: string): Promise<Pendiente[]>` — exactamente lo que hoy arma `inicio/page.tsx` (mismos filtros: autoevaluaciones `!enviada`; Pulse con `fechaCorta(\`${cierra}T12:00:00Z\`)`), y si `getRondasPendientes` lanza, `console.error` y sigue sin Pulse.
  - `PendientesView({ porResolver, mios }: { porResolver: PendienteDeResolver[] | null; mios: Pendiente[] })` — en la Parte 1 la página pasa `porResolver={null}`, que oculta esa sección. (`PendienteDeResolver` lo define la Task 13; en esta tarea declara la prop como `readonly { clave: string; etiqueta: string; persona: string; detalle: string; href: string }[] | null` y la Task 13 la reemplaza por el tipo importado.)

- [ ] **Step 1: Write the failing tests.** `lib/rrhh/pendientes-server.test.ts` mockea los seis módulos de lectura con `vi.mock` y afirma:
  - `it('arma los pendientes con las mismas reglas del Inicio')`: una solicitud `pendiente`, una incapacidad `reportada`, una autoevaluación `enviada: true` y otra `false`, una ronda con `cierra: '2026-10-20'` → claves `['solicitud:…', 'incapacidad:…', 'autoevaluacion:<la no enviada>', 'pulse:…']` (en cualquier orden con `expect.arrayContaining` y `toHaveLength(4)`).
  - `it('si el Pulse falla, devuelve el resto y registra el error')`: `getRondasPendientes` rechaza → resultado sin claves `pulse:` y `console.error` llamado una vez.
  - `components/rrhh/pendientes-view.test.tsx` (jsdom): con `porResolver={null}` no existe el encabezado "Por resolver"; cada `Pendiente` es un enlace con su `etiqueta` y su `href`; lista vacía → texto "No tenés nada pendiente.".
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/pendientes-server.test.ts components/rrhh/pendientes-view.test.tsx` — Expected: FAIL (módulos inexistentes).
- [ ] **Step 3: Implement** `getMisPendientes` (`import 'server-only'`, un `Promise.all`), `PendientesView` (tarjetas `li` con enlace de alto ≥44px, `min-h-11`) y la página: `requireRrhhPerms()`, `miColaboradorId(email)`; sin vínculo muestra el mismo aviso que Inicio ("Tu usuario no está vinculado…"); con vínculo, `getMisPendientes(ctx, id, fechaEnHonduras())`. `<Migaja />` y `<h1>Pendientes</h1>`. `inicio/page.tsx` usa `getMisPendientes` y deja de importar lo que ya no usa.
- [ ] **Step 4: Run** los dos tests y `npx vitest run lib/rrhh/menu.test.ts lib/rrhh/tablero.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/pendientes-server.ts lib/rrhh/pendientes-server.test.ts app/portales/rrhh/inicio/page.tsx app/portales/rrhh/pendientes components/rrhh/pendientes-view.tsx components/rrhh/pendientes-view.test.tsx
git commit -m "feat(rrhh): página Pendientes con lo que espera a la persona"
```

### Task 3: Navegación móvil — barra inferior y panel Menú — Parte 1 / PR 1

**Files:**
- Modify: `components/rrhh/sidebar.tsx`
- Create: `components/rrhh/barra-inferior.tsx`
- Modify: `app/portales/rrhh/layout.tsx:54-56` (solo clases del contenedor y de `<main>`; los props de `<RrhhSidebar …/>` no cambian)
- Modify: `app/layout.tsx` (export `viewport`)
- Test: `components/rrhh/barra-inferior.test.tsx`, `lib/rrhh/shell-movil.test.ts`

**Interfaces:**
- Consumes: `PortalSidebar`, `SeccionMenu` (sin cambios); `menuDeAlcance`.
- Produces:
  - En `sidebar.tsx`: `export function seccionesDelMenu(p: { alcance: TipoAlcance; puedeAnalitica: boolean; puedePulse: boolean; puedeTramites: boolean; puedeMisTramites: boolean }): SeccionMenu[]` — contiene la llamada literal a `menuDeAlcance(alcance, { analitica: puedeAnalitica, pulse: puedePulse, tramites: puedeTramites, misTramites: puedeMisTramites })` (destructurar `p` con esos nombres) y el mapeo de iconos que hoy está en `RrhhSidebar`. Es la ÚNICA llamada a `menuDeAlcance` en `components/`.
  - `RrhhSidebar` (mismos props que hoy) renderiza `<div className="hidden md:flex"><PortalSidebar …/></div>` y `<BarraInferiorRrhh secciones={secciones} />`.
  - `BarraInferiorRrhh({ secciones }: { secciones: SeccionMenu[] })` — `md:hidden`, `fixed inset-x-0 bottom-0`, `pb-[env(safe-area-inset-bottom)]`, `<nav aria-label="Navegación principal">`. Botones: Inicio → `/portales/rrhh` (la raíz ya redirige a la portada de cada rol), Pendientes → `/portales/rrhh/pendientes`, Menú (botón `aria-haspopup="dialog"`, `aria-expanded`). El botón Buscar lo agrega la Task 10 y el contador la Task 20. Cada botón ≥44px, con ícono y texto. `aria-current="page"` en el activo (misma regla de raíz exacta que `PortalSidebar`).
  - Panel Menú: `role="dialog" aria-modal="true" aria-label="Menú de Recursos Humanos"`, hoja desde abajo con `max-h-[85vh] overflow-y-auto`, títulos de sección y enlaces de `secciones` (cada uno `min-h-11`), y al final "Volver al portal" → `/portales`. Se cierra al elegir un enlace, con Esc, con el fondo y con un botón "Cerrar"; al cerrar, el foco vuelve al botón Menú.
  - `app/layout.tsx`: `export const viewport: Viewport = { themeColor: '#2b2e70' }` (el `--blue-100` de `app/globals.css`).

- [ ] **Step 1: Write the failing tests.** `components/rrhh/barra-inferior.test.tsx` (jsdom; `vi.mock('next/navigation', () => ({ usePathname: () => m.ruta }))`; secciones de prueba con dos secciones y tres ítems usando un ícono de lucide):
  - `it('tiene Inicio, Pendientes y Menú, cada uno con nombre')` — `getByRole('link', { name: 'Inicio' })` con `href="/portales/rrhh"`, `getByRole('link', { name: /Pendientes/ })` con `href="/portales/rrhh/pendientes"`, `getByRole('button', { name: 'Menú' })`.
  - `it('Menú abre un diálogo con las entradas de las secciones y Volver al portal')` — tras clic, `getByRole('dialog', { name: 'Menú de Recursos Humanos' })` contiene los tres ítems y un enlace a `/portales`.
  - `it('se cierra con Esc y el foco vuelve al botón Menú')` — `user.keyboard('{Escape}')` → `queryByRole('dialog')` es null y `document.activeElement` es el botón Menú. (Review Focus 5)
  - `it('se cierra al elegir un enlace')` — clic en un ítem → sin diálogo. (Review Focus 5)
  - `it('marca la página actual')` — `m.ruta = '/portales/rrhh/pendientes'` → el enlace Pendientes tiene `aria-current="page"` e Inicio no.
  - `lib/rrhh/shell-movil.test.ts` (node, lee fuente con `readFileSync`, regex con `\s*`):
    - `it('el menú lateral de RRHH se oculta bajo md y PortalSidebar no se toca')` — `sidebar.tsx` contiene `/className="hidden md:flex"/` y `<BarraInferiorRrhh`; `components/portal-sidebar.tsx` NO contiene `md:hidden` ni `BarraInferior`.
    - `it('hay una sola llamada a menuDeAlcance en components/')` — recorre `components/**/*.tsx` y cuenta `menuDeAlcance(`: exactamente 1, en `components/rrhh/sidebar.tsx`.
    - `it('el layout raíz declara theme-color')` — `app/layout.tsx` matchea `/themeColor:\s*['"]#2b2e70['"]/`.
    - `it('el contenido de RRHH deja lugar a la barra inferior')` — `app/portales/rrhh/layout.tsx` matchea `/<main[^>]*pb-\[/` y `/md:pb-0/`.
- [ ] **Step 2: Run** `npx vitest run components/rrhh/barra-inferior.test.tsx lib/rrhh/shell-movil.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** según Interfaces. En el layout: `<main className="flex-1 overflow-y-auto flex flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">`; el `<RrhhSidebar …/>` queda con los MISMOS props literales. El docstring de `RrhhSidebar` dice que ahora es "la navegación de RRHH" y por qué la barra vive acá (una sola fuente del menú, y el layout no cambia sus props fijados por test).
- [ ] **Step 4: Run** `npx vitest run components/rrhh/barra-inferior.test.tsx lib/rrhh/shell-movil.test.ts lib/rrhh/menu.test.ts components/portal-sidebar.test.tsx` — Expected: PASS (menu.test sin tocar).
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/sidebar.tsx components/rrhh/barra-inferior.tsx components/rrhh/barra-inferior.test.tsx lib/rrhh/shell-movil.test.ts app/portales/rrhh/layout.tsx app/layout.tsx
git commit -m "feat(rrhh): barra inferior y panel Menú en el celular"
```

### Task 4: Solicitudes e incapacidades — aprobar sin error de toque — Parte 1 / PR 1

**Files:**
- Modify: `components/rrhh/solicitudes-view.tsx` (fila: `:366-408`; modal de resolver: `:457-490`; `min-w-[16rem]` en `:181` y `min-w-[12rem]` en `:285`)
- Modify: `components/rrhh/modal-editar-solicitud.tsx:79-81` (contenedor interno con `max-h-[90vh] overflow-y-auto`)
- Modify: `components/rrhh/incapacidades-view.tsx` (acciones `:693-735`; `min-w-[16rem]` en `:717`)
- Test: `components/rrhh/solicitudes-view.test.tsx`, `components/rrhh/incapacidades-view.test.tsx` (nuevos)

**Interfaces:**
- Consumes: `Button` con `tamano="tactil"` (Task 1).
- Produces: en cada fila pendiente, los botones "Aprobar" y "Rechazar" (solicitudes) y "Confirmar y registrar los días" / "Anular" (incapacidades) son `<Button tamano="tactil">` CON TEXTO visible (el ícono se conserva), separados por `gap-3`, y en móvil van en su propia línea (`basis-full md:basis-auto` en el contenedor). Se conservan los `aria-label` actuales (`Aprobar la solicitud de ${s.colaborador}`…). Editar y Comentarios siguen siendo íconos, pero con `min-h-11 min-w-11` y fuera del grupo Aprobar/Rechazar. Los `min-w-[…rem]` pasan a `min-w-0 basis-full sm:basis-auto`. Todo modal de estos archivos: contenedor interno `max-h-[90vh] overflow-y-auto`.

- [ ] **Step 1: Write the failing tests** (jsdom; `vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))`; `vi.mock` de `@/lib/rrhh/solicitudes-actions`, `@/lib/rrhh/avisos-actions`, `@/lib/rrhh/incapacidades-actions` y de cualquier otra acción que el archivo importe, con `vi.fn()`; props mínimas con una función `props(extra)` según la interfaz `Props` de cada vista; uuids v4):
  - `it('la pendiente de otra persona muestra Aprobar y Rechazar con texto y de 44px')` — `getByRole('button', { name: 'Aprobar la solicitud de Ana Pérez' })` tiene texto "Aprobar" y clase `min-h-11`; lo mismo para Rechazar.
  - `it('Aprobar y Rechazar no están pegados')` — su contenedor común tiene la clase `gap-3`.
  - `it('la propia no muestra Aprobar')` — `solicitante_email === miEmail` → no existe el botón Aprobar.
  - `it('el diálogo de resolver se desplaza por dentro')` — clic en Aprobar → el hijo de `role="dialog"` tiene `max-h-[90vh]` y `overflow-y-auto`.
  - Incapacidades: `it('Confirmar y Anular son táctiles y con texto')` sobre una `reportada` con `puedeEditar` en true.
- [ ] **Step 2: Run** `npx vitest run components/rrhh/solicitudes-view.test.tsx components/rrhh/incapacidades-view.test.tsx` — Expected: FAIL (clases ausentes).
- [ ] **Step 3: Implement** los cambios de clases y de botones descritos. Sin cambios de lógica: la visibilidad sigue saliendo de `puedeAccionar` / `puedeEditarSolicitud` / `puedeEditarIncapacidad`.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/solicitudes-view.tsx components/rrhh/modal-editar-solicitud.tsx components/rrhh/incapacidades-view.tsx components/rrhh/solicitudes-view.test.tsx components/rrhh/incapacidades-view.test.tsx
git commit -m "feat(rrhh): aprobar solicitudes e incapacidades desde el celular sin error de toque"
```

### Task 5: Trámites — bandeja, Mis trámites y Nuevo trámite táctiles — Parte 1 / PR 1

**Files:**
- Modify: `components/rrhh/tramites/bandeja-tramites-view.tsx` (botones `:250-282` y `:323-327`)
- Modify: `components/rrhh/tramites/mis-tramites-view.tsx:157-165`
- Modify: `components/rrhh/tramites/nuevo-tramite-form.tsx:169,230-231`
- Test: `components/rrhh/tramites/bandeja-tramites-view.test.tsx`, `components/rrhh/tramites/mis-tramites-view.test.tsx` (existentes; se agregan casos)

**Interfaces:**
- Consumes: `tamano="tactil"`.
- Produces: todo `<Button tamano="sm">` de esos tres archivos pasa a `tamano="tactil"`; los grupos de acciones con `flex flex-wrap gap-3`; en la bandeja, Aprobar y Rechazar quedan como primer y último botón del grupo (Vista previa entre ellos, o en otra línea), nunca adyacentes en móvil. Los dos botones del formulario (Volver / Enviar a RRHH) son `tactil` y en móvil ocupan el ancho (`w-full sm:w-auto`). Los nombres accesibles actuales no cambian (los tests existentes los usan).

- [ ] **Step 1: Write the failing tests** (en los archivos existentes, reutilizando sus fábricas):
  - Bandeja: `it('Aprobar y Rechazar miden 44px y no son vecinos')` — ambos con `min-h-11`; `Aprobar.nextElementSibling !== Rechazar`.
  - Mis trámites: `it('Cancelar y Descargar son táctiles')` — `min-h-11`.
  - Nuevo trámite (dentro de `mis-tramites-view.test.tsx`, donde ya se abre el formulario): `it('Enviar a RRHH ocupa el ancho en el celular')` — clases `min-h-11` y `w-full`.
- [ ] **Step 2: Run** `npx vitest run components/rrhh/tramites` — Expected: FAIL los nuevos, PASS los viejos.
- [ ] **Step 3: Implement** los cambios de tamaño y de orden.
- [ ] **Step 4: Run** `npx vitest run components/rrhh/tramites` — Expected: PASS todo.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/tramites
git commit -m "feat(rrhh): trámites con botones táctiles en el celular"
```

### Task 6: Mis vacaciones en tarjetas bajo md — Parte 1 / PR 1

**Files:**
- Modify: `components/rrhh/mis-vacaciones-view.tsx:95-130` (la tabla de períodos con `min-w-[34rem]`)
- Test: `components/rrhh/mis-vacaciones-view.test.tsx` (nuevo)

**Interfaces:**
- Produces: la `<section>` con la tabla gana `hidden md:block`; al lado, `<ul className="md:hidden">` con una tarjeta por período con los MISMOS datos que la fila (número de período, días, vencimiento y la marca de vencido). Las acciones de la pantalla (pedir vacaciones, el enlace con `clasesBoton`) pasan a `tamano: 'tactil'`. Ninguna otra tabla del portal cambia (spec: el resto conserva scroll horizontal).

- [ ] **Step 1: Write the failing test** (jsdom; props mínimas con un `saldo` de dos períodos, uno `vencido_total`):
  - `it('en el celular cada período es una tarjeta con los mismos datos')` — `getAllByRole('listitem')` dentro de la lista `md:hidden` da 2; cada una contiene el número de período y los días que muestra la fila de la tabla.
  - `it('la tabla queda para el computador')` — el ancestro `section` de la tabla tiene `hidden` y `md:block`.
- [ ] **Step 2: Run** `npx vitest run components/rrhh/mis-vacaciones-view.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** la lista de tarjetas, sacando el contenido de una fila a un componente local `PeriodoTarjeta` para no duplicar el formato de cada celda (las dos vistas consumen la misma función de formato).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/mis-vacaciones-view.tsx components/rrhh/mis-vacaciones-view.test.tsx
git commit -m "feat(rrhh): Mis vacaciones en tarjetas en el celular"
```

### Cierre de la Parte 1

- [ ] `git diff main -- components/portal-sidebar.tsx` → vacío.
- [ ] `npm run lint` → 0 problemas; `npx vitest run` → verde salvo los flaky conocidos.
- [ ] Worktree limpio (`git worktree add --detach ../c1-p1 HEAD`, `npm ci`, `rm -rf .next && npm run build`) → build OK.
- [ ] Recorrido en el navegador a 375px (`resize_window` preset `mobile`) y a escritorio: barra inferior visible solo en móvil, menú lateral igual que antes en computador, IT Manager sin cambios. Anotar en el PR que no hubo prueba en dispositivo real.
- [ ] Abrir el PR 1 (no mergear).

---

# Parte 2 — Buscador (PR 2, sin migración)

Rama: `feat/rrhh-buscador`, desde la rama del PR 1. Título: `feat(rrhh): buscador global con Ctrl+K`.

Los tests de servidor de esta parte usan el doble de `lib/rrhh/pulse/doble-supabase.ts` (`vi.mock('@/lib/supabase/server', …)` + `doble.lecturas.set(tabla, { data, error: null })`): el doble IGNORA los filtros, así que una fila ajena solo queda fuera si el código la filtra en memoria. Eso es justo lo que prueban los tests de seguridad.

### Task 7: La regla pura del buscador — Parte 2 / PR 2

**Files:**
- Create: `lib/rrhh/buscador.ts`
- Modify: `lib/rrhh/menu.ts` (agrega `opcionesDeRol`)
- Test: `lib/rrhh/buscador.test.ts`, `lib/rrhh/menu.test.ts` (un caso nuevo)

**Interfaces:**
- Consumes: `menuDeAlcance`, `SeccionMenuRrhh`, `TipoAlcance`; `puedeVerAnalitica`, `puedeVerResultadosPulse`, `puedeResolverTramites`, `puedePedirTramites` y `RrhhRole` de `./permissions`.
- Produces:
  - `export const TOPE_POR_GRUPO = 8`, `export const MIN_CONSULTA = 2`, `export const MAX_CONSULTA = 60`.
  - `export function normalizarConsulta(crudo: string): string | null` — `trim`, colapsa espacios, `null` si tiene menos de `MIN_CONSULTA` caracteres; recorta a `MAX_CONSULTA`.
  - `export function plegar(texto: string): string` — minúsculas y sin diacríticos (`normalize('NFD')` + quitar `\p{M}`).
  - `export function coincide(texto: string, consulta: string): boolean` — cada palabra de `plegar(consulta)` aparece como subcadena LITERAL de `plegar(texto)` (`includes`, nunca RegExp ni `ilike`).
  - `export type GrupoBusqueda = 'pantallas' | 'personas' | 'solicitudes'`
  - `export interface ResultadoBusqueda { grupo: GrupoBusqueda; clave: string; titulo: string; detalle: string; href: string }`
  - `export interface ResultadosBusqueda { pantallas: ResultadoBusqueda[]; personas: ResultadoBusqueda[]; solicitudes: ResultadoBusqueda[] }`
  - `export function pantallasQueCoinciden(secciones: readonly SeccionMenuRrhh[], consulta: string): ResultadoBusqueda[]` — por `label` o título de sección; `detalle` = título de la sección; tope `TOPE_POR_GRUPO`.
  - `export function topar<T>(lista: readonly T[]): T[]` — los primeros `TOPE_POR_GRUPO`.
  - En `menu.ts`: `export function opcionesDeRol(role: RrhhRole): OpcionesMenu` → `{ analitica: puedeVerAnalitica(role), pulse: puedeVerResultadosPulse(role), tramites: puedeResolverTramites(role), misTramites: puedePedirTramites(role) }`. El layout NO la usa (sus props siguen literales por el test); la usa el servidor del buscador, y un test fija que dicen lo mismo.

- [ ] **Step 1: Write the failing tests** en `lib/rrhh/buscador.test.ts`:

```ts
it('menos de 2 caracteres no busca', () => {
  expect(normalizarConsulta(' a ')).toBeNull()
  expect(normalizarConsulta('ab')).toBe('ab')
})
it('recorta a 60', () => expect(normalizarConsulta('x'.repeat(80))!.length).toBe(60))
it('sin acentos ni mayúsculas: "jose" encuentra a "José Núñez"', () => {
  expect(coincide('José Núñez', 'jose nu')).toBe(true)
})
it('los comodines son texto literal (Review Focus 1)', () => {
  expect(coincide('Ana Pérez', '%')).toBe(false)
  expect(coincide('Ana Pérez', '_a')).toBe(false)
  expect(coincide('100% remoto', '0%')).toBe(true)
  expect(coincide('Ana (MPL)', '(mpl')).toBe(true)
  expect(coincide('Ana, Pérez', 'a,')).toBe(true)
})
it('pantallas: solo las del menú de quien busca', () => {
  const r = pantallasQueCoinciden(menuDeAlcance('propio'), 'catal')
  expect(r).toEqual([])
  expect(pantallasQueCoinciden(menuDeAlcance('todos'), 'catal')[0]).toMatchObject({ href: '/portales/rrhh/catalogos', grupo: 'pantallas' })
})
it('topa en 8', () => expect(topar(Array.from({ length: 12 }, (_, i) => i))).toHaveLength(8))
```

  En `lib/rrhh/menu.test.ts`: `it('opcionesDeRol dice lo mismo que el layout para cada rol')` — para los cinco roles, `opcionesDeRol(r)` igual a `{ analitica: puedeVerAnalitica(r), pulse: puedeVerResultadosPulse(r), tramites: puedeResolverTramites(r), misTramites: puedePedirTramites(r) }`.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/buscador.test.ts lib/rrhh/menu.test.ts` — Expected: FAIL (módulo y función inexistentes).
- [ ] **Step 3: Implement** según Interfaces (`lib/rrhh/buscador.ts` es puro: sin `server-only`, sin React).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/buscador.ts lib/rrhh/buscador.test.ts lib/rrhh/menu.ts lib/rrhh/menu.test.ts
git commit -m "feat(rrhh): regla pura del buscador"
```

### Task 8: Las lecturas del buscador, sin fugas — Parte 2 / PR 2

**Files:**
- Create: `lib/rrhh/padron-visible-server.ts` (lo reusa la Parte 3)
- Create: `lib/rrhh/buscador-server.ts`
- Test: `lib/rrhh/buscador-server.test.ts` (cubre también el padrón visible)

**Interfaces:**
- Produces también: `export async function leerPadronVisible(ambito: Ambito, alcance: Alcance): Promise<Map<string, { nombre: string; empresaId: string }>>` en `lib/rrhh/padron-visible-server.ts` (`import 'server-only'`): la lectura de `employees` descrita abajo, con su filtro en memoria. Es la única definición de "a quién ve esta persona" para las tablas sin `empresa_id`.
- Consumes: Task 7; `clienteConAmbito`; `aplicarAlcance`, `alcanzaA`, `type Alcance`; `alcanzaAEmpresa`, `type Ambito`; `getDirectorio(ambito, miEmail)` (`lib/rrhh/directorio-server.ts`); `puedeVerTramite`, `type ActorTramite` (`lib/rrhh/tramites/estados.ts`); `TIPO_TRAMITE_META`, `ESTADO_TRAMITE_META` (`lib/rrhh/tramites/tipos.ts`); `metaTipoAusencia`, `ESTADO_SOLICITUD_META` (`lib/rrhh/estados-solicitud.ts`); `fechaEnHonduras`.
- Produces: `export async function buscarEnRrhh(ctx: Pick<ContextoRrhh, 'email' | 'perms' | 'alcance' | 'ambito'>, miEmployeeId: string | null, consulta: string): Promise<ResultadosBusqueda>` (`import 'server-only'`). `consulta` ya viene normalizada. Las columnas que pide, EXACTAS (constantes del módulo, y el test las fija):
  - `employees`: `'id,first_name,last_name,empresa_id'` — por `clienteConAmbito(ambito).tabla(…)` con `aplicarAlcance(q, alcance, 'id')`, `.order('id')` y páginas con `.range()` de 1000 hasta una página corta (el `max_rows` de PostgREST). Filtro en memoria: `alcanzaAEmpresa(ambito, e.empresa_id) && alcanzaA(alcance, e.id)`. Es `leerPadronVisible`, y sus ids acotan las otras dos tablas.
  - `rrhh_solicitudes`: `'id,employee_id,tipo,estado,desde,hasta'` — `aplicarAlcance(…, 'employee_id')`, `.order('created_at', { ascending: false })`, `.limit(1000)`; en memoria solo las de un `employee_id` del padrón visible.
  - `rrhh_incapacidades`: `'id,employee_id,estado,desde,hasta'` — igual. Ni `tipo`, ni `diagnostico`, ni `medico`, ni `notas`.
  - `rrhh_tramites`: `'id,empresa_id,employee_id,tipo,estado,numero,created_at'` por `clienteConAmbito`; en memoria `alcanzaAEmpresa` y `puedeVerTramite(t, { employeeId: miEmployeeId, role: perms.role })`.
  - Personas: con alcance `'propio'` salen de `getDirectorio(ambito, email)` (lo que ya ve en el Directorio) con `href: '/portales/rrhh/directorio'`; con otro alcance, del padrón visible con `href: \`/portales/rrhh/colaboradores/${id}\``. `titulo` = nombre y apellido, `detalle` = '' (ni puesto ni correo).
  - Solicitudes (grupo `'solicitudes'`, que junta las tres clases): se busca por nombre de la persona y por la etiqueta del tipo. Solicitud: `titulo` = `${nombre} · ${metaTipoAusencia(tipo).label}`, `detalle` = `${estado} · ${desde} al ${hasta}`, `href` = `'/portales/rrhh/mis-vacaciones'` si `alcance.tipo === 'propio'`, si no `'/portales/rrhh/vacaciones'`. Incapacidad: `titulo` = `${nombre} · Incapacidad` (sin tipo), mismo `detalle`, `href` = `'/portales/rrhh/incapacidades'`. Trámite: `titulo` = `${nombre} · ${TIPO_TRAMITE_META[tipo].label}`, `detalle` = `${estado} · ${numero ?? 's/n'} · pedido el ${fechaEnHonduras(new Date(created_at))}`, se busca también por `numero`; `href` = `'/portales/rrhh/tramites'` si `puedeResolverTramites(role)`, si no `'/portales/rrhh/mis-tramites'`. El `estado` se escribe con la etiqueta de `ESTADO_SOLICITUD_META` / `ESTADO_TRAMITE_META` (las incapacidades con el estado tal cual: reportada, registrada, anulada).
  - Cada grupo con `topar`; un grupo que falla al leer se devuelve vacío y se registra con `console.error` (no tumba los otros).

- [ ] **Step 1: Write the failing tests** (ámbito `ambitoUna(EMP)` de `lib/rrhh/tramites/fixtures.ts`; alcances con `alcanceTodos()`, `alcanceEquipo([ANA])`, `alcancePropio(ANA)`):
  - `it('nunca pide columnas sensibles')` — tras buscar con alcance `todos`, ninguna `doble.anotaciones[i].columnas` matchea `/salar|sueldo|compens|diagnost|medico|notas|motivo|resolucion|asunto|descripcion|datos|texto|cuerpo/`.
  - `it('no cruza empresas aunque la base devuelva una fila ajena')` — `employees` devuelve a ANA (EMP) y a BETO (`EMP_AISA`); `rrhh_tramites` uno de cada empresa → ni BETO ni su trámite aparecen.
  - `it('una jefatura no ve personas ni solicitudes fuera de su equipo')` — alcance `equipo([ANA])`, filas de ANA y BETO en las tres tablas → solo ANA.
  - `it('quien no resuelve trámites no ve los ajenos')` — rol `colaborador`, `miEmployeeId = ANA`, trámites de ANA y BETO → solo el de ANA, con `href` `/portales/rrhh/mis-tramites`.
  - `it('la incapacidad sale sin tipo')` — el `titulo` es `'Ana Pérez · Incapacidad'`.
  - `it('el alcance propio busca personas en el Directorio')` — con `getDirectorio` mockeado, los resultados de personas tienen `href` `/portales/rrhh/directorio`.
  - `it('topa cada grupo en 8')` — 12 solicitudes que coinciden → 8.
  - `it('el padrón visible se lee por páginas: nadie se pierde pasado el max_rows')` — 1500 empleados cargados en el doble (que recorta en `MAX_FILAS_DOBLE` y respeta `range`) → `leerPadronVisible` devuelve 1500 y hubo al menos dos lecturas con `range`.
  - `it('un grupo que falla no tumba a los demás')` — `rrhh_tramites` con `error` → pantallas y personas igual con datos.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/buscador-server.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** según Interfaces. Las pantallas salen de `pantallasQueCoinciden(menuDeAlcance(alcance.tipo, opcionesDeRol(perms.role)), consulta)`.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/buscador-server.test.ts lib/empresas/tablas.test.ts` — Expected: PASS (ningún `.from('<tabla de tenant>')` directo nuevo).
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/padron-visible-server.ts lib/rrhh/buscador-server.ts lib/rrhh/buscador-server.test.ts
git commit -m "feat(rrhh): lecturas del buscador acotadas por empresa y alcance"
```

### Task 9: El endpoint del buscador — Parte 2 / PR 2

**Files:**
- Create: `lib/rrhh/buscador-actions.ts`
- Test: `lib/rrhh/buscador-actions.test.ts`

**Interfaces:**
- Consumes: `requireRrhhPerms`, `miColaboradorId`, `ErrorRrhh` (`lib/rrhh/guard.ts`); `normalizarConsulta`; `buscarEnRrhh`.
- Produces: `'use server'` con UNA exportación: `export async function buscarRrhh(consulta: unknown): Promise<{ ok: true; resultados: ResultadosBusqueda } | { ok: false; error: string }>`. Valida con `z.string().max(200)` (zod 4, sin `.default()`); si `normalizarConsulta` da `null`, devuelve `{ ok: true, resultados: { pantallas: [], personas: [], solicitudes: [] } }` sin llamar al guard ni a la base. Un `ErrorRrhh` del guard → `{ ok: false, error: 'No tenés acceso al buscador de Recursos Humanos' }`; otro error se relanza.

- [ ] **Step 1: Write the failing tests** (mock del guard como en `lib/rrhh/tramites/admin-actions.test.ts`, y de `./buscador-server`):
  - `it('con menos de 2 caracteres no busca')` — `buscarRrhh('a')` → grupos vacíos y `buscarEnRrhh` no se llamó.
  - `it('rechaza lo que no es texto')` — `buscarRrhh({ q: 'x' })` y `buscarRrhh(42)` → `ok: false`.
  - `it('sin acceso no busca')` — el guard lanza `new ErrorRrhh('sin_acceso', '…')` → `ok: false` y `buscarEnRrhh` no se llamó.
  - `it('pasa la sesión del guard, nunca un parámetro')` — `buscarEnRrhh` recibe el `email`, `alcance` y `ambito` del guard y el id de `miColaboradorId`.
  - `it('el archivo solo exporta funciones async')` — lee el fuente; cada línea que empieza con `export ` empieza con `export async function ` (separar por `/\r?\n/`).
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/buscador-actions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/buscador-actions.ts lib/rrhh/buscador-actions.test.ts
git commit -m "feat(rrhh): server action del buscador con el guard de RRHH"
```

### Task 10: El cuadro de búsqueda, Ctrl+K y el botón Buscar — Parte 2 / PR 2

Sin librería nueva: diálogo propio con el patrón combobox.

**Files:**
- Create: `components/rrhh/buscador.tsx`
- Modify: `app/portales/rrhh/layout.tsx` (envuelve el contenido de `PermisosProvider` con `<BuscadorProvider>`; agrega `<BotonBuscarEscritorio />` arriba de `<FranjaEmpresa>` dentro de `<main>`; los props de `<RrhhSidebar …/>` siguen literales)
- Modify: `components/rrhh/barra-inferior.tsx` (botón Buscar cuando hay provider)
- Test: `components/rrhh/buscador.test.tsx`, `components/rrhh/barra-inferior.test.tsx`

**Interfaces:**
- Consumes: `buscarRrhh` (Task 9), `MIN_CONSULTA`, `ResultadosBusqueda`; `useRouter` de `next/navigation`.
- Produces (`'use client'`):
  - `BuscadorProvider({ children })` — dueño del estado `abierto`; escucha `keydown` en `window`: `(e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'` → `preventDefault()` y abre. Renderiza `<DialogoBuscador>` cuando está abierto.
  - `useBuscador(): { abrir(): void } | null` — `null` fuera del provider (así la barra del PR 1 sigue funcionando sin él).
  - `BotonBuscarEscritorio()` — `hidden md:flex`, texto "Buscar" y `<kbd>Ctrl K</kbd>`, alineado a la derecha.
  - `DialogoBuscador({ onCerrar }: { onCerrar(): void })` — `role="dialog" aria-modal="true" aria-label="Buscar en Recursos Humanos"`; `<input role="combobox" aria-expanded aria-controls aria-activedescendant aria-autocomplete="list">`; `<ul role="listbox">` con tres grupos (`role="group"` + `aria-label` "Pantallas", "Personas", "Solicitudes y trámites"; un grupo vacío no se muestra) y opciones `role="option"`. Debounce de 250 ms; con menos de `MIN_CONSULTA` caracteres, el texto "Escribí al menos 2 letras." y sin llamar al servidor; sin resultados, "Nada coincide con «…»."; con `ok: false`, el mensaje de error. Teclado: ↓/↑ mueven la opción activa (circular), Enter navega con `router.push(href)` y cierra, Esc cierra. Al abrir, foco en el input; al cerrar, el foco vuelve a quien lo abrió. En móvil ocupa la pantalla (`inset-0 md:inset-auto md:top-20 md:max-w-xl md:mx-auto`, lista con `max-h-[70vh] overflow-y-auto`), opciones `min-h-11`. Una respuesta que llega cuando la consulta ya cambió se descarta.
  - Barra inferior: si `useBuscador()` no es `null`, botón "Buscar" entre Pendientes y Menú que llama `abrir()`.

- [ ] **Step 1: Write the failing tests** (jsdom; `vi.useFakeTimers({ shouldAdvanceTime: true })`; `vi.mock('@/lib/rrhh/buscador-actions', () => ({ buscarRrhh: m.buscar }))`; `vi.mock('next/navigation', …)` con `useRouter` → `{ push: m.push }` y `usePathname`):
  - `it('Ctrl+K abre el cuadro con el foco en el campo')` y `it('Cmd+K también')`.
  - `it('con una letra no llama al servidor')` — escribe "a", avanza 300 ms → `m.buscar` no llamado y se ve "Escribí al menos 2 letras.".
  - `it('muestra los grupos y Enter navega')` — `m.buscar` resuelve un resultado por grupo; `↓` dos veces activa la segunda opción (`aria-activedescendant` apunta a ella); Enter → `m.push` con su `href` y el diálogo se cierra.
  - `it('Esc cierra y devuelve el foco')`.
  - `it('una respuesta vieja no pisa a la nueva')` — dos búsquedas con la primera resolviendo después → se ven los resultados de la segunda.
  - En `barra-inferior.test.tsx`: `it('sin provider no hay botón Buscar')` y `it('con provider, Buscar abre el cuadro')`.
- [ ] **Step 2: Run** `npx vitest run components/rrhh/buscador.test.tsx components/rrhh/barra-inferior.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** según Interfaces.
- [ ] **Step 4: Run** `npx vitest run components/rrhh lib/rrhh/menu.test.ts lib/rrhh/shell-movil.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/buscador.tsx components/rrhh/buscador.test.tsx components/rrhh/barra-inferior.tsx components/rrhh/barra-inferior.test.tsx app/portales/rrhh/layout.tsx
git commit -m "feat(rrhh): cuadro de búsqueda con Ctrl+K y botón Buscar en el celular"
```

### Cierre de la Parte 2

- [ ] Las mismas comprobaciones del cierre de la Parte 1 (portal-sidebar sin diff, lint, tests, build en worktree limpio).
- [ ] Recorrido: con un colaborador, buscar el nombre de alguien de otra empresa y un trámite ajeno → no aparecen; con RRHH, Ctrl+K encuentra pantallas, personas y trámites; en 375px el botón Buscar abre el cuadro a pantalla completa.
- [ ] Abrir el PR 2 contra la rama del PR 1 (no mergear).

---

# Parte 3 — Pendientes, campana y correo (PR 3, con migración)

Rama: `feat/rrhh-campana`, desde la rama del PR 2. Título: `feat(rrhh): pendientes, campana y correo por solicitud`. El cuerpo del PR dice en su primera línea: **ORDEN DE DESPLIEGUE: correr `20261018000000_rrhh_notificaciones.sql` y su verificador en el SQL Editor ANTES de desplegar este PR.** Y: sin Resend configurado (`RESEND_API_KEY`, `CORREO_REMITENTE`, dominio verificado) la campana funciona y el correo queda `deshabilitado` en cada fila.

**Quién resuelve qué (regla única de esta parte, sin reglas nuevas de permiso):**

| Clase | Puede resolver | Alcance |
|---|---|---|
| Solicitud de ausencia/vacaciones (`rrhh_solicitudes`, estado `pendiente`) | `perms.canApprove` (admin_rrhh y jefatura; `portal_roles` manda sobre la tabla de código) y `puedeAccionar(s, 'aprobada', actor).ok` (nadie la propia) | `tipoAlcanceDeRol(role)`: 'todos' a todos; 'equipo' a su `cadenaDeMando` |
| Incapacidad (`rrhh_incapacidades`, estado `reportada`) | `perms.canEdit` (admin_rrhh y analista_rrhh) — lo que exige `confirmarIncapacidad` | igual |
| Trámite (`rrhh_tramites`, estado `pendiente`) | `puedeResolverTramites(role)` y `puedeResolver(t, 'rechazada', actor).ok` (rechazar vale para todo tipo) | 'todos' dentro de la empresa |

### Task 11: Migración `rrhh_notificaciones`, verificador y prueba en Docker — Parte 3 / PR 3

**Files:**
- Create: `supabase/migrations/20261018000000_rrhh_notificaciones.sql`
- Create: `supabase/migrations/verificar-20261018-notificaciones.sql`
- Modify: `lib/empresas/tablas.ts` (agrega `'rrhh_notificaciones'` a `TABLAS_CON_EMPRESA` con un comentario de una línea: entra el día en que se crea, como Pulse y Trámites)
- Test: `lib/rrhh/migracion-notificaciones.test.ts` (lee los dos SQL; CRLF-tolerante) + la prueba en Docker de los pasos 5-7

**Interfaces:**
- Produces (tabla, idempotente, dentro de `begin; … commit;`, cabecera con el molde de `20261015000000_rrhh_tramites.sql`: spec, "se corre A MANO", orden de despliegue y decisiones de diseño):

```sql
create table if not exists rrhh_notificaciones (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id),
  destinatario_email text not null,
  tipo text not null,
  referencia_id uuid not null,
  titulo text not null,
  href text not null,
  creada_el timestamptz not null default now(),
  leida_el timestamptz,
  correo_estado text not null default 'pendiente',
  correo_error text not null default ''
);
```

  - Checks con nombre (creados con `drop constraint if exists` + `add constraint` para que la definición siempre sea la de este archivo): `rrhh_notificaciones_tipo_check` (`tipo in ('solicitud_nueva','solicitud_resuelta','incapacidad_nueva','incapacidad_resuelta','tramite_nuevo','tramite_resuelto')`), `rrhh_notificaciones_destinatario_normalizado` (`destinatario_email = lower(btrim(destinatario_email)) and destinatario_email <> ''`), `rrhh_notificaciones_href_interno` (`href like '/portales/rrhh/%'`), `rrhh_notificaciones_titulo_acotado` (`char_length(titulo) between 1 and 200`), `rrhh_notificaciones_correo_estado_check` (`correo_estado in ('pendiente','enviado','fallido','deshabilitado')`), `rrhh_notificaciones_correo_error_acotado` (`char_length(correo_error) <= 500`).
  - Índices: `rrhh_notificaciones_una_por_evento` UNIQUE `(destinatario_email, tipo, referencia_id)` (un reintento o dos resoluciones simultáneas no duplican); `rrhh_notificaciones_bandeja_idx` `(destinatario_email, empresa_id, creada_el desc)`.
  - `alter table … enable row level security; revoke all … from anon, authenticated; grant select, insert, update, delete … to service_role; revoke truncate, trigger, references … from service_role;`
  - Función de trigger `rrhh_notificaciones_solo_estado()` — `language plpgsql security invoker set search_path = public`: en UPDATE lanza `raise exception 'rrhh_notificaciones: solo cambian leida_el, correo_estado y correo_error'` si cambia cualquier otra columna (`is distinct from` columna por columna); si `old.leida_el` no es null, `new.leida_el := old.leida_el` (marcar dos veces es idempotente y nunca "des-lee"). Trigger `rrhh_notificaciones_solo_estado` `before update … for each row` (`drop trigger if exists` antes).
  - `rrhh_notificaciones_purgar(p_dias integer) returns integer` — `language plpgsql security invoker set search_path = public`; `p_dias < 30` → excepción; borra las LEÍDAS con `leida_el < now() - make_interval(days => p_dias)` y devuelve cuántas. `revoke all on function … from public, anon, authenticated; grant execute … to service_role`.
  - Verificador (molde de `verificar-20261015-tramites.sql`: solo lectura, una fila por chequeo con `OK`/`FALLA`, `has_*_privilege`, definiciones completas con espacios normalizados): (1) la tabla existe; (2) RLS activada; (3) anon y authenticated con 0 de los 7 privilegios; (4) service_role con exactamente select/insert/update/delete (7 comprobaciones); (5) los seis checks dicen EXACTAMENTE su definición (`pg_get_constraintdef`); (6) `empresa_id` NOT NULL con FK a `rrhh_empresas`; (7) el índice único con `(destinatario_email, tipo, referencia_id)`; (8) el trigger apunta (`tgfoid`) a `rrhh_notificaciones_solo_estado` con `tgtype = 19`; (9) las dos funciones con `prosecdef = false` y `proconfig = '{search_path=public}'`; (10) el cuerpo del trigger contiene `new.leida_el := old.leida_el` y `raise exception`; el de la purga contiene `leida_el <` y `p_dias < 30`; (11) `has_function_privilege` de la purga: anon/authenticated no, service_role sí.

- [ ] **Step 1: Write the failing test** `lib/rrhh/migracion-notificaciones.test.ts`:
  - `it('los tipos del CHECK son los de TIPOS_NOTIFICACION')` — extrae la lista del `rrhh_notificaciones_tipo_check` del SQL con una regex y la compara (ordenada) con `TIPOS_NOTIFICACION` de `lib/rrhh/notificaciones.ts` (Task 12; en esta tarea el test importa la constante y por eso falla hasta la Task 12 — marcarlo `it.todo` aquí y activarlo en el Step 1 de la Task 12).
  - `it('ni anon ni authenticated reciben nada')` — el SQL no matchea `/grant[^;]*\bto\s+(anon|authenticated)\b/i`.
  - `it('las funciones son security invoker con search_path fijo')` — cada `create or replace function` va seguido (antes de `as $$`) de `security invoker` y `set search_path = public`; ninguna dice `security definer`.
  - `it('el verificador cubre los once chequeos')` — cuenta `select N,` / `select N as orden` de 1 a 11 en el verificador.
  - `it('rrhh_notificaciones es tabla de tenant')` — `TABLAS_CON_EMPRESA` la incluye.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/migracion-notificaciones.test.ts lib/empresas/tablas.test.ts` — Expected: FAIL (archivos inexistentes).
- [ ] **Step 3: Implement** la migración, el verificador y el cambio de `tablas.ts`.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS (salvo el `it.todo`).
- [ ] **Step 5: Probar en Docker** (memoria del proyecto "Probar migraciones con Docker Postgres"; si `docker info` falla, `Start-Process "C:\Program Files\Docker\Docker\Docker Desktop.exe"` y esperar ~1 min; no correr `npm test` mientras tanto). Fixture en el scratchpad, NO commiteado:

```sql
-- fixture-notificaciones.sql: lo mínimo que la migración toca
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create table if not exists rrhh_empresas (id uuid primary key);
insert into rrhh_empresas values ('11111111-1111-4111-8111-111111111111') on conflict do nothing;
```

  Run: `docker run -d --name pg-notif -e POSTGRES_PASSWORD=probando -p 55433:5432 postgres:15`, luego el fixture y **la migración tres veces** con `docker exec -i pg-notif psql -U postgres -v ON_ERROR_STOP=1 < archivo`. Expected: las tres corridas terminan en `COMMIT` sin error.
- [ ] **Step 6: Verificador y caminos sucios.** Correr el verificador → Expected: 11 filas `OK`. Después, en psql, cada uno de estos debe dar el error indicado: insert con `destinatario_email = 'Ana@MPL.hn'` → 23514; el mismo `(destinatario, tipo, referencia)` dos veces → 23505; `update … set titulo = 'x'` → la excepción del trigger; `update … set leida_el = null` sobre una leída → no da error y `leida_el` queda igual; `select rrhh_notificaciones_purgar(10)` → excepción; con una fila leída hace 100 días (insertada con `leida_el = now() - interval '100 days'`) y otra sin leer de hace 100 días, `select rrhh_notificaciones_purgar(90)` → `1`, y queda la no leída.
- [ ] **Step 7: Debilitar y ver fallar.** `grant select on rrhh_notificaciones to anon;` → el verificador marca FALLA en el chequeo 3. `create or replace function rrhh_notificaciones_solo_estado() returns trigger language plpgsql security invoker set search_path = public as $$ begin return new; end $$;` → FALLA en el 10. Correr la migración una cuarta vez → los 11 vuelven a `OK` (la migración repara). `docker rm -f pg-notif`. Copiar el resultado de los pasos 5-7 al cuerpo del PR.
- [ ] **Step 8: Commit**

```bash
git add supabase/migrations/20261018000000_rrhh_notificaciones.sql supabase/migrations/verificar-20261018-notificaciones.sql lib/empresas/tablas.ts lib/rrhh/migracion-notificaciones.test.ts
git commit -m "feat(rrhh): tabla rrhh_notificaciones con verificador"
```

### Task 12: A quién avisar y qué dice el correo (puro) — Parte 3 / PR 3

**Files:**
- Create: `lib/rrhh/notificaciones.ts`
- Modify: `lib/rrhh/permissions.ts` (agrega `componerPerms`)
- Test: `lib/rrhh/notificaciones.test.ts`, `lib/rrhh/permissions.test.ts`, y activar el `it.todo` de `lib/rrhh/migracion-notificaciones.test.ts`

**Interfaces:**
- Consumes: `RrhhRole`, `Perms`, `buildPerms`, `puedeResolverTramites`; `tipoAlcanceDeRol`, `cadenaDeMando`, `normalizarEmail` (`./alcance`); `AristaMando` (`./types`); `metaTipoAusencia`; `TIPO_TRAMITE_META`, `type TipoTramite`; `escapar`, `type CorreoAviso` (`./avisos`).
- Produces:
  - En `permissions.ts`: `export function componerPerms(role: RrhhRole, db: { can_create: boolean; can_edit: boolean; can_delete: boolean; can_ticket: boolean; can_approve?: boolean | null; can_payroll?: boolean | null; can_see_compensation?: boolean | null } | null): Perms` — la composición que hoy está en línea en `requireRrhhPerms` (`lib/rrhh/guard.ts:122-139`): con fila, sus cuatro booleanos y `?? buildPerms(role).x` para los tres opcionales; sin fila, `buildPerms(role)`. (La Task 14 hace que el guard la use.)
  - `export const TIPOS_NOTIFICACION = ['solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta', 'tramite_nuevo', 'tramite_resuelto'] as const` y `export type TipoNotificacion`.
  - `export type ClaseNotificable = 'solicitud' | 'incapacidad' | 'tramite'`
  - `export interface CandidatoRrhh { email: string; role: RrhhRole; perms: Pick<Perms, 'canApprove' | 'canEdit'>; employeeId: string | null; empresas: readonly string[] | 'todas'; activo: boolean }`
  - `export function puedeResolverClase(clase: ClaseNotificable, c: Pick<CandidatoRrhh, 'role' | 'perms'>): boolean` — tabla de arriba.
  - `export function alcanzaAlSujeto(c: Pick<CandidatoRrhh, 'role' | 'employeeId'>, sujetoEmployeeId: string, aristas: readonly AristaMando[]): boolean` — 'todos' → true; 'equipo' → `c.employeeId !== null && cadenaDeMando(aristas, c.employeeId).includes(sujeto)`; 'propio' → false.
  - `export function destinatariosDe(e: { clase: ClaseNotificable; empresaId: string; sujetoEmployeeId: string; actorEmail: string; candidatos: readonly CandidatoRrhh[]; aristas: readonly AristaMando[] }): string[]` — activos, de esa empresa, que pueden resolver la clase y alcanzan al sujeto, menos el actor; si no queda nadie, los `admin_rrhh` activos de esa empresa menos el actor. Correos con `normalizarEmail`, sin repetidos, ordenados.
  - `export type AvisoNotificacion =`
    `| { tipo: 'solicitud_nueva'; tipoAusencia: string; desde: string; hasta: string }`
    `| { tipo: 'solicitud_resuelta'; tipoAusencia: string; desde: string; hasta: string; resultado: 'aprobada' | 'rechazada' }`
    `| { tipo: 'incapacidad_nueva' }`
    `| { tipo: 'incapacidad_resuelta'; resultado: 'confirmada' | 'anulada' }`
    `| { tipo: 'tramite_nuevo'; tipoTramite: TipoTramite; pedidoEl: string; rango: { desde: string; hasta: string } | null }`
    `| { tipo: 'tramite_resuelto'; tipoTramite: TipoTramite; resultado: 'aprobada' | 'rechazada' }`
    — no hay ningún campo para motivo, resolución, asunto, descripción, notas, diagnóstico ni texto: lo sensible no se puede pasar.
  - `export function claseDe(tipo: TipoNotificacion): ClaseNotificable` y `export function hrefDe(tipo: TipoNotificacion): string` — `solicitud_nueva` → `/portales/rrhh/vacaciones`; `solicitud_resuelta` → `/portales/rrhh/mis-vacaciones`; `incapacidad_*` → `/portales/rrhh/incapacidades`; `tramite_nuevo` → `/portales/rrhh/tramites`; `tramite_resuelto` → `/portales/rrhh/mis-tramites`.
  - `export function correoDeNotificacion(aviso: AvisoNotificacion, persona: string, urlPortal: string | null): CorreoAviso` — `asunto` también es el `titulo` de la fila. Textos EXACTOS (con `L` = `metaTipoAusencia(tipoAusencia).label`, `T` = `TIPO_TRAMITE_META[tipoTramite].label`):
    - `solicitud_nueva`: asunto `Nueva solicitud pendiente: ${L} de ${persona}`; cuerpo `${persona} pidió ${L} del ${desde} al ${hasta}.`
    - `solicitud_resuelta`: asunto `Tu solicitud de ${L} fue ${resultado}`; cuerpo `Tu solicitud de ${L} del ${desde} al ${hasta} fue ${resultado}.`
    - `incapacidad_nueva`: asunto `Nueva incapacidad pendiente`; cuerpo `Nueva incapacidad pendiente de ${persona}.`
    - `incapacidad_resuelta`: asunto `Tu incapacidad fue ${resultado}`; cuerpo `Recursos Humanos revisó tu incapacidad: fue ${resultado}.`
    - `tramite_nuevo`: asunto `Nuevo trámite pendiente: ${T} de ${persona}`; cuerpo `${persona} pidió ${T} el ${pedidoEl}` + (rango ? ` (del ${desde} al ${hasta})` : '') + `.`
    - `tramite_resuelto`: asunto `Tu trámite «${T}» fue ${resultado === 'aprobada' ? 'aprobado' : 'rechazado'}`; cuerpo igual con punto.
    - Todos terminan con el enlace `${urlPortal}${hrefDe(tipo)}` ("Abrirlo en el portal"), o, sin `urlPortal`, `Entrá al portal, en Recursos Humanos.`; `html` con el mismo `div` de estilo de `correoDeAviso` y `escapar()` en todo texto variable.

- [ ] **Step 1: Write the failing tests** en `lib/rrhh/notificaciones.test.ts` (uuids v4 de `lib/rrhh/tramites/fixtures.ts`; candidatos con una fábrica `cand(extra)`; aristas: JEFA es jefe de ANA):
  - `it('una solicitud de Ana le llega a su jefa y a admin_rrhh, no a analista ni a auditor')`.
  - `it('una incapacidad le llega a admin y analista, no a la jefatura')`; `it('un trámite, a admin y analista')`.
  - `it('quien pide no se avisa a sí mismo aunque pueda resolver (Review Focus 3)')` — la jefa crea una solicitud de su equipo, o un admin pide la suya → no está en la lista.
  - `it('si nadie en alcance puede, va a admin_rrhh de esa empresa (Review Focus 3)')` — solo hay una jefatura de otra rama → `['admin@…']`; y si el único admin es el actor → `[]`.
  - `it('no cruza empresas')` — un admin con `empresas: [EMP_AISA]` no recibe la de `EMP`; uno con `'todas'` sí.
  - `it('inactivos fuera')`.
  - `it('el mismo correo por dos caminos sale una vez (Review Focus 2)')` — dos candidatos `ADMIN@mpl.hn` y `admin@mpl.hn ` → un solo `admin@mpl.hn`.
  - `it('el correo de incapacidad dice solo eso, el nombre y el enlace')` — `correoDeNotificacion({ tipo: 'incapacidad_nueva' }, 'Ana Pérez', 'https://portal')`: `asunto === 'Nueva incapacidad pendiente'`; `texto` contiene `Nueva incapacidad pendiente de Ana Pérez.` y `https://portal/portales/rrhh/incapacidades`, y no contiene ni `enfermedad` ni `maternidad` ni ninguna fecha (`/\d{4}-\d{2}-\d{2}/`).
  - `it('el de solicitud lleva tipo y fechas')`, `it('el de trámite lleva tipo, fecha y el rango del permiso')`.
  - `it('escapa el nombre en el html')` — persona `<b>x</b>` → `&lt;b&gt;`.
  - `it('sin URL del portal, sin enlace roto')`.
  - En `permissions.test.ts`: `it('componerPerms: la fila de portal_roles manda y los opcionales caen al código')` (fila con `can_approve: undefined` en jefatura → `true`; `can_approve: false` → `false`; `null` de fila → `buildPerms`).
  - Activar el `it.todo` de la Task 11.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/notificaciones.test.ts lib/rrhh/permissions.test.ts lib/rrhh/migracion-notificaciones.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** según Interfaces (módulo puro).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/notificaciones.ts lib/rrhh/notificaciones.test.ts lib/rrhh/permissions.ts lib/rrhh/permissions.test.ts lib/rrhh/migracion-notificaciones.test.ts
git commit -m "feat(rrhh): destinatarios y textos de las notificaciones"
```

### Task 13: Qué le toca resolver a cada persona (puro) — Parte 3 / PR 3

**Files:**
- Create: `lib/rrhh/pendientes.ts`
- Modify: `components/rrhh/pendientes-view.tsx` (la prop `porResolver` pasa a `PendienteDeResolver[] | null`; se suma la prop `loMio: ItemPropio[]`; `mios: Pendiente[]` de la Parte 1 queda igual)
- Test: `lib/rrhh/pendientes.test.ts`

**Interfaces:**
- Consumes: `puedeAccionar` y `ESTADO_SOLICITUD_META`, `metaTipoAusencia`; `transicionIncapacidadValida`; `puedeResolver` (`./tramites/estados`), `TIPO_TRAMITE_META`, `ESTADO_TRAMITE_META`, `type FilaTramite`; `alcanzaA`, `type Alcance`; `puedeResolverTramites`, `type Perms`; `fechaEnHonduras`.
- Produces:
  - `export interface PendienteDeResolver { clave: string; clase: ClaseNotificable; etiqueta: string; persona: string; detalle: string; href: string; creada: string }`
  - `export function pendientesPorResolver(e: { actor: { email: string; employeeId: string | null; perms: Pick<Perms, 'role' | 'canApprove' | 'canEdit' | 'canSeeCompensation'> }; alcance: Alcance; nombres: ReadonlyMap<string, { nombre: string; empresaId: string }>; solicitudes: readonly { id: string; employee_id: string; tipo: string; estado: string; desde: string; hasta: string; solicitante_email: string; created_at: string }[]; incapacidades: readonly { id: string; employee_id: string; estado: string; desde: string; hasta: string; created_at: string }[]; tramites: readonly FilaTramite[] }): PendienteDeResolver[]` — solo filas cuyo `employee_id` está en `nombres` (el padrón visible) y que cumplen la regla de la tabla de esta parte, llamando a las MISMAS funciones que validan en el servidor. Etiquetas: `Solicitud por resolver` (detalle `${L} · ${desde} al ${hasta}`, href `/portales/rrhh/vacaciones`), `Incapacidad por confirmar` (detalle `${desde} al ${hasta}`, href `/portales/rrhh/incapacidades`), `${T} por resolver` (detalle `Pedido el ${fechaEnHonduras(new Date(created_at))}`, href `/portales/rrhh/tramites`). Orden: `creada` ascendente (lo más atrasado arriba).
  - `export interface ItemPropio { clave: string; etiqueta: string; estado: string; detalle: string; href: string; creada: string }`
  - `export function loMio(e: Pick<Parameters<typeof pendientesPorResolver>[0], 'solicitudes' | 'incapacidades' | 'tramites'>, tope: number): ItemPropio[]` (mismas formas de fila que `pendientesPorResolver`) — lo propio con su estado (`ESTADO_SOLICITUD_META[estado].label`, el estado de la incapacidad tal cual, `ESTADO_TRAMITE_META[estado].label`), lo más nuevo primero, `tope` por clase. Sin motivo, resolución ni asunto.

- [ ] **Step 1: Write the failing tests** en `lib/rrhh/pendientes.test.ts`:
  - `it('la jefatura ve las solicitudes pendientes de su equipo, no la suya')`.
  - `it('quien no aprueba (analista) no ve solicitudes, sí incapacidades reportadas')`.
  - `it('el auditor no tiene nada por resolver')` — rol `auditor`, todo cargado → `[]`.
  - `it('un trámite propio no aparece por resolver')` — `puedeResolver` lo niega por ser propio.
  - `it('fuera del padrón visible no cuenta')` — fila de BETO sin entrada en `nombres` → fuera.
  - `it('aprobadas, registradas y resueltas no cuentan')`.
  - `it('lo mío dice el estado y nunca el motivo')` — solicitud con `motivo: 'SECRETO'` (columna extra en la fila de prueba) y trámite con `asunto: 'SECRETO'` → `JSON.stringify(loMio(…, 10))` no contiene `SECRETO`; estados `Pendiente`/`Aprobada`/`Rechazada`.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/pendientes.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**; en `PendientesView` importar los tipos y renderizar dos secciones nuevas: "Por resolver" (si `porResolver !== null`; vacío → "No tenés nada por resolver.") y "Lo último que pediste" (`loMio`), con el estado como chip.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/pendientes.test.ts components/rrhh/pendientes-view.test.tsx` — Expected: PASS (actualizar el test de la vista con las props nuevas).
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/pendientes.ts lib/rrhh/pendientes.test.ts components/rrhh/pendientes-view.tsx components/rrhh/pendientes-view.test.tsx
git commit -m "feat(rrhh): qué le toca resolver a cada persona, con las reglas de siempre"
```

### Task 14: El guard expone la composición de permisos y el vínculo — Parte 3 / PR 3

**Files:**
- Modify: `lib/rrhh/guard.ts` (usa `componerPerms`; exporta `getAristasMando`; agrega `getEmployeeIdsPorEmails`)
- Modify: `lib/empresas/tablas.ts` (la entrada de `lib/rrhh/guard.ts` pasa de `apariciones: 2` a `3`, con el motivo agregado al comentario)
- Test: `lib/empresas/tablas.test.ts` (sin cambios: debe seguir verde con el número nuevo), `lib/rrhh/permissions.test.ts` (ya cubre `componerPerms`)

**Interfaces:**
- Produces:
  - `export async function getAristasMando(): Promise<AristaMando[]>` — la existente, ahora exportada (mismo tope `LIMITE_PADRON`).
  - `export async function getEmployeeIdsPorEmails(emails: readonly string[]): Promise<Map<string, string>>` — correo normalizado → `employees.id`, por trozos de 80 (`.in('email', trozo)`), solo columnas `id,email`. Sin ámbito, por el mismo motivo que `getEmployeeIdPorEmail`: resuelve el vínculo de OTRAS personas para saber si su alcance llega al sujeto; no devuelve datos de nadie.
  - `requireRrhhPerms` llama `componerPerms(role, dbRole)` en lugar del bloque en línea; el ajuste de `SUPER_ADMIN_VE_COMPENSACION` queda igual en el guard.

- [ ] **Step 1: Write the failing test** — `lib/empresas/tablas.test.ts` ya es el test: agregar la consulta nueva SIN subir el número primero → `npx vitest run lib/empresas/tablas.test.ts` Expected: FAIL en "cada exento tapa exactamente las consultas que declara" (cuenta 3, declara 2).
- [ ] **Step 2: Implement** el resto del guard y subir la exención a 3 con el motivo escrito.
- [ ] **Step 3: Run** `npx vitest run lib/empresas/tablas.test.ts lib/rrhh/permissions.test.ts lib/rrhh` — Expected: PASS (salvo los flaky conocidos).
- [ ] **Step 4: Commit**

```bash
git add lib/rrhh/guard.ts lib/empresas/tablas.ts
git commit -m "refactor(rrhh): el guard comparte la composición de permisos y el vínculo de correos"
```

### Task 15: `notificar(...)`, la lista y el marcado — Parte 3 / PR 3

**Files:**
- Create: `lib/rrhh/notificaciones-server.ts`
- Test: `lib/rrhh/notificaciones-server.test.ts`

**Interfaces:**
- Consumes: Tasks 12 y 14; `componerPerms`, `rolDeClave`; `clienteConAmbito`; `type Ambito`; `enviarCorreo`, `validarConfigCorreo` (`@/lib/correo`); `resolverUrlBase` (`@/lib/portal-admin/bienvenida`, con `NEXTAUTH_URL` y `VERCEL_PROJECT_PRODUCTION_URL` como en `lib/rrhh/avisos-server.ts:160-165`); `getSupabase` para las tablas del portal que no son de tenant (`user_portal_access`, `portal_users`, `portal_roles`, `user_empresa_access`).
- Produces (`import 'server-only'`):
  - `export async function getCandidatosRrhh(): Promise<CandidatoRrhh[]>` — accesos con `portal_id = 'rrhh'` + todos los `portal_users` con `is_super_admin` (que entran como `admin_rrhh` con `empresas: 'todas'`, como hace el guard); rol con `rolDeClave`; perms con `componerPerms` sobre las filas de `portal_roles` del portal `rrhh`; `empresas` de `user_empresa_access`; `employeeId` con `getEmployeeIdsPorEmails` solo para los de alcance 'equipo'; `activo` de `portal_users.active`.
  - `export interface EventoNotificable { aviso: AvisoNotificacion; referenciaId: string; sujetoEmployeeId: string; actorEmail: string; ambito: Ambito; empresaId?: string; solicitanteEmail?: string }` — `solicitanteEmail` es obligatorio en los tipos `*_resuelta`/`tramite_resuelto` (si falta, no hay destinatario y se registra).
  - `export interface ResultadoNotificar { filas: number; enviados: number; fallidos: number; deshabilitado: boolean; errores: string[] }`
  - `export async function notificar(e: EventoNotificable): Promise<ResultadoNotificar>` — NUNCA lanza (todo en `try/catch`, errores a `console.error('[notificaciones] …')` y a `errores`). Pasos: lee al sujeto con `clienteConAmbito(e.ambito).tabla('employees', 'id,first_name,last_name,empresa_id').eq('id', …).maybeSingle()` (nombre y empresa; `e.empresaId` manda si viene); destinatarios = `destinatariosDe(…)` para los avisos "nuevos" o `[normalizarEmail(solicitanteEmail)]` menos el actor para los "resueltos"; por cada uno, `insertarEnEmpresa('rrhh_notificaciones', empresaId, { destinatario_email, tipo, referencia_id, titulo, href, correo_estado: 'pendiente' })` — si falla (duplicado por el índice único, o empresa fuera del ámbito del actor), se registra y NO se manda correo a ese destinatario; con la fila creada, si `validarConfigCorreo` da error → `escribir(…, { correo_estado: 'deshabilitado', correo_error: <mensaje> })` sin llamar a Resend; si no, `enviarCorreo` y `escribir` con `'enviado'` o `'fallido'` + error recortado a 500.
  - `export interface NotificacionVisible { id: string; tipo: TipoNotificacion; titulo: string; href: string; creada: string; leida: boolean }`
  - `export async function listarNotificacionesDe(ambito: Ambito, email: string, limite: number): Promise<NotificacionVisible[]>` — `clienteConAmbito`, `.eq('destinatario_email', normalizarEmail(email))`, `.order('creada_el', { ascending: false })`, `.limit(limite)`; filtro en memoria por `alcanzaAEmpresa` y por destinatario. Columnas `'id,empresa_id,destinatario_email,tipo,titulo,href,creada_el,leida_el'` (sin `correo_error`).
  - `export async function marcarLeidaDe(ambito: Ambito, email: string, id: string): Promise<string | null>` — `escribir('rrhh_notificaciones', id, { leida_el: new Date().toISOString() }, 'La notificación', { destinatario_email: normalizarEmail(email) })`.
  - `export async function marcarTodasLeidasDe(ambito: Ambito, email: string): Promise<number>` — lee hasta 100 no leídas propias (en memoria `leida_el === null`) y las marca una por una; devuelve cuántas.
  - `export async function purgarNotificacionesLeidas(): Promise<{ borradas: number } | { error: string }>` — `getSupabase().rpc('rrhh_notificaciones_purgar', { p_dias: 90 })`.

- [ ] **Step 1: Write the failing tests** (doble de `lib/rrhh/pulse/doble-supabase.ts`; `vi.mock('@/lib/correo', () => ({ enviarCorreo: m.enviar, validarConfigCorreo: m.config }))`; `vi.mock('@/lib/rrhh/guard', …)` con `getAristasMando` y `getEmployeeIdsPorEmails`):
  - `it('crea una fila por destinatario y manda un correo a cada uno')`.
  - `it('si Resend falla, la fila queda y la función no lanza')` — `m.enviar` rechaza / devuelve `{ error }` → `fallidos: 1`, update con `correo_estado: 'fallido'`, sin excepción.
  - `it('sin RESEND_API_KEY no se llama a Resend y la fila dice deshabilitado')`.
  - `it('si la fila ya existía (duplicado), no reenvía el correo')` — `doble.escrituras.set('rrhh_notificaciones', { data: null, error: { message: 'duplicate key value violates unique constraint' } })` → `m.enviar` no llamado.
  - `it('una resolución le llega al solicitante, no a quien resolvió')` y `it('si el solicitante es quien resolvió, no hay aviso')`.
  - `it('el insert y el correo nunca llevan texto libre')` — sujeto y evento normales; el payload del insert solo tiene las claves `destinatario_email, tipo, referencia_id, titulo, href, correo_estado` (+ `empresa_id` del envoltorio).
  - `it('la lista no devuelve notificaciones ajenas ni de otra empresa')` — el doble devuelve una de otro destinatario y una de `EMP_AISA` → solo la propia.
  - `it('marcar leída exige ser el destinatario')` — el update lleva el filtro `eq:destinatario_email=<mío>`.
  - `it('getCandidatosRrhh: el super admin entra como admin_rrhh de todas las empresas')`, `it('portal_roles manda sobre la tabla de código')` (una jefatura con `can_approve: false` en la fila → `perms.canApprove === false`).
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/notificaciones-server.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** según Interfaces.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/notificaciones-server.test.ts lib/empresas/tablas.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/notificaciones-server.ts lib/rrhh/notificaciones-server.test.ts
git commit -m "feat(rrhh): notificar en el portal y por correo, sin bloquear nunca"
```

**Molde común de las Tasks 16-18 (el cableado).** En cada acción, después de la escritura que tuvo éxito y justo antes del `revalidatePath`, se programa el aviso con `after(() => notificar({...}))` (`import { after } from 'next/server'`): la respuesta no espera a Resend, y como `notificar` nunca lanza, un fallo de correo no toca la acción. Nunca se programa en un camino que devuelve `ok: false` ni en el "ya estaba" idempotente. En los tests: `vi.mock('next/server', () => ({ after: (fn: () => unknown) => { m.programados.push(Promise.resolve().then(fn)) } }))` y `vi.mock('@/lib/rrhh/notificaciones-server', () => ({ notificar: m.notificar }))`; `await Promise.allSettled(m.programados)` antes de afirmar. Cada task incluye el caso `it('si notificar falla, la acción igual sale bien')` (`m.notificar` rechaza → el resultado sigue `ok: true`).

### Task 16: Avisos de solicitudes de ausencia/vacaciones — Parte 3 / PR 3

**Files:**
- Modify: `lib/rrhh/solicitudes-actions.ts` (`crearSolicitud` tras el insert `:128-148`; `resolverSolicitud` tras el update `:241-261`)
- Test: `lib/rrhh/solicitudes-avisos.test.ts` (nuevo, de comportamiento); `lib/rrhh/solicitudes-actions.test.ts` (existente, estructural: debe seguir verde)

**Interfaces:**
- Consumes: `notificar`, `EventoNotificable` (Task 15).
- Produces:
  - `crearSolicitud` → `{ aviso: { tipo: 'solicitud_nueva', tipoAusencia: datos.tipo, desde: datos.desde, hasta: datos.hasta }, referenciaId: id, sujetoEmployeeId: datos.employeeId, actorEmail: email, ambito }`.
  - `resolverSolicitud`, solo si `siguiente` es `'aprobada'` o `'rechazada'` → `{ aviso: { tipo: 'solicitud_resuelta', tipoAusencia: solicitud.tipo, desde, hasta, resultado: siguiente }, referenciaId: solicitud.id, sujetoEmployeeId: solicitud.employee_id, actorEmail: email, ambito, solicitanteEmail: solicitud.solicitante_email }`. Cancelar no avisa.

- [ ] **Step 1: Write the failing tests** en `lib/rrhh/solicitudes-avisos.test.ts` (mocks: `./guard` → `requireRrhhPerms` con perms de `buildPerms('jefatura')` y alcance `alcanceTodos()`; `./solicitudes` → `getFeriados` con los móviles del año y `getSolicitud`; `./saldo-server` → `getDisponible: async () => 30`; `./politicas` → `getPoliticaAnticipacion: async () => null`; `./anticipacion` → `validarAnticipacion: () => ({ ok: true, excepcion: '' })`; `@/lib/supabase/server` con el doble; `next/cache`; `@/lib/fechas`; y los dos del molde):
  - `it('crear una solicitud programa el aviso de nueva, sin el motivo')` — `motivo: 'CONFIDENCIAL'` → `m.notificar` llamado una vez con `aviso.tipo === 'solicitud_nueva'` y `JSON.stringify(arg)` sin `CONFIDENCIAL`.
  - `it('aprobar avisa al solicitante con el resultado')`, `it('rechazar también, sin la nota de rechazo')` (`resolucion: 'NOTA'` no aparece).
  - `it('cancelar no avisa')`; `it('si el insert falla no hay aviso')`.
  - `it('si notificar falla, la acción igual sale bien')`.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/solicitudes-avisos.test.ts` — Expected: FAIL (`m.notificar` no llamado).
- [ ] **Step 3: Implement** según el molde.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/solicitudes-avisos.test.ts lib/rrhh/solicitudes-actions.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/solicitudes-actions.ts lib/rrhh/solicitudes-avisos.test.ts
git commit -m "feat(rrhh): avisar al pedir y al resolver vacaciones y permisos"
```

### Task 17: Avisos de incapacidades — Parte 3 / PR 3

**Files:**
- Modify: `lib/rrhh/incapacidades-actions.ts` (`reportarIncapacidad` `:396-420`; `confirmarIncapacidad` tras `asegurarDias` ok `:499-509`; `anularIncapacidad` `:304-323`)
- Test: `lib/rrhh/incapacidades-avisos.test.ts` (nuevo); `lib/rrhh/incapacidades-actions.test.ts` (existente, debe seguir verde)

**Interfaces:**
- Produces:
  - `reportarIncapacidad` → `{ aviso: { tipo: 'incapacidad_nueva' }, referenciaId: id, sujetoEmployeeId: employeeId, actorEmail: email, ambito }` (sacar `ambito` del mismo `requireRrhhPerms()`).
  - `confirmarIncapacidad`, solo cuando pasó de `reportada` a `registrada` en esta llamada (no en el `return` temprano de "ya estaba") → `incapacidad_resuelta` con `resultado: 'confirmada'`, `solicitanteEmail: caso.registrado_por_email`.
  - `anularIncapacidad`, solo si `caso.estado === 'reportada'` → `resultado: 'anulada'`. Anular una ya registrada no avisa (no era un pendiente). El `motivo` de anulación nunca entra al evento.

- [ ] **Step 1: Write the failing tests** (mocks: `./guard` con `requireRrhhPerms` y `miColaboradorId`; `./incapacidades-server` → `getIncapacidad`; `./solicitudes` → `getFeriados`; doble de Supabase; `next/cache`; `@/lib/fechas`; los del molde):
  - `it('reportar programa "incapacidad_nueva" y nada más')` — el evento no tiene ni `tipo` de incapacidad, ni fechas, ni notas (`JSON.stringify` sin `enfermedad`, sin `2026-`, sin `NOTAS`).
  - `it('confirmar una reportada avisa a quien la reportó')`; `it('confirmar una ya registrada no avisa')`.
  - `it('anular una reportada avisa sin el motivo')`; `it('anular una registrada no avisa')`.
  - `it('si notificar falla, la acción igual sale bien')`.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/incapacidades-avisos.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** según el molde.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/incapacidades-avisos.test.ts lib/rrhh/incapacidades-actions.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/incapacidades-actions.ts lib/rrhh/incapacidades-avisos.test.ts
git commit -m "feat(rrhh): avisar al reportar y al revisar una incapacidad"
```

### Task 18: Avisos de trámites — Parte 3 / PR 3

**Files:**
- Modify: `lib/rrhh/tramites/tramites-actions.ts` (`crearTramite` tras `crearTramiteEn` ok `:167-177`)
- Modify: `lib/rrhh/tramites/admin-actions.ts` (`aprobarTramite`: las tres salidas `ok` `:73-95`; `rechazarTramite` `:108-114`)
- Test: `lib/rrhh/tramites/tramites-actions.test.ts`, `lib/rrhh/tramites/admin-actions.test.ts` (existentes; se suman los mocks del molde y los casos)

**Interfaces:**
- Consumes: `leerPermiso` (`./tipos`) para el rango del permiso especial.
- Produces:
  - `crearTramite` → `{ aviso: { tipo: 'tramite_nuevo', tipoTramite: fila.tipo, pedidoEl: fechaEnHonduras(), rango: <desde/hasta de leerPermiso(fila.datos) si es permiso_especial, si no null> }, referenciaId: r.id, sujetoEmployeeId: g.employeeId, actorEmail: g.ctx.email, ambito: g.ctx.ambito, empresaId }`.
  - `aprobarTramite` (permiso, constancia y libre) → `tramite_resuelto` `resultado: 'aprobada'`; `rechazarTramite` → `'rechazada'`; ambos con `empresaId: t.empresa_id` y `solicitanteEmail: t.solicitante_email`. Cancelar no avisa.

- [ ] **Step 1: Write the failing tests:**
  - `tramites-actions.test.ts`: `it('crear un trámite avisa a RRHH sin asunto ni descripción')` — asunto `ASUNTO-X` y descripción `DESC-X` → el evento no los contiene y `aviso.tipo === 'tramite_nuevo'`; `it('un permiso especial lleva su rango')`; `it('si el trámite no se crea, no hay aviso')`; `it('si notificar falla, la acción igual sale bien')`.
  - `admin-actions.test.ts`: `it('aprobar una libre avisa al solicitante')`, `it('aprobar una constancia avisa y el evento no lleva el texto ni el sueldo')`, `it('rechazar avisa sin el motivo')`, `it('si puedeResolver lo niega, no hay aviso')`.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/tramites` — Expected: FAIL los nuevos.
- [ ] **Step 3: Implement** según el molde. `tramites-actions.ts` y `admin-actions.ts` siguen exportando solo funciones async.
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/tramites` — Expected: PASS todo (incluidos `rutas*.test.ts`, que leen el fuente).
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/tramites/tramites-actions.ts lib/rrhh/tramites/admin-actions.ts lib/rrhh/tramites/tramites-actions.test.ts lib/rrhh/tramites/admin-actions.test.ts
git commit -m "feat(rrhh): avisar al pedir y al resolver un trámite"
```

### Task 19: El contador en vivo y los endpoints de la campana — Parte 3 / PR 3

**Files:**
- Modify: `lib/rrhh/pendientes-server.ts` (suma `getPorResolver`, `getLoMio`, `contarPendientesDe`)
- Create: `lib/rrhh/notificaciones-actions.ts`
- Test: `lib/rrhh/pendientes-server.test.ts` (casos nuevos), `lib/rrhh/notificaciones-actions.test.ts`

**Interfaces:**
- Consumes: `leerPadronVisible` (Task 8); `pendientesPorResolver`, `loMio` (Task 13); `getSolicitudes`, `getIncapacidadesDe`, `getMisTramites` (`lib/rrhh/tramites/tramites-server.ts`); `COLUMNAS_TRAMITE`; `getRondasPendientes`; Task 15.
- Produces:
  - `export async function getPorResolver(ctx: ContextoRrhh, miEmployeeId: string | null): Promise<{ items: PendienteDeResolver[]; errores: string[] }>` — solo lee la clase que la persona puede resolver (sin `canApprove` no lee solicitudes; sin `canEdit` no lee incapacidades; sin `puedeResolverTramites` no lee trámites). Solicitudes: `rrhh_solicitudes` `'id,employee_id,tipo,estado,desde,hasta,solicitante_email,created_at'` `.eq('estado', 'pendiente')` + `aplicarAlcance(…, 'employee_id')`; incapacidades: `'id,employee_id,estado,desde,hasta,created_at'` `.eq('estado', 'reportada')` + alcance; trámites: `clienteConAmbito(ambito).tabla('rrhh_tramites', COLUMNAS_TRAMITE).eq('estado', 'pendiente')` + `alcanzaAEmpresa` en memoria. Cada lectura en su `try/catch`: la que falla suma a `errores` y no tumba a las otras. (Las dos tablas sin `empresa_id` se leen con `getSupabase().from(...)` y NO son de tenant, así que el guardián no las cuenta; el padrón visible es el filtro de empresa.)
  - `export async function getLoMio(ctx: ContextoRrhh, miEmployeeId: string): Promise<ItemPropio[]>` — `loMio({ solicitudes: getSolicitudes(alcance, { employeeId }), incapacidades: getIncapacidadesDe(alcance, employeeId), tramites: getMisTramites(ambito, employeeId) }, 10)`.
  - `export async function contarPendientesDe(ctx: ContextoRrhh, miEmployeeId: string | null, hoy: string): Promise<number>` = `getPorResolver(…).items.length` + (con `miEmployeeId`, `getRondasPendientes(ambito, miEmployeeId, hoy).length`, que si lanza cuenta 0 y se registra). Nunca lanza.
  - `lib/rrhh/notificaciones-actions.ts` (`'use server'`, solo funciones async; cada una empieza por `requireRrhhPerms()` en `try/catch`):
    - `export async function contarMisPendientes(): Promise<number>` — 0 si el guard falla.
    - `export async function listarMisNotificaciones(): Promise<NotificacionVisible[]>` — `listarNotificacionesDe(ambito, email, 20)`; `[]` si el guard falla.
    - `export async function marcarNotificacionLeida(id: unknown): Promise<{ ok: true } | { ok: false; error: string }>` — `id` debe ser uuid (`esUuid` de `lib/rrhh/tramites/guard-tramites.ts`).
    - `export async function marcarTodasLeidas(): Promise<{ ok: true; marcadas: number } | { ok: false; error: string }>`.

- [ ] **Step 1: Write the failing tests:**
  - `pendientes-server.test.ts`: `it('el auditor no lee ninguna tabla por resolver')` (ninguna anotación de select sobre las tres); `it('la jefatura no lee trámites ni incapacidades')`; `it('si una lectura falla, el resto se cuenta y el error se registra (Review Focus 4)')` — `rrhh_tramites` con `error` → `items` con las solicitudes y `errores` con un mensaje; `it('contarPendientesDe suma Pulse y no lanza si el Pulse falla (Review Focus 4)')`; `it('una fila de otra empresa no cuenta')`.
  - `notificaciones-actions.test.ts`: `it('sin sesión, el contador es 0 y la lista vacía')`; `it('marcar leída rechaza un id que no es uuid')`; `it('marcar leída pasa el correo de la sesión, nunca uno del cliente')`; `it('el archivo solo exporta funciones async')`.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/pendientes-server.test.ts lib/rrhh/notificaciones-actions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run lib/rrhh/pendientes-server.test.ts lib/rrhh/notificaciones-actions.test.ts lib/empresas/tablas.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/pendientes-server.ts lib/rrhh/pendientes-server.test.ts lib/rrhh/notificaciones-actions.ts lib/rrhh/notificaciones-actions.test.ts
git commit -m "feat(rrhh): contador de pendientes en vivo y endpoints de la campana"
```

### Task 20: Campana, contador en la barra y la página Pendientes completa — Parte 3 / PR 3

**Files:**
- Create: `components/rrhh/notificaciones.tsx`
- Modify: `components/rrhh/barra-inferior.tsx` (insignia en Pendientes)
- Modify: `app/portales/rrhh/layout.tsx` (calcula el contador inicial y envuelve con `NotificacionesProvider`; `<Campana />` junto a `<BotonBuscarEscritorio />`; los props de `<RrhhSidebar …/>` siguen literales)
- Modify: `app/portales/rrhh/pendientes/page.tsx` (pasa `porResolver` y `loMio`)
- Test: `components/rrhh/notificaciones.test.tsx`, `components/rrhh/barra-inferior.test.tsx`, `lib/rrhh/shell-movil.test.ts`

**Interfaces:**
- Consumes: Task 19 (acciones y `contarPendientesDe`, `getPorResolver`, `getLoMio`), `usePathname`, `useRouter`.
- Produces (`'use client'`):
  - `NotificacionesProvider({ contadorInicial, children }: { contadorInicial: number; children: ReactNode })` — guarda el contador; en cada cambio de `usePathname()` (no en el primer render) llama `contarMisPendientes()` y lo actualiza. Sin tiempo real.
  - `useContadorPendientes(): number | null` — `null` fuera del provider.
  - `Campana()` — `hidden md:flex`; botón `aria-haspopup="dialog"` con `aria-label` `Notificaciones: ${n} pendientes` y una insignia con `n` (`9+` desde 10; sin insignia en 0). Al abrir: `listarMisNotificaciones()`; panel con la lista (no leídas en negrita), cada ítem es un botón que llama `marcarNotificacionLeida(id)` y luego `router.push(href)`; "Marcar todas como leídas" (`marcarTodasLeidas()`); enlace "Ver todos los pendientes" → `/portales/rrhh/pendientes`; vacío → "No tenés avisos." Esc y clic afuera cierran.
  - Barra inferior: si `useContadorPendientes()` es un número > 0, insignia en Pendientes y `aria-label` `Pendientes: ${n} por atender`.
  - Layout: `contadorInicial = await contarPendientesDe(contexto, await miColaboradorId(contexto.email), fechaEnHonduras())` (ya no lanza).
  - Página Pendientes: con vínculo, `porResolver = (await getPorResolver(ctx, id)).items`, `loMio = await getLoMio(ctx, id)` además de `mios` de la Parte 1; sin vínculo (cuenta de servicio de RRHH), igual muestra "Por resolver" con `miEmployeeId = null`.

- [ ] **Step 1: Write the failing tests** (jsdom; mocks de `@/lib/rrhh/notificaciones-actions` y `next/navigation`):
  - `it('la campana muestra el contador y 9+ desde 10')`; `it('en 0 no hay insignia')`.
  - `it('abrir lista los avisos y tocar uno lo marca leído y navega')` — orden: `marcarNotificacionLeida` antes que `push`.
  - `it('marcar todas llama a la acción y apaga las negritas')`.
  - `it('al navegar se vuelve a contar')` — cambiar `m.ruta` y re-renderizar → `contarMisPendientes` llamado una vez y la insignia muestra el nuevo número.
  - En `barra-inferior.test.tsx`: `it('Pendientes lleva la insignia con el contador')`.
  - En `shell-movil.test.ts`: `it('el layout envuelve con NotificacionesProvider y no cambia los props del menú')` — el layout contiene `<NotificacionesProvider` y sigue matcheando los tres regex de `menu.test.ts`.
- [ ] **Step 2: Run** `npx vitest run components/rrhh/notificaciones.test.tsx components/rrhh/barra-inferior.test.tsx lib/rrhh/shell-movil.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** según Interfaces.
- [ ] **Step 4: Run** `npx vitest run components/rrhh lib/rrhh/menu.test.ts lib/rrhh/shell-movil.test.ts` — Expected: PASS.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/notificaciones.tsx components/rrhh/notificaciones.test.tsx components/rrhh/barra-inferior.tsx components/rrhh/barra-inferior.test.tsx app/portales/rrhh/layout.tsx app/portales/rrhh/pendientes/page.tsx lib/rrhh/shell-movil.test.ts
git commit -m "feat(rrhh): campana con contador y Pendientes con lo que te toca resolver"
```

### Task 21: Purga de notificaciones leídas en el cron diario — Parte 3 / PR 3

**Files:**
- Modify: `app/api/rrhh/avisos-diarios/route.ts` (un paso más después de la mezcla del Pulse, `:92`)
- Test: `lib/rrhh/avisos-diarios-route.test.ts`

**Interfaces:**
- Consumes: `purgarNotificacionesLeidas` (Task 15).
- Produces: el cuerpo del 200 suma `notificaciones: { borradas: number } | { error: string }`. Best-effort como la mezcla: si lanza o devuelve error, se registra y la respuesta sigue siendo la de los avisos.

- [ ] **Step 1: Write the failing tests** (sumar `vi.mock('@/lib/rrhh/notificaciones-server', () => ({ purgarNotificacionesLeidas: m.purga }))`):
  - `it('con el secreto, purga las leídas y lo informa')` — `m.purga` resuelve `{ borradas: 3 }` → el JSON trae `notificaciones: { borradas: 3 }`.
  - `it('si la purga lanza, igual devuelve 200 con los avisos')`.
  - `it('sin secreto no purga')` — el 401/503 no llama a `m.purga`.
- [ ] **Step 2: Run** `npx vitest run lib/rrhh/avisos-diarios-route.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS (los casos viejos también).
- [ ] **Step 5: Commit**

```bash
git add app/api/rrhh/avisos-diarios/route.ts lib/rrhh/avisos-diarios-route.test.ts
git commit -m "feat(rrhh): el cron diario purga las notificaciones leídas de más de 90 días"
```

### Cierre de la Parte 3

- [ ] Las mismas comprobaciones del cierre de la Parte 1 (portal-sidebar sin diff, lint, tests, build en worktree limpio).
- [ ] Barrido de `'use server'`: `grep -n "^export" lib/rrhh/notificaciones-actions.ts lib/rrhh/buscador-actions.ts lib/rrhh/solicitudes-actions.ts lib/rrhh/incapacidades-actions.ts lib/rrhh/tramites/*-actions.ts` → solo `export async function` (y `export type`).
- [ ] Recorrido con dos cuentas (un colaborador y una jefatura de su cadena; y RRHH): el colaborador pide vacaciones → a la jefatura le sube el contador al navegar y le aparece en la campana; aprueba desde 375px → el colaborador ve "Aprobada" en Pendientes y el contador de la jefatura baja. Sin Resend, las filas quedan `deshabilitado`; con Resend, revisar que el correo de incapacidad diga solo "Nueva incapacidad pendiente", el nombre y el enlace.
- [ ] Cuerpo del PR 3: orden de despliegue (migración + verificador primero), resultado de la prueba en Docker (Task 11, pasos 5-7), dependencia de Resend, y que no hubo prueba en dispositivo real.
- [ ] Abrir el PR 3 contra la rama del PR 2 (no mergear).

---

## Rulings (ambigüedades del spec resueltas en este plan)

- **Lo pendiente de decidir por el constructor:** breakpoint `md` (768px); diálogo propio sin librería (combobox accesible); 8 resultados por grupo, mínimo 2 caracteres; purga de leídas a los 90 días en el cron diario; los textos exactos del correo son los de la Task 12.
- **Qué cuenta el número:** "por resolver" (las tres clases, con las reglas existentes) **más** las encuestas Pulse por responder. Lo propio que espera a otro (una solicitud pendiente propia) se lista en Pendientes pero no suma, porque no le pide nada a la persona. El auditor ve 0 por resolver.
- **"El solicitante" de una resolución** es `solicitante_email` de la solicitud o del trámite y `registrado_por_email` de la incapacidad (quien pidió o reportó), no el correo del padrón del sujeto. Si coincide con quien resuelve, no hay aviso.
- **Qué es "resolver" en incapacidades:** confirmar una reportada o anular una reportada. Anular una ya registrada no avisa. En solicitudes, cancelar no avisa; en trámites, cancelar no avisa.
- **Quién resuelve trámites para los avisos:** `puedeResolverTramites` (admin y analista). No se filtra por la compensación de la constancia con sueldo: el analista sin compensación igual se entera y la bandeja ya le dice por qué no puede aprobarla.
- **Permisos de los destinatarios:** se componen como el guard (fila de `portal_roles` primero, código como respaldo) con `componerPerms`, extraída del guard para no duplicarla; el super admin cuenta como `admin_rrhh` de todas las empresas.
- **La barra inferior la renderiza `RrhhSidebar`**, para que haya una sola llamada a `menuDeAlcance` y el layout conserve los props que fija `menu.test.ts`. `PortalSidebar` no se toca. Arriba en el celular se mantiene la franja de empresa (es donde se elige la empresa); no se agrega otra barra.
- **La página Pendientes existe desde el PR 1** (lo que ya calcula Inicio), para que el botón no lleve a un 404; el PR 3 le suma "Por resolver" y "Lo último que pediste". El botón Buscar aparece solo cuando existe el provider (PR 2); el contador, desde el PR 3.
- **Buscador:** las personas de un colaborador (alcance propio) salen del Directorio, que ya ve. Las incapacidades salen como "Incapacidad", sin su tipo (enfermedad, maternidad). Los trámites se buscan por persona, tipo y número; nunca por asunto ni descripción. Coincidencia en memoria, sin acentos y literal: `clienteConAmbito` no expone `ilike`, y así un `%` no es un comodín.
- **Leída:** se marca al tocar el aviso en la campana o con "Marcar todas"; entrar a la pantalla por otro camino no la marca (el número igual baja porque es en vivo). Marcar dos veces es idempotente en la base.
- **El correo no frena la respuesta:** `after()` de `next/server` programa `notificar` después de responder.
