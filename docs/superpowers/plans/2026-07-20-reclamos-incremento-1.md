# Reclamos — Incremento 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar operativo el esqueleto del portal de Reclamos y el alta de Gastos Médicos con captura local (búsqueda de póliza real vía webhook existente; sin sincronización a Salesforce ni adjuntos todavía).

**Architecture:** Next.js 15 App Router. Datos en Supabase, acceso solo desde el servidor con service role (`getSupabase()`), igual que IT-Manager. Lógica de dominio pura y testeada en `lib/reclamos/` (estados, schemas Zod). Vistas cliente en `components/reclamos/` con server actions que re-validan permisos y auditan. La búsqueda de póliza llama al webhook n8n existente desde el servidor.

**Tech Stack:** Next.js 15, React 19, TypeScript, Tailwind 3, `@supabase/supabase-js`, `next-auth` v5, **zod** (nuevo), **vitest** (nuevo).

## Global Constraints

- **Idioma español** en toda la UI, mensajes de error y comentarios. Nada de inglés de cara al usuario. (Preferencia del usuario, ver memoria del proyecto.)
- **Acceso a datos solo desde el servidor** con `getSupabase()` (service role). Nunca exponer estas tablas al cliente anónimo.
- **Cada server action re-valida el permiso en el servidor** con `requireReclamosPerms()` y **escribe en `audit_log`** (`modulo='reclamos'`) en acciones sensibles. La UI solo esconde botones.
- **Login restringido a `@mpl.hn`** (ya resuelto en `auth.ts`).
- **Webhook por variable de entorno**, nunca hardcodeado. Host real: `https://webhook.mplasesores.com`.
- **Case-sensitivity de n8n (para el incremento 2, documentar ya):** hacia n8n el diagnóstico viaja con clave `Diagnostico` (D mayúscula), `total` y `dependienteid` en minúscula. En el Hub se guarda `diagnostico` (minúscula) dentro de `datos_tipo`.
- **Formato de identidad:** `^\d{4}-\d{4}-\d{5}$` (ej. `0801-1990-12345`).
- **Slugs de tipo (PK de `reclamo_tipos`):** `gastos_medicos`, `gm_accidente`, `automovil`, `property_casualty`, `vida`, `precertificaciones`, `sac`.
- **Estados (7):** `nuevo`, `documentacion_incompleta`, `en_proceso`, `enviado_aseguradora`, `aprobado`, `rechazado`, `pagado_cerrado`.
- **Commits frecuentes**, uno por tarea. Autor de commits: `MPL Soporte Tecnico <soportetecnico@mpl.hn>` (el repo no tiene git config de usuario; usar `git -c user.name=... -c user.email=...`). Terminar el cuerpo del mensaje con la línea `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`.

---

### Task 1: Dependencias y configuración de Vitest

**Files:**
- Modify: `package.json` (dependencias + script `test`)
- Create: `vitest.config.ts`
- Create: `lib/reclamos/smoke.test.ts` (test de humo, se borra al final de la tarea)

**Interfaces:**
- Produces: script `npm test` que corre Vitest; `zod` disponible como dependencia.

- [ ] **Step 1: Instalar dependencias**

Run:
```bash
npm install zod
npm install -D vitest
```
Expected: se agregan a `package.json` sin errores.

- [ ] **Step 2: Crear la config de Vitest**

Create `vitest.config.ts`:
```ts
import { defineConfig } from 'vitest/config'
import path from 'node:path'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['lib/**/*.test.ts'],
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, '.') },
  },
})
```

- [ ] **Step 3: Agregar el script de test a package.json**

En `package.json`, dentro de `"scripts"`, agregar:
```json
"test": "vitest run"
```

- [ ] **Step 4: Escribir un test de humo**

Create `lib/reclamos/smoke.test.ts`:
```ts
import { describe, it, expect } from 'vitest'

describe('smoke', () => {
  it('vitest funciona', () => {
    expect(1 + 1).toBe(2)
  })
})
```

- [ ] **Step 5: Correr el test de humo**

Run: `npm test`
Expected: PASS (1 test).

- [ ] **Step 6: Borrar el test de humo y commit**

```bash
rm lib/reclamos/smoke.test.ts
git add package.json package-lock.json vitest.config.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "chore: configurar vitest y agregar zod para el modulo de Reclamos

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 2: Migración SQL (tablas + seed de tipos + numeración)

**Files:**
- Create: `supabase/migrations/20260720000000_reclamos_incremento1.sql`

**Interfaces:**
- Produces: tablas `reclamo_tipos` (con 7 filas), `reclamos`, `reclamo_notas`; función/trigger que autogenera `reclamos.numero` con formato `REC-YYYY-00001`.

- [ ] **Step 1: Escribir la migración**

Create `supabase/migrations/20260720000000_reclamos_incremento1.sql`:
```sql
-- Reclamos — Incremento 1: catálogo de tipos, reclamos, bitácora.
-- Idempotente. Acceso solo por service role (RLS activado sin políticas).

-- 1. Catálogo de tipos de reclamo
create table if not exists reclamo_tipos (
  id             text primary key,
  nombre         text not null,
  descripcion    text not null default '',
  sf_record_type text,                       -- se llena en el relevamiento del incremento 2
  emoji          text not null default '📄',
  color          text not null default 'gray',
  orden          int  not null default 0,
  activo         boolean not null default true
);

insert into reclamo_tipos (id, nombre, descripcion, emoji, color, orden) values
  ('gastos_medicos',    'Gastos Médicos',                    'Personas',                 '🏥', 'teal',   1),
  ('gm_accidente',      'Gastos Médicos x Accidente',        'Subdivisión de Personas',  '🚑', 'cyan',   2),
  ('automovil',         'Automóvil',                         'Seguro de automóvil',      '🚗', 'blue',   3),
  ('property_casualty', 'Property & Casualty',               'Daños',                    '🔥', 'orange', 4),
  ('vida',              'Vida / Muerte x Cualquier Causa',   '',                         '🕊️', 'purple', 5),
  ('precertificaciones','Precertificaciones',                'Promotoría',               '📝', 'indigo', 6),
  ('sac',               'SAC',                               'Servicio al Cliente',      '🎧', 'rose',   7)
on conflict (id) do nothing;

