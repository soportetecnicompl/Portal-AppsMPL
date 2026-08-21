# Guardrail de último super administrador — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restaurar el super admin de `soportetecnico@mpl.hn` y hacer imposible que el portal vuelva a quedarse sin ningún super administrador activo.

**Architecture:** Tres capas sobre el mismo invariante ("siempre ≥ 1 super admin activo"): un trigger `before update or delete` en `portal_users` que es la garantía real (cubre incluso el SQL Editor), una comprobación en las Server Actions que devuelve un mensaje en español antes de llegar a la BD, y los toggles de la UI deshabilitados con explicación. La lógica de decisión vive en una función pura testeable, `quitariaElUltimoSuperAdmin`.

**Tech Stack:** Next.js 16 App Router, Server Actions, Supabase (Postgres 17, acceso solo con `service_role`), vitest, zod no aplica aquí.

**Spec:** `docs/superpowers/specs/2026-08-21-it-manager-mejoras-design.md` (Parte A)

## Global Constraints

- Todo el texto de interfaz y los mensajes de error, **en español**.
- Supabase se accede solo server-side con `service_role`; no reintroducir grants a `anon`/`authenticated` (migración `20260820000000_seguridad_revocar_anon.sql`).
- "Super admin activo" = `is_super_admin = true AND active = true`.
- El trigger solo bloquea cuando la fila afectada **era** un super admin activo y **deja de serlo**. Un estado con cero super admins no debe bloquear ediciones no relacionadas (si no, el sistema queda trabado).
- Migraciones en `supabase/migrations/` con nombre `YYYYMMDDHHMMSS_*.sql`, idempotentes, aplicadas **a mano** en el SQL Editor de Supabase: el proyecto no está conectado al MCP de esta sesión.
- Tests con vitest: `npx vitest run <ruta>`.
- Tokens del design system (`brand-*`, `ink-*`, `error-*`, `warning-*`), nunca colores crudos de Tailwind.

---

### Task 1: Función pura `quitariaElUltimoSuperAdmin`

**Files:**
- Create: `lib/portal-admin/super-admin.ts`
- Test: `lib/portal-admin/super-admin.test.ts`

**Interfaces:**
- Consumes: `PortalUser` de `lib/portal-admin/types.ts` (campos `id`, `is_super_admin`, `active`).
- Produces:
  - `type UsuarioMinimo = Pick<PortalUser, 'id' | 'is_super_admin' | 'active'>`
  - `type CambioUsuario = { is_super_admin?: boolean; active?: boolean; eliminar?: boolean }`
  - `quitariaElUltimoSuperAdmin(usuarios: UsuarioMinimo[], userId: string, cambio: CambioUsuario): boolean`
  - `MENSAJE_ULTIMO_SUPER_ADMIN: string`
  - `esUltimoSuperAdminActivo(usuarios: UsuarioMinimo[], userId: string): boolean`

- [ ] **Step 1: Write the failing test**

`lib/portal-admin/super-admin.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { quitariaElUltimoSuperAdmin, esUltimoSuperAdminActivo } from './super-admin'

const sa     = { id: 'sa',    is_super_admin: true,  active: true  }
const sa2    = { id: 'sa2',   is_super_admin: true,  active: true  }
const saOff  = { id: 'saOff', is_super_admin: true,  active: false }
const normal = { id: 'n',     is_super_admin: false, active: true  }

describe('quitariaElUltimoSuperAdmin', () => {
  it('bloquea quitar el flag al único super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { is_super_admin: false })).toBe(true)
  })

  it('bloquea desactivar al único super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { active: false })).toBe(true)
  })

  it('bloquea eliminar al único super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { eliminar: true })).toBe(true)
  })

  it('permite quitar el flag si queda otro super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, sa2], 'sa', { is_super_admin: false })).toBe(false)
  })

  it('no cuenta a un super admin inactivo como respaldo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, saOff], 'sa', { is_super_admin: false })).toBe(true)
  })

  it('permite cambios que no tocan el estado de super admin activo', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', {})).toBe(false)
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'sa', { is_super_admin: true, active: true })).toBe(false)
  })

  it('no bloquea cambios sobre usuarios que no son super admin activos', () => {
    expect(quitariaElUltimoSuperAdmin([sa, normal], 'n', { eliminar: true })).toBe(false)
    expect(quitariaElUltimoSuperAdmin([saOff, normal], 'saOff', { eliminar: true })).toBe(false)
  })

  it('no bloquea nada si el usuario no existe en la lista', () => {
    expect(quitariaElUltimoSuperAdmin([sa], 'fantasma', { eliminar: true })).toBe(false)
  })

  it('con cero super admins activos no bloquea ediciones ajenas', () => {
    expect(quitariaElUltimoSuperAdmin([saOff, normal], 'n', { active: false })).toBe(false)
  })
})

describe('esUltimoSuperAdminActivo', () => {
  it('es cierto para el único super admin activo', () => {
    expect(esUltimoSuperAdminActivo([sa, normal], 'sa')).toBe(true)
  })

  it('es falso cuando hay dos super admins activos', () => {
    expect(esUltimoSuperAdminActivo([sa, sa2], 'sa')).toBe(false)
  })

  it('es falso para quien no es super admin activo', () => {
    expect(esUltimoSuperAdminActivo([sa, saOff], 'saOff')).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/portal-admin/super-admin.test.ts`
