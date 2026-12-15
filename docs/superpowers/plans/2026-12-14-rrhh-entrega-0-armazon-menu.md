# Rediseño RRHH · Entrega 0: armazón del menú — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar el menú de RRHH por dos espacios (Mi espacio / Administrar RRHH) con secciones en acordeón, nombres sin repetidos y un interruptor, sin cambiar permisos, alcances ni URLs.

**Architecture:** Una capa **pura** (`lib/rrhh/menu-espacios.ts`) reagrupa y renombra lo que `menuDeAlcance` ya decide; no toca `menuDeAlcance` ni `alcanceVe`. Un componente cliente nuevo (`components/rrhh/menu-acordeon.tsx`) pinta interruptor + acordeón y sustituye a `PortalSidebar` solo en RRHH (IT Manager y Admin siguen con el suyo). El espacio elegido se recuerda en una cookie leída en el servidor, igual que el menú contraído.

**Tech Stack:** Next.js 16 (App Router), React, Tailwind 3.4, lucide-react, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` (ver su sección «Decisiones del constructor (entrega 0)»).

## Global Constraints

- No cambia ningún permiso, alcance ni cálculo: `menuDeAlcance`, `alcanceVe`, `opcionesDeRol` y `lib/rrhh/menu.test.ts` **no se modifican**.
- Las URLs existentes no cambian; solo se enlaza `/portales/rrhh/pendientes` (ya existe).
- «Administrar» solo existe para alcance ≠ `propio`.
- Ningún nombre repetido con distinto destino dentro del menú de una persona (anti-meta del spec).
- `PortalSidebar` (compartido con IT Manager y Admin) solo recibe un cambio aditivo: exportar `guardarPreferencia`.
- Textos en español neutro («tú»/sin voseo, como el resto del portal); tokens `brand`/`accent`/`ink`.
- Los archivos de Windows son CRLF; los tests estructurales normalizan con `.replace(/\r\n/g, '\n')`.

## Review Focus

- Una clave nueva en `menuDeAlcance` que el mapa no conozca no puede desaparecer: cae en un grupo de respaldo (test exhaustivo lo detecta).
- Persona con alcance `propio` nunca recibe el espacio Administrar ni un interruptor.
- Cookie de espacio con valor basura → se ignora (espacio por defecto), sin error.
- Ruta que no pertenece a ningún grupo (p. ej. `/colaboradores/abc`) → ningún grupo marcado y se conserva el espacio de la cookie.
- Menú contraído a iconos: sigue habiendo un nombre accesible por enlace.

---

## Mapa de claves (decide todo el plan)

`ESPACIOS` en `menu-espacios.ts` se escribe exactamente con esta tabla. `*` = destino compartido (mismo `href` en los dos espacios).

**Mi espacio** (para todos; sale de `menuDeAlcance('propio', …)`):

| Grupo (id) | Entradas: clave → etiqueta |
|---|---|
| `inicio` (enlace directo) | `inicio` → «Inicio» |
| `ausencias` «Mis ausencias» | `mis-vacaciones` → «Vacaciones y permisos» · `incapacidades`* → «Incapacidades» · `calendario`* → «Calendario» |
| `expediente` «Mi expediente» | `mi-expediente` → «Mis datos» · `desempeno`* → «Mi desempeño» · `mis-evaluaciones` → «Mis evaluaciones» |
| `empresa` «La empresa» | `directorio`* → «Directorio» · `organigrama`* → «Organigrama» · `archivos`* → «Archivos» |
| `ayuda` «Ayuda» | `mis-tramites` → «Mis trámites» · `casos`* → «Casos confidenciales» |

Para alcance ≠ `propio`, `mis-tramites` solo entra si `opciones.misTramites`.

**Administrar** (solo alcance ≠ `propio`; sale de `menuDeAlcance(alcance, opciones)` más la entrada sintética `pendientes`):

| Grupo (id) | Entradas |
|---|---|
| `por-atender` (enlace directo) | `pendientes` → «Por atender» (href `/portales/rrhh/pendientes`) |
| `personas` «Personas» | `colaboradores` → «Colaboradores» · `directorio` → «Directorio» · `organigrama` → «Organigrama» · `tramites` → «Trámites recibidos» |
| `a-ausencias` «Ausencias» | `vacaciones` → «Solicitudes» · `incapacidades` → «Incapacidades» · `calendario` → «Calendario» |
| `ingresos` «Ingresos y salidas» | `procesos` → «Altas y bajas» |
| `desempeno` «Desempeño y clima» | `desempeno` → «Desempeño» · `evaluaciones` → «Evaluaciones 360» · `pulse` → «Clima (Pulse)» |
| `documentos` «Documentos» | `archivos` → «Archivos» · `firmas` → «Firmas» · `plantillas` → «Plantillas» |
| `a-casos` «Casos» | `casos` → «Casos» |
| `config` «Configuración y analítica» | `catalogos` → «Catálogos» · `analitica` → «Analítica» + **respaldo** de cualquier clave no mapeada |

Una entrada solo aparece si `menuDeAlcance` la devuelve para esa persona (así se respetan rol y opciones). Un grupo sin entradas no se muestra.

## Estructura de archivos

- Crear `lib/rrhh/menu-espacios.ts`: tipos y funciones puras (`organizarMenu`, `espacioActivo`, `grupoActivo`, `ESPACIOS`).
- Crear `lib/rrhh/menu-espacios.test.ts`.
- Crear `lib/rrhh/espacio-cookie.ts`: `COOKIE_ESPACIO`, `leerEspacio()` (servidor).
- Crear `components/rrhh/menu-acordeon.tsx`: `MenuAcordeonRrhh` (cliente).
- Crear `components/rrhh/menu-acordeon.test.tsx`.
- Modificar `components/portal-sidebar.tsx`: exportar `guardarPreferencia`.
- Modificar `components/rrhh/sidebar.tsx`: usa `organizarMenu` y `MenuAcordeonRrhh`; mantiene `seccionesDelMenu` para la barra inferior.
- Modificar `components/rrhh/barra-inferior.tsx`: prop opcional `selectorEspacio`.
- Modificar `app/portales/rrhh/layout.tsx`: lee la cookie de espacio y la pasa.

---

### Task 1: Capa pura de espacios y grupos

**Files:**
- Create: `lib/rrhh/menu-espacios.ts`
- Test: `lib/rrhh/menu-espacios.test.ts`

**Interfaces:**
- Consumes: `menuDeAlcance`, `ItemMenuRrhh`, `OpcionesMenu` de `lib/rrhh/menu.ts`; `TipoAlcance` de `lib/rrhh/alcance`.
- Produces:
  ```ts
  export type Espacio = 'mi-espacio' | 'administrar'
  export interface GrupoMenuRrhh { id: string; title: string; href?: string; items: ItemMenuRrhh[] }
  export interface MenuOrganizado { administrar: GrupoMenuRrhh[] | null; miEspacio: GrupoMenuRrhh[] }
  export function organizarMenu(alcance: TipoAlcance, opciones?: OpcionesMenu): MenuOrganizado
  export function espacioActivo(pathname: string, menu: MenuOrganizado, preferido: Espacio): Espacio
  export function grupoActivo(pathname: string, grupos: GrupoMenuRrhh[]): string | null
  ```
  Un grupo con `href` es un enlace directo (Inicio, Por atender) y su `items` es `[]`. Cada `ItemMenuRrhh` conserva su `clave`, con `label` ya renombrado.

- [ ] **Step 1: Escribir los tests que fallan** (`lib/rrhh/menu-espacios.test.ts`)
  - `propio no recibe Administrar`: `organizarMenu('propio').administrar` es `null`.
  - `Mi espacio de un colaborador`: ids de grupos `['inicio','ausencias','expediente','empresa','ayuda']`; la etiqueta de `mis-vacaciones` es «Vacaciones y permisos»; `casos` es «Casos confidenciales».
  - `jefatura (equipo) ve Administrar con colaboradores y sin catálogos`: `administrar` contiene la clave `colaboradores` y no `catalogos`.
  - `todos con opciones completas` (`analitica, pulse, tramites, misTramites, evaluaciones, firmas, plantillas`): Administrar trae `pendientes`, `evaluaciones`→«Evaluaciones 360», `pulse`→«Clima (Pulse)», `firmas` y `plantillas` en `documentos`, `analitica` y `catalogos` en `config`.
  - `exhaustivo`: para `['propio','equipo','todos']` × (opciones vacías, opciones completas), **toda clave que devuelve `menuDeAlcance` aparece en algún grupo** de `miEspacio` o `administrar`, y ninguna cae en el respaldo (`config`) salvo `catalogos` y `analitica`.
  - `sin nombres repetidos con distinto destino`: en `[...miEspacio, ...administrar]` aplanado, dos entradas con el mismo `label` tienen el mismo `href`.
  - `mis-tramites` no aparece en Mi espacio de un alcance `todos` sin `misTramites`.
  - `espacioActivo`: una ruta solo de Administrar (`/portales/rrhh/colaboradores`) → `'administrar'` aunque `preferido` sea `'mi-espacio'`; una ruta solo de Mi espacio (`/portales/rrhh/mis-vacaciones`) → `'mi-espacio'`; una compartida (`/portales/rrhh/incapacidades`) → `preferido`; una desconocida → `preferido`; con `administrar === null`, siempre `'mi-espacio'`.
  - `grupoActivo`: `/portales/rrhh/vacaciones/calendario` en Administrar → `'a-ausencias'` (gana el href más largo, no `vacaciones`); subruta `/portales/rrhh/colaboradores/abc` → `'personas'`; ruta sin grupo → `null`.

- [ ] **Step 2: Correr y ver que fallan**
  Run: `npx vitest run lib/rrhh/menu-espacios.test.ts`
  Expected: FAIL (el módulo no existe).

- [ ] **Step 3: Implementar `lib/rrhh/menu-espacios.ts`**
  Constante `ESPACIOS` con la tabla de arriba (por clave → `{ grupo, etiqueta }` para cada espacio). `organizarMenu` llama a `menuDeAlcance('propio', opciones)` para Mi espacio y a `menuDeAlcance(alcance, opciones)` para Administrar, aplana por `clave`, reparte con `ESPACIOS`, descarta `mis-tramites` de Mi espacio si `alcance !== 'propio'` y no `opciones.misTramites`, agrega `pendientes` a Administrar, manda las claves no mapeadas al grupo `config`, y omite grupos vacíos. `grupoActivo` usa la misma regla que `PortalSidebar` (la raíz solo coincide exacta; gana el `href` más largo; sin coincidencia → `null`). `espacioActivo` busca el `href` más largo de la ruta en cada espacio: si solo uno coincide, ese; si ambos o ninguno, `preferido`.

- [ ] **Step 4: Correr y ver que pasan**
  Run: `npx vitest run lib/rrhh/menu-espacios.test.ts lib/rrhh/menu.test.ts`
  Expected: PASS (y `menu.test.ts` sigue verde sin tocarlo).

- [ ] **Step 5: Commit**
  `git add lib/rrhh/menu-espacios.ts lib/rrhh/menu-espacios.test.ts && git commit -m "feat(rrhh): capa de espacios y grupos del menú (Mi espacio / Administrar)"`

---

### Task 2: Cookie del espacio y componente de acordeón

**Files:**
- Create: `lib/rrhh/espacio-cookie.ts`
- Create: `components/rrhh/menu-acordeon.tsx`
- Test: `components/rrhh/menu-acordeon.test.tsx`
- Modify: `components/portal-sidebar.tsx` (solo `export` de `guardarPreferencia`)

**Interfaces:**
- Consumes: `MenuOrganizado`, `GrupoMenuRrhh`, `Espacio`, `espacioActivo`, `grupoActivo` (Task 1); `COOKIE_SIDEBAR`, `guardarPreferencia` de `portal-sidebar`.
- Produces:
  ```ts
  export const COOKIE_ESPACIO = 'mpl_rrhh_espacio'            // lib/rrhh/espacio-cookie.ts
  export function valorDeEspacio(crudo: string | undefined): Espacio   // pura; cualquier valor ≠ 'administrar' → 'mi-espacio'
  export async function leerEspacio(): Promise<Espacio>       // servidor, usa cookies()
  export function MenuAcordeonRrhh(props: {
    menu: MenuOrganizado
    iconos: Record<string, LucideIcon>        // por clave de entrada, y por id de grupo
    espacioInicial: Espacio
    homeAdministrar: string                    // a dónde lleva «Administrar»
    colapsadoInicial: boolean
  }): JSX.Element
  ```
  El `valorDeEspacio` va en un archivo sin `server-only` o se re-exporta; si `espacio-cookie.ts` importa `server-only`, la función pura vive en `menu-espacios.ts` y se importa de ahí (decisión del implementador, el test de `valorDeEspacio` va con Task 1 o aquí).

- [ ] **Step 1: Tests que fallan** (`menu-acordeon.test.tsx`, con `usePathname` mockeado)
  - `muestra el interruptor solo si hay Administrar`: con `menu.administrar === null` no hay botones «Mi espacio»/«Administrar».
  - `abre solo el grupo de la ruta actual`: pathname `/portales/rrhh/vacaciones` en Administrar → «Ausencias» con `aria-expanded="true"` y «Personas» con `false`; las entradas de «Personas» no están en el DOM.
  - `un solo grupo abierto`: clic en «Documentos» → «Ausencias» pasa a `aria-expanded="false"`.
  - `clic en un grupo abierto lo cierra`.
  - `el interruptor cambia de espacio`: clic en «Administrar» escribe `mpl_rrhh_espacio=administrar` en `document.cookie` y es un enlace a `homeAdministrar`; clic en «Mi espacio» enlaza a `/portales/rrhh/inicio`.
  - `enlace directo`: «Inicio» y «Por atender» son `<a>` con su `href` y no botones de acordeón.
  - `contraído`: con `colapsadoInicial` no se ve el texto de los grupos, cada enlace tiene `aria-label` con su etiqueta, y el botón «Expandir el menú» existe.
  - `aria-current="page"` en la entrada de la ruta actual (solo una).

- [ ] **Step 2: Correr y ver que fallan**
  Run: `npx vitest run components/rrhh/menu-acordeon.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Exportar `guardarPreferencia`** en `components/portal-sidebar.tsx` (cambio de una línea, aditivo).