-- 2. Reclamos
create table if not exists reclamos (
  id                  uuid primary key default gen_random_uuid(),
  numero              text unique,
  tipo_id             text not null references reclamo_tipos(id),
  estado              text not null default 'nuevo'
    check (estado in ('nuevo','documentacion_incompleta','en_proceso','enviado_aseguradora','aprobado','rechazado','pagado_cerrado')),
  poliza_numero       text not null default '',
  aseguradora         text not null default '',
  asegurado_nombre    text not null default '',
  asegurado_identidad text not null default '',
  afectado_nombre     text not null default '',
  datos_tipo          jsonb not null default '{}'::jsonb,
  sf_reclamo_id       text,
  sf_sync_estado      text not null default 'pendiente'
    check (sf_sync_estado in ('pendiente','sincronizado','error')),
  sf_sync_error       text,
  agente_email        text,
  creado_por_email    text not null default '',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists idx_reclamos_tipo   on reclamos(tipo_id);
create index if not exists idx_reclamos_estado on reclamos(estado);

-- 3. Bitácora
create table if not exists reclamo_notas (
  id              uuid primary key default gen_random_uuid(),
  reclamo_id      uuid not null references reclamos(id) on delete cascade,
  autor_email     text not null default '',
  tipo            text not null default 'nota' check (tipo in ('nota','cambio_estado','sistema')),
  contenido       text not null default '',
  estado_anterior text,
  estado_nuevo    text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_reclamo_notas_reclamo on reclamo_notas(reclamo_id);

-- 4. Numeración REC-YYYY-00001 (por año). Volumen bajo: se asume baja concurrencia.
create or replace function reclamos_set_numero() returns trigger as $$
declare
  y text := to_char(now(), 'YYYY');
  n int;
begin
  if new.numero is null then
    select coalesce(max((split_part(numero, '-', 3))::int), 0) + 1
      into n
      from reclamos
      where numero like 'REC-' || y || '-%';
    new.numero := 'REC-' || y || '-' || lpad(n::text, 5, '0');
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_reclamos_numero on reclamos;
create trigger trg_reclamos_numero before insert on reclamos
  for each row execute function reclamos_set_numero();

-- 5. updated_at automático (reusa set_updated_at() de la migración init)
drop trigger if exists trg_reclamos_updated_at on reclamos;
create trigger trg_reclamos_updated_at before update on reclamos
  for each row execute function set_updated_at();

-- 6. RLS: activado sin políticas (solo service role accede, que ignora RLS)
alter table reclamo_tipos enable row level security;
alter table reclamos      enable row level security;
alter table reclamo_notas enable row level security;

grant all on reclamo_tipos, reclamos, reclamo_notas to service_role;
```

- [ ] **Step 2: Aplicar la migración en Supabase local**

Run: `npx supabase migration up`
Expected: aplica `20260720000000_reclamos_incremento1.sql` sin error.

Si la CLI local no está corriendo: `npx supabase start` primero.

- [ ] **Step 3: Verificar tablas y seed**

Run:
```bash
npx supabase db reset --local 2>&1 | tail -5
```
(o, sin reset, consultar el conteo). Verificar que existan las 3 tablas y que `reclamo_tipos` tenga 7 filas.

Run (psql vía docker, ajustar nombre del contenedor si difiere):
```bash
docker exec supabase_db_portal-appsmpl psql -U postgres -c "select count(*) from reclamo_tipos;"
```
Expected: `7`.

- [ ] **Step 4: Commit**

```bash
git add supabase/migrations/20260720000000_reclamos_incremento1.sql
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): migracion tablas reclamo_tipos, reclamos, reclamo_notas

Incluye seed de los 7 tipos, numeracion REC-YYYY-00001 por trigger y RLS
activado sin politicas (acceso solo por service role).

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

> **Nota de despliegue:** esta migración debe correrse también en la Supabase de la nube (`mssdtyludtbjdijexunr`) antes del deploy del incremento (SQL Editor). No forma parte de esta tarea; queda anotado para la fase de verificación (Task 13).

---

### Task 3: Tipos TypeScript (`lib/reclamos/types.ts`)

**Files:**
- Create: `lib/reclamos/types.ts`

**Interfaces:**
- Produces: `ReclamoTipo`, `Reclamo`, `ReclamoNota`, `SyncEstado`, y re-exporta `EstadoReclamo` desde `./estados` (creado en Task 4). Para no crear dependencia circular ni referencia a algo inexistente, `types.ts` define `EstadoReclamo` como unión literal aquí y `estados.ts` la importa.

- [ ] **Step 1: Escribir los tipos**

Create `lib/reclamos/types.ts`:
```ts
export type EstadoReclamo =
  | 'nuevo'
  | 'documentacion_incompleta'
  | 'en_proceso'
  | 'enviado_aseguradora'
  | 'aprobado'
  | 'rechazado'
  | 'pagado_cerrado'

export type SyncEstado = 'pendiente' | 'sincronizado' | 'error'

export interface ReclamoTipo {
  id: string
  nombre: string
  descripcion: string
  sf_record_type: string | null
  emoji: string
  color: string
  orden: number
  activo: boolean
}

export interface Reclamo {
  id: string
  numero: string
  tipo_id: string
  estado: EstadoReclamo
  poliza_numero: string
  aseguradora: string
  asegurado_nombre: string
  asegurado_identidad: string
  afectado_nombre: string
  datos_tipo: Record<string, unknown>
  sf_reclamo_id: string | null
  sf_sync_estado: SyncEstado
  sf_sync_error: string | null
  agente_email: string | null
  creado_por_email: string
  created_at: string
  updated_at: string
}

export interface ReclamoNota {
  id: string
  reclamo_id: string
  autor_email: string
  tipo: 'nota' | 'cambio_estado' | 'sistema'
  contenido: string
  estado_anterior: string | null
  estado_nuevo: string | null
  created_at: string
}
```

- [ ] **Step 2: Verificar typecheck**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos en `lib/reclamos/types.ts`.

- [ ] **Step 3: Commit**

```bash
git add lib/reclamos/types.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): tipos TypeScript del dominio

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 4: Máquina de estados (`lib/reclamos/estados.ts`) — TDD

**Files:**
- Create: `lib/reclamos/estados.test.ts`
- Create: `lib/reclamos/estados.ts`

**Interfaces:**
- Consumes: `EstadoReclamo` de `./types`.
- Produces:
  - `ESTADO_META: Record<EstadoReclamo, { label: string; color: string; bg: string; dot: string }>`
  - `transicionesValidas(actual: EstadoReclamo, esAdmin: boolean): EstadoReclamo[]`
  - `puedeTransicionar(actual: EstadoReclamo, siguiente: EstadoReclamo, esAdmin: boolean): boolean`

- [ ] **Step 1: Escribir el test que falla**

Create `lib/reclamos/estados.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { transicionesValidas, puedeTransicionar } from './estados'

describe('transicionesValidas', () => {
  it('desde nuevo permite documentacion_incompleta y en_proceso', () => {
    expect(transicionesValidas('nuevo', false).sort()).toEqual(['documentacion_incompleta', 'en_proceso'])
  })

  it('documentacion_incompleta y en_proceso son bidireccionales', () => {
    expect(transicionesValidas('documentacion_incompleta', false)).toContain('en_proceso')
    expect(transicionesValidas('en_proceso', false)).toContain('documentacion_incompleta')
  })

  it('enviado_aseguradora permite aprobado y rechazado', () => {
    expect(transicionesValidas('enviado_aseguradora', false).sort()).toEqual(['aprobado', 'rechazado'])
  })

  it('aprobado y rechazado avanzan a pagado_cerrado', () => {
    expect(transicionesValidas('aprobado', false)).toEqual(['pagado_cerrado'])
    expect(transicionesValidas('rechazado', false)).toEqual(['pagado_cerrado'])
  })

  it('pagado_cerrado es terminal para no-admin', () => {
    expect(transicionesValidas('pagado_cerrado', false)).toEqual([])
  })

  it('pagado_cerrado solo lo reabre un admin (a en_proceso)', () => {
    expect(transicionesValidas('pagado_cerrado', true)).toEqual(['en_proceso'])
  })
})

describe('puedeTransicionar', () => {
  it('acepta una transición válida', () => {
    expect(puedeTransicionar('nuevo', 'en_proceso', false)).toBe(true)
  })
  it('rechaza un salto inválido', () => {
    expect(puedeTransicionar('nuevo', 'pagado_cerrado', false)).toBe(false)
  })
  it('rechaza reabrir si no es admin', () => {
    expect(puedeTransicionar('pagado_cerrado', 'en_proceso', false)).toBe(false)
  })
  it('permite reabrir si es admin', () => {
    expect(puedeTransicionar('pagado_cerrado', 'en_proceso', true)).toBe(true)
  })
})
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `npm test`
Expected: FAIL (no existe `./estados`).

- [ ] **Step 3: Implementar `estados.ts`**

Create `lib/reclamos/estados.ts`:
```ts
import type { EstadoReclamo } from './types'

export const ESTADO_META: Record<EstadoReclamo, { label: string; color: string; bg: string; dot: string }> = {
  nuevo:                    { label: 'Nuevo',                    color: 'text-blue-700',   bg: 'bg-blue-50 border-blue-200',     dot: 'bg-blue-500'   },
  documentacion_incompleta: { label: 'Documentación incompleta', color: 'text-amber-700',  bg: 'bg-amber-50 border-amber-200',   dot: 'bg-amber-500'  },
  en_proceso:               { label: 'En proceso',               color: 'text-indigo-700', bg: 'bg-indigo-50 border-indigo-200', dot: 'bg-indigo-500' },
  enviado_aseguradora:      { label: 'Enviado a aseguradora',    color: 'text-purple-700', bg: 'bg-purple-50 border-purple-200', dot: 'bg-purple-500' },
  aprobado:                 { label: 'Aprobado',                 color: 'text-green-700',  bg: 'bg-green-50 border-green-200',   dot: 'bg-green-500'  },
  rechazado:                { label: 'Rechazado',                color: 'text-red-700',    bg: 'bg-red-50 border-red-200',       dot: 'bg-red-500'    },
  pagado_cerrado:           { label: 'Pagado / Cerrado',         color: 'text-gray-600',   bg: 'bg-gray-100 border-gray-200',    dot: 'bg-gray-400'   },
}

const TRANSICIONES: Record<EstadoReclamo, EstadoReclamo[]> = {
  nuevo:                    ['documentacion_incompleta', 'en_proceso'],
  documentacion_incompleta: ['en_proceso'],
  en_proceso:               ['documentacion_incompleta', 'enviado_aseguradora'],
  enviado_aseguradora:      ['aprobado', 'rechazado'],
  aprobado:                 ['pagado_cerrado'],
  rechazado:                ['pagado_cerrado'],
  pagado_cerrado:           [],
}

export function transicionesValidas(actual: EstadoReclamo, esAdmin: boolean): EstadoReclamo[] {
  if (actual === 'pagado_cerrado') return esAdmin ? ['en_proceso'] : []
  return TRANSICIONES[actual]
}

export function puedeTransicionar(actual: EstadoReclamo, siguiente: EstadoReclamo, esAdmin: boolean): boolean {
  return transicionesValidas(actual, esAdmin).includes(siguiente)
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `npm test`
Expected: PASS (todos los tests de estados).

- [ ] **Step 5: Commit**

```bash
git add lib/reclamos/estados.ts lib/reclamos/estados.test.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): maquina de estados con tests

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 5: Schemas Zod (`lib/reclamos/schemas.ts`) — TDD

