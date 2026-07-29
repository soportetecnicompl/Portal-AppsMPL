# Agrupar Seguros — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Quitar Reportes y CRM de la pantalla principal y agrupar Reclamos, Pólizas y Órdenes de Trabajo bajo un módulo "Seguros" que abre una pantalla equivalente con los tres.

**Architecture:** `lib/portales.ts` conserva su papel de catálogo de módulos con permiso propio (lo que consume el admin) y solo gana un campo `grupo`; la tarjeta de Seguros se define fuera del catálogo para que no sea asignable. Las vistas se derivan con cuatro helpers puros, que son la única parte testeable con unitarios. Los tres módulos se mueven dentro de `app/portales/seguros/` con redirecciones permanentes desde sus direcciones viejas.

**Tech Stack:** Next.js 15 (App Router, Server Components), TypeScript, Tailwind con tokens del sistema Merlin, lucide-react, Vitest, Supabase (solo lectura de permisos; **no se modifica ninguna tabla**).

**Spec:** `docs/superpowers/specs/2026-07-29-agrupar-seguros-design.md`

## Global Constraints

- **Rama:** `feature/agrupar-seguros`. **Nunca commitear en `main`: auto-despliega a producción en Vercel.**
- **Idioma:** todo el texto de interfaz, comentarios y mensajes de commit en español.
- **Autor de commits:** `MPL Soporte Tecnico <soportetecnico@mpl.hn>`. El `user.email` del repo es otro, así que cada commit va con `git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit …`. Trailer: `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- **Estilo visual:** tokens Merlin (`brand-*`, `ink-*`, `page`, `error-*`, `success-*`, `warning-*`) e iconos de `lucide-react`. No usar colores Tailwind por defecto (`bg-blue-500`, `text-gray-600`, …) ni emojis en la interfaz.
- **Permisos intocables:** no modificar `user_portal_access`, `portal_roles`, ni el `PORTAL_ID` de ningún guard. El permiso sigue siendo por módulo.
- **Admin intocable:** `app/portales/admin/**` y `components/portal-admin/**` no se modifican en ninguna tarea.
- **Tests:** van en `lib/**/*.test.ts` — es el único `include` de `vitest.config.ts`. Se corren con `npm test`.
- **Verificación de tipos:** `npx tsc --noEmit` en cada tarea. No basta `npm test`: en este repo un cambio de tipos pasó los tests de Vitest y rompió la compilación.
- **Cada tarea deja la aplicación funcionando.** Ninguna tarea puede dejar un enlace apuntando a una ruta inexistente.

---

### Task 1: Catálogo y helpers de navegación

Reestructura `lib/portales.ts`: retira los módulos Reportes y CRM, marca los tres módulos de seguros con `grupo`, define la tarjeta de grupo fuera del catálogo y añade los cuatro helpers. **Las `url` de los tres módulos NO se tocan en esta tarea** — siguen apuntando a `/portales/reclamos`, etc., porque las rutas nuevas todavía no existen. Se actualizan en la Task 3.

Al terminar, la pantalla principal ya no muestra Reportes ni CRM (itera el catálogo), y los tres módulos siguen apareciendo ahí como hoy. Estado consistente y desplegable.

**Files:**
- Modify: `lib/portales.ts` (archivo completo, 95 líneas)
- Modify: `components/portal-icon.tsx:1-30`
- Test: `lib/portales.test.ts` (crear)

**Interfaces:**
- Consumes: nada de tareas anteriores.
- Produces:
  - `interface Portal` con campo nuevo `grupo?: "seguros"`
  - `type PortalIconName` — se retiran `"BarChart3"` y `"Handshake"`, se añade `"Umbrella"`
  - `const portales: Portal[]`
  - `const GRUPO_SEGUROS: Portal` — `id: "seguros"`, `url: "/portales/seguros"`
  - `function portalesRaiz(): Portal[]`
  - `function portalesDeSeguros(): Portal[]`
  - `function buscarPortalPorId(id: string): Portal | undefined`
  - `function puedeVerSeguros(accessSet: Set<string>, isSuperAdmin: boolean): boolean`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/portales.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  portales,
  GRUPO_SEGUROS,
  portalesRaiz,
  portalesDeSeguros,
  buscarPortalPorId,
  puedeVerSeguros,
} from './portales'

describe('catálogo de portales', () => {
  it('ya no incluye los módulos retirados crm ni reportes', () => {
    const ids = portales.map(p => p.id)
    expect(ids).not.toContain('crm')
    expect(ids).not.toContain('reportes')
  })

  it('sigue incluyendo los tres módulos de seguros, que el admin necesita para asignar accesos', () => {
    const ids = portales.map(p => p.id)
    expect(ids).toContain('reclamos')
    expect(ids).toContain('polizas')
    expect(ids).toContain('ordenes-trabajo')
  })

  it('no incluye la tarjeta de grupo Seguros: no es un módulo asignable', () => {
    expect(portales.map(p => p.id)).not.toContain('seguros')
  })
})

describe('portalesRaiz', () => {
  it('devuelve los módulos de la pantalla principal, sin los hijos de Seguros', () => {
    expect(portalesRaiz().map(p => p.id)).toEqual(['rrhh', 'nomina', 'inventario', 'it-manager'])
  })
})

describe('portalesDeSeguros', () => {
  it('devuelve exactamente los tres módulos del grupo, en orden', () => {
    expect(portalesDeSeguros().map(p => p.id)).toEqual(['reclamos', 'polizas', 'ordenes-trabajo'])
  })
})

describe('buscarPortalPorId', () => {
  it('resuelve la tarjeta de grupo, que no está en el catálogo', () => {
    expect(buscarPortalPorId('seguros')?.nombre).toBe('Seguros')
  })

  it('resuelve un módulo del catálogo', () => {
    expect(buscarPortalPorId('reclamos')?.nombre).toBe('Reclamos')
  })

  it('devuelve undefined para un id desconocido', () => {
    expect(buscarPortalPorId('no-existe')).toBeUndefined()
  })
})

describe('puedeVerSeguros', () => {
  it('el super admin entra siempre, incluso sin accesos asignados', () => {
    expect(puedeVerSeguros(new Set(), true)).toBe(true)
  })

  it('entra quien tenga acceso a un solo módulo del grupo', () => {
    expect(puedeVerSeguros(new Set(['polizas']), false)).toBe(true)
  })

  it('no entra quien solo tenga acceso a módulos de fuera del grupo', () => {
    expect(puedeVerSeguros(new Set(['it-manager']), false)).toBe(false)
  })

  it('no entra quien no tenga ningún acceso', () => {
    expect(puedeVerSeguros(new Set(), false)).toBe(false)
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL. Los tests de `portalesRaiz`, `portalesDeSeguros`, `buscarPortalPorId` y `puedeVerSeguros` fallan porque esas funciones no existen todavía (`SyntaxError` o `is not a function`), y los de `crm`/`reportes` fallan porque siguen en el catálogo.

- [ ] **Step 3: Reescribir `lib/portales.ts`**

Contenido completo del archivo:

```ts
/** Nombre de icono del set lucide-react. Ver components/portal-icon.tsx */
export type PortalIconName =
  | "Users"
  | "Wallet"
  | "Package"
  | "Laptop"
  | "ClipboardList"
  | "FileText"
  | "FolderKanban"
  | "Umbrella"

