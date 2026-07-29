# Reclamos: captura, navegación y conexión con Salesforce — Plan de Implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un empleado pueda registrar un reclamo completo —con fecha del gasto y documentos— que llegue a Salesforce y a Drive, viendo antes los reclamos que ya existen, y que nunca quede atrapado sin salida en una pantalla.

**Architecture:** Toda la lógica que decide vive en funciones puras dentro de `lib/`; los componentes solo pintan. Esto no es estética: el único `include` de `vitest.config.ts` es `lib/**/*.test.ts`, así que lo que no esté en `lib/` no se puede probar. Los archivos suben directo del navegador al bucket con URL firmada y el servidor los reenvía a n8n en un `multipart`.

**Tech Stack:** Next.js 15 (App Router, Server Components, server actions), TypeScript, Tailwind con tokens Merlin, lucide-react, Vitest, Supabase (Postgres + Storage), n8n vía webhooks.

**Spec:** `docs/superpowers/specs/2026-07-29-reclamos-captura-y-salesforce-design.md`

## Global Constraints

- **Rama:** `feature/reclamos-captura-y-salesforce`. **Nunca commitear en `main`: auto-despliega a producción en Vercel.**
- **Idioma:** todo el texto de interfaz, comentarios y mensajes de commit en español.
- **Autor de commits:** cada commit va con `git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit …`. Trailer: `Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>`.
- **Estilo visual:** tokens Merlin (`brand-*`, `ink-*`, `page`, `error-*`, `success-*`, `warning-*`) e iconos de `lucide-react`. No usar colores Tailwind por defecto (`bg-blue-500`, `text-gray-600`, …) ni emojis nuevos en la interfaz.
- **Permisos intocables:** no modificar `user_portal_access`, `portal_roles`, ni el `PORTAL_ID` de ningún guard.
- **Admin intocable:** `app/portales/admin/**` y `components/portal-admin/**` no se modifican en ninguna tarea.
- **Tests:** van en `lib/**/*.test.ts` — es el único `include` de `vitest.config.ts`. Se corren con `npm test`.
- **Orden de verificación de tipos:** `npx tsc --noEmit` **después** de `npm run build`. Correr `tsc` con un `.next` de un build anterior produce errores `TS2307` falsos, porque `tsconfig` incluye `.next/types/**/*.ts`. Si se movieron rutas: `rm -rf .next && npm run build && npx tsc --noEmit`.
- **No inventar nombres de campos de Salesforce.** Si un campo no está confirmado en el flujo de n8n o por consulta a la instancia, se reporta y no se usa.
- **Nunca llamar al webhook desde el navegador.** Es público y sin autenticación; la URL solo vive en el servidor, en variable de entorno sin prefijo `NEXT_PUBLIC_`.
- **Cada tarea deja la aplicación funcionando** y no rompe ningún enlace.

---

### Task 1: Navegación de regreso

Crea la migaja del header y el componente de "Volver", y los coloca en las pantallas que hoy no tienen salida. Es independiente del resto del plan y arregla la queja más urgente.

**Files:**
- Create: `lib/navegacion.ts`
- Create: `lib/navegacion.test.ts`
- Create: `components/migaja.tsx`
- Create: `components/volver-a.tsx`
- Modify: `components/header.tsx` (logo enlazable + migaja)
- Modify: `app/portales/seguros/reclamos/page.tsx` (agregar Volver)
- Modify: `app/portales/seguros/polizas/page.tsx` (agregar Volver)
- Modify: `app/portales/seguros/ordenes-trabajo/page.tsx` (agregar Volver)
- Modify: `app/portales/seguros/reclamos/nuevo/page.tsx` (migrar al componente)
- Modify: `app/portales/seguros/reclamos/[id]/page.tsx` (migrar al componente)

**Interfaces:**
- Consumes: `portales`, `GRUPO_SEGUROS` de `@/lib/portales`.
- Produces:
  - `interface Miga { label: string; href?: string }`
  - `function rutaAMigaja(pathname: string): Miga[]`
  - `<Migaja />` — componente cliente, sin props
  - `<VolverA href={string} label={string} />`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/navegacion.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { rutaAMigaja } from './navegacion'