**Files:**
- Create: `lib/reclamos/schemas.test.ts`
- Create: `lib/reclamos/schemas.ts`

**Interfaces:**
- Produces:
  - `IDENTIDAD_REGEX: RegExp`
  - `gastosMedicosSchema` (Zod) y tipo `GastosMedicosData`
  - `crearReclamoGMSchema` (Zod) para el payload de la server action, y tipo `CrearReclamoGMInput`

- [ ] **Step 1: Escribir el test que falla**

Create `lib/reclamos/schemas.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { gastosMedicosSchema, crearReclamoGMSchema, IDENTIDAD_REGEX } from './schemas'

describe('IDENTIDAD_REGEX', () => {
  it('acepta el formato ####-####-#####', () => {
    expect(IDENTIDAD_REGEX.test('0801-1990-12345')).toBe(true)
  })
  it('rechaza formatos incorrectos', () => {
    expect(IDENTIDAD_REGEX.test('0801199012345')).toBe(false)
  })
})

describe('gastosMedicosSchema', () => {
  it('acepta datos válidos', () => {
    const r = gastosMedicosSchema.safeParse({
      diagnostico: 'Rinitis', total: 1500.5, detalle_id: 'a0X000', dependiente_id: '', certificado: '01',
    })
    expect(r.success).toBe(true)
  })
  it('rechaza diagnóstico vacío', () => {
    const r = gastosMedicosSchema.safeParse({ diagnostico: '', total: 100, detalle_id: 'a0X' })
    expect(r.success).toBe(false)
  })
  it('rechaza total no positivo', () => {
    const r = gastosMedicosSchema.safeParse({ diagnostico: 'X', total: 0, detalle_id: 'a0X' })
    expect(r.success).toBe(false)
  })
  it('rechaza sin detalle_id', () => {
    const r = gastosMedicosSchema.safeParse({ diagnostico: 'X', total: 10, detalle_id: '' })
    expect(r.success).toBe(false)
  })
  it('rellena dependiente_id y certificado como vacíos por defecto', () => {
    const r = gastosMedicosSchema.parse({ diagnostico: 'X', total: 10, detalle_id: 'a0X' })
    expect(r.dependiente_id).toBe('')
    expect(r.certificado).toBe('')
  })
})

describe('crearReclamoGMSchema', () => {
  it('acepta un payload completo', () => {
    const r = crearReclamoGMSchema.safeParse({
      afectado_nombre: 'Juan Pérez',
      poliza_numero: 'POL-1',
      aseguradora: 'Ficohsa',
      asegurado_nombre: 'Empresa X',
      asegurado_identidad: '0801-1990-12345',
      datos_tipo: { diagnostico: 'Rinitis', total: 100, detalle_id: 'a0X', dependiente_id: '', certificado: '01' },
    })
    expect(r.success).toBe(true)
  })
  it('rechaza afectado vacío', () => {
    const r = crearReclamoGMSchema.safeParse({
      afectado_nombre: '', poliza_numero: '', aseguradora: '', asegurado_nombre: '', asegurado_identidad: '',
      datos_tipo: { diagnostico: 'X', total: 100, detalle_id: 'a0X' },
    })
    expect(r.success).toBe(false)
  })
})
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `npm test`
Expected: FAIL (no existe `./schemas`).

- [ ] **Step 3: Implementar `schemas.ts`**

Create `lib/reclamos/schemas.ts`:
```ts
import { z } from 'zod'

export const IDENTIDAD_REGEX = /^\d{4}-\d{4}-\d{5}$/

// Datos específicos de Gastos Médicos guardados en reclamos.datos_tipo.
// diagnostico/total los captura el usuario; detalle_id/dependiente_id/certificado
// son de la póliza y sirven para la sincronización a Salesforce (incremento 2).
export const gastosMedicosSchema = z.object({
  diagnostico:    z.string().trim().min(1, 'El diagnóstico es requerido'),
  total:          z.number({ invalid_type_error: 'El monto es requerido' }).positive('El monto debe ser mayor a 0'),
  detalle_id:     z.string().trim().min(1, 'Falta la referencia de la póliza (detalle_id)'),
  dependiente_id: z.string().trim().default(''),
  certificado:    z.string().trim().default(''),
})
export type GastosMedicosData = z.infer<typeof gastosMedicosSchema>

// Payload que recibe la server action crearReclamoGM.
export const crearReclamoGMSchema = z.object({
  afectado_nombre:     z.string().trim().min(1, 'El afectado (paciente) es requerido'),
  poliza_numero:       z.string().trim().default(''),
  aseguradora:         z.string().trim().default(''),
  asegurado_nombre:    z.string().trim().default(''),
  asegurado_identidad: z.string().trim().default(''),
  datos_tipo:          gastosMedicosSchema,
})
export type CrearReclamoGMInput = z.infer<typeof crearReclamoGMSchema>
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/reclamos/schemas.ts lib/reclamos/schemas.test.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): schemas Zod de Gastos Medicos con tests

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 6: Guard de permisos + auditoría (`lib/reclamos/guard.ts`, `lib/reclamos/audit.ts`)

**Files:**
- Create: `lib/reclamos/guard.ts`
- Create: `lib/reclamos/audit.ts`

**Interfaces:**
- Consumes: `auth` de `@/auth`; `getPortalUserByEmail`, `getPortalRoleByKey` de `@/lib/portal-admin/queries`; `buildPerms`, `Perms`, `ReclamosRole` de `./permissions`; `getSupabase` de `@/lib/supabase/server`.
- Produces:
  - `requireReclamosPerms(): Promise<{ email: string; perms: Perms; esAdmin: boolean }>` — lanza `Error` si no autenticado o sin acceso a `reclamos`.
  - `logAudit(usuario_email: string, accion: string, registro_ref: string, metadata?: Record<string, unknown>): Promise<void>`

> Referencia de resolución de rol: `app/portales/reclamos/layout.tsx` (mismo algoritmo).

- [ ] **Step 1: Implementar `guard.ts`**

Create `lib/reclamos/guard.ts`:
```ts
import 'server-only'
import { auth } from '@/auth'
import { getPortalUserByEmail, getPortalRoleByKey } from '@/lib/portal-admin/queries'
import { buildPerms, type Perms, type ReclamosRole } from './permissions'

const PORTAL_ID = 'reclamos'

export async function requireReclamosPerms(): Promise<{ email: string; perms: Perms; esAdmin: boolean }> {
  const session = await auth()
  const email = session?.user?.email
  if (!email) throw new Error('No autenticado')

  const portalUser = await getPortalUserByEmail(email)
  const isSuperAdmin = portalUser?.is_super_admin ?? false
  const access = portalUser?.access?.find(a => a.portal_id === PORTAL_ID)
  if (!isSuperAdmin && !access) throw new Error('Sin acceso al portal de Reclamos')

  const roleKey = (isSuperAdmin ? 'admin' : (access?.role ?? 'viewer')) as ReclamosRole
  const dbRole = await getPortalRoleByKey(PORTAL_ID, roleKey)
  const perms: Perms = dbRole
    ? { role: roleKey, canCreate: dbRole.can_create, canEdit: dbRole.can_edit, canDelete: dbRole.can_delete }
    : buildPerms(roleKey)

  const esAdmin = isSuperAdmin || roleKey === 'admin'
  return { email, perms, esAdmin }
}
```