- [ ] **Step 4: Implementar `espacio-cookie.ts` y `MenuAcordeonRrhh`**
  Estado: `espacio` (inicial `espacioInicial`; si la ruta pertenece a un solo espacio, ese manda), `abierto: string | null` (inicial = `grupoActivo`; al cambiar `pathname` se reabre el activo con el patrón «estado derivado» de `barra-inferior.tsx`), `colapsado` (cookie `mpl_sidebar` vía `guardarPreferencia`). Contraído: lista plana de iconos de las entradas del espacio activo (como hoy), sin grupos. Expandido: interruptor arriba (dos enlaces estilo segmentado, activo `bg-accent text-ink-0`), debajo los grupos: enlace directo o botón con `aria-expanded` + `aria-controls` que revela sus entradas; estilo de entrada idéntico al de `PortalSidebar` (activa `bg-accent-10 text-accent`). Al pie, «Volver al portal» y «Contraer», igual que `PortalSidebar`. Anchos `w-[220px]` / `w-[60px]`. Al hacer clic en el interruptor, escribe la cookie `mpl_rrhh_espacio` (`path=/; max-age=1 año; samesite=lax`).

- [ ] **Step 5: Correr y ver que pasan**
  Run: `npx vitest run components/rrhh/menu-acordeon.test.tsx components/portal-sidebar.test.tsx`
  Expected: PASS.