export interface Portal {
  id: string
  nombre: string
  descripcion: string
  url: string
  icon: PortalIconName
  categoria: string
  /**
   * Marca los módulos que se muestran dentro del grupo Seguros y no en la
   * pantalla principal. No afecta a los permisos: cada módulo conserva el suyo.
   */
  grupo?: "seguros"
}

/**
 * Catálogo de módulos con permiso propio. Es la lista que consume el admin
 * (`app/portales/admin/usuarios` y `app/portales/admin/roles`) para asignar
 * accesos y configurar roles, así que un módulo que se retire de aquí también
 * desaparece del admin.
 *
 * La tarjeta del grupo Seguros NO va en esta lista: es solo navegación y no
 * tiene permiso propio (ver GRUPO_SEGUROS).
 */
export const portales: Portal[] = [
  {
    id: "rrhh",
    nombre: "Recursos Humanos",
    descripcion: "Gestión de personal, nómina, vacaciones y beneficios",
    url: "#",
    icon: "Users",
    categoria: "Administración",
  },
  {
    id: "nomina",
    nombre: "Nómina",
    descripcion: "Consulta de recibos de pago e historial salarial",
    url: "#",
    icon: "Wallet",
    categoria: "Finanzas",
  },
  {
    id: "inventario",
    nombre: "Inventario",
    descripcion: "Control y gestión de activos e inventario",
    url: "#",
    icon: "Package",
    categoria: "Operaciones",
  },
  {
    id: "it-manager",
    nombre: "IT Manager",
    descripcion: "Gestión de equipos, licencias, usuarios y procesos de TI",
    url: "/portales/it-manager",
    icon: "Laptop",
    categoria: "IT",
  },
  {
    id: "reclamos",
    nombre: "Reclamos",
    descripcion: "Gestión de reclamos de todos los ramos: creación, seguimiento y aprobación",
    url: "/portales/reclamos",
    icon: "ClipboardList",
    categoria: "Operaciones",
    grupo: "seguros",
  },
  {
    id: "polizas",
    nombre: "Pólizas",
    descripcion: "Consulta y gestión de pólizas, primas y vigencias",
    url: "/portales/polizas",
    icon: "FileText",
    categoria: "Operaciones",
    grupo: "seguros",
  },
  {
    id: "ordenes-trabajo",
    nombre: "Órdenes de Trabajo",
    descripcion: "Solicitudes de endoso, renovación y póliza nueva — desde la solicitud hasta su aprobación",
    url: "/portales/ordenes-trabajo",
    icon: "FolderKanban",
    categoria: "Operaciones",
    grupo: "seguros",
  },
]

