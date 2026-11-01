# Analítica de RRHH — listas por persona y Excel: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el tablero de analítica sea la primera pantalla del portal de RRHH solo para `admin_rrhh` y `analista_rrhh`, que cada cifra abra la lista de personas con enlace a su ficha, y que se pueda exportar a un Excel con una hoja por tema.

**Architecture:** Un bloque `detalle` con filas por persona, calculado por funciones puras sobre los mismos datos ya filtrados por alcance y ámbito. Una definición de listas compartida (`listas.ts`) alimenta la pantalla y el Excel. El Excel lo genera el servidor (`exceljs`) en una ruta bajo `/portales/rrhh/analitica/exportar`. El acceso se decide con una sola función pura, `puedeVerAnalitica(role)`.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind con tokens propios, Vitest + Testing Library + jsdom, `exceljs` (solo servidor).

**Spec:** `docs/superpowers/specs/2026-10-11-analitica-detalle-y-excel-design.md` (continúa `2026-10-10-analitica-rrhh-design.md`).

## Global Constraints

- Idioma: interfaz, comentarios y commits en español.
- **Quién ve la analítica y exporta:** solo `admin_rrhh` y `analista_rrhh` (el super admin cuenta como `admin_rrhh`). Jefatura, colaborador y auditor: ni entrada de menú, ni página (redirige), ni Excel (403). La única fuente es `puedeVerAnalitica(role)` de `lib/rrhh/permissions.ts`.
- **Portada:** `/portales/rrhh` redirige por rol con `destinoDePortada(role, alcanceTipo)`: admin y analista → `/portales/rrhh/analitica`; resto de alcance `todos` → `/portales/rrhh/catalogos`; `equipo` → `/portales/rrhh/colaboradores`; `propio` → `/portales/rrhh/inicio`. La pantalla de Catálogos se mueve **sin cambios de comportamiento** a `/portales/rrhh/catalogos`.
- **Alcance primero (doble cerrojo, ya vigente):** toda lectura aplica `aplicarAlcance` y se filtra en memoria por el conjunto de ids de `getColaboradores(ámbito, alcance, { incluirInactivos: true })`. Las listas del `detalle` se construyen **solo** con filas ya filtradas. Un conjunto vacío no deja pasar nada.
- **Nunca** en listas, pantalla, Excel ni URL: salario, moneda, banda salarial (`getPuestos(ámbito, false)`), diagnóstico, médico, centro médico, notas, motivos, comentarios ni el correo de las personas. `COLUMNAS_PROHIBIDAS` y su test siguen vigentes; solo se agregan `periodo` (evaluaciones) y `fecha_objetivo` (procesos) a las columnas permitidas.
- Listas en pantalla: máximo **1000 filas por lista** (`recortarDetalle`), conservando el total y avisando; el Excel trae todas.
- Un texto que empiece por `=`, `+`, `-` o `@` (un nombre) se escribe en el Excel como texto, nunca como fórmula.
- Fechas ISO `YYYY-MM-DD`, aritmética en UTC; `hoy` llega por parámetro (`fechaEnHonduras()` en la página y en la ruta).
- Tests de componente: `// @vitest-environment jsdom` en la primera línea. Los tests no recortan el fuente por línea vacía (`\n\n`): con CRLF no coincide; se parte por `/\r?\n/`. Los archivos fuente del repo están en CRLF en esta máquina: editarlos con una herramienta que lo preserve y comprobar con `git diff --stat` que solo cambian las líneas previstas.
- Usar `Button`/`clasesBoton` compartidos (los guardianes de `lib/ui` fallan con una receta de botón azul copiada o con un botón solo-icono sin `aria-label`).
- Git: `env -u GITHUB_TOKEN` y `git -c credential.helper=manager` para operaciones con red. Antes de cada commit, `git branch --show-current` y `git status --short`.
- Verificar en worktree limpio **después del último commit** (ver "Procedimiento de verificación"). Hay 4 tests de `rrhh/edicion` que fallan en `main` desde antes: no cuentan como regresión. `lib/rrhh/embebidos.test.ts` y `lib/ui/boton-solo-icono.test.ts` pueden fallar de forma intermitente bajo carga: volver a correrlos solos antes de dar nada por roto.

**Sobre los tests de las Tasks 6 y 10:** extienden el doble de Supabase y los fixtures que ya existen en `analitica-server.test.ts` y `analitica-view.test.tsx`, cuya forma exacta hay que leer antes de escribirlos; por eso se especifican por comportamiento (una lista numerada de casos, cada uno con su aserción) y no como código copiable. Los de las demás tareas van como código completo.

## Hallazgos del plan (decididos al planificar)

1. **Las revalidaciones no hay que tocarlas.** Todas las acciones usan `revalidatePath(RUTA, 'layout')` con `RUTA = '/portales/rrhh'`; el tipo `layout` cubre la ruta nueva de Catálogos.
2. **Dos tests estructurales de `lib/rrhh/menu.test.ts` leen `app/portales/rrhh/page.tsx`** (la raíz como primera pantalla y la raíz como guarda de catálogos). Se actualizan en la Task 3; son una consecuencia prevista del cambio, no una regresión.
3. **`nombresDePersonas`** (el mapa id → nombre que hoy viaja al cliente) deja de hacer falta cuando las listas llevan el nombre: se retira en la Task 10 (era el menor M-5 de la revisión final de B1).
4. **`FueraHoy` y `ausentesHoy`:** el detalle de "Fuera hoy" se construye aparte (con `employeeId`) para no cambiar el tipo `FueraHoy` que usan tests existentes.

## Review Focus

1. **Acceso:** una jefatura, un colaborador o un auditor no llegan al tablero ni al Excel por ningún camino (menú, URL, ruta de descarga) (Tasks 1, 3, 13).
2. **Alcance de las filas por persona:** una persona ajena presente en cualquier lectura no aparece en ninguna lista (Task 6).
3. **Privacidad:** ninguna lista ni hoja lleva columnas prohibidas ni correos; con alcance distinto de `todos` los tipos sensibles salen velados y no hay incapacidades (Tasks 5, 6, 12).
4. **Texto como fórmula:** un nombre que empiece por `=` queda como texto en el Excel (Task 12).
5. **Recorte:** una lista de más de 1000 filas se recorta con total y aviso en pantalla y completa en el Excel (Tasks 7, 9, 13).
6. **Portada:** cada rol aterriza donde debe y no hay bucles de redirección (Tasks 1, 3).

---

# PR 1 — Acceso y portada

Rama: se continúa en `docs/analitica-detalle-excel` (ya contiene spec y plan). Título del PR: `feat(rrhh): la analítica es solo de admin y RRHH, y la primera pantalla del portal (1/4)`. **Es el único PR que cambia quién ve algo en producción** (quita el acceso que B1 dio a jefaturas y auditores) y mueve la pantalla de Catálogos.

### Task 0: Guardar este plan

**Files:** Create: `docs/superpowers/plans/2026-10-11-analitica-detalle-y-excel.md` (este archivo).

- [ ] **Step 1:** `git branch --show-current` → `docs/analitica-detalle-excel`.
- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/plans/2026-10-11-analitica-detalle-y-excel.md
git commit -m "docs: plan de las listas por persona y la exportación a Excel de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 1: `puedeVerAnalitica` y `destinoDePortada` (puras)

**Files:**
- Modify: `lib/rrhh/permissions.ts` (agregar `puedeVerAnalitica` al final, antes del comentario final sobre `ROLE_LABELS` si lo hubiera)
- Create: `lib/rrhh/portada.ts`
- Test: `lib/rrhh/portada.test.ts`

**Interfaces:**
- Produces: `puedeVerAnalitica(role: RrhhRole): boolean`; `destinoDePortada(role: RrhhRole, alcance: TipoAlcance): string`; `RUTA_ANALITICA`, `RUTA_CATALOGOS` (strings).

- [ ] **Step 1: Test que falla** (`lib/rrhh/portada.test.ts`)

```ts
import { describe, it, expect } from 'vitest'
import { puedeVerAnalitica, type RrhhRole } from './permissions'
import { destinoDePortada, RUTA_ANALITICA, RUTA_CATALOGOS } from './portada'
import type { TipoAlcance } from './alcance'

const ROLES: RrhhRole[] = ['admin_rrhh', 'analista_rrhh', 'jefatura', 'colaborador', 'auditor']

describe('puedeVerAnalitica', () => {
  it('solo admin_rrhh y analista_rrhh', () => {
    expect(ROLES.filter(puedeVerAnalitica)).toEqual(['admin_rrhh', 'analista_rrhh'])
  })
  it('jefatura, colaborador y auditor no', () => {
    for (const r of ['jefatura', 'colaborador', 'auditor'] as const) expect(puedeVerAnalitica(r)).toBe(false)
  })
})

describe('destinoDePortada', () => {
  it('admin y analista aterrizan en la analítica', () => {
    expect(destinoDePortada('admin_rrhh', 'todos')).toBe('/portales/rrhh/analitica')
    expect(destinoDePortada('analista_rrhh', 'todos')).toBe('/portales/rrhh/analitica')
    expect(RUTA_ANALITICA).toBe('/portales/rrhh/analitica')
  })
  it('el auditor (alcance todos) aterriza donde aterrizaba: catálogos', () => {
    expect(destinoDePortada('auditor', 'todos')).toBe('/portales/rrhh/catalogos')
    expect(RUTA_CATALOGOS).toBe('/portales/rrhh/catalogos')
  })
  it('la jefatura aterriza en su equipo y el colaborador en su inicio', () => {
    expect(destinoDePortada('jefatura', 'equipo')).toBe('/portales/rrhh/colaboradores')
    expect(destinoDePortada('colaborador', 'propio')).toBe('/portales/rrhh/inicio')
  })
  it('el rol manda sobre el alcance: un admin siempre va a la analítica', () => {
    for (const a of ['todos', 'equipo', 'propio'] as TipoAlcance[]) {
      expect(destinoDePortada('admin_rrhh', a)).toBe('/portales/rrhh/analitica')
    }
  })
  it('sin bucles: el destino nunca es la raíz del portal', () => {
    for (const r of ROLES) for (const a of ['todos', 'equipo', 'propio'] as TipoAlcance[]) {
      expect(destinoDePortada(r, a)).not.toBe('/portales/rrhh')
    }
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/portada.test.ts` → FAIL (no existen `puedeVerAnalitica` ni `./portada`).

- [ ] **Step 3: Implementar.** En `lib/rrhh/permissions.ts`, agregar al final del archivo (respetando los finales de línea CRLF):

```ts
/**
 * Quién puede ver el tablero de analítica y exportarlo: la administración de RRHH y el analista.
 *
 * Es la ÚNICA fuente: la usan el menú, la página y la ruta de descarga. Jefatura, colaborador y
 * auditor quedan fuera a propósito —el tablero lista personas con su nombre y sus fechas de salida,
 * ausencia y contrato—; abrírselo a otro rol es cambiar esta línea y nada más.
 */
export function puedeVerAnalitica(role: RrhhRole): boolean {
  return role === 'admin_rrhh' || role === 'analista_rrhh'
}
```

`lib/rrhh/portada.ts`:

```ts
import type { TipoAlcance } from './alcance'
import { puedeVerAnalitica, type RrhhRole } from './permissions'

export const RUTA_ANALITICA = '/portales/rrhh/analitica'
export const RUTA_CATALOGOS = '/portales/rrhh/catalogos'

/**
 * A dónde aterriza cada rol al entrar al portal de RRHH. La raíz `/portales/rrhh` no tiene pantalla
 * propia: redirige con esto. El ROL manda sobre el alcance (admin y analista van al tablero); los
 * demás aterrizan donde ya aterrizaban antes del tablero. Ningún destino es la propia raíz, así que
 * no puede haber bucles.
 */
export function destinoDePortada(role: RrhhRole, alcance: TipoAlcance): string {
  if (puedeVerAnalitica(role)) return RUTA_ANALITICA
  if (alcance === 'todos') return RUTA_CATALOGOS
  if (alcance === 'equipo') return '/portales/rrhh/colaboradores'
  return '/portales/rrhh/inicio'
}
```

- [ ] **Step 4:** `npx vitest run lib/rrhh/portada.test.ts` → PASS.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/permissions.ts lib/rrhh/portada.ts lib/rrhh/portada.test.ts
git commit -m "feat(rrhh): quién ve la analítica y a dónde aterriza cada rol

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 2: El menú, el sidebar y el layout

**Files:**
- Modify: `lib/rrhh/menu.ts`, `lib/rrhh/menu.test.ts`, `components/rrhh/sidebar.tsx`, `app/portales/rrhh/layout.tsx`

**Interfaces:**
- Consumes: `puedeVerAnalitica` (Task 1).
- Produces: `OpcionesMenu { analitica?: boolean }`; `menuDeAlcance(tipo, opciones?)`; `alcanceVe(tipo, clave, opciones?)`; el sidebar recibe `puedeAnalitica: boolean`.

- [ ] **Step 1: Tests que fallan** (en `lib/rrhh/menu.test.ts`)

Reemplazar los dos tests de B1 (`'la analítica aparece para alcance todos y equipo, y no para propio'` y `'la analítica apunta a /portales/rrhh/analitica'`) por:

```ts
  it('la analítica NO aparece por defecto, en ningún alcance', () => {
    for (const tipo of TIPOS) expect(claves(menuDeAlcance(tipo))).not.toContain('analitica')
  })

  it('con la opción analitica, el menú de gestión la trae como PRIMERA entrada, en "Resumen"', () => {
    const menu = menuDeAlcance('todos', { analitica: true })
    expect(menu[0]!.title).toBe('Resumen')
    expect(menu[0]!.items).toEqual([
      { clave: 'analitica', label: 'Analítica', href: '/portales/rrhh/analitica' },
    ])
  })

  it('el autoservicio ignora la opción analitica: quien se alcanza solo a sí mismo nunca la ve', () => {
    expect(claves(menuDeAlcance('propio', { analitica: true }))).not.toContain('analitica')
  })

  it('los catálogos viven en /portales/rrhh/catalogos', () => {
    const item = menuDeAlcance('todos').flatMap(s => s.items).find(i => i.clave === 'catalogos')
    expect(item?.href).toBe('/portales/rrhh/catalogos')
  })

  it.each(TIPOS)('con la opción analitica, el menú de %s tampoco repite claves ni hrefs', tipo => {
    const m = menuDeAlcance(tipo, { analitica: true })
    expect(new Set(claves(m)).size).toBe(claves(m).length)
    expect(new Set(hrefs(m)).size).toBe(hrefs(m).length)
  })
```

Y en `describe('alcanceVe')` agregar:

```ts
  it('alcanceVe respeta la opción analitica', () => {
    expect(alcanceVe('todos', 'analitica')).toBe(false)
    expect(alcanceVe('todos', 'analitica', { analitica: true })).toBe(true)
    expect(alcanceVe('propio', 'analitica', { analitica: true })).toBe(false)
  })
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/menu.test.ts` → FAIL (la entrada de B1 sigue en `Expediente`, no hay opción, el href de catálogos es la raíz).