- [ ] **Step 6: Commit**
  `git add lib/rrhh/espacio-cookie.ts components/rrhh/menu-acordeon.tsx components/rrhh/menu-acordeon.test.tsx components/portal-sidebar.tsx && git commit -m "feat(rrhh): menú de acordeón con interruptor de espacio"`

---

### Task 3: Conectar sidebar, barra inferior y layout

**Files:**
- Modify: `components/rrhh/sidebar.tsx`
- Modify: `components/rrhh/barra-inferior.tsx`
- Modify: `app/portales/rrhh/layout.tsx`
- Test: `components/rrhh/barra-inferior.test.tsx` (agregar casos; los existentes no se tocan), `components/rrhh/sidebar-estructura.test.ts` (nuevo, estructural)

**Interfaces:**
- Consumes: `organizarMenu`, `Espacio` (Task 1); `MenuAcordeonRrhh`, `leerEspacio` (Task 2); `portadaDe` de `lib/rrhh/portada`.
- Produces: `RrhhSidebar` gana la prop `espacioInicial: Espacio`; `BarraInferiorRrhh` gana la prop opcional `selectorEspacio?: ReactNode` (se pinta arriba del panel Menú, debajo del encabezado). `seccionesDelMenu` se mantiene con la misma firma.

- [ ] **Step 1: Tests que fallan**
  - En `barra-inferior.test.tsx`: `con selectorEspacio, el panel Menú lo muestra arriba de las secciones`; sin la prop, el panel queda igual que hoy.
  - `sidebar-estructura.test.ts` (lee fuentes normalizando CRLF): `sidebar.tsx` importa `MenuAcordeonRrhh` y ya no `PortalSidebar`; `layout.tsx` llama `leerEspacio()` y pasa `espacioInicial`; `portal-sidebar.tsx` sigue siendo importado por `it-manager/sidebar.tsx` y `admin/sidebar.tsx` (no se rompió).