/**
 * Tarjeta del grupo Seguros. Vive fuera de `portales` a propósito: agrupa la
 * navegación pero no es un módulo asignable, así que no debe aparecer en el
 * admin como algo a lo que dar acceso.
 */
export const GRUPO_SEGUROS: Portal = {
  id: "seguros",
  nombre: "Seguros",
  descripcion: "Reclamos, pólizas y órdenes de trabajo de todos los ramos",
  url: "/portales/seguros",
  icon: "Umbrella",
  categoria: "Operaciones",
}

/** Módulos de la pantalla principal: los que no viven dentro de un grupo. */
export function portalesRaiz(): Portal[] {
  return portales.filter(p => !p.grupo)
}

/** Módulos que se muestran dentro de la pantalla de Seguros. */
export function portalesDeSeguros(): Portal[] {
  return portales.filter(p => p.grupo === "seguros")
}

/**
 * Resuelve un id de módulo a su tarjeta, incluida la del grupo Seguros.
 * El aviso de acceso denegado usa esto para mostrar el nombre en lugar del id
 * crudo que llega en `?sin_acceso=`.
 */
export function buscarPortalPorId(id: string): Portal | undefined {
  if (id === GRUPO_SEGUROS.id) return GRUPO_SEGUROS
  return portales.find(p => p.id === id)
}

/**
 * Puede abrir Seguros quien sea super admin o tenga acceso a al menos uno de
 * los módulos del grupo. Dentro, cada módulo se bloquea por su propio permiso.
 */
export function puedeVerSeguros(accessSet: Set<string>, isSuperAdmin: boolean): boolean {
  if (isSuperAdmin) return true
  return portalesDeSeguros().some(p => accessSet.has(p.id))
}
```

- [ ] **Step 4: Actualizar el registro de iconos**

En `components/portal-icon.tsx`, cambiar el bloque de importación y el mapa. `BarChart3` y `Handshake` salen porque eran los iconos de Reportes y CRM; `Umbrella` entra para Seguros:

```tsx
import {
  Users,
  Wallet,
  Package,
  Laptop,
  ClipboardList,
  FileText,
  FolderKanban,
  Umbrella,
  type LucideIcon,
} from "lucide-react"
import type { PortalIconName } from "@/lib/portales"

/**
 * Iconografía de la plataforma (Merlin): SVG monocromático, sin fondo,
 * hereda el color principal vía `currentColor`. Envolver en un elemento
 * con `text-brand` para el azul de marca.
 */
const ICONS: Record<PortalIconName, LucideIcon> = {
  Users,
  Wallet,
  Package,
  Laptop,
  ClipboardList,
  FileText,
  FolderKanban,
  Umbrella,
}
```

El resto del archivo (interfaz `PortalIconProps` y el componente `PortalIcon`) no cambia.

- [ ] **Step 5: Correr los tests y verificar que pasan**

Run: `npm test`
Expected: PASS. Los 21 tests que ya existían siguen verdes y se suman los 12 nuevos de `lib/portales.test.ts`.

- [ ] **Step 6: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: exit 0. Este paso es el que confirma que retirar `"BarChart3"` y `"Handshake"` del union no dejó referencias colgando en el admin ni en ningún otro consumidor de `PortalIconName`.

- [ ] **Step 7: Commit**

```bash
git add lib/portales.ts lib/portales.test.ts components/portal-icon.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(portales): retirar Reportes y CRM, y agrupar los modulos de seguros