- [ ] **Step 3: Implementar en `lib/rrhh/menu.ts`:**
  - Agregar, antes de `AUTOSERVICIO` o junto a las interfaces: `export interface OpcionesMenu { /** Incluye la entrada Analítica: solo para quien `puedeVerAnalitica`. */ analitica?: boolean }`.
  - En `gestion`, **quitar** la entrada `{ clave: 'analitica', label: 'Analítica', href: `${RAIZ}/analitica` }` de la sección `Expediente` (la agregó B1) y cambiar el href del catálogo a `${RAIZ}/catalogos` (el `push` del final de `gestion`). La firma pasa a `function gestion(tipo: Exclude<TipoAlcance, 'propio'>, opciones: OpcionesMenu): SeccionMenuRrhh[]` y, antes de `return secciones`, si `opciones.analitica` es verdadero: `secciones.unshift({ title: 'Resumen', items: [{ clave: 'analitica', label: 'Analítica', href: `${RAIZ}/analitica` }] })`.
  - `export function menuDeAlcance(tipo: TipoAlcance, opciones: OpcionesMenu = {}): SeccionMenuRrhh[] { return tipo === 'propio' ? AUTOSERVICIO : gestion(tipo, opciones) }`.
  - `export function alcanceVe(tipo: TipoAlcance, clave: string, opciones: OpcionesMenu = {}): boolean { return menuDeAlcance(tipo, opciones).some(s => s.items.some(i => i.clave === clave)) }`.
  - Actualizar los comentarios: ya no se dice que la raíz es el catálogo.

  En `components/rrhh/sidebar.tsx`: agregar la prop `puedeAnalitica: boolean` a `RrhhSidebar` y llamar `menuDeAlcance(alcance, { analitica: puedeAnalitica })`. El mapa `ICONOS` ya tiene `analitica` y `catalogos`; no cambia.

  En `app/portales/rrhh/layout.tsx`: importar `puedeVerAnalitica` de `@/lib/rrhh/permissions` y pasar `puedeAnalitica={puedeVerAnalitica(perms.role)}` a `<RrhhSidebar ... />` (`perms` ya está desestructurado del contexto).

- [ ] **Step 4:** `npx vitest run lib/rrhh/menu.test.ts components/portal-sidebar.test.tsx` → PASS (los dos tests estructurales que leen la raíz del portal **siguen verdes** hasta la Task 3, porque la raíz todavía no cambió).
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/menu.ts lib/rrhh/menu.test.ts components/rrhh/sidebar.tsx app/portales/rrhh/layout.tsx
git commit -m "feat(rrhh): la entrada Analítica del menú es solo para admin y analista

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 3: Rutas — Catálogos a su ruta, la raíz como portada y la guarda de la analítica

**Files:**
- Create: `app/portales/rrhh/catalogos/page.tsx` (el contenido actual de `app/portales/rrhh/page.tsx`, movido)
- Modify: `app/portales/rrhh/page.tsx` (pasa a ser el enrutador), `app/portales/rrhh/analitica/page.tsx`, `lib/rrhh/menu.test.ts` (los dos tests estructurales)

**Interfaces:**
- Consumes: `destinoDePortada`, `puedeVerAnalitica` (Task 1), `menuDeAlcance`/`alcanceVe` (Task 2).

- [ ] **Step 1: Tests estructurales que fallan.** En `lib/rrhh/menu.test.ts`:
  - Reemplazar el test `'el tablero es la primera pantalla: la raíz del portal lo manda ahí'` (lee `app/portales/rrhh/page.tsx` y busca `'/portales/rrhh/inicio'`) por:

```ts
  it('la raíz del portal manda a cada rol a su primera pantalla con destinoDePortada', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/page.tsx', 'utf8'))
    expect(s).toContain('redirect(')
    expect(s).toMatch(/destinoDePortada\(\s*perms\.role\s*,\s*alcance\.tipo\s*\)/)
  })
```
  - En `describe('las rutas administrativas se defienden solas')`, el test `'la raíz del portal (catálogos) redirige a quien no tiene alcance "todos"'` pasa a leer `app/portales/rrhh/catalogos/page.tsx` (mismas aserciones: contiene `redirect` y `alcanceVe(alcance.tipo, 'catalogos')`).
  - Agregar:

```ts
  it('la página de analítica redirige a quien no puede verla, con puedeVerAnalitica', () => {
    const s = sinComentarios(readFileSync('app/portales/rrhh/analitica/page.tsx', 'utf8'))
    expect(s).toContain('redirect(')
    expect(s).toMatch(/puedeVerAnalitica\(\s*perms\.role\s*\)/)
  })

  it('la ruta de Catálogos existe y la raíz ya no es el catálogo', () => {
    const raiz = sinComentarios(readFileSync('app/portales/rrhh/page.tsx', 'utf8'))
    expect(raiz).not.toContain('CatalogosView')
    const cat = sinComentarios(readFileSync('app/portales/rrhh/catalogos/page.tsx', 'utf8'))
    expect(cat).toContain('CatalogosView')
  })
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/menu.test.ts` → FAIL (no existe `catalogos/page.tsx`; la raíz sigue siendo el catálogo).

- [ ] **Step 3: Implementar.**
  1. Crear `app/portales/rrhh/catalogos/page.tsx` copiando **íntegro** el contenido actual de `app/portales/rrhh/page.tsx` (usar `git mv app/portales/rrhh/page.tsx app/portales/rrhh/catalogos/page.tsx` para conservar el historial) y renombrar la función exportada de `RrhhPage` a `CatalogosPage`. No cambiar nada más (su guarda con `alcanceVe(alcance.tipo, 'catalogos')` y sus redirecciones se quedan).
  2. Crear el nuevo `app/portales/rrhh/page.tsx`:

```tsx
import { redirect } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { destinoDePortada } from '@/lib/rrhh/portada'

/**
 * La raíz del portal no tiene pantalla: manda a cada rol a su primera pantalla. Admin y analista
 * aterrizan en el tablero de analítica; el auditor en catálogos (donde aterrizaba); la jefatura en
 * su equipo y el colaborador en su inicio. Los catálogos viven ahora en /portales/rrhh/catalogos.
 */
export default async function RrhhPage() {
  const { perms, alcance } = await requireRrhhPerms()
  redirect(destinoDePortada(perms.role, alcance.tipo))
}
```
  3. En `app/portales/rrhh/analitica/page.tsx`: cambiar la desestructuración a `const { email, perms, alcance, ambito, empresas } = await requireRrhhPerms()`, reemplazar la guarda por `if (!puedeVerAnalitica(perms.role)) redirect(destinoDePortada(perms.role, alcance.tipo))`, quitar el import de `alcanceVe` y agregar los de `puedeVerAnalitica` (`@/lib/rrhh/permissions`) y `destinoDePortada` (`@/lib/rrhh/portada`). Actualizar el comentario de la página (ya no es "quien no ve la entrada").
  4. Comprobar que no queda ninguna otra referencia que trate la raíz como catálogos: `grep -rn "portales/rrhh\"\|portales/rrhh'" app components lib` solo debe mostrar `lib/portales.ts` (la URL del portal), `components/rrhh/sidebar.tsx` (`raiz=`) y las constantes `RUTA` de las acciones (que usan `'layout'`).

- [ ] **Step 4:** `npx vitest run lib/rrhh components/rrhh components/portal-sidebar.test.tsx lib/ui` → PASS (salvo los 4 conocidos); `npx eslint app/portales/rrhh lib/rrhh components/rrhh` sin errores nuevos; `npx tsc --noEmit` sin errores que mencionen estos archivos.
- [ ] **Step 5: Commit**

```bash
git add app/portales/rrhh lib/rrhh/menu.test.ts
git commit -m "feat(rrhh): la raíz del portal manda a cada rol a su primera pantalla; catálogos a su ruta

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 4: Verificar y abrir el PR 1

- [ ] **Step 1:** Verificación en worktree limpio (`N=1`, ver "Procedimiento de verificación").
- [ ] **Step 2: Recorrido con sesión** (requiere cuenta de Google; si no es posible, anotarlo en el PR): entrar al portal de RRHH como `admin_rrhh`/`analista_rrhh` (debe aterrizar en Analítica), como jefatura (en Colaboradores), como colaborador (en Inicio) y como auditor (en Catálogos); escribir `/portales/rrhh/analitica` como jefatura (debe redirigir); abrir Catálogos desde el menú y editar un departamento (debe refrescarse).
- [ ] **Step 3:** Push de `docs/analitica-detalle-excel` y `gh pr create --base main --title "feat(rrhh): la analítica es solo de admin y RRHH, y la primera pantalla del portal (1/4)"`. El cuerpo debe decir, arriba: quién pierde el acceso (jefaturas y auditores), que Catálogos pasa a `/portales/rrhh/catalogos` y que la raíz redirige.

---

# PR 2 — Filas por persona

Rama: `feat/analitica-detalle` desde `docs/analitica-detalle-excel` (apilada sobre el PR 1; si el PR 1 ya está mergeado, desde `main`). Título: `feat(rrhh): filas por persona de la analítica (2/4)`.

### Task 5: `detalle.ts` — las listas por persona (puras)

**Files:**
- Create: `lib/rrhh/analitica/detalle.ts`
- Modify: `lib/rrhh/analitica/contratos.ts` (tipos opcionales), `lib/rrhh/analitica/columnas.ts` (dos columnas)
- Test: `lib/rrhh/analitica/detalle.test.ts`

**Interfaces:**
- Consumes: `plantillaA`, `altasEn`, `bajasEn`, `fechasIncompletas`, `sinFechaDeBaja` (`./plantilla`); `cuentaComoAusentismo`, `AusenciaAnalitica`, `IncapacidadAnalitica` (`./ausentismo`); `ContratoAnalitico`, `EvaluacionAnalitica`, `ProcesoAnalitico` (`./contratos`); `SaldoAnalitico`, `UMBRAL_SALDO_DIAS`, `VENTANA_VENCIMIENTO_DIAS` (`./vacaciones`); `velarSegunAlcance` (`./velo`); `antiguedad` (`@/lib/rrhh/organigrama`); `diasDelRango` (`@/lib/rrhh/calendario`); `diferenciaEnDias` (`@/lib/rrhh/tablero`); `PersonaAnalitica`, `Rango` (`./tipos`); `TipoAlcance` (`../alcance`).
- Produces: `FichaPersona`, las once filas, `DetalleAnalitica`, `EntradaDetalle`, `armarDetalle(e)`.

- [ ] **Step 1: Ampliar los tipos y columnas (sin romper nada).** En `contratos.ts`: `EvaluacionAnalitica` gana `periodo?: string` y `ProcesoAnalitico` gana `fecha_objetivo?: string | null` (opcionales: los tests existentes construyen objetos sin ellos). En `columnas.ts`: `COLUMNAS_EVALUACION = 'id,employee_id,estado,periodo,enviada_el,created_at'` y `COLUMNAS_PROCESO = 'id,employee_id,tipo,estado,fecha_objetivo'`. Correr `npx vitest run lib/rrhh/analitica/columnas.test.ts` (debe seguir verde: `periodo` y `fecha_objetivo` no contienen ninguna palabra de `COLUMNAS_PROHIBIDAS`).

- [ ] **Step 2: Test que falla** (`lib/rrhh/analitica/detalle.test.ts`)

```ts
import { describe, it, expect } from 'vitest'
import { armarDetalle, type EntradaDetalle, type FichaPersona } from './detalle'
import type { PersonaAnalitica } from './tipos'

const ficha = (id: string, nombre: string, extra: Partial<FichaPersona> = {}): FichaPersona => ({
  id, nombre, departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', empresa: 'MPL',
  tipoContrato: 'permanente', estadoLaboral: 'activo', inicio: '2025-01-01', fin: null, ...extra,
})
const persona = (id: string, start: string | null, end: string | null = null, estado = 'activo'): PersonaAnalitica => ({
  id, empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: estado, start_date: start, end_date: end,
})

const FICHAS = new Map<string, FichaPersona>([
  ['A', ficha('A', 'Ana Pérez', { inicio: '2025-01-01' })],
  ['B', ficha('B', 'Beto Ruiz', { inicio: '2025-01-01', fin: '2026-03-10', estadoLaboral: 'inactivo' })],
  ['C', ficha('C', 'Carla Soto', { inicio: '2026-03-05' })],
  ['D', ficha('D', 'Dani Vega', { inicio: null, estadoLaboral: 'activo' })],   // sin ingreso: incompleto
  ['E', ficha('E', 'Eli Mora', { inicio: '2020-01-01', estadoLaboral: 'inactivo' })], // inactivo sin baja
])
const base = (extra: Partial<EntradaDetalle> = {}): EntradaDetalle => ({
  hoy: '2026-03-20',
  rango: { desde: '2026-03-01', hasta: '2026-03-31' },
  alcanceTipo: 'todos', miEmployeeId: null,
  personas: [
    persona('A', '2025-01-01'), persona('B', '2025-01-01', '2026-03-10', 'inactivo'),
    persona('C', '2026-03-05'), persona('D', null), persona('E', '2020-01-01', null, 'inactivo'),
  ],
  fichas: FICHAS, ausencias: [], incapacidades: [], saldos: [], contratos: [], evaluaciones: [],
  procesos: [], fueraHoy: [],
  ...extra,
})