describe('rutaAMigaja', () => {
  it('en la raíz de portales devuelve solo Portales, sin enlace', () => {
    expect(rutaAMigaja('/portales')).toEqual([{ label: 'Portales' }])
  })

  it('resuelve el grupo Seguros', () => {
    expect(rutaAMigaja('/portales/seguros')).toEqual([
      { label: 'Portales', href: '/portales' },
      { label: 'Seguros' },
    ])
  })

  it('resuelve un módulo dentro de Seguros usando el nombre del catálogo', () => {
    expect(rutaAMigaja('/portales/seguros/reclamos')).toEqual([
      { label: 'Portales', href: '/portales' },
      { label: 'Seguros', href: '/portales/seguros' },
      { label: 'Reclamos' },
    ])
  })

  it('traduce el segmento nuevo a un nombre legible', () => {
    const migas = rutaAMigaja('/portales/seguros/reclamos/nuevo')
    expect(migas[migas.length - 1]).toEqual({ label: 'Nuevo' })
    expect(migas[2]).toEqual({ label: 'Reclamos', href: '/portales/seguros/reclamos' })
  })

  it('omite un identificador uuid en lugar de mostrarlo crudo', () => {
    const migas = rutaAMigaja('/portales/seguros/reclamos/3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b')
    expect(migas.map(m => m.label)).toEqual(['Portales', 'Seguros', 'Reclamos'])
  })

  it('devuelve vacío fuera de portales', () => {
    expect(rutaAMigaja('/')).toEqual([])
  })

  it('ignora la barra final', () => {
    expect(rutaAMigaja('/portales/seguros/')).toEqual(rutaAMigaja('/portales/seguros'))
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL — `lib/navegacion.ts` no existe todavía.

- [ ] **Step 3: Implementar `lib/navegacion.ts`**

```ts
import { portales, GRUPO_SEGUROS } from './portales'

export interface Miga {
  label: string
  /** Ausente en la última miga: la pantalla actual no se enlaza a sí misma. */
  href?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Segmentos que no vienen del catálogo de portales y necesitan nombre propio. */
const NOMBRES: Record<string, string> = {
  portales: 'Portales',
  seguros: GRUPO_SEGUROS.nombre,
  nuevo: 'Nuevo',
  admin: 'Administración',
  usuarios: 'Usuarios',
  roles: 'Roles',
  soporte: 'Soporte',
}

/** Nombre legible de un segmento, o null si no debe mostrarse. */
function nombrarSegmento(seg: string): string | null {
  if (UUID.test(seg)) return null
  const delCatalogo = portales.find(p => p.id === seg)
  if (delCatalogo) return delCatalogo.nombre
  return NOMBRES[seg] ?? null
}

/**
 * Traduce una ruta a las migas del header. Deriva los nombres del catálogo de
 * portales, así que un módulo nuevo aparece sin tocar este archivo.
 */
export function rutaAMigaja(pathname: string): Miga[] {
  const segmentos = pathname.split('/').filter(Boolean)
  if (segmentos[0] !== 'portales') return []

  const migas: Miga[] = []
  let acumulado = ''
  for (const seg of segmentos) {
    acumulado += `/${seg}`
    const label = nombrarSegmento(seg)
    if (label) migas.push({ label, href: acumulado })
  }
  // La pantalla actual no se enlaza a sí misma
  if (migas.length > 0) delete migas[migas.length - 1].href
  return migas
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test`
Expected: PASS. Los 35 tests previos siguen verdes y se suman los 7 nuevos.

- [ ] **Step 5: Crear el componente de migaja**

Crear `components/migaja.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { rutaAMigaja } from '@/lib/navegacion'

/**
 * Migaja del header. Deriva la ruta de `usePathname()`, así que las pantallas
 * nuevas la heredan sin tocar nada.
 */
export function Migaja() {
  const pathname = usePathname()
  const migas = rutaAMigaja(pathname)
  if (migas.length === 0) return null

  return (
    <nav aria-label="Ubicación" className="hidden md:flex items-center gap-1 text-xs min-w-0">
      {migas.map((m, i) => (
        <span key={`${m.label}-${i}`} className="flex items-center gap-1 min-w-0">
          {i > 0 && <ChevronRight className="w-3 h-3 text-ink-40 flex-shrink-0" strokeWidth={2} aria-hidden />}
          {m.href ? (
            <Link href={m.href} className="text-ink-60 hover:text-brand-100 transition-colors truncate">
              {m.label}
            </Link>
          ) : (
            <span className="text-brand-100 font-semibold truncate" aria-current="page">{m.label}</span>
          )}
        </span>
      ))}
    </nav>
  )
}
```

- [ ] **Step 6: Crear el componente de volver**

Crear `components/volver-a.tsx`:

```tsx
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'

interface VolverAProps {
  href: string
  label: string
}

/**
 * Enlace de regreso al nivel de arriba. Regla de la plataforma: cada pantalla
 * vuelve a su padre. Concentrar el markup aquí evita que el estilo se
 * desincronice entre pantallas.
 */
export function VolverA({ href, label }: VolverAProps) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand-100 transition-colors">
      <ArrowLeft className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> {label}
    </Link>
  )
}
```

- [ ] **Step 7: Enlazar el logo y montar la migaja en el header**

En `components/header.tsx`, reemplazar el bloque del logo (líneas 14-17) por:

```tsx
        <div className="flex items-center gap-4 min-w-0">
          <Link href="/portales" className="flex items-center gap-2.5 flex-shrink-0 group">
            <LayoutGrid className="w-6 h-6 text-brand" strokeWidth={2} aria-hidden />
            <span className="font-bold text-brand-100 text-lg tracking-tight group-hover:text-brand transition-colors">Portal MPL</span>
          </Link>
          <Migaja />
        </div>
```

Y agregar los dos imports al inicio del archivo, junto a los existentes:

```tsx
import Link from "next/link"
import { Migaja } from "@/components/migaja"
```

- [ ] **Step 8: Agregar el Volver en las tres pantallas que no lo tienen**

En `app/portales/seguros/reclamos/page.tsx`, agregar el import y el componente como primer elemento dentro de `<main>`:

```tsx
import { VolverA } from '@/components/volver-a'
```

```tsx
      <VolverA href="/portales/seguros" label="Volver a Seguros" />
```

En `app/portales/seguros/polizas/page.tsx`, el mismo import, y como primer elemento dentro de `<main>`:

```tsx
      <VolverA href="/portales/seguros" label="Volver a Seguros" />
```

En `app/portales/seguros/ordenes-trabajo/page.tsx`, igual:

```tsx
      <VolverA href="/portales/seguros" label="Volver a Seguros" />
```

- [ ] **Step 9: Migrar los dos Volver que ya existen**

En `app/portales/seguros/reclamos/nuevo/page.tsx`, reemplazar el bloque `<Link …>Volver al tablero</Link>` por:

```tsx
      <VolverA href="/portales/seguros/reclamos" label="Volver al tablero" />
```

Quitar de ese archivo los imports que quedan sin uso (`Link` de `next/link` y `ArrowLeft` de `lucide-react`) y agregar:

```tsx
import { VolverA } from '@/components/volver-a'
```

Hacer exactamente lo mismo en `app/portales/seguros/reclamos/[id]/page.tsx`.

- [ ] **Step 10: Verificar tipos y build**

Run: `npm run build && npx tsc --noEmit`
Expected: exit 0 en ambos. Si `tsc` reporta `TS2307` sobre `.next/types`, correr `rm -rf .next` y repetir: son artefactos del build anterior.

- [ ] **Step 11: Commit**

```bash
git add lib/navegacion.ts lib/navegacion.test.ts components/migaja.tsx components/volver-a.tsx components/header.tsx app/portales/seguros
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(navegacion): migaja en el header y enlace de volver en los modulos

El header muestra la ruta completa y clickable, derivada del catálogo de
portales, así que los módulos futuros la heredan sin tocar nada. El logo
lleva a Portales.

Se agrega el enlace de regreso en los tres índices de módulo, que era
donde faltaba, y los dos que ya existían pasan al componente compartido.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Migración de base de datos y tipos

Añade la columna de fecha del gasto, las dos tablas nuevas y el bucket. Es la base de las tareas 3, 5, 6 y 7. No hay test unitario: se verifica consultando la base.

**Files:**
- Create: `supabase/migrations/20260729000000_reclamos_incremento2.sql`
- Modify: `lib/reclamos/types.ts`

**Interfaces:**
- Consumes: nada.
- Produces:
  - columna `reclamos.fecha_gasto date` (nullable)
  - tablas `reclamo_adjuntos`, `reclamo_busquedas`
  - bucket privado `reclamos-adjuntos`
  - `interface ReclamoAdjunto`, `interface ReclamoBusqueda`, y `fecha_gasto: string | null` en `Reclamo`

- [ ] **Step 1: Escribir la migración**

Crear `supabase/migrations/20260729000000_reclamos_incremento2.sql`:

```sql
-- Reclamos — Incremento 2: fecha del gasto, adjuntos y historial de búsquedas.
-- Idempotente. Acceso solo por service role (RLS activado sin políticas).

-- 1. Fecha del gasto.
-- Nullable a propósito: los reclamos ya creados no la tienen y no se puede
-- inventar. La obligatoriedad se impone en el formulario (Zod), donde el
-- mensaje de error puede estar en español.
alter table reclamos add column if not exists fecha_gasto date;

create index if not exists idx_reclamos_fecha_gasto on reclamos(fecha_gasto);

-- 2. Adjuntos. Los archivos viven en el bucket; aquí solo los metadatos.
create table if not exists reclamo_adjuntos (
  id               uuid primary key default gen_random_uuid(),
  reclamo_id       uuid not null references reclamos(id) on delete cascade,
  storage_path     text not null unique,
  nombre_original  text not null,
  tipo_mime        text not null default '',
  tamano_bytes     bigint not null default 0,
  subido_por_email text not null default '',
  -- Por adjunto, para poder reintentar solo los que no llegaron a Drive
  sf_sync_estado   text not null default 'pendiente'
    check (sf_sync_estado in ('pendiente','sincronizado','error')),
  created_at       timestamptz not null default now()
);
create index if not exists idx_reclamo_adjuntos_reclamo on reclamo_adjuntos(reclamo_id);

-- 3. Historial de búsquedas por usuario.
-- El unique es lo que evita que se llene de repetidos: buscar diez veces al
-- mismo cliente deja una sola fila, con la fecha actualizada.
create table if not exists reclamo_busquedas (
  id             uuid primary key default gen_random_uuid(),
  usuario_email  text not null,
  identidad      text not null,
  nombre_titular text not null default '',
  polizas        int  not null default 0,
  created_at     timestamptz not null default now(),
  unique (usuario_email, identidad)
);
create index if not exists idx_reclamo_busquedas_usuario
  on reclamo_busquedas(usuario_email, created_at desc);

-- 4. RLS: activado sin políticas (solo service role accede, que ignora RLS)
alter table reclamo_adjuntos  enable row level security;
alter table reclamo_busquedas enable row level security;

grant all on reclamo_adjuntos, reclamo_busquedas to service_role;

-- 5. Bucket privado para los adjuntos. Son datos médicos: nada público.
insert into storage.buckets (id, name, public, file_size_limit)
values ('reclamos-adjuntos', 'reclamos-adjuntos', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;
```

- [ ] **Step 2: Aplicar la migración en Supabase**

Abrir el SQL Editor del proyecto en Supabase, pegar el contenido completo del archivo y ejecutarlo.
Expected: "Success. No rows returned".

- [ ] **Step 3: Verificar que quedó aplicada**

En el SQL Editor:

```sql
select column_name from information_schema.columns
 where table_name = 'reclamos' and column_name = 'fecha_gasto';
select table_name from information_schema.tables
 where table_name in ('reclamo_adjuntos','reclamo_busquedas');
select id, public, file_size_limit from storage.buckets where id = 'reclamos-adjuntos';
```

Expected: la columna aparece; las dos tablas aparecen; el bucket aparece con `public = false` y `file_size_limit = 10485760`.

- [ ] **Step 4: Añadir los tipos**

En `lib/reclamos/types.ts`, agregar `fecha_gasto` a `Reclamo` justo después de `afectado_nombre`:

```ts
  fecha_gasto: string | null
```

Y agregar al final del archivo:

```ts
export interface ReclamoAdjunto {
  id: string
  reclamo_id: string
  storage_path: string
  nombre_original: string
  tipo_mime: string
  tamano_bytes: number
  subido_por_email: string
  sf_sync_estado: SyncEstado
  created_at: string
}

export interface ReclamoBusqueda {
  id: string
  usuario_email: string
  identidad: string
  nombre_titular: string
  polizas: number
  created_at: string
}
```

- [ ] **Step 5: Verificar tipos y tests**

Run: `npm test && npx tsc --noEmit`
Expected: exit 0 en ambos. Los tests siguen verdes: añadir un campo opcional a una interfaz no rompe nada.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/20260729000000_reclamos_incremento2.sql lib/reclamos/types.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): migracion de fecha del gasto, adjuntos y busquedas

fecha_gasto va nullable porque los reclamos existentes no la tienen: la
obligatoriedad se impone en el formulario, no en la base.

reclamo_adjuntos guarda solo metadatos —los archivos van al bucket
privado— y lleva su propio estado de sincronizacion para poder reintentar
solo los que no llegaron a Drive. reclamo_busquedas usa un unique por
usuario e identidad para que el historial no se llene de repetidos.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Fecha del gasto

Captura la fecha del gasto en el wizard, con las dos reglas del spec: vacía o futura bloquean; fuera de la vigencia solo avisa.

**Files:**
- Create: `lib/reclamos/fecha-gasto.ts`
- Create: `lib/reclamos/fecha-gasto.test.ts`
- Modify: `lib/reclamos/schemas.ts`
- Modify: `lib/reclamos/actions.ts` (insertar la columna)
- Modify: `components/reclamos/nuevo-wizard.tsx` (campo en paso 2, resumen en paso 3)
- Modify: `components/reclamos/detalle-view.tsx` (mostrarla)

**Interfaces:**
- Consumes: `fecha_gasto` de la Task 2.
- Produces:
  - `type ResultadoFecha = { ok: true; aviso?: string } | { ok: false; error: string }`
  - `function validarFechaGasto(fecha: string, hoy: string, vigenciaDesde?: string, vencimiento?: string): ResultadoFecha`
  - `crearReclamoGMSchema` gana `fecha_gasto: string`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/reclamos/fecha-gasto.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { validarFechaGasto } from './fecha-gasto'

const HOY = '2026-07-29'

describe('validarFechaGasto', () => {
  it('acepta la fecha de hoy', () => {
    expect(validarFechaGasto(HOY, HOY)).toEqual({ ok: true })
  })

  it('acepta una fecha pasada', () => {
    expect(validarFechaGasto('2026-07-01', HOY)).toEqual({ ok: true })
  })

  it('rechaza la fecha vacía', () => {
    const r = validarFechaGasto('', HOY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('requerida')
  })

  it('rechaza una fecha futura: es un error de dedo, no un caso de negocio', () => {
    const r = validarFechaGasto('2026-07-30', HOY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('futura')
  })

  it('rechaza un formato que no es una fecha', () => {
    expect(validarFechaGasto('29/07/2026', HOY).ok).toBe(false)
  })

  it('acepta sin avisar cuando la fecha cae dentro de la vigencia', () => {
    expect(validarFechaGasto('2026-07-15', HOY, '2026-01-01', '2026-12-31')).toEqual({ ok: true })
  })

  it('avisa pero permite cuando la fecha es anterior al inicio de vigencia', () => {
    const r = validarFechaGasto('2025-12-31', HOY, '2026-01-01', '2026-12-31')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.aviso).toContain('vigencia')
  })

  it('avisa pero permite cuando la fecha es posterior al vencimiento', () => {
    const r = validarFechaGasto('2026-07-15', HOY, '2024-01-01', '2025-12-31')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.aviso).toContain('vigencia')
  })

  it('no avisa cuando la vigencia no se conoce', () => {
    expect(validarFechaGasto('2026-07-15', HOY)).toEqual({ ok: true })
  })

  it('no avisa cuando la vigencia llega con el N/D que devuelve el flujo', () => {
    expect(validarFechaGasto('2026-07-15', HOY, 'N/D', 'N/D')).toEqual({ ok: true })
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL — `lib/reclamos/fecha-gasto.ts` no existe.

- [ ] **Step 3: Implementar `lib/reclamos/fecha-gasto.ts`**

```ts
export const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/

export type ResultadoFecha =
  | { ok: true; aviso?: string }
  | { ok: false; error: string }

/** Convierte 'YYYY-MM-DD' a Date, o null si no es una fecha usable. */
function aFecha(v?: string): Date | null {
  if (!v || !FECHA_ISO.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Valida la fecha del gasto. Dos reglas distintas, a propósito:
 * vacía o futura bloquean —son errores de captura—; fuera de la vigencia
 * solo avisa, porque el gasto puede ser legítimo y la vigencia que devuelve
 * el flujo de pólizas no siempre está al día.
 *
 * `hoy` se recibe como parámetro en lugar de leer el reloj, para que la
 * función sea pura y el test no dependa del día en que se corra.
 */
export function validarFechaGasto(
  fecha: string,
  hoy: string,
  vigenciaDesde?: string,
  vencimiento?: string,
): ResultadoFecha {
  if (!fecha.trim()) return { ok: false, error: 'La fecha del gasto es requerida' }

  const f = aFecha(fecha)
  if (!f) return { ok: false, error: 'La fecha del gasto no es válida (formato AAAA-MM-DD)' }

  const h = aFecha(hoy)
  if (h && f.getTime() > h.getTime()) {
    return { ok: false, error: 'La fecha del gasto no puede ser futura' }
  }

  const desde = aFecha(vigenciaDesde)
  const hasta = aFecha(vencimiento)
  if ((desde && f.getTime() < desde.getTime()) || (hasta && f.getTime() > hasta.getTime())) {
    return {
      ok: true,
      aviso: 'La fecha del gasto queda fuera de la vigencia de la póliza. Verifica antes de continuar: la aseguradora podría rechazarlo.',
    }
  }

  return { ok: true }
}

/** Fecha de hoy en 'YYYY-MM-DD', para pasarla como `hoy`. */
export function hoyISO(): string {
  return new Date().toISOString().slice(0, 10)
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test`
Expected: PASS, con los 10 tests nuevos.

- [ ] **Step 5: Añadir el campo al schema**

En `lib/reclamos/schemas.ts`, agregar el import y el campo dentro de `crearReclamoGMSchema`, después de `afectado_nombre`:

```ts
import { FECHA_ISO } from './fecha-gasto'
```

```ts
  fecha_gasto:         z.string().regex(FECHA_ISO, 'La fecha del gasto es requerida (AAAA-MM-DD)'),
```

- [ ] **Step 6: Guardar la columna en la server action**

En `lib/reclamos/actions.ts`, dentro del `.insert({…})` de `crearReclamoGM`, agregar después de `afectado_nombre: d.afectado_nombre,`:

```ts
      fecha_gasto: d.fecha_gasto,
```

- [ ] **Step 7: Capturar la fecha en el wizard**

En `components/reclamos/nuevo-wizard.tsx`:

Agregar el import:

```tsx
import { validarFechaGasto, hoyISO } from '@/lib/reclamos/fecha-gasto'
```

Agregar el estado, junto a los del paso 2 (después de `const [total, setTotal] = useState('')`):

```tsx
  const [fechaGasto, setFechaGasto] = useState('')
  const [avisoFecha, setAvisoFecha] = useState('')
```

Reemplazar la función `irAResumen` completa por:

```tsx
  function irAResumen() {
    setError('')
    setAvisoFecha('')
    if (!diagnostico.trim()) { setError('El diagnóstico es requerido'); return }
    const t = Number(total)
    if (!Number.isFinite(t) || t <= 0) { setError('El monto debe ser mayor a 0'); return }

    const v = validarFechaGasto(fechaGasto, hoyISO(), poliza?.vigencia_desde, poliza?.vencimiento)
    if (!v.ok) { setError(v.error); return }
    if (v.aviso) setAvisoFecha(v.aviso)

    setPaso(3)
  }
```

Agregar el campo en el paso 2, después del bloque del monto (el `<div>` que contiene "Monto total facturado"):

```tsx
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Fecha del gasto *</label>
            <input
              className={INP}
              type="date"
              max={hoyISO()}
              value={fechaGasto}
              onChange={e => { setFechaGasto(e.target.value); setAvisoFecha('') }}
            />
            <p className="text-[11px] text-ink-40 mt-1">Cuándo ocurrió el gasto. La fecha del reclamo es la de hoy y se asigna automáticamente.</p>
          </div>
```

En el paso 3, agregar la fila al resumen después de la del monto:

```tsx
            <p className="text-brand-100"><strong>Fecha del gasto:</strong> {fechaGasto}</p>
```

Y justo antes del aviso de sincronización del paso 3, mostrar el aviso de vigencia cuando exista:

```tsx
          {avisoFecha && (
            <p className="text-xs text-warning-200 bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2">
              {avisoFecha}
            </p>
          )}
```

Por último, en la llamada a `crearReclamoGM` dentro de `crear()`, agregar el campo después de `afectado_nombre`:

```tsx
        fecha_gasto: fechaGasto,
```

- [ ] **Step 8: Mostrar la fecha en el detalle**

En `components/reclamos/detalle-view.tsx`, localizar el bloque donde se muestran los datos del reclamo (el que imprime póliza y aseguradora) y agregar una línea con el mismo estilo que las vecinas:

```tsx
          <p className="text-brand-100"><strong>Fecha del gasto:</strong> {reclamo.fecha_gasto ?? 'No registrada'}</p>
```

El `?? 'No registrada'` es necesario: los reclamos creados antes de esta tarea tienen la columna en null.

- [ ] **Step 9: Verificar**

Run: `npm test && npm run build && npx tsc --noEmit`
Expected: exit 0 en los tres.

- [ ] **Step 10: Commit**

```bash
git add lib/reclamos/fecha-gasto.ts lib/reclamos/fecha-gasto.test.ts lib/reclamos/schemas.ts lib/reclamos/actions.ts components/reclamos/nuevo-wizard.tsx components/reclamos/detalle-view.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): capturar la fecha del gasto

Dos reglas distintas: vacia o futura bloquean, porque son errores de
captura; fuera de la vigencia solo avisa, porque el gasto puede ser
legitimo y la vigencia que devuelve el flujo no siempre esta al dia.

validarFechaGasto recibe el dia de hoy como parametro en lugar de leer el
reloj, para que sea pura y el test no dependa de cuando se corra.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Reclamos de Salesforce visibles en el wizard

El webhook `consultar-polizas` ya devuelve, por póliza, los reclamos que existen en Salesforce; el portal los descarta. Esta tarea deja de descartarlos y los muestra donde evitan el duplicado: al elegir la póliza.

**Files:**
- Modify: `lib/reclamos/polizas.ts` (interfaz + normalización)
- Create: `lib/reclamos/polizas.test.ts`
- Modify: `components/reclamos/nuevo-wizard.tsx` (paso 1)
- Modify: `lib/reclamos/actions.ts` (acción de consulta)
- Create: `components/reclamos/buscar-en-salesforce.tsx`
- Modify: `app/portales/seguros/reclamos/page.tsx` (montar el panel)

**Interfaces:**
- Consumes: nada de tareas anteriores.
- Produces:
  - `interface ReclamoSalesforce`
  - `Poliza` gana `reclamos?: ReclamoSalesforce[]`
  - `function normalizarReclamosSF(valor: unknown): ReclamoSalesforce[]`
  - server action `reclamosDeSalesforceAction(identidad: string)`
  - `<BuscarEnSalesforce />` — sin props

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/reclamos/polizas.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { normalizarReclamosSF } from './polizas'

describe('normalizarReclamosSF', () => {
  it('devuelve vacío cuando el campo no viene', () => {
    expect(normalizarReclamosSF(undefined)).toEqual([])
  })

  it('devuelve vacío cuando el campo no es un arreglo', () => {
    expect(normalizarReclamosSF({ numero: '1' })).toEqual([])
  })

  it('normaliza un reclamo completo', () => {
    const r = normalizarReclamosSF([{
      numero: '00001234',
      estado: 'Cerrado',
      diagnostico: 'Rinitis',
      monto: 1500,
      total_reclamado: 1500,
      valor_reclamado: 1500,
      importe_pago: 1200,
      deducible: 200,
      coaseguro: 100,
      fecha: '2026-05-10T00:00:00.000Z',
      asegurado: 'Juan Pérez',
    }])
    expect(r).toHaveLength(1)
    expect(r[0].numero).toBe('00001234')
    expect(r[0].importe_pago).toBe(1200)
  })

  it('rellena con valores neutros los campos que falten, sin romperse', () => {
    const r = normalizarReclamosSF([{ numero: '99' }])
    expect(r[0]).toEqual({
      numero: '99',
      estado: 'Sin estado',
      diagnostico: '',
      monto: 0,
      total_reclamado: 0,
      valor_reclamado: 0,
      importe_pago: 0,
      deducible: 0,
      coaseguro: 0,
      fecha: '',
      asegurado: '',
    })
  })

  it('descarta entradas que no son objetos', () => {
    expect(normalizarReclamosSF([null, 'x', 5])).toEqual([])
  })

  it('convierte montos que llegan como texto', () => {
    const r = normalizarReclamosSF([{ numero: '1', monto: '2500.50' }])
    expect(r[0].monto).toBe(2500.5)
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL — `normalizarReclamosSF` no existe.

- [ ] **Step 3: Añadir la interfaz y la normalización**

En `lib/reclamos/polizas.ts`, agregar antes de `export interface Poliza`:

```ts
/**
 * Reclamo que ya existe en Salesforce, tal como lo devuelve el flujo
 * `consultar-polizas` en el array `reclamos` de cada póliza.
 */
export interface ReclamoSalesforce {
  numero: string
  estado: string
  diagnostico: string
  monto: number
  total_reclamado: number
  valor_reclamado: number
  importe_pago: number
  deducible: number
  coaseguro: number
  fecha: string
  asegurado: string
}

function aNumero(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

function aTexto(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

/**
 * Normaliza el array `reclamos` del flujo. Todo campo se trata como opcional
 * a propósito: el flujo vive fuera del portal y puede cambiar sin avisar, y un
 * campo ausente no debe romper la pantalla de creación.
 */
export function normalizarReclamosSF(valor: unknown): ReclamoSalesforce[] {
  if (!Array.isArray(valor)) return []
  return valor
    .filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null)
    .map(r => ({
      numero:          aTexto(r.numero),
      estado:          aTexto(r.estado) || 'Sin estado',
      diagnostico:     aTexto(r.diagnostico),
      monto:           aNumero(r.monto),
      total_reclamado: aNumero(r.total_reclamado),
      valor_reclamado: aNumero(r.valor_reclamado),
      importe_pago:    aNumero(r.importe_pago),
      deducible:       aNumero(r.deducible),
      coaseguro:       aNumero(r.coaseguro),
      fecha:           aTexto(r.fecha),
      asegurado:       aTexto(r.asegurado),
    }))
}
```

Nota: el archivo empieza con `import 'server-only'`. Ese import hace que Next rechace importarlo desde un componente cliente, pero **no** afecta a Vitest, que corre en Node. El wizard no importa este archivo: recibe las pólizas por props desde la server action.

Agregar el campo a `Poliza`, al final de la interfaz:

```ts
  reclamos?: ReclamoSalesforce[]
```

Y en `buscarPolizas`, reemplazar el `return { ok: true, polizas: data as Poliza[] }` final por:

```ts
    const polizas = (data as Record<string, unknown>[]).map(p => ({
      ...(p as unknown as Poliza),
      reclamos: normalizarReclamosSF(p.reclamos),
    }))
    return { ok: true, polizas }
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test`
Expected: PASS, con los 6 tests nuevos.

- [ ] **Step 5: Mostrar los reclamos en el paso 1 del wizard**

En `components/reclamos/nuevo-wizard.tsx`, dentro del `map` de pólizas del paso 1, agregar después del `<div className="flex flex-wrap gap-2">…</div>` que contiene los botones de titular y dependientes:

```tsx
              {(p.reclamos ?? []).length > 0 && (
                <div className="mt-3 pt-3 border-t border-brand-10">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-60 mb-1.5">
                    Ya tiene {(p.reclamos ?? []).length} reclamo(s) en Salesforce
                  </p>
                  <ul className="space-y-1">
                    {(p.reclamos ?? []).slice(0, 5).map(r => (
                      <li key={r.numero} className="text-xs text-ink-60 flex flex-wrap items-baseline gap-x-2">
                        <span className="font-mono font-semibold text-brand-100">{r.numero}</span>
                        <span>{r.estado}</span>
                        {r.diagnostico && <span>· {r.diagnostico}</span>}
                        {r.monto > 0 && <span>· L. {r.monto.toLocaleString('es-HN', { minimumFractionDigits: 2 })}</span>}
                        {r.fecha && <span className="text-ink-40">· {r.fecha.slice(0, 10)}</span>}
                      </li>
                    ))}
                  </ul>
                  {(p.reclamos ?? []).length > 5 && (
                    <p className="text-[11px] text-ink-40 mt-1">y {(p.reclamos ?? []).length - 5} más</p>
                  )}
                  <p className="text-[11px] text-warning-200 mt-1.5">Revisa que el gasto que vas a registrar no sea uno de estos.</p>
                </div>
              )}
```

- [ ] **Step 6: Añadir la acción de consulta para el tablero**

En `lib/reclamos/actions.ts`, agregar al final:

```ts
/**
 * Consulta en Salesforce los reclamos de un cliente, para el panel del tablero.
 * A diferencia de buscarPolizasAction no exige `canCreate`: consultar es lectura
 * y quien puede ver el tablero puede consultar. No registra la búsqueda en el
 * historial, que es una comodidad del wizard.
 */
export async function reclamosDeSalesforceAction(
  identidad: string,
): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }> {
  await requireReclamosPerms()
  return buscarPolizas(identidad)
}
```

- [ ] **Step 7: Crear el panel de búsqueda en Salesforce**

Va en su propio componente y se monta en la **página**, no dentro de `TableroView`: la Task 9 reescribe la zona de filtros de ese archivo y así no hay conflicto.

Crear `components/reclamos/buscar-en-salesforce.tsx`:

```tsx
'use client'

import { useState, useTransition } from 'react'
import { Search, XCircle, ChevronDown, ChevronUp } from 'lucide-react'
import { reclamosDeSalesforceAction } from '@/lib/reclamos/actions'
import type { Poliza } from '@/lib/reclamos/polizas'

const INP = 'border border-brand-10 rounded-sm px-3 py-2 text-sm text-brand-100 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10 bg-ink-0'

function formatIdentidad(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 13)
  return [d.slice(0, 4), d.slice(4, 8), d.slice(8, 13)].filter(Boolean).join('-')
}

/**
 * Consulta los reclamos que ya existen en Salesforce para un cliente. Son de
 * solo lectura: no se editan desde el portal, viven en Salesforce.
 */
export function BuscarEnSalesforce() {
  const [abierto, setAbierto] = useState(false)
  const [identidad, setIdentidad] = useState('')
  const [polizas, setPolizas] = useState<Poliza[] | null>(null)
  const [error, setError] = useState('')
  const [isPending, startTransition] = useTransition()

  function buscar() {
    setError('')
    startTransition(async () => {
      const res = await reclamosDeSalesforceAction(identidad)
      if (!res.ok) { setError(res.error); setPolizas(null); return }
      setPolizas(res.polizas)
    })
  }

  const total = (polizas ?? []).reduce((n, p) => n + (p.reclamos?.length ?? 0), 0)

  return (
    <div className="bg-ink-0 border border-brand-10 rounded-md mb-4">
      <button
        onClick={() => setAbierto(v => !v)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-brand-100">
          <Search className="w-4 h-4 text-brand" strokeWidth={2} aria-hidden />
          Buscar reclamos en Salesforce
        </span>
        {abierto
          ? <ChevronUp className="w-4 h-4 text-ink-40" strokeWidth={2} aria-hidden />
          : <ChevronDown className="w-4 h-4 text-ink-40" strokeWidth={2} aria-hidden />}
      </button>

      {abierto && (
        <div className="px-3 pb-3 border-t border-brand-10 pt-3 space-y-3">
          <div className="flex gap-2">
            <input
              className={`${INP} w-56`}
              placeholder="Ej. 0801-1990-12345"
              inputMode="numeric"
              value={identidad}
              onChange={e => setIdentidad(formatIdentidad(e.target.value))}
              onKeyDown={e => { if (e.key === 'Enter') buscar() }}
            />
            <button
              onClick={buscar}
              disabled={isPending}
              className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 rounded-sm disabled:opacity-50 transition-colors"
            >
              {isPending ? 'Buscando...' : 'Buscar'}
            </button>
          </div>

          {error && (
            <p className="inline-flex items-center gap-1.5 text-xs text-error-150 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2">
              <XCircle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden /> {error}
            </p>
          )}

          {polizas && total === 0 && (
            <p className="text-xs text-ink-60">Ese cliente no tiene reclamos registrados en Salesforce.</p>
          )}

          {polizas && total > 0 && (
            <div className="space-y-3">
              <p className="text-xs text-ink-60">{total} reclamo(s) en Salesforce. Son de solo lectura: se administran en Salesforce.</p>
              {polizas.filter(p => (p.reclamos ?? []).length > 0).map(p => (
                <div key={p.detalle_id} className="border border-brand-10 rounded-sm overflow-hidden">
                  <p className="text-[11px] font-semibold text-brand-100 bg-page px-3 py-1.5">
                    {p.numero_poliza} · {p.aseguradora} · {p.nombre_titular}
                  </p>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-wide text-ink-60 border-b border-brand-10">
                        <th className="px-3 py-1.5 font-semibold">Número</th>
                        <th className="px-3 py-1.5 font-semibold">Estado</th>
                        <th className="px-3 py-1.5 font-semibold">Diagnóstico</th>
                        <th className="px-3 py-1.5 font-semibold">Reclamado</th>
                        <th className="px-3 py-1.5 font-semibold">Pagado</th>
                        <th className="px-3 py-1.5 font-semibold">Fecha</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(p.reclamos ?? []).map(r => (
                        <tr key={r.numero} className="border-b border-brand-10/50 last:border-0">
                          <td className="px-3 py-1.5 font-mono font-semibold text-brand-100">{r.numero}</td>
                          <td className="px-3 py-1.5 text-ink-60">{r.estado}</td>
                          <td className="px-3 py-1.5 text-ink-60">{r.diagnostico || '—'}</td>
                          <td className="px-3 py-1.5 text-ink-60">L. {r.valor_reclamado.toLocaleString('es-HN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-3 py-1.5 text-ink-60">L. {r.importe_pago.toLocaleString('es-HN', { minimumFractionDigits: 2 })}</td>
                          <td className="px-3 py-1.5 text-ink-40">{r.fecha ? r.fecha.slice(0, 10) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 8: Montar el panel en la página del tablero**

En `app/portales/seguros/reclamos/page.tsx`, agregar el import y colocar el panel entre el encabezado y `<TableroView>`:

```tsx
import { BuscarEnSalesforce } from '@/components/reclamos/buscar-en-salesforce'
```

```tsx
      <BuscarEnSalesforce />
```

- [ ] **Step 9: Verificar**

Run: `npm test && npm run build && npx tsc --noEmit`
Expected: exit 0 en los tres. Comprobar en el navegador que el panel arranca cerrado y que al buscar una identidad con reclamos muestra la tabla.

- [ ] **Step 10: Commit**

```bash
git add lib/reclamos/polizas.ts lib/reclamos/polizas.test.ts lib/reclamos/actions.ts components/reclamos/nuevo-wizard.tsx components/reclamos/buscar-en-salesforce.tsx app/portales/seguros/reclamos/page.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): mostrar los reclamos de Salesforce al elegir la poliza

El flujo consultar-polizas ya devolvia estos reclamos y el portal los
descartaba porque la interfaz Poliza no declaraba el campo. Se muestran
justo donde evitan el duplicado: al elegir la poliza, antes de capturar.

Todos los campos se normalizan como opcionales: el flujo vive fuera del
portal y un campo ausente no debe romper la pantalla.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Historial de últimas búsquedas

Guarda cada búsqueda por usuario y la ofrece como lista para retomarla con un clic.

**Files:**
- Create: `lib/reclamos/busquedas.ts`
- Modify: `lib/reclamos/actions.ts` (registrar y leer)
- Modify: `components/reclamos/nuevo-wizard.tsx` (lista bajo el buscador)
- Modify: `app/portales/seguros/reclamos/nuevo/page.tsx` (pasar el historial inicial)

**Interfaces:**
- Consumes: tabla `reclamo_busquedas` y `ReclamoBusqueda` de la Task 2.
- Produces:
  - `function registrarBusqueda(email: string, identidad: string, nombreTitular: string, polizas: number): Promise<void>`
  - `function getBusquedasRecientes(email: string, limite?: number): Promise<ReclamoBusqueda[]>`
  - server action `busquedasRecientesAction(): Promise<ReclamoBusqueda[]>`
  - `<NuevoWizard busquedasIniciales={ReclamoBusqueda[]} />`

- [ ] **Step 1: Implementar las consultas**

Crear `lib/reclamos/busquedas.ts`:

```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { ReclamoBusqueda } from './types'

/**
 * Registra una búsqueda. Upsert por (usuario_email, identidad): buscar diez
 * veces al mismo cliente deja una sola fila y refresca su fecha, así el
 * historial no se llena de repetidos.
 *
 * No lanza: si el registro del historial falla, la búsqueda ya funcionó y no
 * tiene sentido arruinarle la operación al usuario por una comodidad.
 */
export async function registrarBusqueda(
  email: string,
  identidad: string,
  nombreTitular: string,
  polizas: number,
): Promise<void> {
  const { error } = await getSupabase()
    .from('reclamo_busquedas')
    .upsert(
      {
        usuario_email: email,
        identidad,
        nombre_titular: nombreTitular,
        polizas,
        created_at: new Date().toISOString(),
      },
      { onConflict: 'usuario_email,identidad' },
    )
  if (error) console.error('[reclamos] no se pudo registrar la búsqueda:', error.message)
}

export async function getBusquedasRecientes(email: string, limite = 8): Promise<ReclamoBusqueda[]> {
  const { data } = await getSupabase()
    .from('reclamo_busquedas')
    .select('*')
    .eq('usuario_email', email)
    .order('created_at', { ascending: false })
    .limit(limite)
  return (data ?? []) as ReclamoBusqueda[]
}
```

- [ ] **Step 2: Registrar la búsqueda y exponer el historial**

En `lib/reclamos/actions.ts`, agregar el import:

```ts
import { registrarBusqueda, getBusquedasRecientes } from './busquedas'
import type { ReclamoBusqueda } from './types'
```

Reemplazar `buscarPolizasAction` completa por:

```ts
export async function buscarPolizasAction(
  identidad: string,
): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return { ok: false, error: 'No tienes permiso para crear reclamos' }

  const res = await buscarPolizas(identidad)
  if (res.ok && res.polizas.length > 0) {
    await registrarBusqueda(
      email,
      identidad,
      res.polizas[0].nombre_titular ?? res.polizas[0].cliente_principal ?? '',
      res.polizas.length,
    )
  }
  return res
}

export async function busquedasRecientesAction(): Promise<ReclamoBusqueda[]> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return []
  return getBusquedasRecientes(email)
}
```

- [ ] **Step 3: Pasar el historial inicial a la página**

En `app/portales/seguros/reclamos/nuevo/page.tsx`, agregar el import y pasar la prop:

```tsx
import { getBusquedasRecientes } from '@/lib/reclamos/busquedas'
```

Reemplazar el cuerpo de la función por:

```tsx
export default async function NuevoReclamoPage() {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) redirect('/portales/seguros/reclamos')

  const busquedas = await getBusquedasRecientes(email)

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <VolverA href="/portales/seguros/reclamos" label="Volver al tablero" />
      <h1 className="text-2xl font-bold text-brand-100 mt-2 mb-6">Nuevo reclamo — Gastos Médicos</h1>
      <NuevoWizard busquedasIniciales={busquedas} />
    </main>
  )
}
```

- [ ] **Step 4: Mostrar la lista en el wizard**

En `components/reclamos/nuevo-wizard.tsx`:

Agregar los imports:

```tsx
import { History } from 'lucide-react'
import { busquedasRecientesAction } from '@/lib/reclamos/actions'
import type { ReclamoBusqueda } from '@/lib/reclamos/types'
```

Cambiar la firma del componente:

```tsx
export function NuevoWizard({ busquedasIniciales = [] }: { busquedasIniciales?: ReclamoBusqueda[] }) {
```

Agregar el estado junto a los del paso 1:

```tsx
  const [busquedas, setBusquedas] = useState<ReclamoBusqueda[]>(busquedasIniciales)
```

Reemplazar la función `buscar` completa por:

```tsx
  function buscar(identidadABuscar = identidad) {
    setError('')
    startTransition(async () => {
      const res = await buscarPolizasAction(identidadABuscar)
      if (!res.ok) { setError(res.error); setPolizas(null); return }
      setPolizas(res.polizas)
      if (res.polizas.length === 0) {
        setError('No se encontraron pólizas para esa identidad.')
        return
      }
      // El historial cambió con esta búsqueda: se relee para que la lista quede al día
      setBusquedas(await busquedasRecientesAction())
    })
  }

  function retomar(b: ReclamoBusqueda) {
    setIdentidad(b.identidad)
    buscar(b.identidad)
  }
```

Agregar la lista después del `<div>` que contiene el input de identidad y el botón Buscar, dentro del paso 1:

```tsx
          {busquedas.length > 0 && !polizas && (
            <div className="border border-brand-10 rounded-md bg-ink-0 overflow-hidden">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-60 px-3 py-2 border-b border-brand-10">
                <History className="w-3.5 h-3.5" strokeWidth={2} aria-hidden /> Búsquedas recientes
              </p>
              <ul>
                {busquedas.map(b => (
                  <li key={b.id}>
                    <button
                      onClick={() => retomar(b)}
                      disabled={isPending}
                      className="w-full text-left px-3 py-2 flex items-center justify-between gap-3 hover:bg-brand-10/40 disabled:opacity-50 transition-colors border-b border-brand-10/50 last:border-0"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm text-brand-100 truncate">{b.nombre_titular || 'Sin nombre'}</span>
                        <span className="block text-[11px] font-mono text-ink-40">{b.identidad}</span>
                      </span>
                      <span className="text-[11px] text-ink-60 flex-shrink-0">{b.polizas} póliza(s)</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
```

- [ ] **Step 5: Verificar**

Run: `npm test && npm run build && npx tsc --noEmit`
Expected: exit 0 en los tres. La lista solo se ve mientras no haya resultados en pantalla (`!polizas`), para no competir con las pólizas encontradas.

- [ ] **Step 6: Commit**

```bash
git add lib/reclamos/busquedas.ts lib/reclamos/actions.ts components/reclamos/nuevo-wizard.tsx app/portales/seguros/reclamos/nuevo/page.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): historial de ultimas busquedas por usuario

Upsert por usuario e identidad, asi buscar diez veces al mismo cliente
deja una sola fila. La lista aparece bajo el buscador mientras no haya
resultados en pantalla, y un clic retoma la busqueda.

El registro del historial no lanza si falla: la busqueda ya funciono y no
tiene sentido arruinar la operacion por una comodidad.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: Adjuntos — validación y lado servidor

Las validaciones puras y las server actions que firman la subida, registran y borran. Sin interfaz todavía: esta tarea es revisable por sí sola y la siguiente la consume.

**Files:**
- Create: `lib/reclamos/adjuntos.ts`
- Create: `lib/reclamos/adjuntos.test.ts`
- Create: `lib/reclamos/adjuntos-server.ts`
- Create: `lib/supabase/client.ts`
- Modify: `lib/reclamos/actions.ts` (tres server actions)

**Interfaces:**
- Consumes: tabla `reclamo_adjuntos`, bucket `reclamos-adjuntos` y `ReclamoAdjunto` de la Task 2.
- Produces:
  - `const MAX_ARCHIVOS = 10`, `const MAX_BYTES = 10 * 1024 * 1024`, `const TIPOS_PERMITIDOS: string[]`
  - `function validarArchivo(nombre: string, tipoMime: string, bytes: number): { ok: true } | { ok: false; error: string }`
  - `function validarLote(cantidadActual: number, nuevos: number): { ok: true } | { ok: false; error: string }`
  - `function rutaAdjunto(reclamoId: string, nombre: string, uuid: string): string`
  - `function getAdjuntos(reclamoId: string): Promise<ReclamoAdjunto[]>`
  - server actions: `firmarSubidaAction(reclamoId, nombre, tipoMime, bytes)`, `registrarAdjuntoAction(...)`, `eliminarAdjuntoAction(id)`, `urlDescargaAction(id)`
  - `function getSupabaseBrowser()`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/reclamos/adjuntos.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { validarArchivo, validarLote, rutaAdjunto, MAX_ARCHIVOS, MAX_BYTES } from './adjuntos'

const UUID = '3f8b7c2e-1a4d-4c9e-8b2a-9f1e5d6c7a8b'

describe('validarArchivo', () => {
  it('acepta un pdf normal', () => {
    expect(validarArchivo('factura.pdf', 'application/pdf', 1024)).toEqual({ ok: true })
  })

  it('acepta una imagen', () => {
    expect(validarArchivo('receta.jpg', 'image/jpeg', 2048)).toEqual({ ok: true })
  })

  it('acepta un archivo de exactamente 10 MB', () => {
    expect(validarArchivo('grande.pdf', 'application/pdf', MAX_BYTES)).toEqual({ ok: true })
  })

  it('rechaza un archivo de 10 MB más un byte', () => {
    const r = validarArchivo('grande.pdf', 'application/pdf', MAX_BYTES + 1)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('10 MB')
  })

  it('rechaza un archivo vacío', () => {
    const r = validarArchivo('vacio.pdf', 'application/pdf', 0)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('vacío')
  })

  it('rechaza un ejecutable', () => {
    const r = validarArchivo('virus.exe', 'application/x-msdownload', 1024)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain('permitido')
  })

  it('rechaza un nombre vacío', () => {
    expect(validarArchivo('', 'application/pdf', 1024).ok).toBe(false)
  })
})

describe('validarLote', () => {
  it('acepta llegar justo al tope', () => {
    expect(validarLote(9, 1)).toEqual({ ok: true })
  })

  it('rechaza pasarse del tope', () => {
    const r = validarLote(9, 2)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toContain(String(MAX_ARCHIVOS))
  })

  it('rechaza cuando ya está lleno', () => {
    expect(validarLote(MAX_ARCHIVOS, 1).ok).toBe(false)
  })

  it('acepta un lote completo desde cero', () => {
    expect(validarLote(0, MAX_ARCHIVOS)).toEqual({ ok: true })
  })
})

describe('rutaAdjunto', () => {
  it('agrupa por reclamo y prefija con el uuid para no colisionar', () => {
    expect(rutaAdjunto('rec-1', 'factura.pdf', UUID)).toBe(`rec-1/${UUID}-factura.pdf`)
  })

  it('limpia caracteres problemáticos del nombre', () => {
    expect(rutaAdjunto('rec-1', 'factura final (2).pdf', UUID)).toBe(`rec-1/${UUID}-factura_final_2_.pdf`)
  })

  it('conserva la extensión al recortar un nombre larguísimo', () => {
    const largo = 'a'.repeat(200) + '.pdf'
    const ruta = rutaAdjunto('rec-1', largo, UUID)
    expect(ruta.endsWith('.pdf')).toBe(true)
    expect(ruta.length).toBeLessThan(150)
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL — `lib/reclamos/adjuntos.ts` no existe.

- [ ] **Step 3: Implementar `lib/reclamos/adjuntos.ts`**

```ts
export const MAX_ARCHIVOS = 10
export const MAX_BYTES = 10 * 1024 * 1024 // 10 MB

/** Lo que la aseguradora acepta: facturas, recetas y exámenes. */
export const TIPOS_PERMITIDOS = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
]

type Resultado = { ok: true } | { ok: false; error: string }

export function validarArchivo(nombre: string, tipoMime: string, bytes: number): Resultado {
  if (!nombre.trim()) return { ok: false, error: 'El archivo no tiene nombre' }
  if (bytes <= 0) return { ok: false, error: `El archivo ${nombre} está vacío` }
  if (bytes > MAX_BYTES) {
    return { ok: false, error: `${nombre} pesa más de 10 MB. Reduce el archivo e intenta de nuevo.` }
  }
  if (!TIPOS_PERMITIDOS.includes(tipoMime)) {
    return { ok: false, error: `El tipo de ${nombre} no está permitido. Solo PDF e imágenes.` }
  }
  return { ok: true }
}

export function validarLote(cantidadActual: number, nuevos: number): Resultado {
  if (cantidadActual + nuevos > MAX_ARCHIVOS) {
    return {
      ok: false,
      error: `Máximo ${MAX_ARCHIVOS} archivos por reclamo. Ya hay ${cantidadActual}.`,
    }
  }
  return { ok: true }
}

/**
 * Ruta dentro del bucket: agrupada por reclamo y prefijada con un uuid, para
 * que dos archivos con el mismo nombre no se sobreescriban. El uuid se recibe
 * como parámetro para que la función sea pura y comprobable.
 */
export function rutaAdjunto(reclamoId: string, nombre: string, uuid: string): string {
  const punto = nombre.lastIndexOf('.')
  const ext = punto > 0 ? nombre.slice(punto).toLowerCase() : ''
  const base = (punto > 0 ? nombre.slice(0, punto) : nombre)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 60)
  return `${reclamoId}/${uuid}-${base}${ext}`
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test`
Expected: PASS, con los 14 tests nuevos.

- [ ] **Step 5: Crear el cliente de navegador de Supabase**

Crear `lib/supabase/client.ts`:

```ts
import { createClient } from '@supabase/supabase-js'

/**
 * Cliente para el navegador, solo con la clave anónima. Se usa para subir con
 * `uploadToSignedUrl`: la autorización viene del token firmado que emite el
 * servidor, no de esta clave, y el bucket sigue siendo privado.
 */
export function getSupabaseBrowser() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  )
}
```

- [ ] **Step 6: Implementar las consultas de servidor**

Crear `lib/reclamos/adjuntos-server.ts`:

```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { ReclamoAdjunto } from './types'

export const BUCKET = 'reclamos-adjuntos'

export async function getAdjuntos(reclamoId: string): Promise<ReclamoAdjunto[]> {
  const { data } = await getSupabase()
    .from('reclamo_adjuntos')
    .select('*')
    .eq('reclamo_id', reclamoId)
    .order('created_at', { ascending: true })
  return (data ?? []) as ReclamoAdjunto[]
}

export async function getAdjunto(id: string): Promise<ReclamoAdjunto | null> {
  const { data } = await getSupabase()
    .from('reclamo_adjuntos')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  return (data as ReclamoAdjunto) ?? null
}
```

- [ ] **Step 7: Añadir las server actions**

En `lib/reclamos/actions.ts`, agregar los imports:

```ts
import { randomUUID } from 'node:crypto'
import { validarArchivo, validarLote, rutaAdjunto } from './adjuntos'
import { getAdjuntos, getAdjunto, BUCKET } from './adjuntos-server'
import type { ReclamoAdjunto } from './types'
```

Y agregar al final del archivo:

```ts
/**
 * Firma un permiso de subida. El archivo NO pasa por aquí: las server actions
 * de Next cortan el cuerpo en 1 MB, así que el navegador sube directo al
 * bucket con este token y por el servidor solo viajan unos bytes.
 */
export async function firmarSubidaAction(
  reclamoId: string,
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: string }> {
  const { perms } = await requireReclamosPerms()
  if (!perms.canCreate && !perms.canEdit) return { ok: false, error: 'No tienes permiso para adjuntar documentos' }

  const v = validarArchivo(nombre, tipoMime, bytes)
  if (!v.ok) return { ok: false, error: v.error }

  const actuales = await getAdjuntos(reclamoId)
  const lote = validarLote(actuales.length, 1)
  if (!lote.ok) return { ok: false, error: lote.error }

  const path = rutaAdjunto(reclamoId, nombre, randomUUID())
  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo preparar la subida' }

  return { ok: true, path: data.path, token: data.token }
}

/** Registra el metadato después de que el navegador subió el archivo al bucket. */
export async function registrarAdjuntoAction(
  reclamoId: string,
  storagePath: string,
  nombre: string,
  tipoMime: string,
  bytes: number,
): Promise<{ ok: true; adjunto: ReclamoAdjunto } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate && !perms.canEdit) return { ok: false, error: 'No tienes permiso para adjuntar documentos' }

  const { data, error } = await getSupabase()
    .from('reclamo_adjuntos')
    .insert({
      reclamo_id: reclamoId,
      storage_path: storagePath,
      nombre_original: nombre,
      tipo_mime: tipoMime,
      tamano_bytes: bytes,
      subido_por_email: email,
    })
    .select('*')
    .single()

  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo registrar el archivo' }
  await logAudit(email, 'adjuntar', reclamoId, { nombre, bytes })
  revalidate()
  return { ok: true, adjunto: data as ReclamoAdjunto }
}

export async function eliminarAdjuntoAction(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate && !perms.canEdit) return { ok: false, error: 'No tienes permiso para quitar documentos' }

  const adjunto = await getAdjunto(id)
  if (!adjunto) return { ok: false, error: 'El archivo ya no existe' }

  const sb = getSupabase()
  // Primero el archivo, después el metadato: si se borrara el metadato antes y
  // fallara el archivo, quedaría un huérfano invisible ocupando espacio.
  const { error: eStorage } = await sb.storage.from(BUCKET).remove([adjunto.storage_path])
  if (eStorage) return { ok: false, error: `No se pudo borrar el archivo: ${eStorage.message}` }

  const { error } = await sb.from('reclamo_adjuntos').delete().eq('id', id)
  if (error) return { ok: false, error: error.message }

  await logAudit(email, 'eliminar_adjunto', adjunto.reclamo_id, { nombre: adjunto.nombre_original })
  revalidate()
  return { ok: true }
}

/** URL de descarga de vida corta. El bucket es privado: son datos médicos. */
export async function urlDescargaAction(id: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  await requireReclamosPerms()
  const adjunto = await getAdjunto(id)
  if (!adjunto) return { ok: false, error: 'El archivo ya no existe' }

  const { data, error } = await getSupabase().storage
    .from(BUCKET)
    .createSignedUrl(adjunto.storage_path, 300)
  if (error || !data) return { ok: false, error: error?.message ?? 'No se pudo generar el enlace' }
  return { ok: true, url: data.signedUrl }
}
```

- [ ] **Step 8: Verificar**

Run: `npm test && npm run build && npx tsc --noEmit`
Expected: exit 0 en los tres.

- [ ] **Step 9: Commit**

```bash
git add lib/reclamos/adjuntos.ts lib/reclamos/adjuntos.test.ts lib/reclamos/adjuntos-server.ts lib/supabase/client.ts lib/reclamos/actions.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): validacion y lado servidor de los adjuntos

El archivo no pasa por la server action: Next corta el cuerpo en 1 MB y
una factura escaneada lo supera. El servidor firma un permiso de subida y
el navegador escribe directo al bucket privado.

Al eliminar se borra primero el archivo y despues el metadato: al reves,
un fallo dejaria un huerfano invisible ocupando espacio.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Adjuntos — interfaz de arrastrar y soltar

El componente con drag & drop y una fila por archivo, montado en el wizard y en el detalle.

**Files:**
- Create: `components/reclamos/adjuntos-drop.tsx`
- Modify: `components/reclamos/nuevo-wizard.tsx` (paso 2)
- Modify: `components/reclamos/detalle-view.tsx` (sección de documentos)
- Modify: `app/portales/seguros/reclamos/[id]/page.tsx` (cargar adjuntos)

**Interfaces:**
- Consumes: `firmarSubidaAction`, `registrarAdjuntoAction`, `eliminarAdjuntoAction`, `urlDescargaAction` de la Task 6; `getSupabaseBrowser`; `MAX_ARCHIVOS`, `MAX_BYTES`, `TIPOS_PERMITIDOS`, `validarArchivo`, `validarLote`.
- Produces: `<AdjuntosDrop reclamoId={string} iniciales={ReclamoAdjunto[]} onCambio?={(n: number) => void} />`

- [ ] **Step 1: Crear el componente**

Crear `components/reclamos/adjuntos-drop.tsx`:

```tsx
'use client'

import { useRef, useState } from 'react'
import { Upload, FileText, Trash2, Download, CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import {
  firmarSubidaAction,
  registrarAdjuntoAction,
  eliminarAdjuntoAction,
  urlDescargaAction,
} from '@/lib/reclamos/actions'
import { getSupabaseBrowser } from '@/lib/supabase/client'
import { validarArchivo, validarLote, MAX_ARCHIVOS, TIPOS_PERMITIDOS } from '@/lib/reclamos/adjuntos'
import type { ReclamoAdjunto } from '@/lib/reclamos/types'

type EstadoFila = 'subiendo' | 'listo' | 'error'

interface Fila {
  key: string
  id?: string
  nombre: string
  bytes: number
  estado: EstadoFila
  error?: string
}

function pesoLegible(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

interface Props {
  reclamoId: string
  iniciales?: ReclamoAdjunto[]
  onCambio?: (cantidad: number) => void
}

export function AdjuntosDrop({ reclamoId, iniciales = [], onCambio }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [arrastrando, setArrastrando] = useState(false)
  const [error, setError] = useState('')
  const [filas, setFilas] = useState<Fila[]>(
    iniciales.map(a => ({
      key: a.id,
      id: a.id,
      nombre: a.nombre_original,
      bytes: a.tamano_bytes,
      estado: 'listo' as EstadoFila,
    })),
  )

  function avisarCambio(siguientes: Fila[]) {
    onCambio?.(siguientes.filter(f => f.estado === 'listo').length)
  }

  async function subirUno(file: File) {
    const key = `${file.name}-${file.size}-${Date.now()}-${Math.round(Math.random() * 1e6)}`
    setFilas(prev => {
      const sig = [...prev, { key, nombre: file.name, bytes: file.size, estado: 'subiendo' as EstadoFila }]
      return sig
    })

    const marcar = (cambio: Partial<Fila>) =>
      setFilas(prev => {
        const sig = prev.map(f => (f.key === key ? { ...f, ...cambio } : f))
        avisarCambio(sig)
        return sig
      })

    const firma = await firmarSubidaAction(reclamoId, file.name, file.type, file.size)
    if (!firma.ok) { marcar({ estado: 'error', error: firma.error }); return }

    const { error: eSubida } = await getSupabaseBrowser()
      .storage.from('reclamos-adjuntos')
      .uploadToSignedUrl(firma.path, firma.token, file)
    if (eSubida) { marcar({ estado: 'error', error: eSubida.message }); return }

    const reg = await registrarAdjuntoAction(reclamoId, firma.path, file.name, file.type, file.size)
    if (!reg.ok) { marcar({ estado: 'error', error: reg.error }); return }

    marcar({ estado: 'listo', id: reg.adjunto.id })
  }

  async function agregar(files: FileList | null) {
    setError('')
    if (!files || files.length === 0) return

    const listos = filas.filter(f => f.estado !== 'error').length
    const lote = validarLote(listos, files.length)
    if (!lote.ok) { setError(lote.error); return }

    for (const file of Array.from(files)) {
      const v = validarArchivo(file.name, file.type, file.size)
      if (!v.ok) { setError(v.error); continue }
      await subirUno(file)
    }
  }

  async function quitar(fila: Fila) {
    if (!fila.id) {
      setFilas(prev => { const sig = prev.filter(f => f.key !== fila.key); avisarCambio(sig); return sig })
      return
    }
    const res = await eliminarAdjuntoAction(fila.id)
    if (!res.ok) { setError(res.error); return }
    setFilas(prev => { const sig = prev.filter(f => f.key !== fila.key); avisarCambio(sig); return sig })
  }

  async function descargar(fila: Fila) {
    if (!fila.id) return
    const res = await urlDescargaAction(fila.id)
    if (!res.ok) { setError(res.error); return }
    window.open(res.url, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={e => { e.preventDefault(); setArrastrando(true) }}
        onDragLeave={() => setArrastrando(false)}
        onDrop={e => { e.preventDefault(); setArrastrando(false); void agregar(e.dataTransfer.files) }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click() }}
        className={`border border-dashed rounded-md px-4 py-6 text-center cursor-pointer transition-colors ${
          arrastrando ? 'border-brand bg-brand-10/40' : 'border-brand-30 bg-ink-0 hover:border-brand'
        }`}
      >
        <Upload className="w-6 h-6 text-brand-30 mx-auto mb-2" strokeWidth={1.75} aria-hidden />
        <p className="text-sm text-brand-100 font-medium">Arrastra los documentos aquí o haz clic para elegirlos</p>
        <p className="text-[11px] text-ink-40 mt-1">PDF o imágenes · hasta {MAX_ARCHIVOS} archivos · máximo 10 MB cada uno</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={TIPOS_PERMITIDOS.join(',')}
          className="hidden"
          onChange={e => { void agregar(e.target.files); e.target.value = '' }}
        />
      </div>

      {error && (
        <p className="inline-flex items-center gap-1.5 text-xs text-error-150 bg-error-10 border border-error-100/20 rounded-sm px-3 py-2">
          <XCircle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden /> {error}
        </p>
      )}

      {filas.length > 0 && (
        <ul className="border border-brand-10 rounded-md bg-ink-0 overflow-hidden">
          {filas.map(f => (
            <li key={f.key} className="flex items-center gap-3 px-3 py-2 border-b border-brand-10/50 last:border-0">
              <FileText className="w-4 h-4 text-brand-30 flex-shrink-0" strokeWidth={1.75} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-brand-100 truncate">{f.nombre}</span>
                <span className="block text-[11px] text-ink-40">
                  {pesoLegible(f.bytes)}
                  {f.estado === 'error' && f.error ? ` · ${f.error}` : ''}
                </span>
              </span>
              {f.estado === 'subiendo' && <Loader2 className="w-4 h-4 text-brand animate-spin flex-shrink-0" strokeWidth={2} aria-hidden />}
              {f.estado === 'listo' && <CheckCircle2 className="w-4 h-4 text-success-150 flex-shrink-0" strokeWidth={2} aria-hidden />}
              {f.estado === 'error' && <XCircle className="w-4 h-4 text-error-150 flex-shrink-0" strokeWidth={2} aria-hidden />}
              {f.estado === 'listo' && f.id && (
                <button onClick={() => void descargar(f)} title="Descargar" className="text-ink-40 hover:text-brand-100 transition-colors flex-shrink-0">
                  <Download className="w-4 h-4" strokeWidth={2} aria-hidden />
                </button>
              )}
              <button onClick={() => void quitar(f)} title="Quitar" className="text-ink-40 hover:text-error-150 transition-colors flex-shrink-0">
                <Trash2 className="w-4 h-4" strokeWidth={2} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Montarlo en el detalle del reclamo**

En `app/portales/seguros/reclamos/[id]/page.tsx`, agregar el import y cargar los adjuntos:

```tsx
import { getAdjuntos } from '@/lib/reclamos/adjuntos-server'
```

Cambiar la línea que carga notas y tipos por:

```tsx
  const [notas, tipos, adjuntos] = await Promise.all([getReclamoNotas(id), getReclamoTipos(), getAdjuntos(id)])
```

Y pasar la prop al componente:

```tsx
      <DetalleView reclamo={reclamo} tipo={tipo} notas={notas} adjuntos={adjuntos} canEdit={ctx.perms.canEdit} esAdmin={ctx.esAdmin} />
```

- [ ] **Step 3: Añadir la sección de documentos al detalle**

En `components/reclamos/detalle-view.tsx`, agregar los imports:

```tsx
import { AdjuntosDrop } from '@/components/reclamos/adjuntos-drop'
import type { ReclamoAdjunto } from '@/lib/reclamos/types'
```

Agregar `adjuntos: ReclamoAdjunto[]` a las props del componente y desestructurarlo. Luego agregar la sección antes de la bitácora:

```tsx
      <section className="mt-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-60 mb-2">Documentos</h2>
        <AdjuntosDrop reclamoId={reclamo.id} iniciales={adjuntos} />
      </section>
```

- [ ] **Step 4: Montarlo en el paso 2 del wizard**

El wizard tiene un problema de orden: el reclamo todavía no existe, así que no hay `reclamoId` al que asociar los archivos. Se resuelve generando el identificador en el cliente antes de crear, y pasándolo a la server action para que el insert lo use.

En `components/reclamos/nuevo-wizard.tsx`:

Agregar el import:

```tsx
import { AdjuntosDrop } from '@/components/reclamos/adjuntos-drop'
```

Agregar el estado, junto a los del paso 2:

```tsx
  // El id se genera aquí para poder subir los archivos antes de crear el
  // reclamo; la server action lo usa como id del insert.
  const [reclamoId] = useState(() => crypto.randomUUID())
  const [totalAdjuntos, setTotalAdjuntos] = useState(0)
```

Agregar la sección al final del paso 2, antes de los botones de navegación:

```tsx
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-ink-60 block mb-1.5">Documentos (opcional)</label>
            <AdjuntosDrop reclamoId={reclamoId} onCambio={setTotalAdjuntos} />
          </div>
```

En el resumen del paso 3, agregar después de la fecha del gasto:

```tsx
            <p className="text-brand-100"><strong>Documentos:</strong> {totalAdjuntos > 0 ? `${totalAdjuntos} archivo(s)` : 'ninguno'}</p>
```

Y en la llamada a `crearReclamoGM` dentro de `crear()`, agregar como primer campo:

```tsx
        id: reclamoId,
```

- [ ] **Step 5: Aceptar el id en el schema y en la acción**

En `lib/reclamos/schemas.ts`, agregar como primer campo de `crearReclamoGMSchema`:

```ts
  id:                  z.string().uuid('El identificador del reclamo no es válido'),
```

En `lib/reclamos/actions.ts`, dentro del `.insert({…})` de `crearReclamoGM`, agregar como primer campo:

```ts
      id: d.id,
```

Esto es lo que hace que los archivos ya subidos queden asociados al reclamo que se acaba de crear.

- [ ] **Step 6: Verificar**

Run: `npm test && npm run build && npx tsc --noEmit`
Expected: exit 0 en los tres.

- [ ] **Step 7: Comprobación manual**

Levantar `npm run dev`, entrar a `/portales/seguros/reclamos/nuevo`, buscar una identidad válida, elegir una póliza y en el paso 2:

1. Arrastrar un PDF: aparece la fila, gira el indicador y queda con el check verde.
2. Arrastrar un archivo de más de 10 MB: se rechaza con el mensaje, sin subirse.
3. Intentar 11 archivos: el onceavo se rechaza indicando el tope.
4. Quitar un archivo con el bote de basura: desaparece la fila.
5. Crear el reclamo y abrir su detalle: los archivos aparecen en Documentos y se descargan.

Detener el servidor al terminar.

- [ ] **Step 8: Commit**

```bash
git add components/reclamos/adjuntos-drop.tsx components/reclamos/nuevo-wizard.tsx components/reclamos/detalle-view.tsx app/portales/seguros/reclamos/[id]/page.tsx lib/reclamos/schemas.ts lib/reclamos/actions.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): arrastrar y soltar documentos, con una fila por archivo

Una fila por archivo con nombre, peso, estado, descargar y quitar. El
wizard genera el id del reclamo en el cliente para poder subir los
archivos antes de crearlo, y la server action usa ese id en el insert:
asi los adjuntos quedan asociados sin un segundo paso.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: Envío a Salesforce y Drive

Conecta la creación al webhook existente. Empieza por una verificación contra la instancia de n8n, porque el resto depende de lo que se encuentre.

**Files:**
- Create: `lib/reclamos/sync-sf.ts`
- Create: `lib/reclamos/sync-sf.test.ts`
- Modify: `lib/reclamos/actions.ts`
- Modify: `components/reclamos/nuevo-wizard.tsx` (aviso del paso 3)
- Modify: `components/reclamos/detalle-view.tsx` (botón de reintentar)
- Modify: `.env.local` y `.env.example` si existe

**Interfaces:**
- Consumes: `getAdjuntos`, `BUCKET` de la Task 6; `fecha_gasto` de la Task 3.
- Produces:
  - `interface PayloadReclamoSF`
  - `function construirFormData(payload: PayloadReclamoSF, archivos: { nombre: string; tipo: string; datos: Blob }[]): FormData`
  - `function enviarReclamoASalesforce(reclamoId: string): Promise<{ ok: true; sfId: string } | { ok: false; error: string }>`
  - server action `reintentarSincronizacionAction(reclamoId: string)`

- [ ] **Step 1: Verificar si Salesforce tiene campo para la fecha del gasto**

**No inventar el nombre del campo.** Con el MCP de n8n disponible, listar los campos del objeto `Case` y buscar alguno que corresponda a la fecha del gasto o del siniestro (candidatos plausibles: `Fecha_Gasto__c`, `Fecha_Siniestro__c`, `Fecha_Ocurrencia__c`).

Si no hay MCP disponible, consultar la instancia por REST leyendo la key de `.env.local` sin imprimirla:

```powershell
$line = (Select-String -LiteralPath "C:\Users\IT\OneDrive\Aplicaciones\Portal-AppsMPL\.env.local" -Pattern '^N8N_API_KEY=' | Select-Object -First 1).Line
$key = ($line -replace '^N8N_API_KEY=','').Trim().Trim('"')
$wf = Invoke-RestMethod -Uri "https://n8n.mplasesores.com/api/v1/workflows/BIKJ1yQQYQpWnIbK9DYd1" -Headers @{ 'X-N8N-API-KEY' = $key }
($wf.nodes | Where-Object { $_.name -eq 'Crear Reclamo Final' }).parameters | ConvertTo-Json -Depth 10
```

Resultado esperado, uno de dos:
- **Existe un campo apto:** anotarlo y agregarlo al mapeo en el Step 5, y añadirlo al nodo `Crear Reclamo Final` del flujo.
- **No existe:** dejar constancia en el commit y en el informe de la tarea de que la fecha del gasto se queda en el portal, y **no** enviar el campo. No agregar un `fieldId` inventado: Salesforce rechazaría la creación entera y se perdería el reclamo.

- [ ] **Step 2: Escribir el test que falla**

Crear `lib/reclamos/sync-sf.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { construirFormData } from './sync-sf'

const PAYLOAD = {
  identidad: '0801-1990-12345',
  iddetalle: 'a0X000000000001',
  Diagnostico: 'Rinitis',
  total: 1500.5,
  dependienteid: '',
}

describe('construirFormData', () => {
  it('manda los campos con los nombres exactos que espera el webhook', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.get('identidad')).toBe('0801-1990-12345')
    expect(fd.get('iddetalle')).toBe('a0X000000000001')
    expect(fd.get('Diagnostico')).toBe('Rinitis')
    expect(fd.get('total')).toBe('1500.5')
  })

  it('omite dependienteid cuando está vacío, porque el flujo espera null', () => {
    const fd = construirFormData(PAYLOAD, [])
    expect(fd.has('dependienteid')).toBe(false)
  })

  it('incluye dependienteid cuando tiene valor', () => {
    const fd = construirFormData({ ...PAYLOAD, dependienteid: 'dep-1' }, [])
    expect(fd.get('dependienteid')).toBe('dep-1')
  })

  it('agrega un campo por archivo, numerado', () => {
    const fd = construirFormData(PAYLOAD, [
      { nombre: 'factura.pdf', tipo: 'application/pdf', datos: new Blob(['x']) },
      { nombre: 'receta.jpg', tipo: 'image/jpeg', datos: new Blob(['y']) },
    ])
    expect(fd.has('archivo0')).toBe(true)
    expect(fd.has('archivo1')).toBe(true)
    expect((fd.get('archivo0') as File).name).toBe('factura.pdf')
  })

  it('conserva el nombre original del archivo, que es el que usa Drive', () => {
    const fd = construirFormData(PAYLOAD, [
      { nombre: 'Factura Clínica 2026.pdf', tipo: 'application/pdf', datos: new Blob(['x']) },
    ])
    expect((fd.get('archivo0') as File).name).toBe('Factura Clínica 2026.pdf')
  })
})
```

- [ ] **Step 3: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL — `lib/reclamos/sync-sf.ts` no existe.

- [ ] **Step 4: Implementar el armado del multipart**

Crear `lib/reclamos/sync-sf.ts`:

```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import { getAdjuntos, BUCKET } from './adjuntos-server'
import { getReclamo } from './queries'

/**
 * Campos que espera `POST /webhook/reclamo-gastos-medicos`. Los nombres son
 * los del flujo y no se pueden cambiar desde aquí: `iddetalle` en minúsculas,
 * `Diagnostico` con mayúscula inicial.
 */
export interface PayloadReclamoSF {
  identidad: string
  iddetalle: string
  Diagnostico: string
  total: number
  dependienteid: string
}

export interface ArchivoAdjunto {
  nombre: string
  tipo: string
  datos: Blob
}

/**
 * Arma el multipart. El flujo recibe los binarios y los reenvía a Drive
 * usando su `fileName`, así que el nombre original tiene que viajar intacto.
 */
export function construirFormData(payload: PayloadReclamoSF, archivos: ArchivoAdjunto[]): FormData {
  const fd = new FormData()
  fd.append('identidad', payload.identidad)
  fd.append('iddetalle', payload.iddetalle)
  fd.append('Diagnostico', payload.Diagnostico)
  fd.append('total', String(payload.total))
  // El flujo hace `dependienteid || null`: mandarlo vacío no aporta nada
  if (payload.dependienteid) fd.append('dependienteid', payload.dependienteid)

  archivos.forEach((a, i) => {
    fd.append(`archivo${i}`, new File([a.datos], a.nombre, { type: a.tipo }))
  })
  return fd
}

const TIMEOUT_MS = 120_000

/**
 * Envía el reclamo al webhook y devuelve el identificador de Salesforce.
 * Se llama después de haber guardado en Supabase: si esto falla, el reclamo
 * ya está a salvo y se puede reintentar.
 */
export async function enviarReclamoASalesforce(
  reclamoId: string,
): Promise<{ ok: true; sfId: string } | { ok: false; error: string }> {
  const url = process.env.RECLAMO_GM_WEBHOOK_URL
  if (!url) return { ok: false, error: 'Configuración faltante: RECLAMO_GM_WEBHOOK_URL' }

  const reclamo = await getReclamo(reclamoId)
  if (!reclamo) return { ok: false, error: 'El reclamo no existe' }

  const datos = reclamo.datos_tipo as {
    diagnostico?: string
    total?: number
    detalle_id?: string
    dependiente_id?: string
  }
  if (!datos.detalle_id) return { ok: false, error: 'El reclamo no tiene la referencia de la póliza (detalle_id)' }

  const sb = getSupabase()
  const adjuntos = await getAdjuntos(reclamoId)
  const archivos: ArchivoAdjunto[] = []
  for (const a of adjuntos) {
    const { data, error } = await sb.storage.from(BUCKET).download(a.storage_path)
    if (error || !data) {
      return { ok: false, error: `No se pudo leer el archivo ${a.nombre_original} del bucket` }
    }
    archivos.push({ nombre: a.nombre_original, tipo: a.tipo_mime, datos: data })
  }

  const fd = construirFormData(
    {
      identidad: reclamo.asegurado_identidad,
      iddetalle: datos.detalle_id,
      Diagnostico: datos.diagnostico ?? '',
      total: datos.total ?? 0,
      dependienteid: datos.dependiente_id ?? '',
    },
    archivos,
  )

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { method: 'POST', body: fd, signal: controller.signal, cache: 'no-store' })
    if (!res.ok) return { ok: false, error: `El flujo respondió ${res.status}` }

    const cuerpo: unknown = await res.json().catch(() => null)
    const sfId = extraerSfId(cuerpo)
    if (!sfId) return { ok: false, error: 'El flujo respondió sin identificador de Salesforce' }
    return { ok: true, sfId }
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, error: 'El envío a Salesforce tardó demasiado. Puedes reintentarlo.' }
    }
    return { ok: false, error: 'No se pudo conectar con el flujo de Salesforce' }
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * El flujo responde a través de un nodo "Responder Cliente" cuyo cuerpo exacto
 * no está garantizado, así que se buscan las formas plausibles antes de darlo
 * por fallido.
 */
function extraerSfId(cuerpo: unknown): string | null {
  if (!cuerpo || typeof cuerpo !== 'object') return null
  const o = cuerpo as Record<string, unknown>
  for (const clave of ['id', 'Id', 'caseId', 'CaseNumber', 'caseNumber', 'sf_id']) {
    const v = o[clave]
    if (typeof v === 'string' && v.trim()) return v
  }
  if (Array.isArray(cuerpo) && cuerpo.length > 0) return extraerSfId(cuerpo[0])
  return null
}
```

- [ ] **Step 5: Correr el test y verificar que pasa**

Run: `npm test`
Expected: PASS, con los 5 tests nuevos.

- [ ] **Step 6: Configurar la variable de entorno**

Agregar a `.env.local`:

```
RECLAMO_GM_WEBHOOK_URL=https://n8n.mplasesores.com/webhook/reclamo-gastos-medicos
```

**Sin prefijo `NEXT_PUBLIC_`**: el webhook es público y sin autenticación, así que su URL no debe llegar al navegador. Si existe `.env.example`, agregar ahí la misma clave con el valor vacío.

También hay que registrarla en Vercel para que funcione en producción: `vercel env add RECLAMO_GM_WEBHOOK_URL` o desde el panel del proyecto.

- [ ] **Step 7: Llamar al webhook al crear**

En `lib/reclamos/actions.ts`, agregar el import:

```ts
import { enviarReclamoASalesforce } from './sync-sf'
```

En `crearReclamoGM`, reemplazar el bloque final (desde el insert de la nota hasta el `return`) por:

```ts
  const { error: notaError } = await sb.from('reclamo_notas').insert({
    reclamo_id: reclamo.id,
    autor_email: email,
    tipo: 'sistema',
    contenido: `Reclamo ${reclamo.numero} creado (Gastos Médicos).`,
  })
  if (notaError) console.error(`[reclamos] nota de creación no registrada para ${reclamo.id}:`, notaError.message)
  await logAudit(email, 'crear', reclamo.id, { tipo: 'gastos_medicos', numero: reclamo.numero })

  // El reclamo ya está a salvo en Supabase. Si el envío falla, se marca y se
  // puede reintentar: al revés se perdería la captura del usuario.
  const envio = await enviarReclamoASalesforce(reclamo.id)
  if (envio.ok) {
    await sb.from('reclamos')
      .update({ sf_reclamo_id: envio.sfId, sf_sync_estado: 'sincronizado', sf_sync_error: null })
      .eq('id', reclamo.id)
    await sb.from('reclamo_adjuntos')
      .update({ sf_sync_estado: 'sincronizado' })
      .eq('reclamo_id', reclamo.id)
  } else {
    await sb.from('reclamos')
      .update({ sf_sync_estado: 'error', sf_sync_error: envio.error })
      .eq('id', reclamo.id)
    await sb.from('reclamo_notas').insert({
      reclamo_id: reclamo.id,
      autor_email: email,
      tipo: 'sistema',
      contenido: `No se pudo enviar a Salesforce: ${envio.error}`,
    })
  }

  revalidate()
  return { success: true, id: reclamo.id }
```

Y agregar al final del archivo la acción de reintento:

```ts
export async function reintentarSincronizacionAction(
  reclamoId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canEdit) return { ok: false, error: 'No tienes permiso para reintentar la sincronización' }

  const envio = await enviarReclamoASalesforce(reclamoId)
  const sb = getSupabase()

  if (!envio.ok) {
    await sb.from('reclamos').update({ sf_sync_estado: 'error', sf_sync_error: envio.error }).eq('id', reclamoId)
    revalidate()
    return { ok: false, error: envio.error }
  }

  await sb.from('reclamos')
    .update({ sf_reclamo_id: envio.sfId, sf_sync_estado: 'sincronizado', sf_sync_error: null })
    .eq('id', reclamoId)
  await sb.from('reclamo_adjuntos').update({ sf_sync_estado: 'sincronizado' }).eq('reclamo_id', reclamoId)
  await sb.from('reclamo_notas').insert({
    reclamo_id: reclamoId,
    autor_email: email,
    tipo: 'sistema',
    contenido: 'Reenviado a Salesforce correctamente.',
  })
  revalidate()
  return { ok: true }
}
```

- [ ] **Step 8: Permitir la duración larga en la ruta de creación**

En `app/portales/seguros/reclamos/nuevo/page.tsx`, agregar antes del componente:

```tsx
// El envío al flujo puede arrastrar hasta 100 MB de adjuntos y el flujo
// espera a que Drive responda, con reintentos propios.
export const maxDuration = 300
```

- [ ] **Step 9: Actualizar el aviso del paso 3 y agregar el reintento en el detalle**

En `components/reclamos/nuevo-wizard.tsx`, reemplazar el párrafo de advertencia del paso 3 (el que dice que la sincronización y los adjuntos se agregan en la siguiente versión) por:

```tsx
          <p className="text-xs text-ink-60 bg-page border border-brand-10 rounded-sm px-3 py-2">
            Al crear, el reclamo se registra en el Hub y se envía a Salesforce con sus documentos. Si el envío falla, el reclamo queda guardado y podrás reintentarlo desde su detalle.
          </p>
```

En `components/reclamos/detalle-view.tsx`, agregar el import y el botón. El archivo ya es un componente cliente que usa server actions; seguir el patrón que use para `cambiarEstado`:

```tsx
import { reintentarSincronizacionAction } from '@/lib/reclamos/actions'
```

Y donde se muestra el estado de sincronización, agregar cuando `reclamo.sf_sync_estado === 'error'` y `canEdit`:

```tsx
        <div className="bg-error-10 border border-error-100/20 rounded-sm px-3 py-2">
          <p className="text-xs text-error-150 font-semibold">No se envió a Salesforce</p>
          {reclamo.sf_sync_error && <p className="text-[11px] text-error-100 mt-0.5">{reclamo.sf_sync_error}</p>}
          <button
            onClick={() => startTransition(async () => { await reintentarSincronizacionAction(reclamo.id) })}
            disabled={isPending}
            className="mt-2 text-xs font-semibold text-ink-0 bg-brand-hover hover:bg-brand px-3 py-1.5 rounded-sm disabled:opacity-50 transition-colors"
          >
            {isPending ? 'Reintentando...' : 'Reintentar envío'}
          </button>
        </div>
```

- [ ] **Step 10: Verificar**

Run: `npm test && npm run build && npx tsc --noEmit`
Expected: exit 0 en los tres.

- [ ] **Step 11: Comprobación manual de punta a punta**

Con `npm run dev`, crear un reclamo real con dos adjuntos pequeños y verificar:

1. El reclamo aparece en el tablero con estado de sync **sincronizado**.
2. En Salesforce existe el `Case` nuevo con el diagnóstico y el monto.
3. En Google Drive, dentro de la carpeta con el nombre de la póliza, están los dos archivos con su nombre original.
4. Apagar temporalmente la variable `RECLAMO_GM_WEBHOOK_URL`, crear otro reclamo y confirmar que **se guarda igual**, queda en error con el mensaje y el botón de reintentar aparece en el detalle. Restaurar la variable y reintentar: pasa a sincronizado.

Este paso 4 es el importante: comprueba que un fallo del flujo no le borra el trabajo al usuario.

- [ ] **Step 12: Commit**

```bash
git add lib/reclamos/sync-sf.ts lib/reclamos/sync-sf.test.ts lib/reclamos/actions.ts components/reclamos/nuevo-wizard.tsx components/reclamos/detalle-view.tsx app/portales/seguros/reclamos/nuevo/page.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): enviar el reclamo y sus documentos a Salesforce y Drive

El portal llama al flujo que ya existia y que hasta ahora solo usaba el
mini-portal legado. Los nombres de los campos son los del flujo y no se
pueden cambiar desde aqui: iddetalle en minusculas, Diagnostico con
mayuscula inicial.

Orden deliberado: primero Supabase, despues el webhook. Si el envio falla
el reclamo ya esta guardado y queda con boton de reintentar; al reves se
perderia la captura del usuario.

La URL va sin prefijo NEXT_PUBLIC_: el webhook es publico y sin
autenticacion, asi que no debe llegar al navegador.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: Filtro del tablero con listas

Reemplaza los chips por listas desplegables y añade rango de fechas, agente, orden y limpiar. Saca el filtrado a una función pura.

**Files:**
- Create: `lib/reclamos/filtros.ts`
- Create: `lib/reclamos/filtros.test.ts`
- Modify: `lib/reclamos/queries.ts` (límite explícito)
- Modify: `components/reclamos/tablero-view.tsx` (reescritura de la zona de filtros)
- Modify: `app/portales/seguros/reclamos/page.tsx` (pasar el total)

**Interfaces:**
- Consumes: `fecha_gasto` de la Task 2, `Reclamo` de `./types`.
- Produces:
  - `interface CriteriosFiltro`
  - `const CRITERIOS_VACIOS: CriteriosFiltro`
  - `type Orden = 'reciente' | 'antiguo' | 'monto'`
  - `function filtrarReclamos(reclamos: Reclamo[], c: CriteriosFiltro): Reclamo[]`
  - `function montoDe(r: Reclamo): number`
  - `const LIMITE_RECLAMOS = 500`

- [ ] **Step 1: Escribir el test que falla**

Crear `lib/reclamos/filtros.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { filtrarReclamos, CRITERIOS_VACIOS, montoDe } from './filtros'
import type { Reclamo } from './types'

function reclamo(over: Partial<Reclamo> = {}): Reclamo {
  return {
    id: 'r1', numero: 'REC-2026-00001', tipo_id: 'gastos_medicos', estado: 'nuevo',
    poliza_numero: 'POL-1', aseguradora: 'Aseguradora A', asegurado_nombre: 'Juan Pérez',
    asegurado_identidad: '0801-1990-12345', afectado_nombre: 'Ana Pérez', fecha_gasto: '2026-07-10',
    datos_tipo: { total: 1500 }, sf_reclamo_id: null, sf_sync_estado: 'pendiente', sf_sync_error: null,
    agente_email: 'agente@mpl.hn', creado_por_email: 'user@mpl.hn',
    created_at: '2026-07-20T10:00:00.000Z', updated_at: '2026-07-20T10:00:00.000Z',
    ...over,
  }
}

describe('filtrarReclamos', () => {
  it('sin criterios devuelve todo', () => {
    const rs = [reclamo(), reclamo({ id: 'r2' })]
    expect(filtrarReclamos(rs, CRITERIOS_VACIOS)).toHaveLength(2)
  })

  it('filtra por tipo', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', tipo_id: 'automovil' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, tipo: 'automovil' }).map(r => r.id)).toEqual(['r2'])
  })

  it('filtra por estado', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', estado: 'aprobado' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, estado: 'aprobado' }).map(r => r.id)).toEqual(['r2'])
  })

  it('filtra por agente', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', agente_email: 'otro@mpl.hn' })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, agente: 'otro@mpl.hn' }).map(r => r.id)).toEqual(['r2'])
  })

  it('el filtro de agente sin asignar encuentra los que no lo tienen', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', agente_email: null })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, agente: '__sin_asignar__' }).map(r => r.id)).toEqual(['r2'])
  })

  it('busca en número, asegurado, identidad, póliza y afectado', () => {
    const rs = [reclamo()]
    for (const q of ['00001', 'juan', '0801', 'POL-1', 'ana']) {
      expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, texto: q })).toHaveLength(1)
    }
  })

  it('la búsqueda ignora mayúsculas y espacios sobrantes', () => {
    expect(filtrarReclamos([reclamo()], { ...CRITERIOS_VACIOS, texto: '  JUAN  ' })).toHaveLength(1)
  })

  it('no encuentra lo que no está', () => {
    expect(filtrarReclamos([reclamo()], { ...CRITERIOS_VACIOS, texto: 'zzz' })).toHaveLength(0)
  })

  it('filtra por rango sobre la fecha del reclamo', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', created_at: '2026-06-01T10:00:00.000Z' })]
    const r = filtrarReclamos(rs, { ...CRITERIOS_VACIOS, campoFecha: 'reclamo', desde: '2026-07-01', hasta: '2026-07-31' })
    expect(r.map(x => x.id)).toEqual(['r1'])
  })

  it('filtra por rango sobre la fecha del gasto', () => {
    const rs = [reclamo(), reclamo({ id: 'r2', fecha_gasto: '2026-01-05' })]
    const r = filtrarReclamos(rs, { ...CRITERIOS_VACIOS, campoFecha: 'gasto', desde: '2026-07-01', hasta: '2026-07-31' })
    expect(r.map(x => x.id)).toEqual(['r1'])
  })

  it('excluye del filtro de gasto los reclamos sin fecha de gasto', () => {
    const rs = [reclamo({ fecha_gasto: null })]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, campoFecha: 'gasto', desde: '2026-01-01' })).toHaveLength(0)
  })

  it('combina varios criterios a la vez', () => {
    const rs = [
      reclamo(),
      reclamo({ id: 'r2', estado: 'aprobado' }),
      reclamo({ id: 'r3', estado: 'aprobado', asegurado_nombre: 'Otro' }),
    ]
    const r = filtrarReclamos(rs, { ...CRITERIOS_VACIOS, estado: 'aprobado', texto: 'juan' })
    expect(r.map(x => x.id)).toEqual(['r2'])
  })

  it('ordena por más reciente por defecto', () => {
    const rs = [
      reclamo({ id: 'viejo', created_at: '2026-01-01T00:00:00.000Z' }),
      reclamo({ id: 'nuevo', created_at: '2026-07-01T00:00:00.000Z' }),
    ]
    expect(filtrarReclamos(rs, CRITERIOS_VACIOS).map(r => r.id)).toEqual(['nuevo', 'viejo'])
  })

  it('ordena por más antiguo', () => {
    const rs = [
      reclamo({ id: 'nuevo', created_at: '2026-07-01T00:00:00.000Z' }),
      reclamo({ id: 'viejo', created_at: '2026-01-01T00:00:00.000Z' }),
    ]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, orden: 'antiguo' }).map(r => r.id)).toEqual(['viejo', 'nuevo'])
  })

  it('ordena por monto descendente', () => {
    const rs = [
      reclamo({ id: 'bajo', datos_tipo: { total: 100 } }),
      reclamo({ id: 'alto', datos_tipo: { total: 9000 } }),
    ]
    expect(filtrarReclamos(rs, { ...CRITERIOS_VACIOS, orden: 'monto' }).map(r => r.id)).toEqual(['alto', 'bajo'])
  })

  it('no muta el arreglo recibido', () => {
    const rs = [reclamo({ id: 'a' }), reclamo({ id: 'b', created_at: '2020-01-01T00:00:00.000Z' })]
    const copia = [...rs]
    filtrarReclamos(rs, { ...CRITERIOS_VACIOS, orden: 'antiguo' })
    expect(rs).toEqual(copia)
  })
})