El catálogo `portales` conserva su papel de lista de módulos con permiso
propio (es lo que consume el admin) y solo gana el campo `grupo`. La
tarjeta de Seguros se define fuera del catálogo para que no aparezca como
módulo asignable, y cuatro helpers derivan las vistas.

Las direcciones de los tres módulos no cambian todavía: las rutas nuevas
no existen hasta la tarea del movimiento.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Pantalla de Seguros y pantalla principal

Crea el índice `/portales/seguros` y hace que la pantalla principal muestre `portalesRaiz()` más la tarjeta de Seguros. Los enlaces de la pantalla nueva apuntan a las direcciones **actuales** de los módulos (`/portales/reclamos`, …), que siguen existiendo, así que todo navega correctamente al terminar la tarea.

Son Server Components con `auth()` y consultas a Supabase: no se prestan a test unitario, y la lógica de decisión que sí es testeable ya quedó cubierta en la Task 1. La verificación aquí es de tipos, build y comprobación manual.

**Files:**
- Create: `app/portales/seguros/page.tsx`
- Modify: `app/portales/page.tsx:5` (imports), `:32-34` (aviso), `:68-76` (grilla)

**Interfaces:**
- Consumes: `portalesRaiz()`, `portalesDeSeguros()`, `buscarPortalPorId()`, `puedeVerSeguros()`, `GRUPO_SEGUROS` de la Task 1. `PortalCard` y `Header` sin cambios. `getPortalUserByEmail(email)` de `@/lib/portal-admin/queries`, que devuelve un objeto con `is_super_admin: boolean` y `access?: { portal_id: string; role: string }[]`.
- Produces: la ruta `/portales/seguros`, destino de `GRUPO_SEGUROS.url` y de los `redirect` de los guards en la Task 3.

- [ ] **Step 1: Crear la pantalla de Seguros**

Crear `app/portales/seguros/page.tsx`:

```tsx
import { auth } from "@/auth"
import { redirect } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Lock } from "lucide-react"
import { Header } from "@/components/header"
import { PortalCard } from "@/components/portal-card"
import { GRUPO_SEGUROS, portalesDeSeguros, buscarPortalPorId, puedeVerSeguros } from "@/lib/portales"
import { getPortalUserByEmail } from "@/lib/portal-admin/queries"

export default async function SegurosPage({
  searchParams,
}: {
  searchParams: Promise<{ sin_acceso?: string }>
}) {
  const session = await auth()
  if (!session?.user?.email) redirect("/")

  const { sin_acceso } = await searchParams

  const portalUser = await getPortalUserByEmail(session.user.email)
  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const accessSet = new Set(portalUser?.access?.map(a => a.portal_id) ?? [])

  // Sin acceso a ninguno de los tres módulos no hay nada que mostrar aquí
  if (!puedeVerSeguros(accessSet, isSuperAdmin)) {
    redirect(`/portales?sin_acceso=${GRUPO_SEGUROS.id}`)
  }

  // Nombre del módulo bloqueado, cuando el guard de uno de los hijos rechaza al usuario
  const blockedPortal = sin_acceso
    ? buscarPortalPorId(sin_acceso)?.nombre ?? sin_acceso
    : null

  return (
    <>
      <Header />
      <main className="min-h-[calc(100vh-4rem)] bg-page">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

          {blockedPortal && (
            <div className="mb-6 bg-error-10 border border-error-100/20 rounded-sm px-5 py-3.5 flex items-center gap-3">
              <Lock className="w-5 h-5 text-error-150 flex-shrink-0" strokeWidth={2} aria-hidden />
              <div>
                <p className="text-sm font-semibold text-error-150">Sin acceso a {blockedPortal}</p>
                <p className="text-xs text-error-100 mt-0.5">No tienes permiso para acceder a este módulo. Contacta a un administrador.</p>
              </div>
            </div>
          )}

          <Link href="/portales" className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Volver a portales
          </Link>

          <div className="mb-8 mt-2">
            <h1 className="text-2xl font-bold text-brand-100">Seguros</h1>
            <p className="text-ink-60 mt-1 text-sm">Selecciona el módulo al que deseas acceder</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {portalesDeSeguros().map(portal => (
              <PortalCard
                key={portal.id}
                portal={portal}
                locked={!isSuperAdmin && !accessSet.has(portal.id)}
              />
            ))}
          </div>

        </div>
      </main>
    </>
  )
}
```