- [ ] **Step 2: Implementar `audit.ts`**

Create `lib/reclamos/audit.ts`:
```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'

export async function logAudit(
  usuario_email: string,
  accion: string,
  registro_ref: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await getSupabase().from('audit_log').insert({
    usuario_email,
    modulo: 'reclamos',
    accion,
    registro_ref,
    metadata: metadata ?? null,
  })
}
```

- [ ] **Step 3: Verificar typecheck**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos. (Confirma que `getPortalUserByEmail`/`getPortalRoleByKey` existen con esas firmas; si difieren, ajustar el acceso según `lib/portal-admin/queries.ts`.)

- [ ] **Step 4: Commit**

```bash
git add lib/reclamos/guard.ts lib/reclamos/audit.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): guard de permisos en servidor y helper de auditoria

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 7: Queries de lectura (`lib/reclamos/queries.ts`)

**Files:**
- Create: `lib/reclamos/queries.ts`

**Interfaces:**
- Consumes: `getSupabase` de `@/lib/supabase/server`; tipos de `./types`.
- Produces:
  - `getReclamoTipos(soloActivos?: boolean): Promise<ReclamoTipo[]>`
  - `getReclamos(): Promise<Reclamo[]>`
  - `getReclamo(id: string): Promise<Reclamo | null>`
  - `getReclamoNotas(reclamoId: string): Promise<ReclamoNota[]>`

- [ ] **Step 1: Implementar `queries.ts`**

Create `lib/reclamos/queries.ts`:
```ts
import { getSupabase } from '@/lib/supabase/server'
import type { Reclamo, ReclamoTipo, ReclamoNota } from './types'

export async function getReclamoTipos(soloActivos = false): Promise<ReclamoTipo[]> {
  let q = getSupabase().from('reclamo_tipos').select('*').order('orden')
  if (soloActivos) q = q.eq('activo', true)
  const { data } = await q
  return (data ?? []) as ReclamoTipo[]
}

export async function getReclamos(): Promise<Reclamo[]> {
  const { data } = await getSupabase()
    .from('reclamos')
    .select('*')
    .order('created_at', { ascending: false })
  return (data ?? []) as Reclamo[]
}

export async function getReclamo(id: string): Promise<Reclamo | null> {
  const { data } = await getSupabase().from('reclamos').select('*').eq('id', id).maybeSingle()
  return (data as Reclamo) ?? null
}

export async function getReclamoNotas(reclamoId: string): Promise<ReclamoNota[]> {
  const { data } = await getSupabase()
    .from('reclamo_notas')
    .select('*')
    .eq('reclamo_id', reclamoId)
    .order('created_at', { ascending: true })
  return (data ?? []) as ReclamoNota[]
}
```

- [ ] **Step 2: Verificar typecheck**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos.

- [ ] **Step 3: Commit**

```bash
git add lib/reclamos/queries.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): queries de lectura (tipos, reclamos, notas)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 8: Búsqueda de póliza vía webhook (`lib/reclamos/polizas.ts`) + variable de entorno

**Files:**
- Create: `lib/reclamos/polizas.ts`
- Modify: `.env.local` (agregar `CONSULTAR_POLIZAS_URL`)
- Modify: `.env.local.example` (documentar la variable)

**Interfaces:**
- Produces:
  - `PolizaDependiente`, `Poliza` (interfaces)
  - `buscarPolizas(identidad: string): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }>`

- [ ] **Step 1: Agregar la variable de entorno local**

En `.env.local` agregar (host real del relevamiento):
```
# Webhook n8n de búsqueda de pólizas (miniportal legado)
CONSULTAR_POLIZAS_URL=https://webhook.mplasesores.com/webhook/consultar-polizas
```
En `.env.local.example` agregar:
```
CONSULTAR_POLIZAS_URL=https://webhook.mplasesores.com/webhook/consultar-polizas
```

- [ ] **Step 2: Implementar `polizas.ts`**

Create `lib/reclamos/polizas.ts`:
```ts
import 'server-only'
import { IDENTIDAD_REGEX } from './schemas'

export interface PolizaDependiente {
  nombre: string
  certificado: string
  id: string
  parentesco: string
  estatus: string
}

export interface Poliza {
  detalle_id: string
  numero_poliza: string
  poliza_maestra?: string
  certificado?: string
  cliente_principal?: string
  nombre_titular?: string
  identidad?: string
  aseguradora?: string
  ramo?: string
  estado?: string
  permite_reclamo?: boolean
  vigencia_desde?: string
  vencimiento?: string
  suma_asegurada?: string | number
  deducible?: string | number
  dependientes?: PolizaDependiente[]
}

type Resultado = { ok: true; polizas: Poliza[] } | { ok: false; error: string }

export async function buscarPolizas(identidad: string): Promise<Resultado> {
  const url = process.env.CONSULTAR_POLIZAS_URL
  if (!url) return { ok: false, error: 'Configuración faltante: CONSULTAR_POLIZAS_URL' }
  if (!IDENTIDAD_REGEX.test(identidad)) {
    return { ok: false, error: 'La identidad debe tener el formato 0000-0000-00000' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identidad }),
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) return { ok: false, error: `El servicio de pólizas respondió ${res.status}` }

    const data: unknown = await res.json()
    if (!Array.isArray(data)) {
      const msg = (data as { message?: string })?.message
      return { ok: false, error: msg || 'Respuesta inesperada del servicio de pólizas' }
    }
    if (data.length === 0) return { ok: true, polizas: [] }
    const primero = data[0] as { mensaje?: string }
    if (primero && typeof primero.mensaje === 'string') {
      return { ok: false, error: primero.mensaje }
    }
    return { ok: true, polizas: data as Poliza[] }
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') {
      return { ok: false, error: 'La búsqueda tardó demasiado. Intenta de nuevo.' }
    }
    return { ok: false, error: 'No se pudo conectar con el servicio de pólizas' }
  } finally {
    clearTimeout(timeout)
  }
}
```

- [ ] **Step 3: Verificar typecheck**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos.

- [ ] **Step 4: Commit**

```bash
git add lib/reclamos/polizas.ts .env.local.example
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): busqueda de poliza via webhook consultar-polizas

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```
(`.env.local` está en .gitignore, no se commitea.)

> **Nota de despliegue:** agregar `CONSULTAR_POLIZAS_URL` como variable de entorno en Vercel (Production + Preview) antes del deploy — ver Task 13.

---

### Task 9: Server actions (`lib/reclamos/actions.ts`)

**Files:**
- Create: `lib/reclamos/actions.ts`

**Interfaces:**
- Consumes: `requireReclamosPerms` (`./guard`), `logAudit` (`./audit`), `crearReclamoGMSchema` (`./schemas`), `puedeTransicionar` + `ESTADO_META` (`./estados`), `buscarPolizas` + `Poliza` (`./polizas`), `getReclamo` (`./queries`), `getSupabase` (`@/lib/supabase/server`), `EstadoReclamo` (`./types`).
- Produces:
  - `buscarPolizasAction(identidad: string): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }>`
  - `crearReclamoGM(input: unknown): Promise<{ success: true; id: string } | { error: string }>`
  - `cambiarEstado(reclamoId: string, siguiente: EstadoReclamo): Promise<{ success: true } | { error: string }>`
  - `agregarNota(reclamoId: string, contenido: string): Promise<{ success: true } | { error: string }>`

- [ ] **Step 1: Implementar `actions.ts`**