describe('montoDe', () => {
  it('lee el total de datos_tipo', () => {
    expect(montoDe(reclamo({ datos_tipo: { total: 250.5 } }))).toBe(250.5)
  })

  it('devuelve 0 cuando no hay total', () => {
    expect(montoDe(reclamo({ datos_tipo: {} }))).toBe(0)
  })

  it('convierte un total que llegó como texto', () => {
    expect(montoDe(reclamo({ datos_tipo: { total: '300' } }))).toBe(300)
  })
})
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `npm test`
Expected: FAIL — `lib/reclamos/filtros.ts` no existe.

- [ ] **Step 3: Implementar `lib/reclamos/filtros.ts`**

```ts
import type { Reclamo, EstadoReclamo } from './types'

export type Orden = 'reciente' | 'antiguo' | 'monto'
export type CampoFecha = 'reclamo' | 'gasto'

/** Valor del filtro de agente para "los que no tienen agente asignado". */
export const SIN_ASIGNAR = '__sin_asignar__'

export interface CriteriosFiltro {
  tipo: string | 'todos'
  estado: EstadoReclamo | 'todos'
  agente: string | 'todos'
  texto: string
  campoFecha: CampoFecha
  desde: string
  hasta: string
  orden: Orden
}

export const CRITERIOS_VACIOS: CriteriosFiltro = {
  tipo: 'todos',
  estado: 'todos',
  agente: 'todos',
  texto: '',
  campoFecha: 'reclamo',
  desde: '',
  hasta: '',
  orden: 'reciente',
}

/** Monto del reclamo. Vive en datos_tipo, que es jsonb y puede traer texto. */
export function montoDe(r: Reclamo): number {
  const v = (r.datos_tipo as { total?: unknown }).total
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : 0
}

/** Fecha por la que se filtra, en 'YYYY-MM-DD', o null si no aplica. */
function fechaDe(r: Reclamo, campo: CampoFecha): string | null {
  if (campo === 'gasto') return r.fecha_gasto
  return r.created_at.slice(0, 10)
}

export function filtrarReclamos(reclamos: Reclamo[], c: CriteriosFiltro): Reclamo[] {
  const texto = c.texto.trim().toLowerCase()

  const filtrados = reclamos.filter(r => {
    if (c.tipo !== 'todos' && r.tipo_id !== c.tipo) return false
    if (c.estado !== 'todos' && r.estado !== c.estado) return false

    if (c.agente !== 'todos') {
      if (c.agente === SIN_ASIGNAR) {
        if (r.agente_email) return false
      } else if (r.agente_email !== c.agente) return false
    }

    if (texto) {
      const campos = [r.numero, r.asegurado_nombre, r.asegurado_identidad, r.poliza_numero, r.afectado_nombre]
      if (!campos.some(v => (v ?? '').toLowerCase().includes(texto))) return false
    }

    if (c.desde || c.hasta) {
      const f = fechaDe(r, c.campoFecha)
      // Sin fecha no se puede afirmar que esté en el rango: se excluye
      if (!f) return false
      if (c.desde && f < c.desde) return false
      if (c.hasta && f > c.hasta) return false
    }

    return true
  })

  // Copia antes de ordenar: sort muta, y el arreglo viene de props
  return [...filtrados].sort((a, b) => {
    if (c.orden === 'monto') return montoDe(b) - montoDe(a)
    if (c.orden === 'antiguo') return a.created_at.localeCompare(b.created_at)
    return b.created_at.localeCompare(a.created_at)
  })
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `npm test`
Expected: PASS, con los 21 tests nuevos.

- [ ] **Step 5: Poner límite explícito a la consulta**

La constante vive en `filtros.ts`, **no** en `queries.ts`. Motivo: `tablero-view.tsx` es un componente cliente y necesita el valor para el aviso; `queries.ts` crea el cliente de Supabase con la *service role key*, así que importar de ahí arrastraría un módulo de servidor al bundle del navegador.

Agregar al final de `lib/reclamos/filtros.ts`:

```ts
/**
 * Tope de reclamos que trae el tablero. El filtrado ocurre en el navegador
 * porque el volumen es bajo y así la respuesta es instantánea; el límite existe
 * para que el día que el volumen crezca haya un aviso visible en lugar de una
 * página que se arrastra.
 */