Expected: FAIL — `Failed to resolve import "./super-admin"`

- [ ] **Step 3: Write minimal implementation**

`lib/portal-admin/super-admin.ts`:

```ts
import type { PortalUser } from './types'

export type UsuarioMinimo = Pick<PortalUser, 'id' | 'is_super_admin' | 'active'>

export type CambioUsuario = {
  is_super_admin?: boolean
  active?: boolean
  eliminar?: boolean
}

export const MENSAJE_ULTIMO_SUPER_ADMIN =
  'Debe quedar al menos un super administrador activo. Otorga super admin a otro usuario antes de quitarlo aquí.'

function esSuperAdminActivo(u: UsuarioMinimo): boolean {
  return u.is_super_admin && u.active
}

/**
 * ¿El cambio dejaría el portal sin ningún super administrador activo?
 *
 * Solo devuelve true cuando la fila afectada ERA un super admin activo y deja
 * de serlo, y no queda ningún otro. Un portal que ya está en cero super admins
 * no bloquea ediciones ajenas: si no, el sistema quedaría trabado sin salida.
 */
export function quitariaElUltimoSuperAdmin(
  usuarios: UsuarioMinimo[],
  userId: string,
  cambio: CambioUsuario,
): boolean {
  const objetivo = usuarios.find(u => u.id === userId)
  if (!objetivo || !esSuperAdminActivo(objetivo)) return false

  const seguiraSiendoSuperAdmin = cambio.eliminar
    ? false
    : (cambio.is_super_admin ?? objetivo.is_super_admin) && (cambio.active ?? objetivo.active)
  if (seguiraSiendoSuperAdmin) return false

  const otros = usuarios.filter(u => u.id !== userId && esSuperAdminActivo(u))
  return otros.length === 0
}

/** ¿Es este usuario el único super administrador activo que queda? */
export function esUltimoSuperAdminActivo(usuarios: UsuarioMinimo[], userId: string): boolean {
  return quitariaElUltimoSuperAdmin(usuarios, userId, { is_super_admin: false })
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/portal-admin/super-admin.test.ts`
Expected: PASS (12 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/portal-admin/super-admin.ts lib/portal-admin/super-admin.test.ts
git commit -m "feat(admin): helper puro para el invariante de ultimo super admin"
```

---

### Task 2: Migración — restaurar el super admin y proteger al último

**Files:**
- Create: `supabase/migrations/20260821000000_super_admin_guardrail.sql`

**Interfaces:**
- Consumes: tabla `portal_users` (`supabase/migrations/20240110000000_portal_users.sql`).
- Produces: función `portal_users_proteger_ultimo_super_admin()` y trigger `portal_users_ultimo_super_admin`. El `raise exception` usa errcode `P0001`, que `lib/it-manager/errores.ts` (plan de IT Manager) propaga tal cual al usuario.

- [ ] **Step 1: Escribir la migración**

`supabase/migrations/20260821000000_super_admin_guardrail.sql`:

```sql
-- Invariante del portal: siempre debe haber al menos un super administrador
-- activo. El 2026-08-21 se quitó el flag a soportetecnico@mpl.hn y el portal
-- quedó sin ninguno: como /portales/admin y requireSuperAdmin() lo exigen,
-- nadie podía volver a otorgarlo desde la app. Único camino de vuelta: SQL.
--
-- Esta migración (a) restaura el super admin y (b) hace imposible repetirlo.
-- Es idempotente: se puede correr más de una vez.

begin;

-- 1) Restaurar el super admin de servicio.
insert into portal_users (email, full_name, is_super_admin, active)
values ('soportetecnico@mpl.hn', 'Soporte Técnico MPL', true, true)
on conflict (email) do update
  set is_super_admin = true,
      active         = true;