Create `lib/reclamos/actions.ts`:
```ts
'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireReclamosPerms } from './guard'
import { logAudit } from './audit'
import { crearReclamoGMSchema } from './schemas'
import { puedeTransicionar, ESTADO_META } from './estados'
import { buscarPolizas, type Poliza } from './polizas'
import { getReclamo } from './queries'
import type { EstadoReclamo } from './types'

const revalidate = () => revalidatePath('/portales/reclamos', 'layout')

export async function buscarPolizasAction(
  identidad: string,
): Promise<{ ok: true; polizas: Poliza[] } | { ok: false; error: string }> {
  const { perms } = await requireReclamosPerms()
  if (!perms.canCreate) return { ok: false, error: 'No tienes permiso para crear reclamos' }
  return buscarPolizas(identidad)
}

export async function crearReclamoGM(
  input: unknown,
): Promise<{ success: true; id: string } | { error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canCreate) return { error: 'No tienes permiso para crear reclamos' }

  const parsed = crearReclamoGMSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }
  }
  const d = parsed.data

  const sb = getSupabase()
  const { data: reclamo, error } = await sb
    .from('reclamos')
    .insert({
      tipo_id: 'gastos_medicos',
      estado: 'nuevo',
      poliza_numero: d.poliza_numero,
      aseguradora: d.aseguradora,
      asegurado_nombre: d.asegurado_nombre,
      asegurado_identidad: d.asegurado_identidad,
      afectado_nombre: d.afectado_nombre,
      datos_tipo: d.datos_tipo,
      sf_sync_estado: 'pendiente',
      creado_por_email: email,
    })
    .select('id, numero')
    .single()

  if (error || !reclamo) return { error: error?.message ?? 'No se pudo crear el reclamo' }

  await sb.from('reclamo_notas').insert({
    reclamo_id: reclamo.id,
    autor_email: email,
    tipo: 'sistema',
    contenido: `Reclamo ${reclamo.numero} creado (Gastos Médicos). Pendiente de sincronizar con Salesforce.`,
  })
  await logAudit(email, 'crear', reclamo.id, { tipo: 'gastos_medicos', numero: reclamo.numero })
  revalidate()
  return { success: true, id: reclamo.id }
}

export async function cambiarEstado(
  reclamoId: string,
  siguiente: EstadoReclamo,
): Promise<{ success: true } | { error: string }> {
  const { email, perms, esAdmin } = await requireReclamosPerms()
  if (!perms.canEdit) return { error: 'No tienes permiso para cambiar el estado' }

  const reclamo = await getReclamo(reclamoId)
  if (!reclamo) return { error: 'Reclamo no encontrado' }

  if (!puedeTransicionar(reclamo.estado, siguiente, esAdmin)) {
    return { error: 'Transición de estado no permitida' }
  }

  const sb = getSupabase()
  const { error } = await sb
    .from('reclamos')
    .update({ estado: siguiente, updated_at: new Date().toISOString() })
    .eq('id', reclamoId)
  if (error) return { error: error.message }

  await sb.from('reclamo_notas').insert({
    reclamo_id: reclamoId,
    autor_email: email,
    tipo: 'cambio_estado',
    contenido: `Estado cambiado de "${ESTADO_META[reclamo.estado].label}" a "${ESTADO_META[siguiente].label}"`,
    estado_anterior: reclamo.estado,
    estado_nuevo: siguiente,
  })
  await logAudit(email, 'cambiar_estado', reclamoId, { de: reclamo.estado, a: siguiente })
  revalidate()
  return { success: true }
}

export async function agregarNota(
  reclamoId: string,
  contenido: string,
): Promise<{ success: true } | { error: string }> {
  const { email, perms } = await requireReclamosPerms()
  if (!perms.canEdit) return { error: 'No tienes permiso para agregar notas' }
  const texto = contenido.trim()
  if (!texto) return { error: 'La nota no puede estar vacía' }

  const sb = getSupabase()
  const { error } = await sb.from('reclamo_notas').insert({
    reclamo_id: reclamoId,
    autor_email: email,
    tipo: 'nota',
    contenido: texto,
  })
  if (error) return { error: error.message }
  await logAudit(email, 'nota', reclamoId)
  revalidate()
  return { success: true }
}
```

- [ ] **Step 2: Verificar typecheck**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos.

- [ ] **Step 3: Commit**

```bash
git add lib/reclamos/actions.ts
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): server actions (crear GM, cambiar estado, nota, buscar poliza)

Cada action re-valida permiso en servidor y audita en audit_log.

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 10: Tablero (`app/portales/reclamos/page.tsx` + `components/reclamos/tablero-view.tsx`)

**Files:**
- Modify: `app/portales/reclamos/page.tsx` (reemplaza el placeholder)
- Create: `components/reclamos/tablero-view.tsx`

**Interfaces:**
- Consumes: `getReclamos`, `getReclamoTipos` (`@/lib/reclamos/queries`); `requireReclamosPerms` (`@/lib/reclamos/guard`); `ESTADO_META` (`@/lib/reclamos/estados`); tipos de `@/lib/reclamos/types`.
- Produces: la vista del tablero. `TableroView` recibe `props: { reclamos: Reclamo[]; tipos: ReclamoTipo[]; canCreate: boolean }`.

**Patrón de referencia:** `components/it-manager/tickets-view.tsx` (tabs de filtro, tarjetas, colores, buscador). Copiar de ahí el patrón visual. Colores de estado: usar `ESTADO_META`. Colores por tipo: usar `tipo.color` mapeado a clases (ver `TIPO_COLOR` abajo).

- [ ] **Step 1: Escribir el server component del tablero**

Reemplazar el contenido de `app/portales/reclamos/page.tsx`:
```tsx
import Link from 'next/link'
import { getReclamos, getReclamoTipos } from '@/lib/reclamos/queries'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { TableroView } from '@/components/reclamos/tablero-view'

export default async function ReclamosPage() {
  const [reclamos, tipos, ctx] = await Promise.all([
    getReclamos(),
    getReclamoTipos(),
    requireReclamosPerms(),
  ])

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Reclamos</h1>
          <p className="text-gray-500 mt-1 text-sm">Todos los ramos — gastos médicos, autos, incendio, etc.</p>
        </div>
        {ctx.perms.canCreate && (
          <Link
            href="/portales/reclamos/nuevo"
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
          >
            + Nuevo reclamo
          </Link>
        )}
      </div>

      <TableroView reclamos={reclamos} tipos={tipos} canCreate={ctx.perms.canCreate} />
    </main>
  )
}
```

- [ ] **Step 2: Escribir la vista cliente del tablero**

Create `components/reclamos/tablero-view.tsx`:
```tsx
'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ESTADO_META } from '@/lib/reclamos/estados'
import type { Reclamo, ReclamoTipo, EstadoReclamo } from '@/lib/reclamos/types'

// Mapea el color del catálogo a clases de badge de tipo
const TIPO_COLOR: Record<string, string> = {
  teal:   'bg-teal-50 text-teal-700 border-teal-200',
  cyan:   'bg-cyan-50 text-cyan-700 border-cyan-200',
  blue:   'bg-blue-50 text-blue-700 border-blue-200',
  orange: 'bg-orange-50 text-orange-700 border-orange-200',
  purple: 'bg-purple-50 text-purple-700 border-purple-200',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  rose:   'bg-rose-50 text-rose-700 border-rose-200',
  gray:   'bg-gray-100 text-gray-600 border-gray-200',
}
const tipoColor = (c: string) => TIPO_COLOR[c] ?? TIPO_COLOR.gray

function diasDesde(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
}

const ESTADOS: EstadoReclamo[] = [
  'nuevo', 'documentacion_incompleta', 'en_proceso', 'enviado_aseguradora', 'aprobado', 'rechazado', 'pagado_cerrado',
]

interface Props {
  reclamos: Reclamo[]
  tipos: ReclamoTipo[]
  canCreate: boolean
}