describe('plantilla, altas, bajas e incompletos', () => {
  it('la plantilla al cierre son A y C, ordenadas por nombre, con ingreso y antigüedad', () => {
    const f = armarDetalle(base()).plantilla
    expect(f.map(x => x.id)).toEqual(['A', 'C'])
    expect(f[0]).toMatchObject({ nombre: 'Ana Pérez', departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', ingreso: '2025-01-01' })
    expect(f[0]!.antiguedadMeses).toBe(14) // 2025-01-01 → 2026-03-31
    expect(f[1]!.antiguedadMeses).toBe(0)
  })
  it('las altas del periodo son las de start_date dentro del rango, con el ingreso', () => {
    const f = armarDetalle(base()).altas
    expect(f.map(x => x.id)).toEqual(['C'])
    expect(f[0]).toMatchObject({ ingreso: '2026-03-05', tipoContrato: 'permanente' })
  })
  it('las bajas del periodo son las de end_date dentro del rango, con fecha y antigüedad al salir', () => {
    const f = armarDetalle(base()).bajas
    expect(f.map(x => x.id)).toEqual(['B'])
    expect(f[0]).toMatchObject({ baja: '2026-03-10', ingreso: '2025-01-01' })
    expect(f[0]!.antiguedadMeses).toBe(14) // 2025-01-01 → 2026-03-10 = 1 año y 2 meses
  })
  it('los incompletos dicen QUÉ falta', () => {
    const f = armarDetalle(base()).incompletos
    expect(f.map(x => [x.id, x.falta])).toEqual([
      ['D', 'Sin fecha de ingreso'],
      ['E', 'Inactivo sin fecha de baja'],
    ])
  })
  it('una baja anterior al ingreso se explica', () => {
    const e = base({ personas: [persona('F', '2026-03-10', '2026-03-01')], fichas: new Map([['F', ficha('F', 'Fer Gil', { inicio: '2026-03-10', fin: '2026-03-01' })]]) })
    expect(armarDetalle(e).incompletos[0]!.falta).toBe('Baja anterior al ingreso')
  })
  it('una persona sin ficha no desaparece: sale con "(sin nombre)"', () => {
    const e = base({ personas: [persona('Z', '2026-03-05')], fichas: new Map() })
    expect(armarDetalle(e).altas[0]!.nombre).toBe('(sin nombre)')
  })
})

describe('ausencias e incapacidades', () => {
  const aus = (id: string, fecha: string, tipo: string) => ({ employee_id: id, fecha, tipo, departamentoId: 'd1' })
  it('lista cada día del periodo con el tipo y si cuenta como ausentismo', () => {
    const f = armarDetalle(base({ ausencias: [
      aus('A', '2026-03-03', 'incapacidad'), aus('A', '2026-03-04', 'vacaciones'),
      aus('C', '2026-02-10', 'incapacidad'), // fuera del periodo
    ] })).ausencias
    expect(f.map(x => [x.id, x.fecha, x.tipo, x.cuenta])).toEqual([
      ['A', '2026-03-03', 'incapacidad', true],
      ['A', '2026-03-04', 'vacaciones', false],
    ])
  })
  it('con alcance distinto de todos, los tipos sensibles ajenos salen velados pero cuenta se calcula antes', () => {
    const f = armarDetalle(base({ alcanceTipo: 'equipo', miEmployeeId: 'C', ausencias: [aus('A', '2026-03-03', 'incapacidad')] })).ausencias
    expect(f[0]!.tipo).not.toBe('incapacidad')
    expect(f[0]!.cuenta).toBe(true)
  })
  it('las incapacidades registradas que tocan el periodo traen los días dentro de él', () => {
    const inc = (estado: string) => ({ employee_id: 'A', tipo: 'enfermedad', desde: '2026-02-25', hasta: '2026-03-05', estado })
    const f = armarDetalle(base({ incapacidades: [inc('registrada'), inc('reportada')] })).incapacidades
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ id: 'A', tipo: 'enfermedad', desde: '2026-02-25', hasta: '2026-03-05', dias: 5 })
  })
  it('sin alcance todos no hay lista de incapacidades', () => {
    const e = base({ alcanceTipo: 'equipo', miEmployeeId: 'A', incapacidades: [{ employee_id: 'A', tipo: 'enfermedad', desde: '2026-03-01', hasta: '2026-03-02', estado: 'registrada' }] })
    expect(armarDetalle(e).incapacidades).toEqual([])
  })
  it('fuera hoy trae el nombre y los tipos tal como llegan (ya velados por el servidor)', () => {
    const f = armarDetalle(base({ fueraHoy: [{ employeeId: 'A', tipos: ['permiso_con_sueldo'] }] })).fueraHoy
    expect(f).toEqual([{ id: 'A', nombre: 'Ana Pérez', departamento: 'Operaciones', tipos: ['permiso_con_sueldo'] }])
  })
})

describe('saldos, contratos, evaluaciones y procesos', () => {
  it('saldos: marca más de 30 días y por vencer, ordenados de mayor a menor saldo', () => {
    const f = armarDetalle(base({ saldos: [
      { employee_id: 'A', departamentoId: 'd1', disponible: 31, vencimiento: { numero: 1, dias: 5, fecha: '2026-04-01' } },
      { employee_id: 'C', departamentoId: 'd1', disponible: 30, vencimiento: null },
    ] })).saldos
    expect(f.map(x => x.id)).toEqual(['A', 'C'])
    expect(f[0]).toMatchObject({ saldo: 31, masDe30: true, porVencer: true, venceFecha: '2026-04-01', venceDias: 12 })
    expect(f[1]).toMatchObject({ saldo: 30, masDe30: false, porVencer: false, venceFecha: null, venceDias: null })
  })
  it('contratos: vigentes que vencen en 90 días o ya vencidos, con cubeta, de más urgente a menos', () => {
    const c = (id: string, fin: string | null, vigente = true) => ({ employee_id: id, tipo: 'temporal', fecha_fin: fin, vigente })
    const f = armarDetalle(base({ contratos: [
      c('A', '2026-06-10'),            // +82 días → 61-90
      c('C', '2026-03-18'),            // vencido (−2)
      c('B', '2026-03-20'),            // hoy → 0-30
      c('D', '2026-06-19'),            // +91 → fuera
      c('E', '2026-03-25', false),     // no vigente
    ] })).contratos
    expect(f.map(x => [x.id, x.diasRestantes, x.cubeta])).toEqual([
      ['C', -2, 'vencido'], ['B', 0, '0-30'], ['A', 82, '61-90'],
    ])
  })
  it('evaluaciones: creadas en el periodo o enviadas sin firmar hace más de 30 días', () => {
    const ev = (id: string, estado: string, creada: string, enviada: string | null) =>
      ({ employee_id: id, estado, periodo: '2025', created_at: `${creada}T10:00:00Z`, enviada_el: enviada ? `${enviada}T10:00:00Z` : null })
    const f = armarDetalle(base({ evaluaciones: [
      ev('A', 'borrador', '2026-03-05', null),            // del periodo
      ev('C', 'enviada', '2026-01-01', '2026-02-01'),     // vieja y sin firmar (47 días)
      ev('B', 'firmada', '2026-01-01', '2026-01-02'),     // ni del periodo ni pendiente
    ] })).evaluaciones
    expect(f.map(x => x.id)).toEqual(['C', 'A']) // sin firmar primero
    expect(f[0]).toMatchObject({ sinFirmar30: true, diasDesdeEnvio: 47, periodo: '2025', enviada: '2026-02-01' })
    expect(f[1]).toMatchObject({ sinFirmar30: false, diasDesdeEnvio: null, enviada: null })
  })
  it('procesos: alta o baja, con estado y fecha objetivo, los sin fecha al final', () => {
    const f = armarDetalle(base({ procesos: [
      { employee_id: 'A', tipo: 'offboarding', estado: 'bloqueado', fecha_objetivo: null },
      { employee_id: 'C', tipo: 'onboarding', estado: 'abierto', fecha_objetivo: '2026-03-25' },
    ] })).procesos
    expect(f.map(x => [x.id, x.tipo, x.fechaObjetivo])).toEqual([
      ['C', 'alta', '2026-03-25'], ['A', 'baja', null],
    ])
  })
})

describe('nada de datos prohibidos', () => {
  it('ninguna clave de ninguna fila habla de salario, diagnóstico ni correo', () => {
    const json = JSON.stringify(armarDetalle(base({ fueraHoy: [{ employeeId: 'A', tipos: ['x'] }] }))).toLowerCase()
    for (const p of ['salario', 'moneda', 'diagnostico', 'medico', 'correo', 'email']) expect(json).not.toContain(p)
  })
})
```

- [ ] **Step 3:** `npx vitest run lib/rrhh/analitica/detalle.test.ts` → FAIL (`./detalle` no existe).

- [ ] **Step 4: Implementar** `lib/rrhh/analitica/detalle.ts`:

```ts
import { diasDelRango } from '@/lib/rrhh/calendario'
import { antiguedad } from '@/lib/rrhh/organigrama'
import { diferenciaEnDias } from '@/lib/rrhh/tablero'
import type { TipoAlcance } from '../alcance'
import { cuentaComoAusentismo, type AusenciaAnalitica, type IncapacidadAnalitica } from './ausentismo'
import type { ContratoAnalitico, EvaluacionAnalitica, ProcesoAnalitico } from './contratos'
import { altasEn, bajasEn, fechasIncompletas, plantillaA, sinFechaDeBaja } from './plantilla'
import type { PersonaAnalitica, Rango } from './tipos'
import { UMBRAL_SALDO_DIAS, VENTANA_VENCIMIENTO_DIAS, type SaldoAnalitico } from './vacaciones'
import { velarSegunAlcance } from './velo'

/**
 * Las listas por persona detrás de cada cifra del tablero. Todo se calcula con funciones puras a
 * partir de datos YA filtrados por alcance, ámbito y conjunto de ids (ver analitica-server.ts): este
 * módulo no consulta nada, así que no puede traer a alguien que el servidor no trajo.
 *
 * Cada fila lleva el `id` del colaborador (para enlazar a su ficha) y SOLO lo que se muestra: nunca
 * salario, diagnóstico, texto libre ni correo.
 */
export interface FichaPersona {
  id: string
  nombre: string
  departamento: string
  sede: string
  puesto: string
  empresa: string
  tipoContrato: string
  estadoLaboral: string
  inicio: string | null
  fin: string | null
}

interface Base { id: string; nombre: string; departamento: string }
export interface FilaPlantilla extends Base { sede: string; puesto: string; empresa: string; tipoContrato: string; ingreso: string | null; antiguedadMeses: number | null }
export interface FilaAlta extends Base { sede: string; puesto: string; empresa: string; tipoContrato: string; ingreso: string }
export interface FilaBaja extends Base { sede: string; puesto: string; empresa: string; ingreso: string | null; baja: string; antiguedadMeses: number | null }
export interface FilaIncompleta extends Base { sede: string; empresa: string; estadoLaboral: string; ingreso: string | null; baja: string | null; falta: string }
export interface FilaAusencia extends Base { fecha: string; tipo: string; cuenta: boolean }
export interface FilaIncapacidad extends Base { tipo: string; desde: string; hasta: string; dias: number }
export interface FilaFueraHoy extends Base { tipos: string[] }
export interface FilaSaldo extends Base { saldo: number; venceFecha: string | null; venceDias: number | null; masDe30: boolean; porVencer: boolean }
export type CubetaContrato = 'vencido' | '0-30' | '31-60' | '61-90'
export interface FilaContrato extends Base { tipoContrato: string; fin: string; diasRestantes: number; cubeta: CubetaContrato }
export interface FilaEvaluacion extends Base { periodo: string; estado: string; creada: string; enviada: string | null; diasDesdeEnvio: number | null; sinFirmar30: boolean }
export interface FilaProceso extends Base { tipo: 'alta' | 'baja'; estado: string; fechaObjetivo: string | null }

export interface DetalleAnalitica {
  plantilla: FilaPlantilla[]
  altas: FilaAlta[]
  bajas: FilaBaja[]
  incompletos: FilaIncompleta[]
  ausencias: FilaAusencia[]
  incapacidades: FilaIncapacidad[]
  fueraHoy: FilaFueraHoy[]
  saldos: FilaSaldo[]
  contratos: FilaContrato[]
  evaluaciones: FilaEvaluacion[]
  procesos: FilaProceso[]
}

export interface EntradaDetalle {
  hoy: string
  rango: Rango
  alcanceTipo: TipoAlcance
  miEmployeeId: string | null
  personas: PersonaAnalitica[]
  fichas: ReadonlyMap<string, FichaPersona>
  ausencias: AusenciaAnalitica[]
  incapacidades: IncapacidadAnalitica[]
  saldos: SaldoAnalitico[]
  contratos: ContratoAnalitico[]
  evaluaciones: EvaluacionAnalitica[]
  procesos: ProcesoAnalitico[]
  /** Quién está fuera hoy, con los tipos YA velados por el servidor si corresponde. */
  fueraHoy: { employeeId: string; tipos: string[] }[]
}

const SIN_FICHA = (id: string): FichaPersona => ({
  id, nombre: '(sin nombre)', departamento: '', sede: '', puesto: '', empresa: '',
  tipoContrato: '', estadoLaboral: '', inicio: null, fin: null,
})
const meses = (ingreso: string | null, a: string): number | null => {
  const x = antiguedad(ingreso, a)
  return x ? x.anios * 12 + x.meses : null
}
const porNombre = (a: { nombre: string }, b: { nombre: string }) => a.nombre.localeCompare(b.nombre, 'es')
const enRango = (f: string, r: Rango) => f >= r.desde && f <= r.hasta

function queFalta(p: PersonaAnalitica): string {
  if (!p.start_date) return 'Sin fecha de ingreso'
  if (sinFechaDeBaja(p)) return 'Inactivo sin fecha de baja'
  return 'Baja anterior al ingreso'
}