-- 2) Guardia real del invariante. Vive en la BD, no en la app, para que también
--    cubra las escrituras hechas a mano desde el SQL Editor o por otra app con
--    service_role.
--
--    Solo bloquea cuando la fila afectada ERA super admin activo y deja de
--    serlo (por UPDATE o DELETE) y no queda ningún otro. Si el portal ya
--    estuviera en cero super admins, no estorba a ediciones ajenas: de lo
--    contrario quedaría trabado sin salida.
create or replace function portal_users_proteger_ultimo_super_admin()
returns trigger
language plpgsql
as $$
declare
  otros integer;
begin
  if not (old.is_super_admin and old.active) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_op = 'UPDATE' and new.is_super_admin and new.active then
    return new;
  end if;

  select count(*) into otros
  from portal_users
  where id <> old.id
    and is_super_admin
    and active;

  if otros = 0 then
    raise exception
      'Debe quedar al menos un super administrador activo. Otorga super admin a otro usuario antes de quitarlo aquí.';
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists portal_users_ultimo_super_admin on portal_users;
create trigger portal_users_ultimo_super_admin
  before update or delete on portal_users
  for each row execute function portal_users_proteger_ultimo_super_admin();

commit;
```

- [ ] **Step 2: Verificar la sintaxis sin base de datos**

No hay Postgres local en este entorno y el proyecto de Supabase no está
conectado al MCP de esta sesión, así que la verificación es por lectura:

Run: `grep -c "tg_op" supabase/migrations/20260821000000_super_admin_guardrail.sql`
Expected: `3` (una comprobación por rama de retorno más la del UPDATE)

Revisar a ojo: `$$ ... $$` balanceado, `begin;`/`commit;` presentes, y que
ninguna rama del `plpgsql` se quede sin `return`.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20260821000000_super_admin_guardrail.sql
git commit -m "feat(admin): migracion que restaura y protege al ultimo super admin"
```

- [ ] **Step 4: Aplicarla en Supabase (acción del usuario)**

Esto lo corre el usuario en Supabase → SQL Editor → New query, pegando el
archivo completo. Después, verificación:

```sql
select email, is_super_admin, active from portal_users where is_super_admin;
```

Esperado: al menos una fila, `soportetecnico@mpl.hn` con `true, true`.

Y la prueba del guardrail (debe fallar con el mensaje en español):

```sql
update portal_users set is_super_admin = false where email = 'soportetecnico@mpl.hn';
```

---

### Task 3: Bloqueo en las Server Actions

**Files:**
- Modify: `lib/portal-admin/actions.ts:24-47` (`updatePortalUser`, `deletePortalUser`)

**Interfaces:**
- Consumes: `quitariaElUltimoSuperAdmin`, `MENSAJE_ULTIMO_SUPER_ADMIN` de `lib/portal-admin/super-admin.ts`; `getPortalUsers` de `lib/portal-admin/queries.ts`.
- Produces: nada nuevo; mismas firmas.

- [ ] **Step 1: Añadir los imports**

En `lib/portal-admin/actions.ts`, junto a los imports existentes:

```ts
import { getPortalUsers, countUsersWithRole } from './queries'
import { quitariaElUltimoSuperAdmin, MENSAJE_ULTIMO_SUPER_ADMIN } from './super-admin'
```

(La línea 4 actual es `import { countUsersWithRole } from './queries'` — se
sustituye por la de arriba.)

- [ ] **Step 2: Guardar `updatePortalUser`**

Reemplazar el cuerpo de `updatePortalUser` (líneas 24-38) por:

```ts
export async function updatePortalUser(id: string, data: Partial<{
  full_name: string
  is_super_admin: boolean
  active: boolean
}>) {
  await requireSuperAdmin()

  // El invariante lo garantiza un trigger en la BD; esto es para que la UI
  // reciba un mensaje claro en vez de un error de Postgres.
  if (data.is_super_admin === false || data.active === false) {
    const usuarios = await getPortalUsers()
    if (quitariaElUltimoSuperAdmin(usuarios, id, data)) {
      return { error: MENSAJE_ULTIMO_SUPER_ADMIN }
    }
  }

  const sb = getSupabase()
  const { error } = await sb
    .from('portal_users')
    .update({ ...data, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}
```