export function TableroView({ reclamos, tipos }: Props) {
  const router = useRouter()
  const [tipoFiltro, setTipoFiltro] = useState<string>('todos')
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoReclamo | 'todos'>('todos')
  const [q, setQ] = useState('')

  const tipoById = Object.fromEntries(tipos.map(t => [t.id, t]))

  const filtrados = reclamos.filter(r => {
    const mTipo = tipoFiltro === 'todos' || r.tipo_id === tipoFiltro
    const mEstado = estadoFiltro === 'todos' || r.estado === estadoFiltro
    const texto = q.trim().toLowerCase()
    const mQ = !texto || [r.numero, r.asegurado_nombre, r.asegurado_identidad, r.poliza_numero, r.afectado_nombre]
      .some(v => (v ?? '').toLowerCase().includes(texto))
    return mTipo && mEstado && mQ
  })

  const contarTipo = (id: string) => (id === 'todos' ? reclamos.length : reclamos.filter(r => r.tipo_id === id).length)
  const contarEstado = (e: EstadoReclamo | 'todos') => (e === 'todos' ? reclamos.length : reclamos.filter(r => r.estado === e).length)

  return (
    <div>
      {/* Chips por tipo */}
      <div className="flex gap-2 mb-3 flex-wrap">
        <button
          onClick={() => setTipoFiltro('todos')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            tipoFiltro === 'todos' ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
          }`}
        >
          Todos
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600">{contarTipo('todos')}</span>
        </button>
        {tipos.map(t => {
          const active = tipoFiltro === t.id
          return (
            <button
              key={t.id}
              onClick={() => setTipoFiltro(t.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                active ? tipoColor(t.color) + ' ring-2 ring-offset-1 ring-current' : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400'
              }`}
            >
              <span>{t.emoji}</span>{t.nombre}
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/60">{contarTipo(t.id)}</span>
            </button>
          )
        })}
      </div>

      {/* Filtros por estado + buscador */}
      <div className="flex gap-2 mb-4 flex-wrap items-center">
        <button
          onClick={() => setEstadoFiltro('todos')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            estadoFiltro === 'todos' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'
          }`}
        >
          Todos los estados <span className="text-[10px]">({contarEstado('todos')})</span>
        </button>
        {ESTADOS.map(e => {
          const m = ESTADO_META[e]
          const active = estadoFiltro === e
          return (
            <button
              key={e}
              onClick={() => setEstadoFiltro(e)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                active ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-white' : m.dot}`} />
              {m.label}
              <span className="text-[10px]">({contarEstado(e)})</span>
            </button>
          )
        })}
        <input
          className="border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 bg-white w-56 ml-auto"
          placeholder="🔍 Buscar (número, asegurado, póliza...)"
          value={q}
          onChange={e => setQ(e.target.value)}
        />
      </div>

      {/* Tabla */}
      {filtrados.length === 0 ? (
        <div className="text-center py-20 text-gray-400">
          <p className="text-4xl mb-3 opacity-30">📄</p>
          <p className="text-sm">Sin reclamos {reclamos.length > 0 ? 'con estos filtros' : 'todavía'}</p>
        </div>
      ) : (
        <div className="overflow-x-auto bg-white border border-gray-100 rounded-2xl">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400 border-b border-gray-100">
                <th className="px-4 py-3 font-semibold">Número</th>
                <th className="px-4 py-3 font-semibold">Tipo</th>
                <th className="px-4 py-3 font-semibold">Asegurado</th>
                <th className="px-4 py-3 font-semibold">Póliza</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 font-semibold">Agente</th>
                <th className="px-4 py-3 font-semibold">Días</th>
                <th className="px-4 py-3 font-semibold">Sync</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.map(r => {
                const t = tipoById[r.tipo_id]
                const em = ESTADO_META[r.estado]
                return (
                  <tr
                    key={r.id}
                    onClick={() => router.push(`/portales/reclamos/${r.id}`)}
                    className="border-b border-gray-50 last:border-0 hover:bg-blue-50/40 cursor-pointer"
                  >
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-gray-700">{r.numero}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${tipoColor(t?.color ?? 'gray')}`}>
                        {t?.emoji} {t?.nombre ?? r.tipo_id}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-700">
                      {r.afectado_nombre || r.asegurado_nombre || '—'}
                      {r.asegurado_identidad && <span className="block text-[11px] text-gray-400">{r.asegurado_identidad}</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{r.poliza_numero || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${em.bg} ${em.color}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${em.dot}`} />{em.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{r.agente_email || <span className="text-gray-300">Sin asignar</span>}</td>
                    <td className="px-4 py-3 text-gray-500">{diasDesde(r.created_at)}d</td>
                    <td className="px-4 py-3">
                      {r.sf_sync_estado === 'sincronizado' ? <span title="Sincronizado">☁️</span>
                        : r.sf_sync_estado === 'error' ? <span title={r.sf_sync_error ?? 'Error de sincronización'}>⚠️</span>
                        : <span className="text-[11px] text-amber-600" title="Aún no sincronizado con Salesforce">pendiente</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Verificar build**

Run: `npm run build`
Expected: compila sin errores de tipo ni de lint que rompan el build.

- [ ] **Step 4: Commit**

```bash
git add app/portales/reclamos/page.tsx components/reclamos/tablero-view.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): tablero con filtros por tipo/estado y buscador

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 11: Asistente de alta GM (`app/portales/reclamos/nuevo/page.tsx` + `components/reclamos/nuevo-wizard.tsx`)

**Files:**
- Create: `app/portales/reclamos/nuevo/page.tsx`
- Create: `components/reclamos/nuevo-wizard.tsx`

**Interfaces:**
- Consumes: `requireReclamosPerms` (`@/lib/reclamos/guard`); `buscarPolizasAction`, `crearReclamoGM` (`@/lib/reclamos/actions`); `Poliza`, `PolizaDependiente` (`@/lib/reclamos/polizas`).
- Produces: el asistente de 3 pasos. `NuevoWizard` no recibe props (usa las actions directamente).

- [ ] **Step 1: Escribir el server component (guarda de permiso)**

Create `app/portales/reclamos/nuevo/page.tsx`:
```tsx
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { NuevoWizard } from '@/components/reclamos/nuevo-wizard'

export default async function NuevoReclamoPage() {
  const { perms } = await requireReclamosPerms()
  if (!perms.canCreate) redirect('/portales/reclamos')

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link href="/portales/reclamos" className="text-sm text-gray-500 hover:text-gray-700">← Volver al tablero</Link>
      <h1 className="text-2xl font-bold text-gray-900 mt-2 mb-6">Nuevo reclamo — Gastos Médicos</h1>
      <NuevoWizard />
    </main>
  )
}
```

- [ ] **Step 2: Escribir el asistente cliente**

Create `components/reclamos/nuevo-wizard.tsx`:
```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { buscarPolizasAction, crearReclamoGM } from '@/lib/reclamos/actions'
import type { Poliza, PolizaDependiente } from '@/lib/reclamos/polizas'

const INP = 'border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-full bg-white'

// Formatea a ####-####-##### mientras se escribe
function formatIdentidad(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 13)
  const p = [d.slice(0, 4), d.slice(4, 8), d.slice(8, 13)].filter(Boolean)
  return p.join('-')
}

interface Afectado { nombre: string; dependiente_id: string; certificado: string }

export function NuevoWizard() {
  const router = useRouter()
  const [paso, setPaso] = useState<1 | 2 | 3>(1)
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState('')

  // Paso 1
  const [identidad, setIdentidad] = useState('')
  const [polizas, setPolizas] = useState<Poliza[] | null>(null)
  const [poliza, setPoliza] = useState<Poliza | null>(null)
  const [afectado, setAfectado] = useState<Afectado | null>(null)

  // Paso 2
  const [diagnostico, setDiagnostico] = useState('')
  const [total, setTotal] = useState('')

  function buscar() {
    setError('')
    startTransition(async () => {
      const res = await buscarPolizasAction(identidad)
      if (!res.ok) { setError(res.error); setPolizas(null); return }
      setPolizas(res.polizas)
      if (res.polizas.length === 0) setError('No se encontraron pólizas para esa identidad.')
    })
  }

  function elegirTitular(p: Poliza) {
    setPoliza(p)
    setAfectado({ nombre: p.nombre_titular ?? '', dependiente_id: '', certificado: p.certificado ?? '' })
    setPaso(2)
  }
  function elegirDependiente(p: Poliza, dep: PolizaDependiente) {
    setPoliza(p)
    setAfectado({ nombre: dep.nombre, dependiente_id: dep.id, certificado: dep.certificado })
    setPaso(2)
  }

  function irAResumen() {
    setError('')
    if (!diagnostico.trim()) { setError('El diagnóstico es requerido'); return }
    const t = Number(total)
    if (!Number.isFinite(t) || t <= 0) { setError('El monto debe ser mayor a 0'); return }
    setPaso(3)
  }

  function crear() {
    if (!poliza || !afectado) return
    setError('')
    startTransition(async () => {
      const res = await crearReclamoGM({
        afectado_nombre: afectado.nombre,
        poliza_numero: poliza.numero_poliza ?? '',
        aseguradora: poliza.aseguradora ?? '',
        asegurado_nombre: poliza.nombre_titular ?? poliza.cliente_principal ?? '',
        asegurado_identidad: poliza.identidad ?? identidad,
        datos_tipo: {
          diagnostico: diagnostico.trim(),
          total: Number(total),
          detalle_id: poliza.detalle_id,
          dependiente_id: afectado.dependiente_id,
          certificado: afectado.certificado,
        },
      })
      if ('error' in res) { setError(res.error); return }
      router.push(`/portales/reclamos/${res.id}`)
    })
  }

  return (
    <div>
      {/* Indicador de pasos */}
      <div className="flex items-center gap-2 mb-6 text-xs font-medium">
        {[1, 2, 3].map(n => (
          <div key={n} className={`flex items-center gap-2 ${paso >= n ? 'text-blue-600' : 'text-gray-300'}`}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center border ${paso >= n ? 'border-blue-600 bg-blue-50' : 'border-gray-200'}`}>{n}</span>
            {n === 1 ? 'Póliza' : n === 2 ? 'Datos' : 'Resumen'}
            {n < 3 && <span className="w-8 h-px bg-gray-200" />}
          </div>
        ))}
      </div>

      {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4">❌ {error}</p>}

      {/* Paso 1 */}
      {paso === 1 && (
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">No. de identidad del titular</label>
            <div className="flex gap-2">
              <input
                className={INP}
                placeholder="Ej. 0801-1990-12345"
                inputMode="numeric"
                value={identidad}
                onChange={e => setIdentidad(formatIdentidad(e.target.value))}
                onKeyDown={e => { if (e.key === 'Enter') buscar() }}
              />
              <button onClick={buscar} disabled={isPending} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 rounded-lg disabled:opacity-50 whitespace-nowrap">
                {isPending ? 'Buscando...' : 'Buscar'}
              </button>
            </div>
          </div>

          {polizas && polizas.map((p, i) => (
            <div key={p.detalle_id || i} className="border border-gray-200 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <div>
                  <p className="font-semibold text-gray-800 text-sm">{p.poliza_maestra && p.poliza_maestra !== 'N/A' ? p.poliza_maestra : p.numero_poliza}</p>
                  <p className="text-xs text-gray-500">{p.aseguradora} · {p.ramo} · {p.estado}</p>
                </div>
                <span className="text-[11px] text-gray-500">{p.numero_poliza}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => elegirTitular(p)} className="text-xs font-medium px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100">
                  Reclamar titular: {p.nombre_titular}
                </button>
                {(p.dependientes ?? []).map(dep => (
                  <button key={dep.id} onClick={() => elegirDependiente(p, dep)} className="text-xs font-medium px-3 py-1.5 rounded-lg bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100">
                    <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${dep.estatus === 'Vigente' ? 'bg-green-500' : 'bg-red-500'}`} />
                    {dep.nombre} ({dep.parentesco})
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Paso 2 */}
      {paso === 2 && afectado && (
        <div className="space-y-4">
          <div className="bg-gray-50 border border-gray-100 rounded-lg p-3 text-sm">
            <p className="text-gray-700"><strong>Afectado:</strong> {afectado.nombre}</p>
            <p className="text-gray-500 text-xs">Póliza {poliza?.numero_poliza} · {poliza?.aseguradora}</p>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">Diagnóstico *</label>
            <input className={INP} list="diagnosticos-list" value={diagnostico} onChange={e => setDiagnostico(e.target.value)} placeholder="Ej. Rinitis" autoComplete="off" />
            <datalist id="diagnosticos-list">
              {['Tratamiento Dental','Embarazo','Rinitis','Astigmatismo','Control Niño Sano','Rinofaringitis','Miopia','Hipertensión Arterial','Caries','Hipotiroidismo','Tratamiento Medico','Dislipidemia','Bronquitis','Diabetes','Dermatitis','Lumbalgia','Rinitis Alergica','Dolor Abdominal','Faringitis','Cefalea','Gastritis','Control Prenatal','Reflujo','Otitis','COVID-19','Conjuntivitis','Gastroenteritis Aguda'].map(d => <option key={d} value={d} />)}
            </datalist>
          </div>
          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-500 block mb-1.5">Monto total facturado (L.) *</label>
            <input className={INP} type="number" step="0.01" min="0" value={total} onChange={e => setTotal(e.target.value)} placeholder="0.00" />
          </div>
          <div className="flex justify-between">
            <button onClick={() => setPaso(1)} className="text-sm text-gray-500 hover:text-gray-700 px-4 py-2">← Atrás</button>
            <button onClick={irAResumen} className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-5 py-2 rounded-lg">Continuar</button>
          </div>
        </div>
      )}

      {/* Paso 3 */}
      {paso === 3 && afectado && poliza && (
        <div className="space-y-4">
          <div className="bg-gray-50 border border-gray-100 rounded-lg p-4 text-sm space-y-1.5">
            <p className="text-gray-700"><strong>Tipo:</strong> 🏥 Gastos Médicos</p>
            <p className="text-gray-700"><strong>Afectado:</strong> {afectado.nombre}</p>
            <p className="text-gray-700"><strong>Póliza:</strong> {poliza.numero_poliza} · {poliza.aseguradora}</p>
            <p className="text-gray-700"><strong>Titular:</strong> {poliza.nombre_titular}</p>
            <p className="text-gray-700"><strong>Diagnóstico:</strong> {diagnostico}</p>
            <p className="text-gray-700"><strong>Monto:</strong> L. {Number(total).toLocaleString('es-HN', { minimumFractionDigits: 2 })}</p>
          </div>
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            El reclamo se guardará en el Hub como <strong>pendiente de sincronizar</strong> con Salesforce. La sincronización y los adjuntos se agregan en la siguiente versión.
          </p>
          <div className="flex justify-between">
            <button onClick={() => setPaso(2)} className="text-sm text-gray-500 hover:text-gray-700 px-4 py-2">← Atrás</button>
            <button onClick={crear} disabled={isPending} className="bg-green-600 hover:bg-green-700 text-white text-sm font-semibold px-5 py-2 rounded-lg disabled:opacity-50">
              {isPending ? 'Creando...' : 'Crear reclamo'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
```

- [ ] **Step 3: Verificar build**

Run: `npm run build`
Expected: compila sin errores.

- [ ] **Step 4: Commit**

```bash
git add app/portales/reclamos/nuevo/page.tsx components/reclamos/nuevo-wizard.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): asistente de alta de Gastos Medicos (3 pasos, captura local)

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 12: Detalle (`app/portales/reclamos/[id]/page.tsx` + `components/reclamos/detalle-view.tsx`)

**Files:**
- Create: `app/portales/reclamos/[id]/page.tsx`
- Create: `components/reclamos/detalle-view.tsx`

**Interfaces:**
- Consumes: `getReclamo`, `getReclamoNotas`, `getReclamoTipos` (`@/lib/reclamos/queries`); `requireReclamosPerms` (`@/lib/reclamos/guard`); `ESTADO_META`, `transicionesValidas` (`@/lib/reclamos/estados`); `cambiarEstado`, `agregarNota` (`@/lib/reclamos/actions`); tipos de `@/lib/reclamos/types`.
- Produces: `DetalleView` recibe `props: { reclamo: Reclamo; tipo: ReclamoTipo | null; notas: ReclamoNota[]; canEdit: boolean; esAdmin: boolean }`.

- [ ] **Step 1: Escribir el server component del detalle**

Create `app/portales/reclamos/[id]/page.tsx`:
```tsx
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { getReclamo, getReclamoNotas, getReclamoTipos } from '@/lib/reclamos/queries'
import { requireReclamosPerms } from '@/lib/reclamos/guard'
import { DetalleView } from '@/components/reclamos/detalle-view'

export default async function ReclamoDetallePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [reclamo, ctx] = await Promise.all([getReclamo(id), requireReclamosPerms()])
  if (!reclamo) notFound()

  const [notas, tipos] = await Promise.all([getReclamoNotas(id), getReclamoTipos()])
  const tipo = tipos.find(t => t.id === reclamo.tipo_id) ?? null

  return (
    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link href="/portales/reclamos" className="text-sm text-gray-500 hover:text-gray-700">← Volver al tablero</Link>
      <DetalleView reclamo={reclamo} tipo={tipo} notas={notas} canEdit={ctx.perms.canEdit} esAdmin={ctx.esAdmin} />
    </main>
  )
}
```

- [ ] **Step 2: Escribir la vista cliente del detalle**

Create `components/reclamos/detalle-view.tsx`:
```tsx
'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ESTADO_META, transicionesValidas } from '@/lib/reclamos/estados'
import { cambiarEstado, agregarNota } from '@/lib/reclamos/actions'
import type { Reclamo, ReclamoTipo, ReclamoNota, EstadoReclamo } from '@/lib/reclamos/types'

const NOTA_META: Record<ReclamoNota['tipo'], { icon: string; label: string }> = {
  nota:          { icon: '💬', label: 'Nota' },
  cambio_estado: { icon: '🔄', label: 'Cambio de estado' },
  sistema:       { icon: '⚙️', label: 'Sistema' },
}

function fecha(iso: string) {
  return new Date(iso).toLocaleString('es-HN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

interface Props {
  reclamo: Reclamo
  tipo: ReclamoTipo | null
  notas: ReclamoNota[]
  canEdit: boolean
  esAdmin: boolean
}

export function DetalleView({ reclamo, tipo, notas, canEdit, esAdmin }: Props) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const [nota, setNota] = useState('')

  const em = ESTADO_META[reclamo.estado]
  const siguientes = transicionesValidas(reclamo.estado, esAdmin)
  const datos = reclamo.datos_tipo as { diagnostico?: string; total?: number }

  function cambiar(siguiente: EstadoReclamo) {
    setError('')
    startTransition(async () => {
      const res = await cambiarEstado(reclamo.id, siguiente)
      if ('error' in res) { setError(res.error); return }
      router.refresh()
    })
  }

  function enviarNota() {
    if (!nota.trim()) return
    setError('')
    startTransition(async () => {
      const res = await agregarNota(reclamo.id, nota.trim())
      if ('error' in res) { setError(res.error); return }
      setNota('')
      router.refresh()
    })
  }

  return (
    <div className="mt-3">
      {/* Cabecera */}
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-sm font-semibold text-gray-700">{reclamo.numero}</span>
            {tipo && <span className="text-xs text-gray-500">{tipo.emoji} {tipo.nombre}</span>}
          </div>
          <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border ${em.bg} ${em.color}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${em.dot}`} />{em.label}
          </span>
        </div>
        {reclamo.sf_sync_estado === 'pendiente' && (
          <span className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5">Pendiente de Salesforce</span>
        )}
      </div>

      {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4">❌ {error}</p>}

      {/* Cambiar estado */}
      {canEdit && siguientes.length > 0 && (
        <div className="flex gap-2 flex-wrap mb-6">
          {siguientes.map(s => (
            <button key={s} onClick={() => cambiar(s)} disabled={isPending}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50">
              → {ESTADO_META[s].label}
            </button>
          ))}
        </div>
      )}

      {/* Datos */}
      <div className="grid grid-cols-2 gap-3 mb-6">
        <Campo label="Afectado">{reclamo.afectado_nombre || '—'}</Campo>
        <Campo label="Titular / asegurado">{reclamo.asegurado_nombre || '—'}</Campo>
        <Campo label="Identidad">{reclamo.asegurado_identidad || '—'}</Campo>
        <Campo label="Póliza">{reclamo.poliza_numero || '—'}</Campo>
        <Campo label="Aseguradora">{reclamo.aseguradora || '—'}</Campo>
        <Campo label="Diagnóstico">{datos.diagnostico ?? '—'}</Campo>
        <Campo label="Monto facturado">{typeof datos.total === 'number' ? `L. ${datos.total.toLocaleString('es-HN', { minimumFractionDigits: 2 })}` : '—'}</Campo>
      </div>

      {/* Bitácora */}
      <h2 className="text-sm font-bold text-gray-700 mb-3">Bitácora</h2>
      {canEdit && (
        <div className="flex gap-2 mb-4">
          <input className="border border-gray-200 rounded-lg px-3 py-2 text-sm w-full bg-white outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            placeholder="Agregar una nota..." value={nota} onChange={e => setNota(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') enviarNota() }} />
          <button onClick={enviarNota} disabled={!nota.trim() || isPending}
            className="bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 rounded-lg disabled:opacity-40 whitespace-nowrap">Agregar</button>
        </div>
      )}
      <div className="space-y-3">
        {notas.length === 0 ? (
          <p className="text-sm text-gray-400">Sin movimientos todavía.</p>
        ) : notas.map(n => {
          const meta = NOTA_META[n.tipo]
          return (
            <div key={n.id} className="flex gap-3">
              <span className="text-lg leading-none mt-0.5">{meta.icon}</span>
              <div className="flex-1 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-xs font-semibold text-gray-700">{n.autor_email || 'Sistema'}</span>
                  <span className="text-[10px] text-gray-400">{fecha(n.created_at)}</span>
                </div>
                <p className="text-sm text-gray-700 whitespace-pre-wrap">{n.contenido}</p>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-gray-50 rounded-lg p-3 border border-gray-100">
      <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1">{label}</p>
      <div className="text-sm text-gray-800">{children}</div>
    </div>
  )
}
```

- [ ] **Step 3: Verificar build**

Run: `npm run build`
Expected: compila sin errores.

- [ ] **Step 4: Commit**

```bash
git add "app/portales/reclamos/[id]/page.tsx" components/reclamos/detalle-view.tsx
git -c user.name="MPL Soporte Tecnico" -c user.email="soportetecnico@mpl.hn" commit -m "feat(reclamos): detalle con datos, cambio de estado y bitacora

Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>"
```

---

### Task 13: Verificación end-to-end y despliegue

**Files:** ninguno (verificación).

- [ ] **Step 1: Correr tests y build**

Run:
```bash
npm test && npm run build
```
Expected: tests en verde y build exitoso.

- [ ] **Step 2: Verificación manual local**

Con `npm run dev` y sesión iniciada (correo @mpl.hn con acceso a `reclamos` como agente o admin):
1. Ir a `/portales/reclamos` → ver el tablero vacío con los 7 chips de tipo y los 7 de estado.
2. Clic en **+ Nuevo reclamo** → buscar una identidad real (formato `0000-0000-00000`) → elegir póliza → elegir titular o dependiente.
3. Llenar Diagnóstico y Monto → Continuar → Resumen → **Crear reclamo**.
4. Confirmar redirección al detalle; el reclamo muestra estado **Nuevo** y sync **Pendiente de Salesforce**; hay una nota de sistema en la bitácora.
5. Cambiar estado (ej. → En proceso) → aparece en la bitácora como cambio de estado.
6. Agregar una nota → aparece en la bitácora.
7. Volver al tablero → el reclamo aparece con su tipo, estado y "días".
8. Verificar en `audit_log` (SQL) que se registraron `crear`, `cambiar_estado` y `nota` con `modulo='reclamos'`.
9. Con un usuario **viewer**: no debe verse el botón "+ Nuevo reclamo" ni los de cambio de estado/nota; entrar directo a `/portales/reclamos/nuevo` debe redirigir al tablero.

- [ ] **Step 3: Correr la migración en la Supabase de la nube**

En el SQL Editor de supabase.com (proyecto `mssdtyludtbjdijexunr`), pegar y correr el contenido de `supabase/migrations/20260720000000_reclamos_incremento1.sql`. Verificar `select count(*) from reclamo_tipos;` = 7.

- [ ] **Step 4: Agregar la variable de entorno en Vercel**

Run:
```bash
printf '%s' "https://webhook.mplasesores.com/webhook/consultar-polizas" | vercel env add CONSULTAR_POLIZAS_URL production
printf '%s' "https://webhook.mplasesores.com/webhook/consultar-polizas" | vercel env add CONSULTAR_POLIZAS_URL preview
```
Expected: `✓ Added` en ambos entornos.

- [ ] **Step 5: Desplegar**

Push a `main` (auto-deploy) o `vercel deploy --prod --yes`. Verificar en producción que el tablero carga y se puede crear un reclamo GM de prueba de punta a punta; luego eliminar/limpiar los datos de prueba.

---

## Notas finales

- **Incremento 2 (siguiente plan):** relevamiento de los otros 6 tipos, workflow n8n `crear-reclamo` + sincronización a Salesforce (Case, RecordType `012o0000000424bAAA`, claves `Diagnostico`/`total`/`dependienteid`/`iddetalle`) + reintentos, adjuntos a Supabase Storage, "Ver en Salesforce", y limpieza de adjuntos a 30 días.
- El campo `agente_email` (asignación) queda en el modelo pero su UI de asignación es del incremento 2; en este incremento siempre va nulo.