export function armarDetalle(e: EntradaDetalle): DetalleAnalitica {
  const f = (id: string) => e.fichas.get(id) ?? SIN_FICHA(id)
  const base = (id: string): Base => ({ id, nombre: f(id).nombre, departamento: f(id).departamento })

  const plantilla: FilaPlantilla[] = plantillaA(e.personas, e.rango.hasta).map(p => ({
    ...base(p.id), sede: f(p.id).sede, puesto: f(p.id).puesto, empresa: f(p.id).empresa,
    tipoContrato: f(p.id).tipoContrato, ingreso: p.start_date, antiguedadMeses: meses(p.start_date, e.rango.hasta),
  })).sort(porNombre)

  const altas: FilaAlta[] = altasEn(e.personas, e.rango).map(p => ({
    ...base(p.id), sede: f(p.id).sede, puesto: f(p.id).puesto, empresa: f(p.id).empresa,
    tipoContrato: f(p.id).tipoContrato, ingreso: p.start_date!,
  })).sort((a, b) => a.ingreso.localeCompare(b.ingreso) || porNombre(a, b))

  const bajas: FilaBaja[] = bajasEn(e.personas, e.rango).map(p => ({
    ...base(p.id), sede: f(p.id).sede, puesto: f(p.id).puesto, empresa: f(p.id).empresa,
    ingreso: p.start_date, baja: p.end_date!, antiguedadMeses: meses(p.start_date, p.end_date!),
  })).sort((a, b) => a.baja.localeCompare(b.baja) || porNombre(a, b))

  const incompletos: FilaIncompleta[] = e.personas.filter(fechasIncompletas).map(p => ({
    ...base(p.id), sede: f(p.id).sede, empresa: f(p.id).empresa, estadoLaboral: p.estado_laboral,
    ingreso: p.start_date, baja: p.end_date, falta: queFalta(p),
  })).sort(porNombre)

  // `cuenta` se calcula con el tipo REAL y recién después se vela: velar antes lo daría por falso.
  const ausenciasDelPeriodo = e.ausencias.filter(a => enRango(a.fecha, e.rango))
    .map(a => ({ employee_id: a.employee_id, fecha: a.fecha, tipo: a.tipo, cuenta: cuentaComoAusentismo(a.tipo) }))
  const ausencias: FilaAusencia[] = velarSegunAlcance(ausenciasDelPeriodo, e.alcanceTipo, e.miEmployeeId)
    .map(a => ({ ...base(a.employee_id), fecha: a.fecha, tipo: a.tipo, cuenta: a.cuenta }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || porNombre(a, b))

  // Salud: solo para quien tiene alcance `todos` (roles de RRHH). Sin diagnóstico ni médico.
  const incapacidades: FilaIncapacidad[] = e.alcanceTipo !== 'todos' ? [] : e.incapacidades
    .filter(i => i.estado === 'registrada' && i.hasta >= e.rango.desde && i.desde <= e.rango.hasta)
    .map(i => ({
      ...base(i.employee_id), tipo: i.tipo, desde: i.desde, hasta: i.hasta,
      dias: diasDelRango(i.desde > e.rango.desde ? i.desde : e.rango.desde, i.hasta < e.rango.hasta ? i.hasta : e.rango.hasta).length,
    })).sort((a, b) => a.desde.localeCompare(b.desde) || porNombre(a, b))

  const fueraHoy: FilaFueraHoy[] = e.fueraHoy.map(x => ({ ...base(x.employeeId), tipos: x.tipos })).sort(porNombre)

  const saldos: FilaSaldo[] = e.saldos.map(s => {
    const dias = s.vencimiento ? diferenciaEnDias(e.hoy, s.vencimiento.fecha) : null
    return {
      ...base(s.employee_id), saldo: s.disponible,
      venceFecha: s.vencimiento?.fecha ?? null, venceDias: dias,
      masDe30: s.disponible > UMBRAL_SALDO_DIAS,
      porVencer: dias !== null && dias >= 0 && dias <= VENTANA_VENCIMIENTO_DIAS,
    }
  }).sort((a, b) => b.saldo - a.saldo || porNombre(a, b))

  const contratos: FilaContrato[] = []
  for (const c of e.contratos) {
    if (!c.vigente || !c.fecha_fin) continue
    const dias = diferenciaEnDias(e.hoy, c.fecha_fin)
    if (dias > 90) continue
    const cubeta: CubetaContrato = dias < 0 ? 'vencido' : dias <= 30 ? '0-30' : dias <= 60 ? '31-60' : '61-90'
    contratos.push({ ...base(c.employee_id), tipoContrato: c.tipo, fin: c.fecha_fin, diasRestantes: dias, cubeta })
  }
  contratos.sort((a, b) => a.diasRestantes - b.diasRestantes || porNombre(a, b))

  const evaluaciones: FilaEvaluacion[] = []
  for (const v of e.evaluaciones) {
    const creada = v.created_at.slice(0, 10)
    const enviada = v.enviada_el ? v.enviada_el.slice(0, 10) : null
    const dias = enviada ? diferenciaEnDias(enviada, e.hoy) : null
    const sinFirmar30 = v.estado === 'enviada' && dias !== null && dias > 30
    if (!enRango(creada, e.rango) && !sinFirmar30) continue
    evaluaciones.push({
      ...base(v.employee_id), periodo: v.periodo ?? '', estado: v.estado, creada, enviada,
      diasDesdeEnvio: dias, sinFirmar30,
    })
  }
  evaluaciones.sort((a, b) => Number(b.sinFirmar30) - Number(a.sinFirmar30) || (b.diasDesdeEnvio ?? -1) - (a.diasDesdeEnvio ?? -1) || porNombre(a, b))

  const procesos: FilaProceso[] = e.procesos
    .filter(p => p.estado === 'abierto' || p.estado === 'bloqueado')
    .map(p => ({
      ...base(p.employee_id), tipo: p.tipo === 'onboarding' ? 'alta' as const : 'baja' as const,
      estado: p.estado, fechaObjetivo: p.fecha_objetivo ?? null,
    }))
    .sort((a, b) => (a.fechaObjetivo ?? '9999-99-99').localeCompare(b.fechaObjetivo ?? '9999-99-99') || porNombre(a, b))

  return { plantilla, altas, bajas, incompletos, ausencias, incapacidades, fueraHoy, saldos, contratos, evaluaciones, procesos }
}
```

- [ ] **Step 5:** `npx vitest run lib/rrhh/analitica` → PASS (los tests del módulo nuevo y todos los existentes). Si una expectativa calendárica del test no coincide con el código tras implementarlo tal cual, **no** debilitar la aserción: recalcular con el calendario (p. ej. 2025-01-01 → 2026-03-31 son 14 meses cumplidos; 2026-03-20 → 2026-06-10 son 82 días) y reportar si es el test o el código lo que está mal.
- [ ] **Step 6: Commit**

```bash
git switch -c feat/analitica-detalle
git add lib/rrhh/analitica
git commit -m "feat(rrhh): las listas por persona detrás de cada cifra de la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 6: `getAnalitica` entrega el `detalle`, con el doble cerrojo

**Files:**
- Modify: `lib/rrhh/analitica/analitica-server.ts`, `lib/rrhh/analitica/analitica-server.test.ts`

**Interfaces:**
- Consumes: `armarDetalle`, `FichaPersona`, `DetalleAnalitica` (Task 5); `getPuestos` (`@/lib/rrhh/catalogos`); `ausentesHoy` (ya importado).
- Produces: `ResultadoAnalitica = DatosAnalitica & { detalle: DetalleAnalitica; nombresDePersonas: Record<string, string> }` (`nombresDePersonas` se retira en la Task 10).

- [ ] **Step 1: Tests que fallan** (en `analitica-server.test.ts`, que ya mockea `getSupabase`, `getColaboradores`, `getAusenciasDelRango`, `getFeriados` y `getSaldosDelPadron`; leerlo primero y **extender** sus mocks con `getPuestos` de `@/lib/rrhh/catalogos` que devuelva un puesto para el `puesto_id` de las personas dentro del conjunto, y con las tablas `rrhh_departamentos`/`rrhh_evaluaciones`/`rrhh_procesos` ya existentes en el doble de Supabase). Agregar:
  1. **Alcance:** las filas del empleado ajeno (el mismo `x9` que usan los tests actuales) en ausencias, incapacidades, contratos, evaluaciones, procesos, saldos y `fueraHoy` **no aparecen en ninguna lista de `detalle`**: `JSON.stringify(resultado.detalle)` no contiene su nombre ni su id.
  2. **Nombres:** las filas de las personas del conjunto llevan su nombre y apellido, su departamento y su puesto (y la empresa por nombre).
  3. **Velo:** con `alcance` de equipo y `miEmployeeId: null`, ninguna fila de `detalle.ausencias` ni de `detalle.fueraHoy` lleva `incapacidad` ni `falta_injustificada`, y `detalle.incapacidades` es `[]`; con `alcanceTodos()` las filas conservan el tipo real y `detalle.incapacidades` trae el caso `registrada`.
  4. **Sin prohibidos:** el JSON de `detalle` no contiene ninguna palabra de `COLUMNAS_PROHIBIDAS` ni un correo (`@`).
  5. **Mutación (hacer y revertir, decirlo en el informe):** quitar temporalmente un `soloDelConjunto(...)` de `getAnalitica` y ver el test 1 en rojo; revertir.

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/analitica-server.test.ts` → FAIL (`detalle` no existe).

- [ ] **Step 3: Implementar en `analitica-server.ts`:**
  - Importar `getPuestos` (`../catalogos`), `armarDetalle`/`FichaPersona`/`DetalleAnalitica` (`./detalle`).
  - Agregar `detalle: DetalleAnalitica` al tipo `ResultadoAnalitica`.
  - Antes de `armarAnalitica`, leer los puestos **sin banda salarial**: `const puestos = await getPuestos(ambito, false, { incluirInactivos: true })` y armar `nombrePuesto = new Map(puestos.map(p => [p.id, p.nombre]))`. (El `false` es la garantía de que no viaja compensación.)
  - Construir las fichas **solo** desde `personas` (el conjunto): `new Map(personas.map(p => [p.id, { id: p.id, nombre: \`${p.first_name} ${p.last_name}\`, departamento: p.departamento_id ? (nombresDepartamento.get(p.departamento_id) ?? '') : '', sede: p.sede, puesto: p.puesto_id ? (nombrePuesto.get(p.puesto_id) ?? '') : '', empresa: p.empresa_id ? (nombresDeEmpresa(ctx.empresas).get(p.empresa_id) ?? '') : '', tipoContrato: p.tipo_contrato, estadoLaboral: p.estado_laboral, inicio: p.start_date, fin: p.end_date }]))`.
  - Llamar `armarDetalle({ hoy, rango, alcanceTipo: alcance.tipo, miEmployeeId: ctx.miEmployeeId, personas, fichas, ausencias, incapacidades, saldos, contratos, evaluaciones, procesos, fueraHoy: <ausentesHoy(visibles, hoy, ctx.miEmployeeId).map(x => ({ employeeId: x.employeeId, tipos: x.tipos }))> })`. Reutilizar el resultado de `ausentesHoy` que ya se calcula para `fueraHoy` (calcularlo una vez en una constante).
  - Devolver `{ ...datos, detalle, nombresDePersonas: ... }`.
  - El **source test** de `columnas.test.ts` (que lee `analitica-server.ts`) sigue aplicando: la palabra `correo`/`email` no debe aparecer en comentarios ni código del servidor; si hace falta mencionar el correo en un comentario, reescribirlo ("dirección de contacto").

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica components/rrhh/analitica lib/ui` → PASS; `npx eslint lib/rrhh/analitica`; `npx tsc --noEmit` sin errores de analitica.
- [ ] **Step 5: Commit**

```bash
git add lib/rrhh/analitica
git commit -m "feat(rrhh): getAnalitica entrega las listas por persona, con alcance y sin datos prohibidos

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 7: Verificar y abrir el PR 2

- [ ] **Step 1:** Verificación en worktree limpio (`N=2`).
- [ ] **Step 2:** Push de `feat/analitica-detalle` y `gh pr create --base docs/analitica-detalle-excel` (o `main` si el PR 1 ya se mergeó) con título `feat(rrhh): filas por persona de la analítica (2/4)`. En el cuerpo: que no hay cambios visibles todavía, el doble cerrojo, y que `getPuestos(ámbito, false)` mantiene fuera la banda salarial.

---

# PR 3 — Listas en pantalla

Rama: `feat/analitica-listas` desde `feat/analitica-detalle`. Título: `feat(rrhh): cada cifra de la analítica abre su lista de personas (3/4)`.

### Task 8: `recortarDetalle`, etiquetas y definición de listas

**Files:**
- Create: `lib/rrhh/analitica/recorte.ts`, `lib/rrhh/analitica/etiquetas.ts`, `lib/rrhh/analitica/listas.ts`
- Test: `lib/rrhh/analitica/recorte.test.ts`, `lib/rrhh/analitica/listas.test.ts`

**Interfaces:**
- Consumes: `DetalleAnalitica` y las filas (Task 5).
- Produces: `TOPE_FILAS = 1000`; `ListaClave = keyof DetalleAnalitica`; `recortarDetalle(d, tope?): { detalle: DetalleAnalitica; totales: Record<ListaClave, number> }`; `etiquetaTipo`, `etiquetaTipoContrato`, `etiquetaCubeta`, `etiquetaEstado`; `LISTAS`, `ColumnaDeLista`, `TipoCelda`, `DefinicionDeLista`.

- [ ] **Step 1: Tests que fallan.**

`recorte.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { recortarDetalle, TOPE_FILAS } from './recorte'
import type { DetalleAnalitica } from './detalle'

const vacio = (): DetalleAnalitica => ({
  plantilla: [], altas: [], bajas: [], incompletos: [], ausencias: [], incapacidades: [],
  fueraHoy: [], saldos: [], contratos: [], evaluaciones: [], procesos: [],
})
const filas = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, nombre: `P${i}`, departamento: '', tipos: [] }))

describe('recortarDetalle', () => {
  it('el tope por defecto es 1000', () => { expect(TOPE_FILAS).toBe(1000) })
  it('una lista corta queda entera y su total es su largo', () => {
    const d = { ...vacio(), fueraHoy: filas(3) }
    const r = recortarDetalle(d)
    expect(r.detalle.fueraHoy).toHaveLength(3)
    expect(r.totales.fueraHoy).toBe(3)
  })
  it('una lista de más del tope se recorta, conservando las primeras y el total real', () => {
    const d = { ...vacio(), fueraHoy: filas(1500) }
    const r = recortarDetalle(d)
    expect(r.detalle.fueraHoy).toHaveLength(1000)
    expect(r.detalle.fueraHoy[0]!.id).toBe('p0')
    expect(r.detalle.fueraHoy[999]!.id).toBe('p999')
    expect(r.totales.fueraHoy).toBe(1500)
  })
  it('justo en el tope no se recorta y uno más sí', () => {
    expect(recortarDetalle({ ...vacio(), fueraHoy: filas(1000) }).detalle.fueraHoy).toHaveLength(1000)
    expect(recortarDetalle({ ...vacio(), fueraHoy: filas(1001) }).detalle.fueraHoy).toHaveLength(1000)
  })
  it('acepta otro tope y no muta la entrada', () => {
    const d = { ...vacio(), fueraHoy: filas(10) }
    expect(recortarDetalle(d, 4).detalle.fueraHoy).toHaveLength(4)
    expect(d.fueraHoy).toHaveLength(10)
  })
  it('trae el total de las once listas', () => {
    expect(Object.keys(recortarDetalle(vacio()).totales).sort()).toEqual(Object.keys(vacio()).sort())
  })
})
```

`listas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { LISTAS } from './listas'
import { COLUMNAS_PROHIBIDAS } from './columnas'
import { PESTANAS } from './parametros'

const CLAVES = ['plantilla', 'altas', 'bajas', 'incompletos', 'ausencias', 'incapacidades', 'fueraHoy', 'saldos', 'contratos', 'evaluaciones', 'procesos'] as const

describe('LISTAS', () => {
  it('define las once listas, cada una con hoja, título y columnas', () => {
    expect(Object.keys(LISTAS).sort()).toEqual([...CLAVES].sort())
    for (const k of CLAVES) {
      expect(LISTAS[k].hoja.length).toBeGreaterThan(0)
      expect(LISTAS[k].hoja.length).toBeLessThanOrEqual(31)
      expect(LISTAS[k].columnas(false).length).toBeGreaterThan(1)
    }
  })
  it('los nombres de hoja no se repiten y no llevan caracteres que Excel rechaza', () => {
    const hojas = CLAVES.map(k => LISTAS[k].hoja)
    expect(new Set(hojas).size).toBe(hojas.length)
    for (const h of hojas) expect(h).not.toMatch(/[\\/?*[\]:]/)
  })
  it('toda lista empieza por la columna Nombre', () => {
    for (const k of CLAVES) expect(LISTAS[k].columnas(false)[0]!.encabezado).toBe('Nombre')
  })
  it('la columna Empresa solo existe en el consolidado, en las listas que la tienen', () => {
    for (const k of ['plantilla', 'altas', 'bajas'] as const) {
      expect(LISTAS[k].columnas(false).map(c => c.encabezado)).not.toContain('Empresa')
      expect(LISTAS[k].columnas(true).map(c => c.encabezado)).toContain('Empresa')
    }
  })
  it('ningún encabezado habla de salario, diagnóstico, médico ni correo', () => {
    for (const k of CLAVES) for (const consolidado of [false, true]) {
      for (const c of LISTAS[k].columnas(consolidado)) {
        const e = c.encabezado.toLowerCase()
        for (const p of [...COLUMNAS_PROHIBIDAS, 'correo', 'email']) expect(e).not.toContain(p)
      }
    }
  })
  it('las columnas calculan su valor de una fila (altas)', () => {
    const fila = { id: 'p1', nombre: 'Ana Pérez', departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', empresa: 'MPL', tipoContrato: 'permanente', ingreso: '2026-03-05' }
    const valores = LISTAS.altas.columnas(false).map(c => c.valor(fila))
    expect(valores[0]).toBe('Ana Pérez')
    expect(valores).toContain('2026-03-05')
    expect(valores).toContain('Permanente')
  })
  it('hay una pestaña por cada grupo de listas', () => {
    expect(PESTANAS).toHaveLength(4)
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/recorte.test.ts lib/rrhh/analitica/listas.test.ts` → FAIL (módulos inexistentes).

- [ ] **Step 3: Implementar.**

`recorte.ts`:

```ts
import type { DetalleAnalitica } from './detalle'

/** Filas máximas por lista que viajan a la pantalla. El Excel trae todas. */
export const TOPE_FILAS = 1000

export type ListaClave = keyof DetalleAnalitica

/**
 * Recorta cada lista al tope para no mandar miles de filas al navegador (la de ausencias, en un
 * rango largo). Conserva el total REAL de cada lista para que la pantalla pueda decir "Mostrando
 * 1000 de N". No muta la entrada.
 */
export function recortarDetalle(
  d: DetalleAnalitica, tope: number = TOPE_FILAS,
): { detalle: DetalleAnalitica; totales: Record<ListaClave, number> } {
  const claves = Object.keys(d) as ListaClave[]
  const detalle = {} as Record<string, unknown[]>
  const totales = {} as Record<ListaClave, number>
  for (const k of claves) {
    const lista = d[k] as unknown[]
    totales[k] = lista.length
    detalle[k] = lista.length > tope ? lista.slice(0, tope) : lista
  }
  return { detalle: detalle as unknown as DetalleAnalitica, totales }
}
```

`etiquetas.ts` (mueve a un solo lugar los nombres que hoy están dentro de `analitica-view.tsx`):

```ts
const TIPOS: Record<string, string> = {
  permiso_con_sueldo: 'Permiso con sueldo', permiso_sin_sueldo: 'Permiso sin sueldo',
  incapacidad: 'Incapacidad', falta_injustificada: 'Falta injustificada',
  vacaciones: 'Vacaciones', home_office: 'Home office', enfermedad: 'Enfermedad',
  maternidad: 'Maternidad', riesgo_profesional: 'Riesgo profesional',
}
const TIPOS_CONTRATO: Record<string, string> = {
  permanente: 'Permanente', temporal: 'Temporal', por_obra: 'Por obra',
  servicios_profesionales: 'Servicios profesionales', servicios: 'Servicios', pasantia: 'Pasantía',
}
const CUBETAS: Record<string, string> = { vencido: 'Vencido', '0-30': '0 a 30 días', '31-60': '31 a 60 días', '61-90': '61 a 90 días' }
const ESTADOS: Record<string, string> = {
  borrador: 'Borrador', enviada: 'Enviada', firmada: 'Firmada', abierto: 'Abierto', bloqueado: 'Bloqueado',
  activo: 'Activo', periodo_prueba: 'En periodo de prueba', suspendido: 'Suspendido', licencia: 'En licencia', inactivo: 'Inactivo',
}
export const etiquetaTipo = (t: string) => TIPOS[t] ?? t
export const etiquetaTipoContrato = (t: string) => (t === '' ? '' : (TIPOS_CONTRATO[t] ?? t))
export const etiquetaCubeta = (c: string) => CUBETAS[c] ?? c
export const etiquetaEstado = (e: string) => ESTADOS[e] ?? e
```

`listas.ts`:

```ts
import type {
  DetalleAnalitica, FilaAlta, FilaAusencia, FilaBaja, FilaContrato, FilaEvaluacion, FilaFueraHoy,
  FilaIncapacidad, FilaIncompleta, FilaPlantilla, FilaProceso, FilaSaldo,
} from './detalle'
import { etiquetaCubeta, etiquetaEstado, etiquetaTipo, etiquetaTipoContrato } from './etiquetas'
import type { ListaClave } from './recorte'

/**
 * Las once listas: cómo se llaman, qué columnas tienen y cómo se calcula cada celda. Es la ÚNICA
 * definición: la pantalla pinta estas columnas y el Excel las escribe (con las fechas como fechas
 * reales y los números como números). Nada de compensación, diagnóstico ni correo.
 */
export type TipoCelda = 'texto' | 'fecha' | 'numero'
export interface ColumnaDeLista<F> {
  encabezado: string
  tipo: TipoCelda
  valor: (f: F) => string | number | null
}
export interface DefinicionDeLista<F> {
  clave: ListaClave
  /** Nombre de la hoja de Excel (máximo 31 caracteres, sin caracteres que Excel rechaza). */
  hoja: string
  titulo: string
  /** `consolidado` agrega la columna Empresa donde corresponde. */
  columnas: (consolidado: boolean) => ColumnaDeLista<F>[]
}

type Dato<K extends ListaClave> = DetalleAnalitica[K][number]

const texto = <F>(encabezado: string, valor: (f: F) => string): ColumnaDeLista<F> => ({ encabezado, tipo: 'texto', valor })
const fecha = <F>(encabezado: string, valor: (f: F) => string | null): ColumnaDeLista<F> => ({ encabezado, tipo: 'fecha', valor })
const numero = <F>(encabezado: string, valor: (f: F) => number | null): ColumnaDeLista<F> => ({ encabezado, tipo: 'numero', valor })
const si = (b: boolean) => (b ? 'Sí' : 'No')

export const LISTAS: { [K in ListaClave]: DefinicionDeLista<Dato<K>> } = {
  plantilla: {
    clave: 'plantilla', hoja: 'Plantilla', titulo: 'Plantilla al cierre',
    columnas: consolidado => [
      texto<FilaPlantilla>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Puesto', f => f.puesto),
      ...(consolidado ? [texto<FilaPlantilla>('Empresa', f => f.empresa)] : []),
      texto('Tipo de contrato', f => etiquetaTipoContrato(f.tipoContrato)),
      fecha('Fecha de ingreso', f => f.ingreso), numero('Antigüedad (meses)', f => f.antiguedadMeses),
    ],
  },
  altas: {
    clave: 'altas', hoja: 'Altas', titulo: 'Altas del periodo',
    columnas: consolidado => [
      texto<FilaAlta>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Puesto', f => f.puesto),
      ...(consolidado ? [texto<FilaAlta>('Empresa', f => f.empresa)] : []),
      texto('Tipo de contrato', f => etiquetaTipoContrato(f.tipoContrato)), fecha('Fecha de ingreso', f => f.ingreso),
    ],
  },
  bajas: {
    clave: 'bajas', hoja: 'Bajas', titulo: 'Bajas del periodo',
    columnas: consolidado => [
      texto<FilaBaja>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Puesto', f => f.puesto),
      ...(consolidado ? [texto<FilaBaja>('Empresa', f => f.empresa)] : []),
      fecha('Fecha de ingreso', f => f.ingreso), fecha('Fecha de baja', f => f.baja),
      numero('Antigüedad al salir (meses)', f => f.antiguedadMeses),
    ],
  },
  incompletos: {
    clave: 'incompletos', hoja: 'Datos incompletos', titulo: 'Personas con fechas incompletas',
    columnas: () => [
      texto<FilaIncompleta>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Sede', f => f.sede), texto('Estado laboral', f => etiquetaEstado(f.estadoLaboral)),
      fecha('Fecha de ingreso', f => f.ingreso), fecha('Fecha de baja', f => f.baja), texto('Qué falta', f => f.falta),
    ],
  },
  ausencias: {
    clave: 'ausencias', hoja: 'Ausentismo', titulo: 'Días de ausencia del periodo',
    columnas: () => [
      texto<FilaAusencia>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      fecha('Fecha', f => f.fecha), texto('Tipo', f => etiquetaTipo(f.tipo)),
      texto('¿Cuenta como ausentismo?', f => si(f.cuenta)),
    ],
  },
  incapacidades: {
    clave: 'incapacidades', hoja: 'Incapacidades', titulo: 'Incapacidades registradas',
    columnas: () => [
      texto<FilaIncapacidad>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Tipo', f => etiquetaTipo(f.tipo)), fecha('Desde', f => f.desde), fecha('Hasta', f => f.hasta),
      numero('Días en el periodo', f => f.dias),
    ],
  },
  fueraHoy: {
    clave: 'fueraHoy', hoja: 'Fuera hoy', titulo: 'Fuera hoy',
    columnas: () => [
      texto<FilaFueraHoy>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Motivo', f => f.tipos.map(etiquetaTipo).join(', ')),
    ],
  },
  saldos: {
    clave: 'saldos', hoja: 'Vacaciones', titulo: 'Saldos de vacaciones',
    columnas: () => [
      texto<FilaSaldo>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      numero('Saldo (días)', f => f.saldo), fecha('Próximo vencimiento', f => f.venceFecha),
      numero('Días para vencer', f => f.venceDias), texto('Más de 30 días', f => si(f.masDe30)),
      texto('Por vencer en 90 días', f => si(f.porVencer)),
    ],
  },
  contratos: {
    clave: 'contratos', hoja: 'Contratos', titulo: 'Contratos por vencer',
    columnas: () => [
      texto<FilaContrato>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Tipo de contrato', f => etiquetaTipoContrato(f.tipoContrato)), fecha('Fecha de fin', f => f.fin),
      numero('Días restantes', f => f.diasRestantes), texto('Situación', f => etiquetaCubeta(f.cubeta)),
    ],
  },
  evaluaciones: {
    clave: 'evaluaciones', hoja: 'Evaluaciones', titulo: 'Evaluaciones',
    columnas: () => [
      texto<FilaEvaluacion>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Periodo', f => f.periodo), texto('Estado', f => etiquetaEstado(f.estado)),
      fecha('Creada', f => f.creada), fecha('Enviada', f => f.enviada),
      numero('Días desde el envío', f => f.diasDesdeEnvio), texto('Sin firmar más de 30 días', f => si(f.sinFirmar30)),
    ],
  },
  procesos: {
    clave: 'procesos', hoja: 'Procesos', titulo: 'Altas y bajas en curso',
    columnas: () => [
      texto<FilaProceso>('Nombre', f => f.nombre), texto('Departamento', f => f.departamento),
      texto('Proceso', f => (f.tipo === 'alta' ? 'Alta' : 'Baja')), texto('Estado', f => etiquetaEstado(f.estado)),
      fecha('Fecha objetivo', f => f.fechaObjetivo),
    ],
  },
}
```

(Si TypeScript no infiere el tipo de las columnas por el spread condicional, anotar explícitamente `ColumnaDeLista<FilaX>[]` en cada `columnas`; no cambiar los encabezados ni los valores.)

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica` → PASS; `npx eslint lib/rrhh/analitica`; `npx tsc --noEmit` sin errores de analitica.
- [ ] **Step 5: Commit**

```bash
git switch -c feat/analitica-listas
git add lib/rrhh/analitica
git commit -m "feat(rrhh): recorte del detalle, etiquetas y la definición única de las listas

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 9: El panel `ListaDetalle`

**Files:**
- Create: `components/rrhh/analitica/lista-detalle.tsx`
- Test: `components/rrhh/analitica/lista-detalle.test.tsx`

**Interfaces:**
- Consumes: `ColumnaDeLista` (Task 8), `EstadoVacio`, `Button`.
- Produces: `ListaDetalle<F extends { id: string; nombre: string }>({ titulo, columnas, filas, total, onCerrar })`.

- [ ] **Step 1: Test que falla** (`lista-detalle.test.tsx`)

```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ListaDetalle } from './lista-detalle'
import type { ColumnaDeLista } from '@/lib/rrhh/analitica/listas'

interface Fila { id: string; nombre: string; fin: string | null; dias: number }
const columnas: ColumnaDeLista<Fila>[] = [
  { encabezado: 'Nombre', tipo: 'texto', valor: f => f.nombre },
  { encabezado: 'Fecha de fin', tipo: 'fecha', valor: f => f.fin },
  { encabezado: 'Días', tipo: 'numero', valor: f => f.dias },
]
const filas: Fila[] = [
  { id: 'a1', nombre: 'Ana Pérez', fin: '2026-03-25', dias: 5 },
  { id: 'b2', nombre: 'Beto Ruiz', fin: null, dias: 0 },
  { id: 'c3', nombre: 'Carla Soto', fin: '2026-04-01', dias: 12 },
]
const base = { titulo: 'Contratos que vencen en 30 días', columnas, filas, total: 3, onCerrar: () => {} }

describe('ListaDetalle', () => {
  it('muestra el título, el número de personas y una fila por persona', () => {
    render(<ListaDetalle {...base} />)
    expect(screen.getByRole('region', { name: 'Contratos que vencen en 30 días' })).toBeInTheDocument()
    expect(screen.getByText('3 personas')).toBeInTheDocument()
    expect(screen.getAllByRole('row')).toHaveLength(4) // encabezado + 3
  })
  it('el nombre es un enlace a la ficha del colaborador', () => {
    render(<ListaDetalle {...base} />)
    expect(screen.getByRole('link', { name: 'Ana Pérez' })).toHaveAttribute('href', '/portales/rrhh/colaboradores/a1')
    expect(screen.getByRole('link', { name: 'Carla Soto' })).toHaveAttribute('href', '/portales/rrhh/colaboradores/c3')
  })
  it('las celdas vacías muestran una raya, no "null"', () => {
    render(<ListaDetalle {...base} />)
    const fila = screen.getByRole('row', { name: /Beto Ruiz/ })
    expect(within(fila).getByText('—')).toBeInTheDocument()
    expect(screen.queryByText('null')).toBeNull()
  })
  it('el buscador filtra por nombre sin distinguir mayúsculas ni acentos', async () => {
    render(<ListaDetalle {...base} />)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar por nombre' }), 'perez')
    expect(screen.getByRole('link', { name: 'Ana Pérez' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Beto Ruiz' })).toBeNull()
    expect(screen.getByText('1 de 3 personas')).toBeInTheDocument()
  })
  it('sin coincidencias muestra un estado vacío', async () => {
    render(<ListaDetalle {...base} />)
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar por nombre' }), 'zzz')
    expect(screen.getByText('Nadie coincide con la búsqueda.')).toBeInTheDocument()
  })
  it('una lista vacía muestra el estado vacío', () => {
    render(<ListaDetalle {...base} filas={[]} total={0} />)
    expect(screen.getByText('Nadie en esta lista.')).toBeInTheDocument()
  })
  it('avisa cuando la lista está recortada', () => {
    render(<ListaDetalle {...base} total={1500} />)
    expect(screen.getByText(/Mostrando 3 de 1500; el Excel trae todas\./)).toBeInTheDocument()
  })
  it('el botón Cerrar llama a onCerrar', async () => {
    const onCerrar = vi.fn()
    render(<ListaDetalle {...base} onCerrar={onCerrar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(onCerrar).toHaveBeenCalledTimes(1)
  })
  it('las fechas se muestran como día/mes/año', () => {
    render(<ListaDetalle {...base} />)
    expect(screen.getByText('25/03/2026')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2:** `npx vitest run components/rrhh/analitica/lista-detalle.test.tsx` → FAIL.

- [ ] **Step 3: Implementar** `components/rrhh/analitica/lista-detalle.tsx`:

```tsx
'use client'

import { useState } from 'react'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'
import type { ColumnaDeLista } from '@/lib/rrhh/analitica/listas'

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const diaMesAnio = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

function celda<F>(c: ColumnaDeLista<F>, f: F): string {
  const v = c.valor(f)
  if (v === null || v === '') return '—'
  if (c.tipo === 'fecha') return diaMesAnio(String(v))
  return String(v)
}

/**
 * La lista de personas detrás de una cifra: título, cuántas son, buscador por nombre y una tabla
 * con el nombre enlazado a la ficha del colaborador (que ya comprueba el alcance y da 404 a quien
 * no corresponde). `total` es el total REAL: si es mayor que las filas recibidas, la lista llegó
 * recortada y se avisa. El buscador filtra en el navegador, sobre las filas que llegaron.
 */
export function ListaDetalle<F extends { id: string; nombre: string }>({
  titulo, columnas, filas, total, onCerrar,
}: {
  titulo: string
  columnas: ColumnaDeLista<F>[]
  filas: F[]
  total: number
  onCerrar: () => void
}) {
  const [busqueda, setBusqueda] = useState('')
  const q = sinAcentos(busqueda.trim())
  const visibles = q ? filas.filter(f => sinAcentos(f.nombre).includes(q)) : filas
  const personas = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`

  return (
    <section role="region" aria-label={titulo} className="rounded-md border border-brand-20 bg-ink-0 p-4 space-y-3">
      <header className="flex flex-wrap items-center gap-3">
        <h3 className="text-sm font-semibold text-brand-100">{titulo}</h3>
        <span className="text-xs text-ink-60">
          {q ? `${visibles.length} de ${personas(filas.length)}` : personas(filas.length)}
        </span>
        <input type="search" aria-label="Buscar por nombre" placeholder="Buscar por nombre"
               className="ml-auto px-3 py-1.5 rounded-sm border border-brand-20 bg-ink-0 text-sm text-ink-100 outline-none focus:border-brand"
               value={busqueda} onChange={e => setBusqueda(e.target.value)} />
        <Button variante="secundario" tamano="sm" onClick={onCerrar}>Cerrar</Button>
      </header>

      {total > filas.length && (
        <p role="status" className="rounded-sm border border-warning-150/30 bg-warning-10 px-3 py-2 text-xs text-warning-200">
          Mostrando {filas.length} de {total}; el Excel trae todas.
        </p>
      )}

      {filas.length === 0 ? (
        <EstadoVacio icono={Users} titulo="Nadie en esta lista." className="p-6" />
      ) : visibles.length === 0 ? (
        <EstadoVacio icono={Users} titulo="Nadie coincide con la búsqueda." className="p-6" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ink-60">
                {columnas.map(c => <th key={c.encabezado} scope="col" className="px-2 py-1.5 font-medium">{c.encabezado}</th>)}
              </tr>
            </thead>
            <tbody>
              {visibles.map(f => (
                <tr key={f.id + '|' + columnas.map(c => String(c.valor(f))).join('|')} className="border-t border-brand-10">
                  {columnas.map((c, i) => (
                    <td key={c.encabezado} className="px-2 py-1.5 text-ink-100">
                      {i === 0
                        ? <a href={`/portales/rrhh/colaboradores/${f.id}`} className="text-brand-100 underline decoration-brand-30 hover:text-brand-hover">{f.nombre}</a>
                        : celda(c, f)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
```

(Usar `next/link` para el enlace si el resto del módulo lo hace en componentes de cliente; el test comprueba `href`, que funciona con ambos. `key` combina el id con los valores porque una persona puede repetirse en una lista, p. ej. varios días de ausencia.)

- [ ] **Step 4:** `npx vitest run components/rrhh/analitica/lista-detalle.test.tsx lib/ui` → PASS; `npx eslint components/rrhh/analitica`; `npx tsc --noEmit` sin errores de analitica.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/analitica
git commit -m "feat(rrhh): panel de lista de personas con buscador y enlace a la ficha

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 10: Las cifras abren su lista

**Files:**
- Modify: `components/rrhh/analitica/analitica-view.tsx`, `components/rrhh/analitica/analitica-view.test.tsx`, `app/portales/rrhh/analitica/page.tsx`, `lib/rrhh/analitica/analitica-server.ts` (retirar `nombresDePersonas`), `lib/rrhh/analitica/analitica-server.test.ts` (ajustar lo que lo asertaba)

**Interfaces:**
- Consumes: `recortarDetalle`, `LISTAS`, `ListaClave`, `ListaDetalle`, `etiquetaTipo`, `DetalleAnalitica`.
- Produces: `AnaliticaView` recibe `detalle: DetalleAnalitica` y `totales: Record<ListaClave, number>` además de `datos`.

- [ ] **Step 1: Tests que fallan** (en `analitica-view.test.tsx`; el fixture `DATOS` gana `detalle` y se agrega un `TOTALES` coherente; **retirar** `nombresDePersonas` del fixture y de los tests que lo usaban —los antiguos bloques "Saldos por vencer" y "Con más de 30 días" desaparecen, sustituidos por las listas—). Todas las pruebas existentes de periodo, pestañas, fechas y navegación siguen en pie. Agregar:
  1. En la pestaña **Contratos**, pulsar la tarjeta "Contratos que vencen en 30 días" abre una región llamada "Contratos que vencen en 30 días" con **solo** las filas de cubeta `0-30`, y el nombre enlaza a `/portales/rrhh/colaboradores/{id}`.
  2. Pulsar "Vencidos sin cerrar" muestra solo las de cubeta `vencido`; pulsar otra cifra **reemplaza** la lista (nunca hay dos regiones abiertas).
  3. Cambiar de pestaña **cierra** la lista abierta.
  4. Plantilla: "Altas" abre `altas`, "Bajas" abre `bajas`, "Plantilla al cierre" abre `plantilla`; el aviso de datos incompletos trae un botón "Ver quiénes" que abre `incompletos`.
  5. Ausentismo: "Días de ausencia" abre `ausencias` (solo `cuenta: true`); la barra de un tipo abre las ausencias de ese tipo; "Fuera hoy" muestra la lista de `fueraHoy` con enlaces.
  6. Vacaciones: "Con más de 30 días" abre `saldos` con `masDe30`; "Por vencer en 90 días" abre `saldos` con `porVencer`.
  7. Contratos y desempeño: cada estado de evaluación y "Sin firmar hace más de 30 días" abre `evaluaciones` filtradas; "Altas en curso" y "Bajas en curso" abren `procesos` filtrados por tipo.
  8. Si `totales.ausencias` es mayor que las filas recibidas, la lista muestra el aviso "Mostrando N de M; el Excel trae todas."
  9. Una cifra sin personas detrás (por ejemplo "Días hábiles del periodo", "Rotación") **no** es un botón.
  10. Las cifras clicables son botones con `aria-expanded` que refleja si su lista está abierta.

- [ ] **Step 2:** `npx vitest run components/rrhh/analitica/analitica-view.test.tsx` → FAIL.

- [ ] **Step 3: Implementar.**
  - `Tarjeta` y `Barras` ganan una prop opcional `onAbrir?: () => void` y `abierta?: boolean`. Con `onAbrir`, la tarjeta se renderiza como `<button type="button" aria-expanded={abierta} ...>` con el mismo aspecto (más un `hover:border-brand-30` y un texto pequeño "Ver personas"), conservando `role="group"` y `aria-label`; en `Barras`, cada `<li>` clicable pasa a ser un botón. Sin `onAbrir`, todo queda como hoy.
  - Estado `const [abierta, setAbierta] = useState<{ lista: ListaClave; titulo: string; filtro?: (f: any) => boolean } | null>(null)`; `cambiarPestana` hace `setAbierta(null)`.
  - Función `abrir(lista, titulo, filtro?)` y un bloque `{abierta && <ListaDetalle .../>}` debajo del panel de cada pestaña, que toma `LISTAS[abierta.lista].columnas(esConsolidado)` (consolidado = `datos.plantilla.porEmpresa !== null`), las filas de `detalle[abierta.lista]` filtradas con `abierta.filtro`, y `total` = `totales[lista]` cuando no hay filtro, o el número de filas filtradas cuando lo hay (el aviso de recorte solo tiene sentido sin filtro).
  - Mapa cifra → lista, tal como el spec §5 (Altas → `altas`; Bajas → `bajas`; Plantilla al cierre → `plantilla`; "Ver quiénes" del aviso → `incompletos`; Días de ausencia → `ausencias` con `f.cuenta`; barra por tipo → `ausencias` con `f.tipo === clave`; "Incapacidades registradas" → `incapacidades`; Fuera hoy → `fueraHoy`; Con más de 30 días → `saldos` con `f.masDe30`; Por vencer → `saldos` con `f.porVencer`; cada cubeta de contratos → `contratos` con `f.cubeta`; evaluaciones por estado → `evaluaciones` con `f.estado === ...`; sin firmar → `evaluaciones` con `f.sinFirmar30`; altas/bajas en curso → `procesos` con `f.tipo === 'alta'|'baja'`). La barra de ausencias por tipo necesita la clave del tipo: `Barras` ya recibe `clave` por ítem.
  - La sección "Fuera hoy" pasa a pintar `detalle.fueraHoy` con el nombre enlazado a la ficha (en lugar del `<ul>` con `datos.ausentismo.fueraHoy`); conserva el `EstadoVacio` "Nadie está fuera hoy.".
  - Quitar de la vista los dos bloques antiguos de nombres de vacaciones y `nombresDePersonas`.
  - Importar las etiquetas desde `lib/rrhh/analitica/etiquetas.ts` (`etiquetaTipo`) en lugar del mapa local `NOMBRE_TIPO`; borrar el mapa local.
  - **Página:** después de `getAnalitica`, `const { detalle, totales } = recortarDetalle(datos.detalle)` y pasar a la vista `detalle={detalle}` y `totales={totales}` (la vista no recibe el detalle completo).
  - **Servidor:** quitar `nombresDePersonas` de `ResultadoAnalitica` y de su cuerpo, y ajustar en `analitica-server.test.ts` los tests que asertaban ese mapa para que asierten lo equivalente sobre `detalle` (los nombres de las personas del conjunto aparecen en `detalle.plantilla`; los ajenos no aparecen en ningún lado).

- [ ] **Step 4:** `npx vitest run components/rrhh/analitica lib/rrhh/analitica lib/ui` → PASS; `npx eslint components/rrhh/analitica app/portales/rrhh/analitica lib/rrhh/analitica`; `npx tsc --noEmit` sin errores de analitica.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/analitica app/portales/rrhh/analitica lib/rrhh/analitica
git commit -m "feat(rrhh): cada cifra de la analítica abre su lista de personas con enlace a la ficha

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 11: Verificar y abrir el PR 3

- [ ] **Step 1:** Verificación en worktree limpio (`N=3`).
- [ ] **Step 2: Recorrido con sesión** (como `analista_rrhh`): abrir cada pestaña, pulsar cada cifra, buscar un nombre, entrar a la ficha desde la lista y volver; comprobar en un rango largo el aviso de recorte; comprobar a ojo en el celular.
- [ ] **Step 3:** Push de `feat/analitica-listas` y `gh pr create --base feat/analitica-detalle --title "feat(rrhh): cada cifra de la analítica abre su lista de personas (3/4)"`.

---

# PR 4 — Excel

Rama: `feat/analitica-excel` desde `feat/analitica-listas`. Título: `feat(rrhh): exportar la analítica a Excel con una hoja por tema (4/4)`.

### Task 12: Instalar `exceljs` y construir el libro

**Files:**
- Modify: `package.json`, `package-lock.json`, `next.config.ts` (si el build lo exige)
- Create: `lib/rrhh/analitica/libro.ts`
- Test: `lib/rrhh/analitica/libro.test.ts`

**Interfaces:**
- Consumes: `LISTAS`, `ListaClave` (Task 8), `filasDeResumen` (renombre en la Task 14), `ResultadoAnalitica` (type), `COLUMNAS_PROHIBIDAS`.
- Produces: `libroDeAnalitica(datos: ResultadoAnalitica): Promise<Buffer>`; `nombreDeLibro(datos): string`.

- [ ] **Step 1: Instalar la librería y revisar.**

```bash
npm install exceljs@4.4.0
npm audit --omit=dev 2>&1 | tail -25
```

Anotar en el informe el resultado de `npm audit`. Si `npm audit` reporta una vulnerabilidad **alta o crítica** en una dependencia de `exceljs` (`archiver`, `fast-csv`, `tmp`, `uuid`, `jszip`…), **detenerse y avisar al usuario** antes de seguir: aquí solo se *escribe* un libro propio, nunca se lee uno ajeno, pero la decisión de aceptar el riesgo es suya. Si solo hay avisos de gravedad baja o moderada sin camino de explotación en este uso, seguir y dejarlos escritos en el PR. Confirmar que no se agregó nada más a `dependencies` que `exceljs` y lo suyo (`git diff package.json`).

- [ ] **Step 2: Test que falla** (`lib/rrhh/analitica/libro.test.ts`, entorno `node`). Construye un resultado pequeño con datos en las once listas, genera el libro, lo **lee de vuelta** con `exceljs` y comprueba el contenido real:

```ts
import ExcelJS from 'exceljs'
import { describe, it, expect } from 'vitest'
import { armarAnalitica } from './analitica'
import type { ResultadoAnalitica } from './analitica-server'
import { COLUMNAS_PROHIBIDAS } from './columnas'
import { armarDetalle, type FichaPersona } from './detalle'
import { libroDeAnalitica, nombreDeLibro } from './libro'
import { LISTAS } from './listas'
import type { ListaClave } from './recorte'
import type { PersonaAnalitica } from './tipos'

const RANGO = { desde: '2026-03-01', hasta: '2026-03-31' }
const CLAVES = ['plantilla', 'altas', 'bajas', 'incompletos', 'ausencias', 'incapacidades', 'fueraHoy', 'saldos', 'contratos', 'evaluaciones', 'procesos'] as const satisfies readonly ListaClave[]

const persona = (id: string, start: string | null, end: string | null = null, estado = 'activo'): PersonaAnalitica => ({
  id, empresa_id: 'e1', departamento_id: 'd1', sede: 'TGU', estado_laboral: estado, start_date: start, end_date: end,
})
const ficha = (id: string, nombre: string, inicio: string | null, fin: string | null = null): FichaPersona => ({
  id, nombre, departamento: 'Operaciones', sede: 'TGU', puesto: 'Analista', empresa: 'MPL',
  tipoContrato: 'permanente', estadoLaboral: 'activo', inicio, fin,
})

/** Un resultado con una fila en cada lista. `conDatos: false` lo deja todo vacío. */
function resultado(opciones: { consolidado?: boolean; nombreC?: string; conDatos?: boolean } = {}): ResultadoAnalitica {
  const { consolidado = false, nombreC = 'Carla Soto', conDatos = true } = opciones
  const personas = conDatos
    ? [persona('A', '2025-01-01'), persona('B', '2025-01-01', '2026-03-10', 'inactivo'), persona('C', '2026-03-05'), persona('D', null)]
    : []
  const fichas = new Map<string, FichaPersona>([
    ['A', ficha('A', 'Ana Pérez', '2025-01-01')], ['B', ficha('B', 'Beto Ruiz', '2025-01-01', '2026-03-10')],
    ['C', ficha('C', nombreC, '2026-03-05')], ['D', ficha('D', 'Dani Vega', null)],
  ])
  const ausencias = conDatos ? [{ employee_id: 'A', fecha: '2026-03-03', tipo: 'incapacidad', departamentoId: 'd1' }] : []
  const incapacidades = conDatos ? [{ employee_id: 'A', tipo: 'enfermedad', desde: '2026-03-02', hasta: '2026-03-04', estado: 'registrada' }] : []
  const saldos = conDatos ? [{ employee_id: 'A', departamentoId: 'd1', disponible: 31, vencimiento: { numero: 1, dias: 5, fecha: '2026-04-01' } }] : []
  const contratos = conDatos ? [{ employee_id: 'C', tipo: 'temporal', fecha_fin: '2026-03-25', vigente: true }] : []
  const evaluaciones = conDatos ? [{ employee_id: 'A', estado: 'borrador', periodo: '2025', created_at: '2026-03-05T10:00:00Z', enviada_el: null }] : []
  const procesos = conDatos ? [{ employee_id: 'C', tipo: 'onboarding', estado: 'abierto', fecha_objetivo: '2026-03-25' }] : []
  const fueraHoy = conDatos ? [{ employeeId: 'A', tipos: ['permiso_con_sueldo'] }] : []
  const datos = armarAnalitica({
    hoy: '2026-03-20', rango: RANGO, comparar: true, personas, ausencias, incapacidades, saldos, contratos,
    evaluaciones, procesos, feriados: new Set<string>(),
    fueraHoy: fueraHoy.map(x => ({ colaborador: fichas.get(x.employeeId)!.nombre, tipos: x.tipos })),
    nombresDepartamento: new Map([['d1', 'Operaciones']]), nombresEmpresa: new Map([['e1', 'MPL']]), consolidado,
  })
  const detalle = armarDetalle({
    hoy: '2026-03-20', rango: RANGO, alcanceTipo: 'todos', miEmployeeId: null, personas, fichas, ausencias,
    incapacidades, saldos, contratos, evaluaciones, procesos, fueraHoy,
  })
  return { ...datos, detalle }
}

async function leer(r: ResultadoAnalitica): Promise<ExcelJS.Workbook> {
  const buffer = await libroDeAnalitica(r)
  const libro = new ExcelJS.Workbook()
  await libro.xlsx.load(buffer as unknown as ExcelJS.Buffer)
  return libro
}
/** El número de columna (base 1) de un encabezado. */
function col(hoja: ExcelJS.Worksheet, encabezado: string): number {
  for (let i = 1; i <= hoja.columnCount; i++) if (hoja.getRow(1).getCell(i).value === encabezado) return i
  throw new Error(`la hoja ${hoja.name} no tiene la columna ${encabezado}`)
}
const encabezados = (h: ExcelJS.Worksheet) => (h.getRow(1).values as unknown[]).slice(1).map(v => String(v))

describe('libroDeAnalitica', () => {
  it('tiene las doce hojas en orden: Resumen y las once listas', async () => {
    const libro = await leer(resultado())
    expect(libro.worksheets.map(h => h.name)).toEqual([
      'Resumen', 'Plantilla', 'Altas', 'Bajas', 'Datos incompletos', 'Ausentismo',
      'Incapacidades', 'Fuera hoy', 'Vacaciones', 'Contratos', 'Evaluaciones', 'Procesos',
    ])
  })

  it('cada hoja de lista tiene los encabezados de LISTAS y una fila por persona de su lista', async () => {
    const r = resultado()
    const libro = await leer(r)
    for (const k of CLAVES) {
      const hoja = libro.getWorksheet(LISTAS[k].hoja)!
      expect(encabezados(hoja)).toEqual(LISTAS[k].columnas(false).map(c => c.encabezado))
      expect(hoja.rowCount).toBe(r.detalle[k].length + 1)
    }
  })

  it('las hojas no están vacías por accidente: con datos, cada lista trae al menos una fila', async () => {
    const r = resultado()
    for (const k of CLAVES) expect(r.detalle[k].length).toBeGreaterThan(0)
  })

  it('encabezado en negrita, primera fila fija y filtro automático', async () => {
    const hoja = (await leer(resultado())).getWorksheet('Altas')!
    expect(hoja.getRow(1).font?.bold).toBe(true)
    expect(hoja.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
    expect(hoja.autoFilter).toBeTruthy()
  })

  it('las fechas son fechas reales de Excel y los números son números', async () => {
    const libro = await leer(resultado())
    const altas = libro.getWorksheet('Altas')!
    const ingreso = altas.getRow(2).getCell(col(altas, 'Fecha de ingreso')).value
    expect(ingreso).toBeInstanceOf(Date)
    expect((ingreso as Date).toISOString().slice(0, 10)).toBe('2026-03-05')
    const bajas = libro.getWorksheet('Bajas')!
    const antiguedad = bajas.getRow(2).getCell(col(bajas, 'Antigüedad al salir (meses)')).value
    expect(typeof antiguedad).toBe('number')
  })

  it.each(['=CMD()', '+1+1', '-2+3', '@SUMA(1)'])('un nombre que empieza por "%s" queda como texto, no como fórmula', async nombre => {
    const altas = (await leer(resultado({ nombreC: nombre }))).getWorksheet('Altas')!
    const celda = altas.getRow(2).getCell(col(altas, 'Nombre'))
    expect(celda.value).toBe(nombre)
    expect(typeof celda.value).toBe('string')
  })

  it('ninguna hoja tiene una columna prohibida ni de correo', async () => {
    const libro = await leer(resultado())
    for (const hoja of libro.worksheets) {
      for (const e of encabezados(hoja).map(x => x.toLowerCase())) {
        for (const p of [...COLUMNAS_PROHIBIDAS, 'correo', 'email']) expect(e).not.toContain(p)
      }
    }
  })

  it('la hoja Resumen lleva Indicador, Detalle, Periodo y Valor, con las razones como porcentaje', async () => {
    const resumen = (await leer(resultado())).getWorksheet('Resumen')!
    expect(encabezados(resumen)).toEqual(['Indicador', 'Detalle', 'Periodo', 'Valor'])
    let hallada = false
    resumen.eachRow((fila, n) => {
      if (n > 1 && fila.getCell(1).value === 'Rotación' && String(fila.getCell(3).value).startsWith('2026-03')) {
        hallada = true
        expect(fila.getCell(4).numFmt).toBe('0.0%')
      }
    })
    expect(hallada).toBe(true)
  })

  it('sin consolidado no hay columna Empresa; con consolidado sí', async () => {
    const sin = (await leer(resultado())).getWorksheet('Altas')!
    expect(encabezados(sin)).not.toContain('Empresa')
    const con = (await leer(resultado({ consolidado: true }))).getWorksheet('Altas')!
    expect(encabezados(con)).toContain('Empresa')
  })

  it('un libro sin personas en ninguna lista igual se genera, con las doce hojas y solo encabezados', async () => {
    const libro = await leer(resultado({ conDatos: false }))
    expect(libro.worksheets).toHaveLength(12)
    for (const k of CLAVES) expect(libro.getWorksheet(LISTAS[k].hoja)!.rowCount).toBe(1)
  })
})

describe('nombreDeLibro', () => {
  it('lleva el rango', () => {
    expect(nombreDeLibro(resultado())).toBe('analitica-rrhh-2026-03-01-a-2026-03-31.xlsx')
  })
})
```

- [ ] **Step 3:** `npx vitest run lib/rrhh/analitica/libro.test.ts` → FAIL (`./libro` no existe).

- [ ] **Step 4: Implementar** `lib/rrhh/analitica/libro.ts` (módulo **solo de servidor**: `import 'server-only'` no es necesario para que corra en Vitest —el repo tiene un alias para `server-only`—, pero el archivo solo debe importarse desde la ruta de descarga y desde su test):
  - `import ExcelJS from 'exceljs'`.
  - `libroDeAnalitica(datos)`: crea el `Workbook`, `libro.creator = 'Portal MPL'`, agrega la hoja `Resumen` con las filas de `filasDeResumen(datos, p)` de **las cuatro pestañas** (columnas Indicador, Detalle, Periodo, Valor; las filas de razón —`Rotación` y `Tasa de ausentismo`— con `numFmt = '0.0%'`; un valor `null` se deja vacío), y después, para cada clave de `LISTAS` en este orden (`plantilla`, `altas`, `bajas`, `incompletos`, `ausencias`, `incapacidades`, `fueraHoy`, `saldos`, `contratos`, `evaluaciones`, `procesos`), una hoja con `LISTAS[k].hoja` y las columnas de `LISTAS[k].columnas(consolidado)` (`consolidado = datos.plantilla.porEmpresa !== null`).
  - Escribir cada celda según `tipo`: `texto` → `String` (nunca se interpreta como fórmula: exceljs guarda las cadenas como cadenas; **no** usar objetos `{ formula }`), `fecha` → `new Date(Date.UTC(a, m - 1, d))` con `numFmt = 'dd/mm/yyyy'` (o celda vacía si es `null`), `numero` → número (o vacío).
  - Formato: fila 1 en negrita con fondo suave, `ws.views = [{ state: 'frozen', ySplit: 1 }]`, `ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } }`, anchos por columna a partir del largo máximo del encabezado y de las celdas (tope razonable, p. ej. 40).
  - `const buffer = await libro.xlsx.writeBuffer()` y `return Buffer.from(buffer)`.
  - `nombreDeLibro(datos)`: `analitica-rrhh-${datos.rango.desde}-a-${datos.rango.hasta}.xlsx`.
  - Si el build de Next se queja de `exceljs`, agregar `serverExternalPackages: ['exceljs']` a `next.config.ts` (sin tocar el resto) y anotarlo en el informe.

- [ ] **Step 5:** `npx vitest run lib/rrhh/analitica/libro.test.ts` → PASS; `npx eslint lib/rrhh/analitica`; `npx tsc --noEmit` sin errores de analitica.
- [ ] **Step 6: Commit**

```bash
git switch -c feat/analitica-excel
git add package.json package-lock.json lib/rrhh/analitica next.config.ts
git commit -m "feat(rrhh): libro de Excel de la analítica con una hoja por tema

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 13: La ruta de descarga

**Files:**
- Create: `app/portales/rrhh/analitica/exportar/route.ts`
- Test: `app/portales/rrhh/analitica/exportar/route.test.ts` (Vitest incluye solo `lib/**/*.test.ts` y `components/**/*.test.tsx`: **crear el test en `lib/rrhh/analitica/exportar-ruta.test.ts`** e importar el `GET` de la ruta con `@/app/portales/rrhh/analitica/exportar/route`)

**Interfaces:**
- Consumes: `requireRrhhPerms`, `ErrorRrhh`, `miColaboradorId` (`@/lib/rrhh/guard`); `puedeVerAnalitica`; `getAnalitica`; `leerParametros`; `fechaEnHonduras`; `libroDeAnalitica`, `nombreDeLibro`.
- Produces: `GET(req: Request): Promise<Response>`.

- [ ] **Step 1: Test que falla** (`lib/rrhh/analitica/exportar-ruta.test.ts`, entorno `node`). Se mockea el módulo `guard` entero con una clase `ErrorRrhh` propia (importar el guard real arrastra `next-auth` y Supabase), y el servidor y el libro:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const requireRrhhPerms = vi.fn()
const miColaboradorId = vi.fn()
vi.mock('@/lib/rrhh/guard', () => {
  class ErrorRrhh extends Error {
    constructor(public motivo: string, mensaje: string) { super(mensaje) }
  }
  return { ErrorRrhh, requireRrhhPerms: () => requireRrhhPerms(), miColaboradorId: (e: string) => miColaboradorId(e) }
})
const getAnalitica = vi.fn()
vi.mock('@/lib/rrhh/analitica/analitica-server', () => ({ getAnalitica: (...a: unknown[]) => getAnalitica(...a) }))
const libroDeAnalitica = vi.fn()
vi.mock('@/lib/rrhh/analitica/libro', () => ({
  libroDeAnalitica: (...a: unknown[]) => libroDeAnalitica(...a),
  nombreDeLibro: () => 'analitica-rrhh-2026-03-01-a-2026-03-31.xlsx',
}))
vi.mock('@/lib/it-manager/fechas', () => ({ fechaEnHonduras: () => '2026-03-20' }))

import { GET } from '@/app/portales/rrhh/analitica/exportar/route'
import { ErrorRrhh } from '@/lib/rrhh/guard'

const contexto = (role: string) => ({
  email: 'ana@mpl.hn', perms: { role },
  alcance: { tipo: 'todos' }, ambito: { tipo: 'una', empresaId: 'e1' }, empresas: [{ id: 'e1' }],
})
const pedir = (consulta = '') => GET(new Request(`http://localhost/portales/rrhh/analitica/exportar${consulta}`))
const MES = { desde: '2026-03-01', hasta: '2026-03-31' }

beforeEach(() => {
  vi.clearAllMocks()
  miColaboradorId.mockResolvedValue('emp1')
  getAnalitica.mockResolvedValue({ rango: MES })
  libroDeAnalitica.mockResolvedValue(Buffer.from('xlsx'))
})

describe('GET /portales/rrhh/analitica/exportar', () => {
  it('sin sesión: 401 y no consulta nada', async () => {
    requireRrhhPerms.mockRejectedValue(new ErrorRrhh('no_autenticado', 'No autenticado'))
    const r = await pedir()
    expect(r.status).toBe(401)
    expect(getAnalitica).not.toHaveBeenCalled()
  })

  it('sin acceso al portal: 403 y no consulta nada', async () => {
    requireRrhhPerms.mockRejectedValue(new ErrorRrhh('sin_acceso', 'Sin acceso'))
    const r = await pedir()
    expect(r.status).toBe(403)
    expect(getAnalitica).not.toHaveBeenCalled()
  })

  it.each(['jefatura', 'colaborador', 'auditor'])('el rol %s recibe 403 y no se consulta ni se genera nada', async role => {
    requireRrhhPerms.mockResolvedValue(contexto(role))
    const r = await pedir()
    expect(r.status).toBe(403)
    expect(getAnalitica).not.toHaveBeenCalled()
    expect(libroDeAnalitica).not.toHaveBeenCalled()
  })

  it.each(['admin_rrhh', 'analista_rrhh'])('el rol %s recibe el archivo con las cabeceras correctas', async role => {
    requireRrhhPerms.mockResolvedValue(contexto(role))
    const r = await pedir('?desde=2026-03-01&hasta=2026-03-31&comparar=1')
    expect(r.status).toBe(200)
    expect(r.headers.get('Content-Type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(r.headers.get('Content-Disposition')).toBe('attachment; filename="analitica-rrhh-2026-03-01-a-2026-03-31.xlsx"')
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe('xlsx')
  })

  it('consulta con el contexto del usuario (ámbito, alcance, empresas) y su id de colaborador', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    await pedir('?desde=2026-03-01&hasta=2026-03-31&comparar=0')
    const [ctx, params] = getAnalitica.mock.calls[0]!
    expect(ctx).toEqual({ ambito: { tipo: 'una', empresaId: 'e1' }, alcance: { tipo: 'todos' }, empresas: [{ id: 'e1' }], miEmployeeId: 'emp1' })
    expect(params).toEqual({ rango: MES, comparar: false, hoy: '2026-03-20' })
    expect(miColaboradorId).toHaveBeenCalledWith('ana@mpl.hn')
  })

  it('un rango invertido cae al mes en curso, igual que la pantalla', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    await pedir('?desde=2026-04-10&hasta=2026-04-01')
    expect(getAnalitica.mock.calls[0]![1].rango).toEqual(MES)
  })

  it('una fecha absurda (9999-12-31) cae al mes en curso y no cuelga', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    await pedir('?desde=2026-01-01&hasta=9999-12-31')
    expect(getAnalitica.mock.calls[0]![1].rango).toEqual(MES)
  })

  it('un error inesperado al consultar no se convierte en un archivo vacío', async () => {
    requireRrhhPerms.mockResolvedValue(contexto('admin_rrhh'))
    getAnalitica.mockRejectedValue(new Error('la base falló'))
    await expect(pedir()).rejects.toThrow('la base falló')
    expect(libroDeAnalitica).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2:** `npx vitest run lib/rrhh/analitica/exportar-ruta.test.ts` → FAIL.

- [ ] **Step 3: Implementar** `app/portales/rrhh/analitica/exportar/route.ts`:

```ts
import { ErrorRrhh, miColaboradorId, requireRrhhPerms } from '@/lib/rrhh/guard'
import { fechaEnHonduras } from '@/lib/it-manager/fechas'
import { puedeVerAnalitica } from '@/lib/rrhh/permissions'
import { getAnalitica } from '@/lib/rrhh/analitica/analitica-server'
import { libroDeAnalitica, nombreDeLibro } from '@/lib/rrhh/analitica/libro'
import { leerParametros } from '@/lib/rrhh/analitica/parametros'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/**
 * Descarga la analítica como libro de Excel. Va bajo /portales para que el proxy mande a login a
 * quien no tiene sesión, y además se guarda sola: las rutas de descarga responden con un código
 * (401/403), nunca con una redirección. Solo `admin_rrhh` y `analista_rrhh` (puedeVerAnalitica).
 * Lee con la MISMA consulta que la pantalla (`getAnalitica`), así que el archivo no puede mostrar
 * más de lo que ella muestra; las listas van completas (la pantalla es la que recorta a 1000).
 */
export async function GET(req: Request): Promise<Response> {
  let ctx
  try {
    ctx = await requireRrhhPerms()
  } catch (e) {
    if (e instanceof ErrorRrhh) {
      return e.motivo === 'no_autenticado'
        ? new Response('No autenticado', { status: 401 })
        : new Response('Sin acceso', { status: 403 })
    }
    throw e
  }
  if (!puedeVerAnalitica(ctx.perms.role)) return new Response('Sin acceso', { status: 403 })

  const hoy = fechaEnHonduras()
  const sp = Object.fromEntries(new URL(req.url).searchParams)
  const { rango, comparar } = leerParametros(sp, hoy)
  const miEmployeeId = await miColaboradorId(ctx.email)

  const datos = await getAnalitica(
    { ambito: ctx.ambito, alcance: ctx.alcance, empresas: ctx.empresas, miEmployeeId },
    { rango, comparar, hoy },
  )
  const buffer = await libroDeAnalitica(datos)

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': TIPO_XLSX,
      'Content-Disposition': `attachment; filename="${nombreDeLibro(datos)}"`,
      'Cache-Control': 'no-store',
    },
  })
}
```

(`ErrorRrhh` debe exportarse de `lib/rrhh/guard.ts`; el layout ya lo importa de ahí. Si la clase no está exportada en esa ruta, usar la misma que importa `app/portales/rrhh/layout.tsx`.)

- [ ] **Step 4:** `npx vitest run lib/rrhh/analitica` → PASS; `npx eslint app/portales/rrhh/analitica lib/rrhh/analitica`; `npx tsc --noEmit` sin errores de analitica.
- [ ] **Step 5: Commit**

```bash
git add app/portales/rrhh/analitica lib/rrhh/analitica
git commit -m "feat(rrhh): ruta de descarga del Excel de la analítica, solo para admin y RRHH

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 14: El botón de Excel y el retiro del CSV

**Files:**
- Modify: `components/rrhh/analitica/analitica-view.tsx`, `components/rrhh/analitica/analitica-view.test.tsx`, `lib/rrhh/analitica/csv.ts` (renombrar y recortar), `lib/rrhh/analitica/csv.test.ts` (→ `resumen.test.ts`)
- Rename: `lib/rrhh/analitica/csv.ts` → `lib/rrhh/analitica/resumen.ts`

**Interfaces:**
- Produces: `filasDeResumen(d, pestana)` (el antiguo `filasDeCsv`) y `FilaResumen`; se eliminan `csvDeAnalitica`, `nombreDeArchivo` y su uso de `generarCsv`/`descargarCsv`.

- [ ] **Step 1: Tests que fallan.** En `analitica-view.test.tsx`: el test de "Exportar CSV" (que mockea `descargarCsv`) se reemplaza por:

```tsx
  it('Exportar a Excel es un enlace a la ruta de descarga con el rango y comparar actuales', () => {
    render(<AnaliticaView {...props} />)
    const enlace = screen.getByRole('link', { name: 'Exportar a Excel' })
    expect(enlace).toHaveAttribute('href', '/portales/rrhh/analitica/exportar?desde=2026-05-01&hasta=2026-05-31&comparar=1')
    expect(enlace).toHaveAttribute('download')
  })
  it('con comparar apagado el enlace lleva comparar=0', () => {
    render(<AnaliticaView {...props} datos={{ ...DATOS, anterior: null }} />)
    expect(screen.getByRole('link', { name: 'Exportar a Excel' }).getAttribute('href')).toContain('comparar=0')
  })
  it('ya no existe el botón Exportar CSV', () => {
    render(<AnaliticaView {...props} />)
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).toBeNull()
  })
```
  Quitar el `vi.mock('@/lib/csv', …)` del archivo. Renombrar `csv.test.ts` a `resumen.test.ts` y adaptarlo: pruebas de `filasDeResumen` (las de `filasDeCsv` que ya existen, incluida la fila "Personas con fechas incompletas" y el período anterior solo al comparar), y **borrar** las que probaban `csvDeAnalitica` y `nombreDeArchivo`.

- [ ] **Step 2:** `npx vitest run components/rrhh/analitica lib/rrhh/analitica` → FAIL (no hay enlace; el módulo `resumen` no existe).

- [ ] **Step 3: Implementar.**
  - `git mv lib/rrhh/analitica/csv.ts lib/rrhh/analitica/resumen.ts` y `git mv lib/rrhh/analitica/csv.test.ts lib/rrhh/analitica/resumen.test.ts`; en `resumen.ts` renombrar `filasDeCsv` → `filasDeResumen` y `FilaCsv` → `FilaResumen`, y **quitar** `COLUMNAS`, `csvDeAnalitica` y `nombreDeArchivo` junto con los imports de `generarCsv` y `ColumnaCsv`. Actualizar los comentarios (ya no es un CSV: son las filas de la hoja Resumen). `libro.ts` (Task 12) importa `filasDeResumen` de `./resumen`: ajustar el import si la Task 12 lo dejó apuntando a otro nombre.
  - En `analitica-view.tsx`: quitar los imports de `descargarCsv` y de `csvDeAnalitica`/`nombreDeArchivo`, y reemplazar el `<Button ...>Exportar CSV</Button>` por un enlace con el aspecto del botón secundario:

```tsx
        <a href={`/portales/rrhh/analitica/exportar?${construirQuery({ desde: datos.rango.desde, hasta: datos.rango.hasta, comparar, pestana }).replace(/&pestana=\w+$/, '')}`}
           download className={clasesBoton({ variante: 'secundario', tamano: 'sm', className: 'ml-auto' })}>
          <Download className="w-4 h-4" strokeWidth={2} aria-hidden /> Exportar a Excel
        </a>
```
    (importar `clasesBoton` de `@/components/ui/button`; el enlace **no** lleva `pestana`: el libro trae todas las hojas. Si preferible, construir la query a mano `desde=…&hasta=…&comparar=1|0` en lugar del `replace`.)
  - Borrar `lib/csv.ts` **solo si** nada más lo importa (`grep -rn "from '@/lib/csv'" app components lib`); si otro módulo lo usa (IT Manager lo usa), dejarlo.

- [ ] **Step 4:** `npx vitest run components/rrhh/analitica lib/rrhh/analitica lib/ui` → PASS; `npx eslint components/rrhh/analitica lib/rrhh/analitica`; `npx tsc --noEmit` sin errores de analitica.
- [ ] **Step 5: Commit**

```bash
git add components/rrhh/analitica lib/rrhh/analitica
git commit -m "feat(rrhh): Exportar a Excel reemplaza al CSV en la analítica

Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>"
```

### Task 15: Verificar, abrir el PR 4 y revisar toda la funcionalidad

- [ ] **Step 1:** Verificación en worktree limpio (`N=4`), con especial atención a `npm run build`: la ruta nueva debe aparecer en la lista de rutas del build y `exceljs` no debe romperlo.
- [ ] **Step 2: Recorrido con sesión** (como `analista_rrhh`): pulsar **Exportar a Excel**, abrir el archivo en Excel, comprobar hojas, encabezados, filtros, fechas reales y acentos; como jefatura, escribir la URL de descarga a mano (debe dar 403); como alguien sin sesión (debe ir a login).
- [ ] **Step 3:** Push de `feat/analitica-excel` y `gh pr create --base feat/analitica-listas --title "feat(rrhh): exportar la analítica a Excel con una hoja por tema (4/4)"`. Incluir en el cuerpo el resultado de `npm audit` y por qué `exceljs`.
- [ ] **Step 4: Revisión final de toda la funcionalidad** (ver `superpowers:subagent-driven-development`, "Final Review"): un revisor con contexto fresco sobre el diff completo de los cuatro PRs, con el Review Focus de este plan.

---

## Procedimiento de verificación (Tasks 4, 7, 11 y 15)

Después del **último commit** de la rama, con `N` el número de PR:

```bash
git status --short            # sin cambios sin commitear en lo que se verifica
git worktree add --detach "C:/Users/IT/wt-detalle-N" HEAD
cd "C:/Users/IT/wt-detalle-N"
npm ci
npm run lint
npx vitest run
npm run build
cd -
git worktree remove --force "C:/Users/IT/wt-detalle-N"
```

El worktree va **fuera de OneDrive**. Esperado: lint en cero errores; vitest verde salvo los 4 tests de `rrhh/edicion` que ya fallan en `main`; build verde. Si el número de tests no cuadra con el del checkout, repetir la corrida en un worktree nuevo antes de afirmar nada.

## Self-review

- **Cobertura del spec:** §1 y §2 → Tasks 1–3 (acceso, portada), 5–6 (filas), 8–10 (listas), 12–14 (Excel); §3 se reutiliza; §4 → Tasks 5 y 6 (las once listas, `periodo` y `fecha_objetivo`, `getPuestos(ámbito, false)`, recorte en Task 8 y 10); §5 → Tasks 1–3 (acceso, portada) y 9–10 (listas); §6 → Tasks 12–14 (hojas, formato, ruta con 401/403, botón, retiro del CSV); §7 → Tasks 5, 6, 12 y 13 (velado, sin incapacidades fuera de `todos`, sin correo, texto no fórmula, solo admin y analista); §8 → Task 12 (`exceljs`, `npm audit`); §9 → tests en cada tarea; §10 → los cuatro PRs; §11 y §12 → fuera de alcance y riesgos reflejados.
- **Hallazgos al planificar:** las revalidaciones no se tocan (usan `layout`); dos tests estructurales de `menu.test.ts` se actualizan (Task 3); `nombresDePersonas` se retira (Task 10); el spec decía "tres PRs" y pasó a cuatro por el acceso y la portada.
- **Tipos consistentes:** `DetalleAnalitica` y sus once filas (Task 5) son los que consumen `recortarDetalle` y `LISTAS` (Task 8), `ListaDetalle` (Task 9), la vista (Task 10) y `libroDeAnalitica` (Task 12); `ListaClave = keyof DetalleAnalitica` es la misma en todas; `puedeVerAnalitica` y `destinoDePortada` (Task 1) son las únicas fuentes de acceso y portada.
- **Lo que el ejecutor debe resolver leyendo el terreno:** si `ErrorRrhh` se exporta desde `lib/rrhh/guard.ts` (el layout lo importa de ahí); la forma exacta de los mocks que ya usa `analitica-server.test.ts` (hay que extenderlos con `getPuestos`); el tipo de `getPuestos` (`PuestoVisible` con `id` y `nombre`); si TypeScript infiere el tipo de `LISTAS` o hay que anotar las columnas; si `exceljs` exige `serverExternalPackages`.