- [ ] **Step 3: Guardar `deletePortalUser`**

Reemplazar el cuerpo de `deletePortalUser` (líneas 40-47) por:

```ts
export async function deletePortalUser(id: string) {
  await requireSuperAdmin()

  const usuarios = await getPortalUsers()
  if (quitariaElUltimoSuperAdmin(usuarios, id, { eliminar: true })) {
    return { error: MENSAJE_ULTIMO_SUPER_ADMIN }
  }

  const sb = getSupabase()
  const { error } = await sb.from('portal_users').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidate()
  return { success: true }
}
```

- [ ] **Step 4: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sin errores nuevos en `lib/portal-admin/actions.ts`

- [ ] **Step 5: Commit**

```bash
git add lib/portal-admin/actions.ts
git commit -m "feat(admin): las actions rechazan quitar al ultimo super admin"
```

---

### Task 4: UI — toggles deshabilitados con explicación

**Files:**
- Modify: `components/portal-admin/users-view.tsx` (componente `UserDetail`, toggles de la línea ~207-218; y el `PortalAdminUsersView` que lo renderiza)

**Interfaces:**
- Consumes: `esUltimoSuperAdminActivo` de `lib/portal-admin/super-admin.ts`.
- Produces: prop nueva `esUltimoSuperAdmin: boolean` en `UserDetail`.

- [ ] **Step 1: Importar el helper**

En el bloque de imports de `components/portal-admin/users-view.tsx`:

```ts
import { esUltimoSuperAdminActivo } from '@/lib/portal-admin/super-admin'
```

- [ ] **Step 2: Pasar la prop desde el padre**

En el componente principal, donde se renderiza `<UserDetail user={selected} ... />`,
añadir:

```tsx
esUltimoSuperAdmin={esUltimoSuperAdminActivo(users, selected.id)}
```

- [ ] **Step 3: Aceptar la prop y deshabilitar los toggles**

En la firma de `UserDetail` añadir `esUltimoSuperAdmin: boolean` y sustituir el
bloque de toggles por:

```tsx
{/* Toggles */}
<div className="flex gap-3">
  <Toggle
    label="Activo"
    value={user.active}
    onClick={() => handleToggleProp('active', user.active)}
    disabled={isPending || esUltimoSuperAdmin}
    onColor="bg-success-150"
  />
  <Toggle
    label="Super Admin"
    value={user.is_super_admin}
    onClick={() => handleToggleProp('is_super_admin', user.is_super_admin)}
    disabled={isPending || esUltimoSuperAdmin}
    onColor="bg-error-150"
  />
</div>
{esUltimoSuperAdmin && (
  <p className="mt-2 flex items-center gap-1.5 text-xs text-warning-150 font-medium">
    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" strokeWidth={2} aria-hidden />
    Es el único super administrador activo. Otorga super admin a otro usuario
    antes de quitárselo o desactivarlo.
  </p>
)}
```

(`AlertCircle` ya está importado de `lucide-react` en este archivo.)

- [ ] **Step 4: Deshabilitar también el botón de eliminar de la lista**

En la lista izquierda, el botón de la `X` que llama a `handleDelete(u)` pasa a:

```tsx
<button
  onClick={e => { e.stopPropagation(); handleDelete(u) }}
  disabled={isPending || esUltimoSuperAdminActivo(users, u.id)}
  className="text-ink-40 hover:text-error-100 transition-colors disabled:opacity-30 disabled:hover:text-ink-40"
  title={esUltimoSuperAdminActivo(users, u.id)
    ? 'No se puede eliminar: es el único super administrador activo'
    : 'Eliminar usuario'}
>
  <X className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />
</button>
```

- [ ] **Step 5: Verificar el build**

Run: `npx tsc --noEmit`
Expected: sin errores

- [ ] **Step 6: Commit**

```bash
git add components/portal-admin/users-view.tsx
git commit -m "feat(admin): la UI impide quedarse sin super admin y lo explica"
```

---

## Verificación final

- [ ] `npx vitest run lib/portal-admin/super-admin.test.ts` → 12 pasan
- [ ] `npx tsc --noEmit` → limpio
- [ ] `npm run build` → compila
- [ ] El usuario aplica `20260821000000_super_admin_guardrail.sql` en Supabase y
      confirma que `select email, is_super_admin, active from portal_users where
      is_super_admin;` devuelve `soportetecnico@mpl.hn`
- [ ] El usuario confirma que el `update` de prueba del Task 2 Step 4 falla con
      el mensaje en español