- [ ] **Step 2: Actualizar la pantalla principal**

En `app/portales/page.tsx`, cambiar la línea de importación 5:

```tsx
import { portalesRaiz, GRUPO_SEGUROS, buscarPortalPorId, puedeVerSeguros } from "@/lib/portales"
```

Reemplazar el cálculo de `blockedPortal` (líneas 32-34) para que resuelva también la tarjeta de grupo:

```tsx
  const blockedPortal = sin_acceso
    ? buscarPortalPorId(sin_acceso)?.nombre ?? sin_acceso
    : null
```

Y reemplazar el bloque de la grilla (líneas 68-76) por:

```tsx
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...portalesRaiz(), GRUPO_SEGUROS].map(portal => (
              <PortalCard
                key={portal.id}
                portal={portal}
                locked={
                  portal.id === GRUPO_SEGUROS.id
                    ? !puedeVerSeguros(accessSet, isSuperAdmin)
                    : !canAccess(portal.id)
                }
              />
            ))}
          </div>
```

El resto del archivo no cambia: `canAccess`, el aviso de acceso denegado, el bloque de "Sin acceso a portales" y el pie siguen igual.

- [ ] **Step 3: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: exit 0.

- [ ] **Step 4: Verificar que los tests siguen verdes**

Run: `npm test`
Expected: PASS, sin regresiones.

- [ ] **Step 5: Verificar el build**

Run: `npm run build`
Expected: exit 0, y en la lista de rutas aparece `/portales/seguros`.

- [ ] **Step 6: Commit**