export const LIMITE_RECLAMOS = 500
```

Y en `lib/reclamos/queries.ts`, importarla y aplicarla:

```ts
import { LIMITE_RECLAMOS } from './filtros'
```

```ts
export async function getReclamos(): Promise<Reclamo[]> {
  const { data } = await getSupabase()
    .from('reclamos')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(LIMITE_RECLAMOS)
  return (data ?? []) as Reclamo[]
}
```

- [ ] **Step 6: Reescribir la zona de filtros del tablero**

En `components/reclamos/tablero-view.tsx`:

Reemplazar los imports de estado y el bloque `TIPO_COLOR` por lo siguiente. Los colores crudos de Tailwind se sustituyen por tokens Merlin, como exigen las restricciones globales:

```tsx
'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FileText, X } from 'lucide-react'
import { ESTADO_META } from '@/lib/reclamos/estados'
import { filtrarReclamos, CRITERIOS_VACIOS, SIN_ASIGNAR, LIMITE_RECLAMOS, type CriteriosFiltro, type Orden } from '@/lib/reclamos/filtros'
import type { Reclamo, ReclamoTipo, EstadoReclamo } from '@/lib/reclamos/types'

const SEL = 'border border-brand-10 rounded-sm px-2.5 py-2 text-sm text-brand-100 bg-ink-0 outline-none focus:border-brand focus:ring-2 focus:ring-brand-10'