- [ ] **Step 2: Correr y ver que fallan**
  Run: `npx vitest run components/rrhh/barra-inferior.test.tsx components/rrhh/sidebar-estructura.test.ts`
  Expected: FAIL en los casos nuevos.

- [ ] **Step 3: Implementar**
  - `sidebar.tsx`: `ICONOS` suma iconos por id de grupo (`ausencias`, `expediente`, `empresa`, `ayuda`, `personas`, `a-ausencias`, `ingresos`, `desempeno`, `documentos`, `a-casos`, `config`, `inicio`, `por-atender`) y `pendientes`. `RrhhSidebar` arma `menu = organizarMenu(alcance, opciones)` y pasa a `MenuAcordeonRrhh` (`homeAdministrar = portadaDe(puedeAnalitica, alcance)`). Para la barra inferior pasa `secciones` = grupos del espacio inicial aplanados a `SeccionMenu[]` (título = título del grupo) y `selectorEspacio` con los dos enlaces del interruptor.
  - `barra-inferior.tsx`: renderiza `selectorEspacio` si llega.
  - `layout.tsx`: `leerEspacio()` dentro del `Promise.all` existente; `espacioInicial` a `RrhhSidebar`.

- [ ] **Step 4: Correr y ver que pasan**
  Run: `npx vitest run components/rrhh lib/rrhh/menu.test.ts lib/rrhh/menu-espacios.test.ts`
  Expected: PASS salvo las fallas heredadas de `main` (`reportar-caso-form`).