```bash
git add app/portales/seguros/page.tsx app/portales/page.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(portales): pantalla de Seguros con los tres modulos

La pantalla principal muestra los módulos raíz más la tarjeta de Seguros,
que se desbloquea si el usuario tiene acceso a al menos uno de los tres.
Dentro, cada módulo se bloquea por su propio permiso.

El aviso de acceso denegado se muestra en Seguros cuando el guard de un
módulo rechaza al usuario, en lugar de dos niveles más arriba.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Mover los tres módulos y redirigir las direcciones viejas

Mueve las carpetas dentro de `app/portales/seguros/`, actualiza las `url` del catálogo, los enlaces internos de Reclamos y los `redirect` de los tres guards, y añade las redirecciones permanentes.

Es la tarea con más superficie de error: cualquier enlace que quede apuntando a la ruta vieja seguirá funcionando por la redirección, pero con un salto extra. El paso de verificación busca precisamente eso.

**Files:**
- Move: `app/portales/reclamos/` → `app/portales/seguros/reclamos/` (4 archivos: `layout.tsx`, `page.tsx`, `nuevo/page.tsx`, `[id]/page.tsx`)
- Move: `app/portales/polizas/` → `app/portales/seguros/polizas/` (2 archivos)
- Move: `app/portales/ordenes-trabajo/` → `app/portales/seguros/ordenes-trabajo/` (2 archivos)
- Modify: `lib/portales.ts` (las tres `url`)
- Modify: `lib/portales.test.ts` (añadir el test de las direcciones)
- Modify: `next.config.ts`

**Interfaces:**
- Consumes: el catálogo y los helpers de la Task 1; la ruta `/portales/seguros` de la Task 2.
- Produces: las rutas `/portales/seguros/{reclamos,polizas,ordenes-trabajo}` y las tres redirecciones 308.

- [ ] **Step 1: Escribir el test que falla**

Añadir al final de `lib/portales.test.ts`:

```ts
describe('direcciones de los módulos de seguros', () => {
  it('todas viven bajo /portales/seguros/', () => {
    for (const portal of portalesDeSeguros()) {
      expect(portal.url.startsWith('/portales/seguros/')).toBe(true)
    }
  })

  it('la tarjeta de grupo apunta al índice de Seguros', () => {
    expect(GRUPO_SEGUROS.url).toBe('/portales/seguros')
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL en "todas viven bajo /portales/seguros/" — las `url` actuales son `/portales/reclamos`, `/portales/polizas` y `/portales/ordenes-trabajo`.

- [ ] **Step 3: Mover las carpetas con git mv**

`git mv` preserva la historia de los archivos, que importa sobre todo en Reclamos.

```bash
git mv app/portales/reclamos app/portales/seguros/reclamos
git mv app/portales/polizas app/portales/seguros/polizas
git mv app/portales/ordenes-trabajo app/portales/seguros/ordenes-trabajo
```

- [ ] **Step 4: Actualizar las direcciones del catálogo**

En `lib/portales.ts`, cambiar solo las tres `url`:

- `reclamos`: `url: "/portales/seguros/reclamos"`
- `polizas`: `url: "/portales/seguros/polizas"`
- `ordenes-trabajo`: `url: "/portales/seguros/ordenes-trabajo"`

- [ ] **Step 5: Actualizar los enlaces internos de Reclamos**

Cuatro cambios, todos de `/portales/reclamos` a `/portales/seguros/reclamos`:

En `app/portales/seguros/reclamos/page.tsx:23`:

```tsx
            href="/portales/seguros/reclamos/nuevo"
```

En `app/portales/seguros/reclamos/nuevo/page.tsx:9` y `:13`:

```tsx
  if (!perms.canCreate) redirect('/portales/seguros/reclamos')
```

```tsx
      <Link href="/portales/seguros/reclamos" className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
```

En `app/portales/seguros/reclamos/[id]/page.tsx:18`:

```tsx
      <Link href="/portales/seguros/reclamos" className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
```

- [ ] **Step 6: Redirigir los guards a la pantalla de Seguros**

En los tres layouts, la línea 19 es idéntica. Cambiar en `app/portales/seguros/reclamos/layout.tsx`, `app/portales/seguros/polizas/layout.tsx` y `app/portales/seguros/ordenes-trabajo/layout.tsx`:

```tsx
  if (!isSuperAdmin && !access) redirect(`/portales/seguros?sin_acceso=${PORTAL_ID}`)
```

**No tocar la constante `PORTAL_ID`** de ningún layout: los permisos siguen siendo por módulo.

- [ ] **Step 7: Añadir las redirecciones permanentes**

Contenido completo de `next.config.ts`:

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
  // Los tres módulos pasaron a vivir dentro de /portales/seguros/.
  // El comodín :path* cubre también la ruta base, así que /portales/reclamos
  // y /portales/reclamos/<id> quedan ambos atendidos.
  async redirects() {
    return [
      {
        source: "/portales/reclamos/:path*",
        destination: "/portales/seguros/reclamos/:path*",
        permanent: true,
      },
      {
        source: "/portales/polizas/:path*",
        destination: "/portales/seguros/polizas/:path*",
        permanent: true,
      },
      {
        source: "/portales/ordenes-trabajo/:path*",
        destination: "/portales/seguros/ordenes-trabajo/:path*",
        permanent: true,
      },
    ]
  },
};

export default nextConfig;
```

- [ ] **Step 8: Correr los tests y verificar que pasan**

Run: `npm test`
Expected: PASS, incluidos los dos tests nuevos de direcciones.

- [ ] **Step 9: Verificar que no quedó ningún enlace a las rutas viejas**

Run:

```bash
grep -rn "portales/reclamos\|portales/polizas\|portales/ordenes-trabajo" --include="*.ts" --include="*.tsx" app components lib | grep -v "portales/seguros"
```

Expected: **sin resultados**. Si aparece alguno, corregirlo antes de seguir: funcionaría por la redirección, pero con un salto de más. `next.config.ts` no está en el ámbito del grep porque sus rutas viejas son intencionales.

- [ ] **Step 10: Verificar tipos y build**

Run: `npx tsc --noEmit && npm run build`
Expected: exit 0 en ambos. En la lista de rutas del build aparecen `/portales/seguros/reclamos`, `/portales/seguros/reclamos/[id]`, `/portales/seguros/reclamos/nuevo`, `/portales/seguros/polizas` y `/portales/seguros/ordenes-trabajo`, y ya **no** aparecen las tres rutas viejas.

- [ ] **Step 11: Comprobar las redirecciones en local**

Levantar el servidor: `npm run dev`

En otra terminal, comprobar que la ruta base y una subruta redirigen con 308:

```bash
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" "http://localhost:3000/portales/reclamos"
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" "http://localhost:3000/portales/reclamos/abc123"
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" "http://localhost:3000/portales/polizas"
curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" "http://localhost:3000/portales/ordenes-trabajo"
```

Expected: las cuatro responden `308` con `redirect_url` apuntando a la ruta equivalente bajo `/portales/seguros/`. Si la ruta base devuelve 404 en lugar de 308, el comodín `:path*` no está cubriendo el caso vacío: añadir entonces una regla extra por módulo con `source: "/portales/reclamos"` (sin comodín) y su destino correspondiente. Detener el servidor al terminar.

- [ ] **Step 12: Commit**

```bash
git add lib/portales.ts lib/portales.test.ts next.config.ts app/portales/seguros
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(portales): mover Reclamos, Polizas y Ordenes dentro de /portales/seguros

Las tres carpetas se mueven con git mv para preservar la historia. Se
actualizan las direcciones del catálogo, los enlaces internos de Reclamos
y los redirect de los guards, que ahora llevan a la pantalla de Seguros.

Las direcciones viejas responden con redirección permanente, con comodín
para cubrir las subrutas del detalle de reclamos. Los PORTAL_ID de los
guards no cambian: el permiso sigue siendo por módulo.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Verificación de integración

Reproduce lo que compila Vercel y abre el PR. En este repo un `npm run build` con el árbol de trabajo sucio ya dio un falso verde —una dependencia instalada en `node_modules` pero ausente del `package-lock`—, así que la verificación válida es en un worktree limpio con `npm ci`.

**Files:** ninguno. Es verificación e integración.

**Interfaces:**
- Consumes: la rama completa con las tres tareas anteriores.
- Produces: un PR revisable con el build verificado.

- [ ] **Step 1: Comprobar que el árbol está limpio**

Run: `git status --porcelain`
Expected: a lo sumo `M PENDIENTES.md`, que es un cambio ajeno preexistente y **no** debe commitearse. Si aparece cualquier otro archivo del plan sin commitear, commitearlo en la tarea que le corresponda antes de seguir.

- [ ] **Step 2: Verificar en un worktree limpio**

Usar una ruta absoluta fuera del repo. `--detach` es obligatorio: la rama ya está tomada por el worktree principal y `git worktree add` la rechazaría.

```bash
git worktree add --detach /c/Users/IT/AppData/Local/Temp/wt-seguros "$(git rev-parse HEAD)"
cd /c/Users/IT/AppData/Local/Temp/wt-seguros
npm ci && npm run build && npm test && npx tsc --noEmit
```

Expected: los cuatro comandos con exit 0. El build lista las rutas nuevas bajo `/portales/seguros/`.

- [ ] **Step 3: Limpiar el worktree**

En Windows, `git worktree remove` falla con "Filename too long" y "Permission denied" por las rutas largas de `node_modules`. El truco es espejar un directorio vacío sobre él con robocopy y luego borrarlo.

Volver al repo y correr, **en PowerShell** (no en bash, para evitar el infierno de escapes):

```powershell
$wt = "C:\Users\IT\AppData\Local\Temp\wt-seguros"
$vacio = "C:\Users\IT\AppData\Local\Temp\mpl-vacio"
New-Item -ItemType Directory -Force -Path $vacio | Out-Null
robocopy $vacio $wt /MIR /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
Remove-Item -LiteralPath $wt -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $vacio -Recurse -Force -ErrorAction SilentlyContinue
```

Después, en el repo: `git worktree prune`. Si queda el residuo `.git/worktrees/wt-seguros`, borrarlo con `Remove-Item -Recurse -Force`. Verificar con `git worktree list`: debe mostrar solo el principal.

- [ ] **Step 4: Subir la rama y abrir el PR**

La cuenta activa de `gh` debe ser `soportetecnicompl`, dueña del remoto; si es otra, el push falla con un engañoso "Repository not found".

Escribir el cuerpo a un archivo y pasar su ruta. **No** usar `--body @'…'@` ni sustitución de procesos: los apóstrofes del texto en español rompen el entrecomillado de bash.

```bash
gh auth switch --user soportetecnicompl
git push -u origin feature/agrupar-seguros
cat > /c/Users/IT/AppData/Local/Temp/pr-seguros.md <<'EOF'
## Resumen

Quita **Reportes** y **CRM** de la pantalla principal y agrupa **Reclamos**,
**Pólizas** y **Órdenes de Trabajo** bajo un módulo **Seguros** que abre una
pantalla equivalente con los tres.

Spec: `docs/superpowers/specs/2026-07-29-agrupar-seguros-design.md`
Plan: `docs/superpowers/plans/2026-07-29-agrupar-seguros.md`

## Qué cambia

- `lib/portales.ts` conserva su papel de catálogo de módulos con permiso propio
  —es lo que consume el admin— y solo gana el campo `grupo`. La tarjeta de
  Seguros se define fuera del catálogo para que no sea asignable.
- Nueva pantalla `/portales/seguros`, con guard propio y el aviso de acceso
  denegado de los módulos hijos.
- Los tres módulos se mueven a `app/portales/seguros/`, con redirecciones
  permanentes desde las direcciones viejas.

## Lo que NO cambia

- **Los permisos.** Siguen siendo por módulo: ni `user_portal_access` ni
  `portal_roles` ni los `PORTAL_ID` de los guards se tocan. Se conserva poder
  dar acceso a un módulo sin los otros.
- **El admin.** `app/portales/admin/**` y `components/portal-admin/**` quedan
  intactos y siguen viendo los tres módulos por separado.

## Verificación

En worktree limpio con `npm ci`, para reproducir CI:

| Check | Resultado |
|---|---|
| `npm ci` | resuelve el lock sin error |
| `npm run build` | exit 0, con las rutas nuevas bajo /portales/seguros/ |
| `npm test` | verde, con los tests nuevos de los helpers |
| `npx tsc --noEmit` | exit 0 |
| Redirecciones viejas | 308 en la ruta base y en subrutas |

## Antes de mergear

`main` auto-despliega a producción. Comprobar en el preview: la pantalla
principal sin Reportes ni CRM, la de Seguros con los tres módulos, que el
tablero de Reclamos siga funcionando en su dirección nueva, y que un enlace
viejo a `/portales/reclamos` redirija bien.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF

gh pr create --draft --base main \
  --title "feat(portales): agrupar Reclamos, Polizas y Ordenes bajo Seguros" \
  --body-file /c/Users/IT/AppData/Local/Temp/pr-seguros.md
```

- [ ] **Step 5: Comprobar las redirecciones en el preview**

Vercel despliega un preview por cada push. El CLI de Vercel puede no tener acceso al proyecto; el estado se saca de la API de GitHub, que sí lo registra.

Esperar a que el deployment termine y obtener su URL:

```bash
gh pr checks 2>&1 | head -5
REF=$(git rev-parse HEAD)
DID=$(gh api repos/soportetecnicompl/Portal-AppsMPL/deployments --jq "[.[] | select(.ref==\"$REF\")][0].id")
URL=$(gh api "repos/soportetecnicompl/Portal-AppsMPL/deployments/$DID/statuses" --jq '[.[] | select(.environment_url != null)][0].environment_url')
echo "$URL"
```

Comprobar que las direcciones viejas redirigen también en Vercel, no solo en local:

```bash
for p in /portales/reclamos /portales/polizas /portales/ordenes-trabajo; do
  echo "$p -> $(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$URL$p")"
done
```

Expected: `308` en las tres.

**Ojo:** la URL del preview exige autenticación de Vercel y su dominio no está en los *redirect URIs* autorizados de Google, así que **no sirve para probar el login ni el flujo de Reclamos**. Para eso hace falta el dominio estable, `https://portal-apps-mpl.vercel.app`, que solo sirve producción. Reportar al usuario la URL del preview y el resultado de los 308, y dejar la prueba funcional para después del merge.

---

## Notas para quien implemente

- **No inventar nombres de tabla.** Los permisos viven en `user_portal_access` y `portal_roles`; se leen a través de `lib/portal-admin/queries.ts`. Ninguna tarea las modifica.
- **El orden de las tareas importa.** La Task 1 no cambia las direcciones a propósito: hacerlo antes de la Task 3 dejaría la pantalla principal enlazando a rutas que no existen.
- **Los tres layouts de los módulos son casi idénticos** salvo su `PORTAL_ID`, su módulo de permisos y el texto del banner. Al editarlos, confirmar que se está en el archivo correcto.
- **Verificar siempre con `npx tsc --noEmit`**, no solo con `npm test`: Vitest ignora propiedades desconocidas en algunos casos y ya dejó pasar un error de compilación en este repo.