function diasDesde(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
}

const ESTADOS: EstadoReclamo[] = [
  'nuevo', 'documentacion_incompleta', 'en_proceso', 'enviado_aseguradora', 'aprobado', 'rechazado', 'pagado_cerrado',
]
```

Reemplazar el cuerpo del componente, desde la declaración de estados hasta el cierre del bloque de filtros (todo lo que está antes del comentario `{/* Tabla */}`), por:

```tsx
export function TableroView({ reclamos, tipos }: Props) {
  const router = useRouter()
  const [c, setC] = useState<CriteriosFiltro>(CRITERIOS_VACIOS)

  const tipoById = Object.fromEntries(tipos.map(t => [t.id, t]))
  const filtrados = useMemo(() => filtrarReclamos(reclamos, c), [reclamos, c])

  const set = <K extends keyof CriteriosFiltro>(k: K, v: CriteriosFiltro[K]) =>
    setC(prev => ({ ...prev, [k]: v }))

  const agentes = useMemo(
    () => Array.from(new Set(reclamos.map(r => r.agente_email).filter((a): a is string => !!a))).sort(),
    [reclamos],
  )

  const contarTipo = (id: string) => reclamos.filter(r => r.tipo_id === id).length
  const contarEstado = (e: EstadoReclamo) => reclamos.filter(r => r.estado === e).length
  const hayFiltros = JSON.stringify(c) !== JSON.stringify(CRITERIOS_VACIOS)

  return (
    <div>
      <div className="bg-ink-0 border border-brand-10 rounded-md p-3 mb-4">
        <div className="flex flex-wrap gap-2 items-end">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Tipo</span>
            <select className={SEL} value={c.tipo} onChange={e => set('tipo', e.target.value)}>
              <option value="todos">Todos ({reclamos.length})</option>
              {tipos.map(t => (
                <option key={t.id} value={t.id}>{t.nombre} ({contarTipo(t.id)})</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Estado</span>
            <select className={SEL} value={c.estado} onChange={e => set('estado', e.target.value as CriteriosFiltro['estado'])}>
              <option value="todos">Todos ({reclamos.length})</option>
              {ESTADOS.map(e => (
                <option key={e} value={e}>{ESTADO_META[e].label} ({contarEstado(e)})</option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Agente</span>
            <select className={SEL} value={c.agente} onChange={e => set('agente', e.target.value)}>
              <option value="todos">Todos</option>
              <option value={SIN_ASIGNAR}>Sin asignar</option>
              {agentes.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Fecha</span>
            <select className={SEL} value={c.campoFecha} onChange={e => set('campoFecha', e.target.value as CriteriosFiltro['campoFecha'])}>
              <option value="reclamo">Del reclamo</option>
              <option value="gasto">Del gasto</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Desde</span>
            <input className={SEL} type="date" value={c.desde} onChange={e => set('desde', e.target.value)} />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Hasta</span>
            <input className={SEL} type="date" value={c.hasta} onChange={e => set('hasta', e.target.value)} />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Ordenar</span>
            <select className={SEL} value={c.orden} onChange={e => set('orden', e.target.value as Orden)}>
              <option value="reciente">Más reciente</option>
              <option value="antiguo">Más antiguo</option>
              <option value="monto">Mayor monto</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 flex-1 min-w-[12rem]">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-60">Buscar</span>
            <input
              className={SEL}
              placeholder="Número, asegurado, identidad, póliza..."
              value={c.texto}
              onChange={e => set('texto', e.target.value)}
            />
          </label>
        </div>

        <div className="flex items-center gap-3 mt-2.5">
          <p className="text-xs text-ink-60">
            {filtrados.length} de {reclamos.length} reclamo(s)
          </p>
          {hayFiltros && (
            <button
              onClick={() => setC(CRITERIOS_VACIOS)}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:text-brand-100 transition-colors"
            >
              <X className="w-3 h-3" strokeWidth={2} aria-hidden /> Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {reclamos.length >= LIMITE_RECLAMOS && (
        <p className="text-xs text-warning-200 bg-warning-10 border border-warning-150/20 rounded-sm px-3 py-2 mb-3">
          Se muestran los {LIMITE_RECLAMOS} reclamos más recientes. Usa los filtros de fecha para ver los anteriores.
        </p>
      )}
```

En la tabla, reemplazar el badge de tipo (que usaba `tipoColor`) por tokens Merlin:

```tsx
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border border-brand-10 bg-brand-10 text-brand-100">
                        {t?.nombre ?? r.tipo_id}
                      </span>
```

Y reemplazar la columna de sync, que usa emojis, por texto con tokens:

```tsx
                    <td className="px-4 py-3">
                      {r.sf_sync_estado === 'sincronizado' ? <span className="text-[11px] text-success-150">Sincronizado</span>
                        : r.sf_sync_estado === 'error' ? <span className="text-[11px] text-error-150" title={r.sf_sync_error ?? 'Error de sincronización'}>Error</span>
                        : <span className="text-[11px] text-warning-150">Pendiente</span>}
                    </td>
```

Por último, quitar del archivo el `<input>` del buscador viejo, los dos bloques de chips y las funciones `contarTipo`/`contarEstado` con firma `'todos'`, que quedaron sustituidos.

- [ ] **Step 7: Verificar**

Run: `npm test && npm run build && npx tsc --noEmit`
Expected: exit 0 en los tres.

- [ ] **Step 8: Comprobación manual**

Con `npm run dev`, en `/portales/seguros/reclamos`:

1. Las listas de tipo y estado muestran el contador entre paréntesis.
2. Filtrar por estado reduce la tabla y el contador "N de M" cambia.
3. Cambiar "Fecha" de "Del reclamo" a "Del gasto" con un rango: los reclamos sin fecha de gasto desaparecen.
4. "Limpiar filtros" aparece solo cuando hay algún filtro puesto y restaura todo.

Detener el servidor al terminar.

- [ ] **Step 9: Commit**

```bash
git add lib/reclamos/filtros.ts lib/reclamos/filtros.test.ts lib/reclamos/queries.ts components/reclamos/tablero-view.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "$(cat <<'EOF'
feat(reclamos): filtros del tablero con listas, fechas, agente y orden

Los chips pasan a listas desplegables, conservando el contador dentro de
cada opcion. Se agregan rango de fechas con selector de fecha del reclamo
o del gasto, filtro por agente, orden y limpiar.

El filtrado sale a una funcion pura en lib/, que es lo unico que Vitest
recoge en este repo. getReclamos gana un tope de 500 con aviso visible:
antes traia todo sin limite y eso se degradaba en silencio.

Los badges de tipo y la columna de sync pasan a tokens Merlin: usaban
colores crudos de Tailwind y emojis.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 10: Verificación de integración y PR

Reproduce lo que compila Vercel y abre el PR. Un `npm run build` con el árbol sucio ya dio un falso verde en este repo —una dependencia instalada en `node_modules` pero ausente del `package-lock`—, así que la verificación válida es en un worktree limpio con `npm ci`.

**Files:** ninguno. Es verificación e integración.

**Interfaces:**
- Consumes: la rama completa con las nueve tareas anteriores.
- Produces: un PR revisable con el build verificado.

- [ ] **Step 1: Comprobar que el árbol está limpio**

Run: `git status --porcelain`
Expected: a lo sumo `M PENDIENTES.md`, que es un cambio ajeno preexistente y **no** debe commitearse. `.env.local` no aparece porque está en `.gitignore`; verificarlo con `git check-ignore -v .env.local`.

- [ ] **Step 2: Verificar en un worktree limpio**

`--detach` es obligatorio: la rama ya está tomada por el worktree principal.

```bash
git worktree add --detach /c/Users/IT/AppData/Local/Temp/wt-reclamos "$(git rev-parse HEAD)"
cd /c/Users/IT/AppData/Local/Temp/wt-reclamos
npm ci && npm run build && npm test && npx tsc --noEmit
```

Expected: los cuatro comandos con exit 0.

- [ ] **Step 3: Limpiar el worktree**

En Windows, `git worktree remove` falla por las rutas largas de `node_modules`. Espejar un directorio vacío con robocopy y borrar. **En PowerShell:**

```powershell
$wt = "C:\Users\IT\AppData\Local\Temp\wt-reclamos"
$vacio = "C:\Users\IT\AppData\Local\Temp\mpl-vacio"
New-Item -ItemType Directory -Force -Path $vacio | Out-Null
robocopy $vacio $wt /MIR /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
Remove-Item -LiteralPath $wt -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $vacio -Recurse -Force -ErrorAction SilentlyContinue
```

Después, en el repo: `git worktree prune`. Si queda el residuo `.git/worktrees/wt-reclamos` y `prune` falla con "Permission denied", borrarlo con `Remove-Item -Recurse -Force`. Verificar con `git worktree list`: debe mostrar solo el principal.

- [ ] **Step 4: Registrar la variable de entorno en Vercel**

`RECLAMO_GM_WEBHOOK_URL` debe existir en el proyecto de Vercel o la creación de reclamos fallará en producción con "Configuración faltante". Agregarla desde el panel del proyecto (Settings → Environment Variables) para Production y Preview, o con `vercel env add RECLAMO_GM_WEBHOOK_URL`.

- [ ] **Step 5: Subir la rama y abrir el PR**

La cuenta activa de `gh` debe ser `soportetecnicompl`; si es otra, el push falla con un engañoso "Repository not found".

Escribir el cuerpo a un archivo y pasar su ruta: los apóstrofes del español rompen el entrecomillado de bash.

```bash
gh auth switch --user soportetecnicompl
git push -u origin feature/reclamos-captura-y-salesforce
cat > /c/Users/IT/AppData/Local/Temp/pr-reclamos.md <<'EOF'
## Resumen

Completa la captura de un reclamo: navegación de regreso, fecha del gasto,
documentos adjuntos, y envío real a Salesforce y Google Drive.

Spec: `docs/superpowers/specs/2026-07-29-reclamos-captura-y-salesforce-design.md`
Plan: `docs/superpowers/plans/2026-07-29-reclamos-captura-y-salesforce.md`

## Qué cambia

- **Navegación:** migaja clickable en el header, derivada del catálogo de
  portales, y enlace de regreso en los tres índices de módulo, que era donde
  faltaba.
- **Reclamos de Salesforce:** el flujo `consultar-polizas` ya los devolvía y el
  portal los descartaba. Ahora se muestran al elegir la póliza, que es donde
  evitan el duplicado.
- **Fecha del gasto:** obligatoria. Vacía o futura bloquean; fuera de la
  vigencia solo avisa.
- **Documentos:** bucket privado, arrastrar y soltar, hasta 10 archivos de
  10 MB, una fila por archivo con descargar y quitar.
- **Envío a Salesforce y Drive:** el portal llama al flujo que hasta ahora solo
  usaba el mini-portal legado.
- **Filtros del tablero:** listas en lugar de chips, más rango de fechas,
  agente, orden y limpiar.
- **Historial de búsquedas** por usuario, para retomar con un clic.

## Decisiones que conviene revisar

- **Los archivos suben directo del navegador al bucket** con URL firmada. Las
  server actions de Next cortan el cuerpo en 1 MB y una factura escaneada lo
  supera, así que el camino obvio fallaba con el primer adjunto real.
- **Primero Supabase, después el webhook.** Si el envío falla, el reclamo queda
  guardado con estado de error y botón de reintentar; al revés se perdería la
  captura del usuario.
- **La URL del webhook no lleva prefijo `NEXT_PUBLIC_`**: el endpoint es público
  y sin autenticación, así que no debe llegar al navegador.

## Pendiente, fuera de este PR

- **Autenticar el webhook** en n8n con una cabecera secreta. Hoy cualquiera que
  sepa la URL puede crear reclamos en Salesforce.
- **La carpeta de Drive se busca por nombre** de póliza, no por una dirección
  guardada en Salesforce. Dos carpetas homónimas mandarían los archivos a la
  equivocada.
- **Buscar por nombre o número de póliza**, y cobros y endosos: requieren
  flujos de n8n que no existen.

## Verificación

En worktree limpio con `npm ci`, para reproducir CI:

| Check | Resultado |
|---|---|
| `npm ci` | resuelve el lock sin error |
| `npm run build` | exit 0 |
| `npm test` | verde |
| `npx tsc --noEmit` | exit 0 |

Comprobado a mano de punta a punta: reclamo creado con adjuntos, `Case` en
Salesforce, archivos en la carpeta de Drive, y el caso de fallo del flujo
dejando el reclamo guardado y reintentable.

## Antes de mergear

`main` auto-despliega a producción, y **`RECLAMO_GM_WEBHOOK_URL` debe existir en
las variables de entorno de Vercel** o la creación fallará en producción.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF

gh pr create --draft --base main \
  --title "feat(reclamos): captura completa, adjuntos y conexion con Salesforce" \
  --body-file /c/Users/IT/AppData/Local/Temp/pr-reclamos.md
```

- [ ] **Step 6: Reportar al usuario**

Informar: la URL del PR, el resultado de los cuatro comandos en el worktree limpio, si Salesforce tenía o no campo para la fecha del gasto (Task 8, Step 1), y recordar que la variable de entorno debe quedar registrada en Vercel antes del merge.

---

## Notas para quien implemente

- **`components/reclamos/detalle-view.tsx` no fue leído al escribir este plan.** Las tareas 3, 7 y 8 lo modifican, y sus indicaciones son por *ubicación* ("antes de la bitácora", "donde se muestra el estado de sincronización"), no por número de línea. **Leer el archivo completo antes de editarlo** y adaptar el código al patrón que ya use: en particular, la Task 8 asume que existen `startTransition` e `isPending` de `useTransition` para el botón de reintentar; si no existen, declararlos. Si la estructura difiere de lo que el plan supone, seguir el patrón del archivo y anotar la desviación en el informe de la tarea.
- **No inventar nombres de campos de Salesforce.** Un `fieldId` que no existe hace que Salesforce rechace la creación completa, y el reclamo se pierde. Si no está confirmado, no se manda.
- **Los nombres de los campos del webhook son los del flujo**, no los del portal: `iddetalle` en minúsculas, `Diagnostico` con mayúscula inicial. Cambiarlos rompe la integración en silencio.
- **`npx tsc --noEmit` va después de `npm run build`.** Al revés, con un `.next` de un build anterior, aparecen `TS2307` falsos porque `tsconfig` incluye `.next/types/**/*.ts`.
- **El orden Supabase → webhook no es negociable.** Es lo que garantiza que un fallo de la integración no le borre el trabajo al usuario.
- **`lib/reclamos/polizas.ts` y los `*-server.ts` llevan `import 'server-only'`.** No importarlos desde un componente cliente: el wizard recibe las pólizas por props desde la server action. Ese import no afecta a Vitest, que corre en Node.
- **El bucket es privado y son datos médicos.** Nunca hacerlo público ni generar URLs de larga duración.