- [ ] **Step 5: Commit**
  `git add -A components app lib && git commit -m "feat(rrhh): el menú de RRHH usa dos espacios con acordeón"`

---

### Task 4: Verificación y PR

**Files:** ninguno nuevo.

- [ ] **Step 1: tsc y eslint**
  Run: `npx tsc --noEmit` y `npx eslint components/rrhh lib/rrhh app/portales/rrhh components/portal-sidebar.tsx`
  Expected: sin errores.

- [ ] **Step 2: Suite de RRHH**
  Run: `npx vitest run lib/rrhh components/rrhh app/portales/rrhh components/portal-sidebar.test.tsx components/it-manager`
  Expected: solo las fallas heredadas (25 de `reportar-caso-form`; 4 de `contratos-documento-server` y `edicion`).

- [ ] **Step 3: Build**
  Run: `npx next build` (en segundo plano; puede tardar). Expected: compila.

- [ ] **Step 4: Revisión en navegador local**
  Levantar `npm run dev` y revisar con un usuario de prueba en cada alcance (`propio`, `equipo`, `todos`): el interruptor solo aparece fuera de `propio`; se abre un grupo a la vez; `/inicio`, `/desempeno` y `/mi-expediente` cargan para jefatura y admin (comprobación pendiente: son rutas de Mi espacio que hoy no estaban en su menú); contraer deja solo iconos; en 375 px el panel Menú muestra el interruptor. Si no hay forma de iniciar sesión localmente, decirlo en el PR como «no probado en navegador».

- [ ] **Step 5: PR**
  `git push` con la cuenta `soportetecnicompl`, `gh pr create` con título «feat(rrhh): menú de dos espacios con acordeón (entrega 0 del rediseño)»; cuerpo: qué cambia, lo que NO cambia (permisos, URLs), verificación hecha y no hecha. Luego `get_status` / `bind_pr`. No fusionar sin «fusiona N».
