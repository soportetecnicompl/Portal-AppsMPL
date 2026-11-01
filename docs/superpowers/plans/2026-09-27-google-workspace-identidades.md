# Google Workspace en IT Manager — Incremento 1 (identidades)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que IT Manager pueda dar de alta, suspender, resetear la contraseña y generar códigos de respaldo de las cuentas de Google Workspace de cada empresa del grupo, y mostrar qué cuentas ya no corresponden a nadie.

**Architecture:** Una sola service account de Google Cloud, autorizada por delegación de todo el dominio en cada tenant, que se hace pasar por un admin distinto según la empresa del empleado (`google_tenants`). Un módulo nuevo `lib/google/` con la credencial y las llamadas REST —todo lo que decide es puro y tiene tests; lo que hace IO se prueba con `fetch` mockeado— y Server Actions en `lib/it-manager/google-actions.ts` que pasan por el guard del portal y registran en `activity_log`.

**Tech Stack:** Next.js 16 (App Router, Server Actions), TypeScript, zod 4, Supabase (service role), vitest, `google-auth-library` (dependencia nueva), Admin SDK Directory API v1, Enterprise License Manager API v1.

**Spec:** `docs/superpowers/specs/2026-09-26-google-workspace-it-manager-design.md`

## Global Constraints

- **Español** en toda la interfaz, los mensajes de error y los comentarios de código.
- **Única dependencia nueva: `google-auth-library`.** No instalar el paquete `googleapis` — arrastra el cliente generado de cientos de APIs a un bundle serverless.
- **Exactamente tres scopes**, ninguno más: `https://www.googleapis.com/auth/admin.directory.user`, `https://www.googleapis.com/auth/admin.directory.user.security`, `https://www.googleapis.com/auth/apps.licensing`.
- **La contraseña temporal no se persiste en ninguna parte:** ni en la base, ni en `activity_log`, ni en un `console.log`. Vuelve una sola vez en la respuesta de la Server Action.
- **Toda escritura sobre una cuenta que ya existe** (suspender, reactivar, resetear, códigos, cerrar sesiones) lee el usuario primero y se rechaza si `isAdmin` o `isDelegatedAdmin`. El alta no aplica.
- **Toda acción registra en `activity_log`** con `actor_email` de la sesión y `empresa_id` **de la fila del empleado afectado**, no del ámbito activo.
- **Eliminar cuentas de Google está fuera de alcance.** La baja es suspensión.
- **La llave privada vive solo en Vercel y `.env.local`.** Nunca en la base, nunca en el repo, nunca en un log.
- Fechas en **UTC / ISO**; el servidor de Vercel no corre en hora de Honduras.
- Tests en `lib/**/*.test.ts` (entorno `node` por defecto); los de componentes declaran `// @vitest-environment jsdom` por archivo.
- Verificación de cada tarea: `npx vitest run <archivo>`. Antes de cerrar la rama: `npm test` completo y `npm run lint`.

> **Línea base conocida:** `npm test` en `main` da **1724 pasan / 4 fallan**. Los 4 son de `lib/rrhh/edicion.test.ts` y son preexistentes. Cualquier otro fallo es tuyo.

## Review Focus

1. **Empresa sin fila en `google_tenants`.** Es el estado inicial de todas: la ficha del empleado tiene que cargar igual y decir "esta empresa no tiene Workspace conectado", nunca romper. → test en Task 11.
2. **Google no responde (timeout, 500, red caída).** La ficha del empleado tiene que renderizar completa igual; el panel de Google muestra "no se pudo consultar" con reintentar. → test en Task 11.
3. **Más de 500 cuentas en un tenant.** `users.list` pagina; si se lee una sola página, el panel de huérfanos inventa "empleados sin cuenta" que sí la tienen. → test en Task 4.
4. **Empleado con `email` vacío.** Ninguna acción sobre cuenta existente puede armar `/users/` con la cadena vacía y pegarle a un endpoint de listado por accidente. → test en Task 8.
5. **`GOOGLE_SA_PRIVATE_KEY` ausente o con los `\n` sin escapar.** Tiene que dar un mensaje accionable, no un error de firma criptográfica que no explica nada. → test en Task 3.

---

## Estructura de archivos

**Crear:**

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/20260927000000_google_workspace.sql` | `google_tenants` y `google_cuentas_esperadas` |
| `lib/google/tipos.ts` | Tipos compartidos del módulo |
| `lib/google/errores.ts` + test | Traducir el error de Google al español |
| `lib/google/llave.ts` + test | Normalizar la llave privada del entorno |
| `lib/google/cliente.ts` + test | Token por tenant, con caché en memoria |
| `lib/google/directorio.ts` + test | Las llamadas REST al Admin SDK |
| `lib/google/correo.ts` + test | Proponer `nombre.apellido@dominio` |
| `lib/google/contrasena.ts` + test | Generar la contraseña temporal |
| `lib/google/permisos.ts` + test | Qué puede hacer cada rol |
| `lib/google/tenants.ts` | Leer `google_tenants` (IO fino) |
| `lib/google/licencias.ts` + test | `listForProduct` con caché |
| `lib/google/cruce.ts` + test | Las tres listas de huérfanos |
| `lib/it-manager/google-actions.ts` + test | Las Server Actions |
| `lib/it-manager/google-guard.ts` | `requireAccionGoogle` |
| `app/api/it-manager/google/usuario/route.ts` | Estado vivo de una cuenta |
| `app/portales/it-manager/google/page.tsx` | Panel de huérfanos |
| `components/it-manager/google/panel-cuenta.tsx` + test | El estado de la cuenta en la ficha |
| `components/it-manager/google/acciones-cuenta.tsx` + test | Los botones y el secreto de una sola vez |
| `components/it-manager/google/huerfanos-view.tsx` | La vista del panel de huérfanos |
| `docs/google-workspace-configuracion.md` | Los pasos manuales de §4.4 del spec |

**Modificar:**

| Archivo | Cambio |
|---|---|
| `package.json` | `google-auth-library` |
| `lib/it-manager/types.ts` | Seis valores nuevos en `ActivityType` |
| `components/it-manager/sidebar.tsx:36-42` | Enlace "Google Workspace" en Reportes |
| `components/it-manager/employees-view.tsx` | Montar `<PanelCuentaGoogle>` en la ficha |

---

### Task 1: La migración y el mapeo empresa → tenant

**Files:**
- Create: `supabase/migrations/20260927000000_google_workspace.sql`
- Create: `lib/google/tipos.ts`
- Create: `lib/google/tenants.ts`
- Modify: `lib/it-manager/types.ts` (el bloque `ActivityType`, líneas 8-28)

**Interfaces:**
- Consumes: `rrhh_empresas(id)`, `getSupabase()` de `@/lib/supabase/server`
- Produces: `TenantGoogle`, `UsuarioGoogle`, `AsignacionLicencia` (tipos); `tenantDeEmpresa(empresaId): Promise<TenantGoogle | null>`; `tenantsDeEmpresas(empresaIds: string[]): Promise<TenantGoogle[]>`

- [ ] **Step 1: Verificar si `activity_log.type` tiene un CHECK que haya que extender**

Correr en el SQL Editor de Supabase (el MCP no alcanza este proyecto `mssdtyludtbjdijexunr`):

```sql
select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'activity_log'::regclass and contype = 'c';
```

Si aparece un CHECK que enumera los valores de `type`, hay que extenderlo en la migración del Step 2. Si no aparece nada, la columna es texto libre y no hay nada que hacer.

- [ ] **Step 2: Escribir la migración**

```sql
-- Google Workspace en IT Manager, Incremento 1.
-- Ver docs/superpowers/specs/2026-09-26-google-workspace-it-manager-design.md §4.2

create table if not exists google_tenants (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null unique references rrhh_empresas(id),
  dominio         text not null,
  admin_subject   text not null,
  ou_por_defecto  text not null default '/',
  activo          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table google_tenants is
  'Mapeo empresa -> tenant de Google Workspace. Una empresa sin fila acá simplemente no tiene la integración: no es un error.';
comment on column google_tenants.admin_subject is
  'Correo del admin que la service account se hace pasar en ese tenant. No es una credencial, pero sí el nivel de privilegio con el que actúa el portal.';

-- Cuentas que existen en Google y NO corresponden a un empleado a propósito:
-- buzones compartidos, cuentas de servicio, alias. Marcarlas las saca del panel.
create table if not exists google_cuentas_esperadas (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id),
  correo      text not null,
  motivo      text not null default '',
  actor_email text not null default '',
  created_at  timestamptz not null default now(),
  unique (empresa_id, correo)
);

create index if not exists idx_google_cuentas_esperadas_empresa
  on google_cuentas_esperadas (empresa_id);
```

- [ ] **Step 3: Probarla con Docker Postgres, no leyéndola**

```bash
docker run --rm -d --name pg-google -e POSTGRES_PASSWORD=x -p 55432:5432 postgres:16
```

Cargar un fixture mínimo (`rrhh_empresas` con dos filas), correr la migración **tres veces seguidas** —tiene que ser idempotente por los `if not exists`— y probar el camino de datos sucios: insertar dos filas de `google_cuentas_esperadas` con el mismo `(empresa_id, correo)` y confirmar que la segunda falla por el `unique`. Bajar el contenedor al terminar.

- [ ] **Step 4: Agregar los tipos**

Crear `lib/google/tipos.ts`:

```ts
/** Una empresa y su tenant de Google Workspace. Fila de `google_tenants`. */
export interface TenantGoogle {
  id: string
  empresa_id: string
  dominio: string
  admin_subject: string
  ou_por_defecto: string
  activo: boolean
}

/**
 * Un usuario del Admin SDK, recortado a lo que el portal usa.
 *
 * `lastLoginTime` vuelve como '1970-01-01T00:00:00.000Z' cuando la persona nunca inició sesión:
 * nunca se muestra crudo, pasa por `ultimoAccesoReal` (lib/google/cruce.ts).
 */
export interface UsuarioGoogle {
  primaryEmail: string
  name: { givenName: string; familyName: string; fullName?: string }
  suspended: boolean
  isAdmin: boolean
  isDelegatedAdmin: boolean
  isEnrolledIn2Sv: boolean
  lastLoginTime: string
  orgUnitPath: string
  creationTime: string
}

/** Una asignación de licencia del Enterprise License Manager. */
export interface AsignacionLicencia {
  userId: string
  productId: string
  skuId: string
  skuName: string
}

/** Las acciones que el portal puede hacer sobre Google. Ver lib/google/permisos.ts. */
export type AccionGoogle =
  | 'ver'
  | 'alta'
  | 'suspender'
  | 'reactivar'
  | 'resetear'
  | 'codigos'
  | 'cerrar_sesiones'
```

- [ ] **Step 5: Agregar los tipos de actividad**

En `lib/it-manager/types.ts`, al final de la unión `ActivityType`:

```ts
  | 'google_user_create'
  | 'google_user_suspend'
  | 'google_user_restore'
  | 'google_password_reset'
  | 'google_codes_generate'
  | 'google_signout'
```

- [ ] **Step 6: Escribir el lector de tenants**

Crear `lib/google/tenants.ts`:

```ts
import 'server-only'
import { getSupabase } from '@/lib/supabase/server'
import type { TenantGoogle } from './tipos'

const COLUMNAS = 'id,empresa_id,dominio,admin_subject,ou_por_defecto,activo'

/**
 * El tenant de una empresa, o `null`.
 *
 * `null` NO es un error: es "esta empresa no tiene Workspace conectado", que es el estado inicial
 * de todas. Quien llama decide qué mostrar; acá no se lanza.
 */
export async function tenantDeEmpresa(empresaId: string): Promise<TenantGoogle | null> {
  const db = getSupabase()
  const { data } = await db
    .from('google_tenants')
    .select(COLUMNAS)
    .eq('empresa_id', empresaId)
    .eq('activo', true)
    .maybeSingle()
  return (data as TenantGoogle | null) ?? null
}

/** Los tenants de un conjunto de empresas, para el panel de huérfanos en consolidado. */
export async function tenantsDeEmpresas(empresaIds: string[]): Promise<TenantGoogle[]> {
  if (empresaIds.length === 0) return []
  const db = getSupabase()
  const { data } = await db
    .from('google_tenants')
    .select(COLUMNAS)
    .in('empresa_id', empresaIds)
    .eq('activo', true)
  return (data as TenantGoogle[] | null) ?? []
}
```

> No lleva tests: es IO fino sin decisiones, igual que `lib/it-manager/queries.ts`. Lo que decide vive en los módulos puros de las tareas siguientes.

- [ ] **Step 7: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sin errores.

- [ ] **Step 8: Commit**

```bash
git add supabase/migrations/20260927000000_google_workspace.sql lib/google/tipos.ts lib/google/tenants.ts lib/it-manager/types.ts
git commit -m "feat(google): tablas google_tenants y cuentas esperadas, tipos y lector de tenants"
```

---

### Task 2: Traducir los errores de Google al español

**Files:**
- Create: `lib/google/errores.ts`
- Test: `lib/google/errores.test.ts`

**Interfaces:**
- Consumes: nada
- Produces: `interface FalloGoogle { status: number; razon: string; mensaje: string }`; `traducirError(fallo: FalloGoogle, dominio: string): string`; `leerFallo(status: number, cuerpo: unknown): FalloGoogle`

- [ ] **Step 1: Escribir los tests que fallan**

Crear `lib/google/errores.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { traducirError, leerFallo } from './errores'

describe('traducirError', () => {
  it('el 409 de duplicado nombra el dominio', () => {
    const msg = traducirError({ status: 409, razon: 'duplicate', mensaje: 'Entity already exists.' }, 'mpl.hn')
    expect(msg).toBe('Ya existe una cuenta con ese correo en mpl.hn')
  })

  it('el 403 manda a revisar la delegación', () => {
    const msg = traducirError({ status: 403, razon: 'forbidden', mensaje: 'Not Authorized' }, 'aisa.hn')
    expect(msg).toContain('aisa.hn')
    expect(msg).toContain('delegación')
  })

  it('el 404 dice que la cuenta no existe', () => {
    expect(traducirError({ status: 404, razon: 'notFound', mensaje: 'Resource Not Found' }, 'mpl.hn'))
      .toBe('Esa cuenta no existe en mpl.hn')
  })

  it('el 400 de contraseña inválida habla de la política del dominio', () => {
    expect(traducirError({ status: 400, razon: 'invalid', mensaje: 'Invalid Input: password' }, 'mpl.hn'))
      .toBe('La contraseña no cumple la política del dominio')
  })

  it('el 412 apunta a que falta la verificación en dos pasos', () => {
    const msg = traducirError({ status: 412, razon: 'conditionNotMet', mensaje: 'User is not enrolled in 2sv' }, 'mpl.hn')
    expect(msg).toContain('verificación en dos pasos')
  })

  // La fila que más importa: un error desconocido NO se traga.
  it('un error desconocido muestra el código y el texto crudo de Google', () => {
    expect(traducirError({ status: 503, razon: 'backendError', mensaje: 'Backend Error' }, 'mpl.hn'))
      .toBe('Google respondió 503: Backend Error')
  })

  it('un error desconocido sin mensaje igual muestra el código', () => {
    expect(traducirError({ status: 500, razon: '', mensaje: '' }, 'mpl.hn'))
      .toBe('Google respondió 500: sin detalle')
  })
})

describe('leerFallo', () => {
  it('saca la razón del primer error del cuerpo de Google', () => {
    const cuerpo = { error: { code: 409, message: 'Entity already exists.', errors: [{ reason: 'duplicate' }] } }
    expect(leerFallo(409, cuerpo)).toEqual({ status: 409, razon: 'duplicate', mensaje: 'Entity already exists.' })
  })

  it('sobrevive a un cuerpo que no es el que Google documenta', () => {
    expect(leerFallo(502, '<html>bad gateway</html>')).toEqual({ status: 502, razon: '', mensaje: '' })
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/errores.test.ts`
Expected: FAIL — "Failed to resolve import './errores'"

- [ ] **Step 3: Implementar**

Crear `lib/google/errores.ts`:

```ts
/**
 * Traduce lo que devuelve Google a algo que le sirva a quien está mirando la pantalla.
 *
 * Módulo PURO. La regla que lo gobierna está en la última rama: un error desconocido NUNCA se
 * traga. El texto crudo de Google es peor que un mensaje lindo, pero infinitamente mejor que
 * "ocurrió un error" — al menos se puede buscar.
 */

export interface FalloGoogle {
  status: number
  /** `error.errors[0].reason` del cuerpo de Google. '' si no vino. */
  razon: string
  mensaje: string
}

/** Extrae el fallo del cuerpo de una respuesta de error, sin confiar en su forma. */
export function leerFallo(status: number, cuerpo: unknown): FalloGoogle {
  const e = (cuerpo as { error?: { message?: string; errors?: { reason?: string }[] } })?.error
  return {
    status,
    razon: e?.errors?.[0]?.reason ?? '',
    mensaje: e?.message ?? '',
  }
}

export function traducirError(fallo: FalloGoogle, dominio: string): string {
  const { status, razon, mensaje } = fallo

  if (status === 409 || razon === 'duplicate') {
    return `Ya existe una cuenta con ese correo en ${dominio}`
  }
  if (status === 401 || status === 403) {
    return `La cuenta de servicio no está autorizada en ${dominio}. Revisá la delegación de todo el dominio en la consola de ese tenant.`
  }
  if (status === 404) {
    return `Esa cuenta no existe en ${dominio}`
  }
  if (status === 412 || /2sv|two.step/i.test(mensaje)) {
    return 'Esa persona todavía no activó la verificación en dos pasos, así que Google no puede generarle códigos de respaldo.'
  }
  if (status === 400 && /password/i.test(mensaje)) {
    return 'La contraseña no cumple la política del dominio'
  }

  return `Google respondió ${status}: ${mensaje || 'sin detalle'}`
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/google/errores.test.ts`
Expected: PASS (9 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/google/errores.ts lib/google/errores.test.ts
git commit -m "feat(google): traduccion de los errores de Google al espanol"
```

---

### Task 3: La llave privada y el token por tenant

**Files:**
- Create: `lib/google/llave.ts`
- Create: `lib/google/cliente.ts`
- Test: `lib/google/llave.test.ts`
- Test: `lib/google/cliente.test.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `TenantGoogle` de `./tipos`
- Produces: `normalizarLlavePrivada(bruta: string | undefined): string`; `SCOPES: readonly string[]`; `tokenVigente(entrada: EntradaCache | undefined, ahora: number): string | null`; `tokenPara(tenant: TenantGoogle): Promise<string>`; `limpiarCacheDeTokens(): void`

- [ ] **Step 1: Instalar la dependencia**

```bash
npm install google-auth-library
```

- [ ] **Step 2: Escribir los tests de la llave**

Crear `lib/google/llave.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { normalizarLlavePrivada } from './llave'

const CUERPO = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ'
const PEM = `-----BEGIN PRIVATE KEY-----\n${CUERPO}\n-----END PRIVATE KEY-----\n`

describe('normalizarLlavePrivada', () => {
  it('convierte los \\n escapados que deja una variable de entorno', () => {
    const escapada = PEM.replace(/\n/g, '\\n')
    expect(normalizarLlavePrivada(escapada)).toBe(PEM)
  })

  it('deja intacta una llave que ya tiene saltos de línea reales', () => {
    expect(normalizarLlavePrivada(PEM)).toBe(PEM)
  })

  it('quita las comillas con que algunos paneles envuelven el valor', () => {
    expect(normalizarLlavePrivada(`"${PEM.replace(/\n/g, '\\n')}"`)).toBe(PEM)
  })

  it('sin variable, el mensaje dice qué falta y dónde', () => {
    expect(() => normalizarLlavePrivada(undefined)).toThrowError(/GOOGLE_SA_PRIVATE_KEY/)
  })

  it('con la variable vacía, también', () => {
    expect(() => normalizarLlavePrivada('   ')).toThrowError(/GOOGLE_SA_PRIVATE_KEY/)
  })

  // Sin esto, una llave mal pegada revienta adentro de la firma criptográfica con un error
  // que no menciona ni la variable ni Google.
  it('una llave que no es PEM falla con un mensaje accionable, no en la firma', () => {
    expect(() => normalizarLlavePrivada('esto-no-es-una-llave')).toThrowError(/BEGIN PRIVATE KEY/)
  })
})
```

- [ ] **Step 3: Correr y ver que fallan**

Run: `npx vitest run lib/google/llave.test.ts`
Expected: FAIL — no existe `./llave`

- [ ] **Step 4: Implementar la llave**

Crear `lib/google/llave.ts`:

```ts
/**
 * La llave privada de la service account, sacada del entorno.
 *
 * Existe como módulo aparte y con tests por un motivo concreto: una llave PEM guardada en una
 * variable de entorno llega con los saltos de línea escapados como `\n` literales, y si se firma
 * con eso el error que sale es de la capa criptográfica y no menciona ni la variable ni Google.
 * Es el tropiezo clásico de esta integración.
 */

const MARCA = '-----BEGIN PRIVATE KEY-----'

export function normalizarLlavePrivada(bruta: string | undefined): string {
  const valor = bruta?.trim()
  if (!valor) {
    throw new Error(
      'Falta GOOGLE_SA_PRIVATE_KEY. Cargala en Vercel y en .env.local con la llave de la service account.',
    )
  }

  // Algunos paneles envuelven el valor en comillas al pegarlo.
  const sinComillas = valor.replace(/^"(.*)"$/s, '$1')
  const conSaltos = sinComillas.replace(/\\n/g, '\n')

  if (!conSaltos.includes(MARCA)) {
    throw new Error(
      `GOOGLE_SA_PRIVATE_KEY no parece una llave PEM: no contiene "${MARCA}". Pegá el campo private_key del JSON de la service account, completo.`,
    )
  }

  return conSaltos
}

/**
 * Los únicos tres scopes que el portal pide. Ver §4.3 del diseño.
 *
 * Agregar uno acá no alcanza: hay que autorizarlo además en la consola de CADA tenant. Y esa
 * fricción es deseable — un scope que no está autorizado es una acción que la llave no puede
 * hacer ni aunque el código lo intente.
 */
export const SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.user',
  'https://www.googleapis.com/auth/admin.directory.user.security',
  'https://www.googleapis.com/auth/apps.licensing',
] as const
```

- [ ] **Step 5: Correr y ver que pasan**

Run: `npx vitest run lib/google/llave.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 6: Escribir los tests del cliente**

Crear `lib/google/cliente.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { TenantGoogle } from './tipos'

const autorizar = vi.fn()
vi.mock('google-auth-library', () => ({
  JWT: class {
    constructor(public opciones: unknown) {}
    authorize = autorizar
  },
}))

import { tokenVigente, tokenPara, limpiarCacheDeTokens } from './cliente'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

describe('tokenVigente', () => {
  it('sin entrada en caché, no hay token', () => {
    expect(tokenVigente(undefined, 1_000)).toBeNull()
  })

  it('con un token que vence dentro de mucho, lo reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 1_000_000 }, 1_000)).toBe('abc')
  })

  it('con un token ya vencido, no lo reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 500 }, 1_000)).toBeNull()
  })

  // El margen evita el token que vence en pleno vuelo de la petición.
  it('con un token que vence en 30 segundos, lo descarta por el margen', () => {
    expect(tokenVigente({ token: 'abc', expira: 30_000 }, 0)).toBeNull()
  })

  it('con un token que vence en 5 minutos, lo reusa', () => {
    expect(tokenVigente({ token: 'abc', expira: 300_000 }, 0)).toBe('abc')
  })
})

describe('tokenPara', () => {
  beforeEach(() => {
    limpiarCacheDeTokens()
    autorizar.mockReset()
    process.env.GOOGLE_SA_EMAIL = 'portal@proyecto.iam.gserviceaccount.com'
    process.env.GOOGLE_SA_PRIVATE_KEY =
      '-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBg\\n-----END PRIVATE KEY-----\\n'
  })

  it('pide el token una sola vez y reusa el cacheado', async () => {
    autorizar.mockResolvedValue({ access_token: 'tok-1', expiry_date: Date.now() + 3_600_000 })

    expect(await tokenPara(TENANT)).toBe('tok-1')
    expect(await tokenPara(TENANT)).toBe('tok-1')
    expect(autorizar).toHaveBeenCalledTimes(1)
  })

  it('cachea por admin_subject: otro tenant pide su propio token', async () => {
    autorizar
      .mockResolvedValueOnce({ access_token: 'tok-mpl', expiry_date: Date.now() + 3_600_000 })
      .mockResolvedValueOnce({ access_token: 'tok-aisa', expiry_date: Date.now() + 3_600_000 })

    expect(await tokenPara(TENANT)).toBe('tok-mpl')
    expect(await tokenPara({ ...TENANT, admin_subject: 'servicios@aisa.hn', dominio: 'aisa.hn' }))
      .toBe('tok-aisa')
    expect(autorizar).toHaveBeenCalledTimes(2)
  })

  it('si Google no devuelve token, falla con un mensaje que nombra el dominio', async () => {
    autorizar.mockResolvedValue({ access_token: undefined, expiry_date: undefined })
    await expect(tokenPara(TENANT)).rejects.toThrowError(/mpl\.hn/)
  })
})
```

- [ ] **Step 7: Correr y ver que fallan**

Run: `npx vitest run lib/google/cliente.test.ts`
Expected: FAIL — no existe `./cliente`

- [ ] **Step 8: Implementar el cliente**

Crear `lib/google/cliente.ts`:

```ts
import 'server-only'
import { JWT } from 'google-auth-library'
import { normalizarLlavePrivada, SCOPES } from './llave'
import type { TenantGoogle } from './tipos'

/**
 * El token de acceso de un tenant.
 *
 * Una sola service account sirve a todos los tenants: lo que cambia entre uno y otro es a QUIÉN se
 * hace pasar (`subject`), y el token que sale solo sirve para ese dominio. Por eso la caché se
 * indexa por `admin_subject` y no por empresa.
 */

export interface EntradaCache {
  token: string
  /** Epoch en milisegundos. */
  expira: number
}

/** Margen de seguridad: un token que vence en menos de un minuto no se reusa. */
const MARGEN_MS = 60_000

const cache = new Map<string, EntradaCache>()

/** Decide si un token cacheado todavía sirve. Puro, para poder probar el margen. */
export function tokenVigente(entrada: EntradaCache | undefined, ahora: number): string | null {
  if (!entrada) return null
  return entrada.expira - ahora > MARGEN_MS ? entrada.token : null
}

/** Solo para los tests: vacía la caché entre casos. */
export function limpiarCacheDeTokens(): void {
  cache.clear()
}

export async function tokenPara(tenant: TenantGoogle): Promise<string> {
  const vigente = tokenVigente(cache.get(tenant.admin_subject), Date.now())
  if (vigente) return vigente

  const correo = process.env.GOOGLE_SA_EMAIL?.trim()
  if (!correo) {
    throw new Error('Falta GOOGLE_SA_EMAIL. Cargala en Vercel y en .env.local.')
  }

  const jwt = new JWT({
    email: correo,
    key: normalizarLlavePrivada(process.env.GOOGLE_SA_PRIVATE_KEY),
    scopes: [...SCOPES],
    subject: tenant.admin_subject,
  })

  const { access_token, expiry_date } = await jwt.authorize()
  if (!access_token) {
    throw new Error(
      `Google no devolvió un token para ${tenant.dominio}. Verificá que ${tenant.admin_subject} sea admin de ese dominio y que la delegación esté autorizada.`,
    )
  }

  cache.set(tenant.admin_subject, {
    token: access_token,
    expira: expiry_date ?? Date.now() + 3_600_000,
  })
  return access_token
}
```

- [ ] **Step 9: Correr y ver que pasan**

Run: `npx vitest run lib/google/cliente.test.ts lib/google/llave.test.ts`
Expected: PASS (14 tests)

- [ ] **Step 10: Commit**

```bash
git add package.json package-lock.json lib/google/llave.ts lib/google/llave.test.ts lib/google/cliente.ts lib/google/cliente.test.ts
git commit -m "feat(google): llave privada normalizada y token por tenant con cache"
```

---

### Task 4: Las llamadas al Admin SDK

**Files:**
- Create: `lib/google/directorio.ts`
- Test: `lib/google/directorio.test.ts`

**Interfaces:**
- Consumes: `tokenPara` de `./cliente`, `leerFallo`/`traducirError` de `./errores`, `TenantGoogle`/`UsuarioGoogle` de `./tipos`
- Produces: `crearUsuario(t, datos): Promise<UsuarioGoogle>`; `obtenerUsuario(t, correo): Promise<UsuarioGoogle | null>`; `listarUsuarios(t): Promise<UsuarioGoogle[]>`; `actualizarUsuario(t, correo, cambios): Promise<UsuarioGoogle>`; `generarCodigos(t, correo): Promise<string[]>`; `cerrarSesiones(t, correo): Promise<void>`; `ErrorGoogle` (clase)

- [ ] **Step 1: Escribir los tests**

Crear `lib/google/directorio.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import {
  crearUsuario, obtenerUsuario, listarUsuarios, actualizarUsuario,
  generarCodigos, cerrarSesiones, ErrorGoogle,
} from './directorio'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const usuario = (correo: string) => ({
  primaryEmail: correo,
  name: { givenName: 'Ana', familyName: 'Paz' },
  suspended: false, isAdmin: false, isDelegatedAdmin: false, isEnrolledIn2Sv: true,
  lastLoginTime: '2026-09-01T12:00:00.000Z', orgUnitPath: '/', creationTime: '2025-01-01T00:00:00.000Z',
})

const ok = (cuerpo: unknown) =>
  ({ ok: true, status: 200, json: async () => cuerpo }) as unknown as Response

const falla = (status: number, cuerpo: unknown) =>
  ({ ok: false, status, json: async () => cuerpo }) as unknown as Response

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('obtenerUsuario', () => {
  it('pega al endpoint del usuario con el token en la cabecera', async () => {
    fetchMock.mockResolvedValue(ok(usuario('ana.paz@mpl.hn')))

    const u = await obtenerUsuario(TENANT, 'ana.paz@mpl.hn')

    expect(u?.primaryEmail).toBe('ana.paz@mpl.hn')
    const [url, opciones] = fetchMock.mock.calls[0]
    expect(url).toBe('https://admin.googleapis.com/admin/directory/v1/users/ana.paz%40mpl.hn')
    expect((opciones as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok-1' })
  })

  // Buscar una cuenta que no existe es la operación normal de la ficha, no un error.
  it('devuelve null en 404 en vez de lanzar', async () => {
    fetchMock.mockResolvedValue(falla(404, { error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] } }))
    expect(await obtenerUsuario(TENANT, 'nadie@mpl.hn')).toBeNull()
  })

  it('un 403 sí lanza, con el mensaje traducido', async () => {
    fetchMock.mockResolvedValue(falla(403, { error: { code: 403, message: 'Not Authorized', errors: [{ reason: 'forbidden' }] } }))
    await expect(obtenerUsuario(TENANT, 'ana.paz@mpl.hn')).rejects.toThrowError(/delegación/)
  })
})

describe('listarUsuarios', () => {
  // Review Focus 3: un tenant con más de 500 cuentas.
  it('pagina hasta agotar nextPageToken', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ users: [usuario('a@mpl.hn')], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(ok({ users: [usuario('b@mpl.hn')], nextPageToken: 'p3' }))
      .mockResolvedValueOnce(ok({ users: [usuario('c@mpl.hn')] }))

    const todos = await listarUsuarios(TENANT)

    expect(todos.map(u => u.primaryEmail)).toEqual(['a@mpl.hn', 'b@mpl.hn', 'c@mpl.hn'])
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls[1][0]).toContain('pageToken=p2')
  })

  it('usa customer=my_customer para abarcar los dominios secundarios del tenant', async () => {
    fetchMock.mockResolvedValue(ok({ users: [] }))
    await listarUsuarios(TENANT)
    expect(fetchMock.mock.calls[0][0]).toContain('customer=my_customer')
  })

  it('un tenant sin cuentas devuelve lista vacía, no undefined', async () => {
    fetchMock.mockResolvedValue(ok({}))
    expect(await listarUsuarios(TENANT)).toEqual([])
  })
})

describe('crearUsuario', () => {
  it('manda POST con nombre, correo, contraseña y cambio obligatorio', async () => {
    fetchMock.mockResolvedValue(ok(usuario('ana.paz@mpl.hn')))

    await crearUsuario(TENANT, {
      correo: 'ana.paz@mpl.hn', nombre: 'Ana', apellido: 'Paz',
      contrasena: 'Temporal-123', ou: '/Personal',
    })

    const [url, opciones] = fetchMock.mock.calls[0]
    expect(url).toBe('https://admin.googleapis.com/admin/directory/v1/users')
    const init = opciones as RequestInit
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({
      primaryEmail: 'ana.paz@mpl.hn',
      name: { givenName: 'Ana', familyName: 'Paz' },
      password: 'Temporal-123',
      changePasswordAtNextLogin: true,
      orgUnitPath: '/Personal',
    })
  })

  it('el 409 de duplicado sale traducido', async () => {
    fetchMock.mockResolvedValue(falla(409, { error: { code: 409, message: 'Entity already exists.', errors: [{ reason: 'duplicate' }] } }))
    await expect(crearUsuario(TENANT, {
      correo: 'ana.paz@mpl.hn', nombre: 'Ana', apellido: 'Paz', contrasena: 'x', ou: '/',
    })).rejects.toThrowError('Ya existe una cuenta con ese correo en mpl.hn')
  })
})

describe('actualizarUsuario', () => {
  it('manda PATCH solo con lo que cambia', async () => {
    fetchMock.mockResolvedValue(ok(usuario('ana.paz@mpl.hn')))
    await actualizarUsuario(TENANT, 'ana.paz@mpl.hn', { suspended: true })

    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body as string)).toEqual({ suspended: true })
  })
})

describe('generarCodigos', () => {
  it('genera y después lee los códigos', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({}))
      .mockResolvedValueOnce(ok({ items: [{ verificationCode: '11111111' }, { verificationCode: '22222222' }] }))

    expect(await generarCodigos(TENANT, 'ana.paz@mpl.hn')).toEqual(['11111111', '22222222'])
    expect(fetchMock.mock.calls[0][0]).toContain('/verificationCodes/generate')
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/verificationCodes$/)
  })

  it('sin 2FA, el error llega traducido', async () => {
    fetchMock.mockResolvedValueOnce(falla(412, { error: { code: 412, message: 'User is not enrolled in 2sv', errors: [{ reason: 'conditionNotMet' }] } }))
    await expect(generarCodigos(TENANT, 'ana.paz@mpl.hn')).rejects.toThrowError(/verificación en dos pasos/)
  })
})

describe('cerrarSesiones', () => {
  it('manda POST a signOut', async () => {
    fetchMock.mockResolvedValue(ok({}))
    await cerrarSesiones(TENANT, 'ana.paz@mpl.hn')
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/signOut$/)
  })
})

describe('ErrorGoogle', () => {
  it('conserva el status para que quien llama pueda decidir', async () => {
    fetchMock.mockResolvedValue(falla(500, { error: { code: 500, message: 'Boom' } }))
    const error = await crearUsuario(TENANT, {
      correo: 'x@mpl.hn', nombre: 'X', apellido: 'Y', contrasena: 'z', ou: '/',
    }).catch(e => e)
    expect(error).toBeInstanceOf(ErrorGoogle)
    expect((error as ErrorGoogle).status).toBe(500)
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/directorio.test.ts`
Expected: FAIL — no existe `./directorio`

- [ ] **Step 3: Implementar**

Crear `lib/google/directorio.ts`:

```ts
import 'server-only'
import { tokenPara } from './cliente'
import { leerFallo, traducirError } from './errores'
import type { TenantGoogle, UsuarioGoogle } from './tipos'

const BASE = 'https://admin.googleapis.com/admin/directory/v1'

/** Un fallo de Google ya traducido, que conserva el status para quien quiera decidir con él. */
export class ErrorGoogle extends Error {
  constructor(public readonly status: number, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorGoogle'
  }
}

async function pedir<T>(
  tenant: TenantGoogle,
  ruta: string,
  init: RequestInit = {},
): Promise<T> {
  const token = await tokenPara(tenant)
  const respuesta = await fetch(`${BASE}${ruta}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })

  if (!respuesta.ok) {
    const cuerpo = await respuesta.json().catch(() => null)
    const fallo = leerFallo(respuesta.status, cuerpo)
    throw new ErrorGoogle(respuesta.status, traducirError(fallo, tenant.dominio))
  }

  return (await respuesta.json().catch(() => ({}))) as T
}

/** El correo va en la ruta: hay que escaparlo o la arroba rompe la URL. */
const ruta = (correo: string) => `/users/${encodeURIComponent(correo)}`

export interface DatosAlta {
  correo: string
  nombre: string
  apellido: string
  contrasena: string
  ou: string
}

export async function crearUsuario(tenant: TenantGoogle, datos: DatosAlta): Promise<UsuarioGoogle> {
  return pedir<UsuarioGoogle>(tenant, '/users', {
    method: 'POST',
    body: JSON.stringify({
      primaryEmail: datos.correo,
      name: { givenName: datos.nombre, familyName: datos.apellido },
      password: datos.contrasena,
      changePasswordAtNextLogin: true,
      orgUnitPath: datos.ou,
    }),
  })
}

/**
 * La cuenta, o `null` si no existe.
 *
 * El 404 no se propaga como error porque preguntar por una cuenta que no existe es la operación
 * NORMAL de la ficha del empleado: así es como se sabe que falta darla de alta.
 */
export async function obtenerUsuario(
  tenant: TenantGoogle,
  correo: string,
): Promise<UsuarioGoogle | null> {
  try {
    return await pedir<UsuarioGoogle>(tenant, ruta(correo))
  } catch (e) {
    if (e instanceof ErrorGoogle && e.status === 404) return null
    throw e
  }
}

/**
 * Todas las cuentas del tenant.
 *
 * `customer=my_customer` lo resuelve Google a partir del admin impersonado: así no hace falta
 * guardar el customer ID de cada tenant, y la lista incluye los dominios secundarios si los hay.
 *
 * Pagina hasta agotar `nextPageToken`. Leer una sola página haría que el panel de huérfanos
 * reporte como "empleado sin cuenta" a gente que sí la tiene.
 */
export async function listarUsuarios(tenant: TenantGoogle): Promise<UsuarioGoogle[]> {
  const todos: UsuarioGoogle[] = []
  let pageToken: string | undefined

  do {
    const params = new URLSearchParams({ customer: 'my_customer', maxResults: '500' })
    if (pageToken) params.set('pageToken', pageToken)

    const pagina = await pedir<{ users?: UsuarioGoogle[]; nextPageToken?: string }>(
      tenant,
      `/users?${params}`,
    )
    todos.push(...(pagina.users ?? []))
    pageToken = pagina.nextPageToken
  } while (pageToken)

  return todos
}

export type CambiosUsuario = Partial<{
  suspended: boolean
  password: string
  changePasswordAtNextLogin: boolean
}>

export async function actualizarUsuario(
  tenant: TenantGoogle,
  correo: string,
  cambios: CambiosUsuario,
): Promise<UsuarioGoogle> {
  return pedir<UsuarioGoogle>(tenant, ruta(correo), {
    method: 'PATCH',
    body: JSON.stringify(cambios),
  })
}

/**
 * Diez códigos de respaldo nuevos. INVALIDA los anteriores: hay que avisarlo en la pantalla
 * antes de apretar, porque si la persona los tenía guardados dejan de servir.
 */
export async function generarCodigos(tenant: TenantGoogle, correo: string): Promise<string[]> {
  await pedir(tenant, `${ruta(correo)}/verificationCodes/generate`, { method: 'POST' })
  const lista = await pedir<{ items?: { verificationCode: string }[] }>(
    tenant,
    `${ruta(correo)}/verificationCodes`,
  )
  return (lista.items ?? []).map(i => i.verificationCode)
}

export async function cerrarSesiones(tenant: TenantGoogle, correo: string): Promise<void> {
  await pedir(tenant, `${ruta(correo)}/signOut`, { method: 'POST' })
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/google/directorio.test.ts`
Expected: PASS (13 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/google/directorio.ts lib/google/directorio.test.ts
git commit -m "feat(google): llamadas al Admin SDK con paginacion y errores traducidos"
```

---

### Task 5: Proponer el correo y generar la contraseña

**Files:**
- Create: `lib/google/correo.ts`
- Create: `lib/google/contrasena.ts`
- Test: `lib/google/correo.test.ts`
- Test: `lib/google/contrasena.test.ts`

**Interfaces:**
- Consumes: nada
- Produces: `proponerCorreo(nombre: string, apellido: string, dominio: string): string`; `generarContrasena(): string`; `ALFABETO: string`

- [ ] **Step 1: Escribir los tests del correo**

Crear `lib/google/correo.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { proponerCorreo } from './correo'

describe('proponerCorreo', () => {
  it('arma nombre.apellido en minúsculas', () => {
    expect(proponerCorreo('Ana', 'Paz', 'mpl.hn')).toBe('ana.paz@mpl.hn')
  })

  it('quita las tildes', () => {
    expect(proponerCorreo('José', 'Martínez', 'mpl.hn')).toBe('jose.martinez@mpl.hn')
  })

  it('la eñe se vuelve n', () => {
    expect(proponerCorreo('Begoña', 'Muñoz', 'mpl.hn')).toBe('begona.munoz@mpl.hn')
  })

  // El caso que rompe la regla ingenua: en Honduras casi todos tienen dos apellidos.
  it('con apellido compuesto usa solo el primero', () => {
    expect(proponerCorreo('Ana', 'Paz Rivera', 'mpl.hn')).toBe('ana.paz@mpl.hn')
  })

  it('con nombre compuesto usa solo el primero', () => {
    expect(proponerCorreo('María José', 'Paz', 'mpl.hn')).toBe('maria.paz@mpl.hn')
  })

  it('los espacios de más no ensucian el resultado', () => {
    expect(proponerCorreo('  Ana  ', '  Paz  ', 'mpl.hn')).toBe('ana.paz@mpl.hn')
  })

  it('descarta lo que no sea letra o número', () => {
    expect(proponerCorreo("D'Angelo", 'O´Brien', 'mpl.hn')).toBe('dangelo.obrien@mpl.hn')
  })

  it('sin apellido, usa solo el nombre y no deja el punto colgando', () => {
    expect(proponerCorreo('Ana', '', 'mpl.hn')).toBe('ana@mpl.hn')
  })

  it('sin nombre ni apellido devuelve cadena vacía, para que quien llama lo note', () => {
    expect(proponerCorreo('', '', 'mpl.hn')).toBe('')
  })

  it('el dominio se normaliza a minúsculas y sin arroba de más', () => {
    expect(proponerCorreo('Ana', 'Paz', '@MPL.HN')).toBe('ana.paz@mpl.hn')
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/correo.test.ts`
Expected: FAIL — no existe `./correo`

- [ ] **Step 3: Implementar el correo**

Crear `lib/google/correo.ts`:

```ts
/**
 * Propone la dirección de una cuenta nueva. PROPONE: el formulario la deja editar.
 *
 * Módulo puro. Los casos que lo justifican son los apellidos compuestos —en Honduras casi todo el
 * mundo tiene dos— y las tildes y eñes, que Google acepta en el buzón pero nadie quiere tipear.
 */

/** Quita tildes, baja a minúsculas y descarta lo que no sea letra o número. */
function limpiar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/** La primera palabra de un nombre o apellido compuesto. */
function primeraPalabra(texto: string): string {
  return limpiar(texto.trim().split(/\s+/)[0] ?? '')
}

export function proponerCorreo(nombre: string, apellido: string, dominio: string): string {
  const n = primeraPalabra(nombre)
  const a = primeraPalabra(apellido)
  const local = [n, a].filter(Boolean).join('.')
  if (!local) return ''

  const d = dominio.trim().toLowerCase().replace(/^@/, '')
  return `${local}@${d}`
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/google/correo.test.ts`
Expected: PASS (10 tests)

- [ ] **Step 5: Escribir los tests de la contraseña**

Crear `lib/google/contrasena.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { generarContrasena, ALFABETO } from './contrasena'

describe('generarContrasena', () => {
  it('tiene 16 caracteres', () => {
    expect(generarContrasena()).toHaveLength(16)
  })

  it('usa solo el alfabeto declarado', () => {
    for (let i = 0; i < 200; i++) {
      for (const c of generarContrasena()) expect(ALFABETO).toContain(c)
    }
  })

  // Se dicta por teléfono o se copia a mano: l/1/I y O/0 son la fuente de los reintentos.
  it('el alfabeto no tiene caracteres ambiguos', () => {
    for (const c of 'lI1O0') expect(ALFABETO).not.toContain(c)
  })

  it('el alfabeto mezcla mayúsculas, minúsculas, dígitos y símbolos', () => {
    expect(ALFABETO).toMatch(/[a-z]/)
    expect(ALFABETO).toMatch(/[A-Z]/)
    expect(ALFABETO).toMatch(/[2-9]/)
    expect(ALFABETO).toMatch(/[-_@#%+=]/)
  })

  it('dos llamadas no dan lo mismo', () => {
    expect(generarContrasena()).not.toBe(generarContrasena())
  })
})
```

- [ ] **Step 6: Correr y ver que fallan**

Run: `npx vitest run lib/google/contrasena.test.ts`
Expected: FAIL — no existe `./contrasena`

- [ ] **Step 7: Implementar la contraseña**

Crear `lib/google/contrasena.ts`:

```ts
import { randomInt } from 'node:crypto'

/**
 * El alfabeto, sin caracteres ambiguos.
 *
 * Faltan a propósito `l`, `I`, `1`, `O` y `0`: esta contraseña se dicta por teléfono o se copia a
 * mano, y esos cinco son de donde salen todos los "no me funciona".
 */
export const ALFABETO = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789-_@#%+='

const LARGO = 16

/**
 * Una contraseña temporal. `randomInt` de node:crypto, no `Math.random`.
 *
 * No se prueba la aleatoriedad —no se puede—, se prueba la FORMA: largo y alfabeto.
 */
export function generarContrasena(): string {
  let salida = ''
  for (let i = 0; i < LARGO; i++) salida += ALFABETO[randomInt(ALFABETO.length)]
  return salida
}
```

- [ ] **Step 8: Correr y ver que pasan**

Run: `npx vitest run lib/google/correo.test.ts lib/google/contrasena.test.ts`
Expected: PASS (15 tests)

- [ ] **Step 9: Commit**

```bash
git add lib/google/correo.ts lib/google/correo.test.ts lib/google/contrasena.ts lib/google/contrasena.test.ts
git commit -m "feat(google): proponer correo y generar contrasena temporal"
```

---

### Task 6: Permisos y guard

**Files:**
- Create: `lib/google/permisos.ts`
- Create: `lib/it-manager/google-guard.ts`
- Test: `lib/google/permisos.test.ts`

**Interfaces:**
- Consumes: `ITManagerRole` de `@/lib/it-manager/permissions`, `AccionGoogle` de `./tipos`, `requireITManagerPerms` de `@/lib/it-manager/guard`
- Produces: `puedeGoogle(rol: ITManagerRole, accion: AccionGoogle): boolean`; `requireAccionGoogle(accion: AccionGoogle)` que devuelve `{ email, ambito, empresas }` o lanza

- [ ] **Step 1: Escribir los tests**

Crear `lib/google/permisos.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { puedeGoogle } from './permisos'
import type { AccionGoogle } from './tipos'

const SOPORTE: AccionGoogle[] = ['ver', 'resetear', 'codigos', 'cerrar_sesiones']
const FUERTES: AccionGoogle[] = ['alta', 'suspender', 'reactivar']

describe('puedeGoogle', () => {
  it('el admin puede todo', () => {
    for (const a of [...SOPORTE, ...FUERTES]) expect(puedeGoogle('admin', a)).toBe(true)
  })

  it('el técnico hace el soporte diario', () => {
    for (const a of SOPORTE) expect(puedeGoogle('tecnico', a)).toBe(true)
  })

  it('el técnico NO da de alta, ni suspende, ni reactiva', () => {
    for (const a of FUERTES) expect(puedeGoogle('tecnico', a)).toBe(false)
  })

  // Saber que una cuenta existe, cuándo entró y si tiene 2FA es información de seguridad.
  it('el viewer no ve nada de Google, ni siquiera de lectura', () => {
    for (const a of [...SOPORTE, ...FUERTES]) expect(puedeGoogle('viewer', a)).toBe(false)
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/permisos.test.ts`
Expected: FAIL — no existe `./permisos`

- [ ] **Step 3: Implementar los permisos**

Crear `lib/google/permisos.ts`:

```ts
import type { ITManagerRole } from '@/lib/it-manager/permissions'
import type { AccionGoogle } from './tipos'

/**
 * Qué puede hacer cada rol sobre Google. Ver §6 del diseño.
 *
 * Se deriva del rol y NO agrega columnas a `portal_roles`: hoy el rol alcanza para expresar la
 * regla acordada. La granularidad extra se agrega el día que un caso real la pida.
 *
 * El `viewer` no ve nada, a diferencia del resto del portal donde sí lee: cuándo entró alguien por
 * última vez y si tiene 2FA es información de seguridad, no de inventario.
 */
const PERMITIDO: Record<ITManagerRole, readonly AccionGoogle[]> = {
  admin: ['ver', 'alta', 'suspender', 'reactivar', 'resetear', 'codigos', 'cerrar_sesiones'],
  tecnico: ['ver', 'resetear', 'codigos', 'cerrar_sesiones'],
  viewer: [],
}

export function puedeGoogle(rol: ITManagerRole, accion: AccionGoogle): boolean {
  return PERMITIDO[rol].includes(accion)
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/google/permisos.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Escribir el guard**

Crear `lib/it-manager/google-guard.ts`:

```ts
import 'server-only'
import { requireITManagerPerms } from './guard'
import { puedeGoogle } from '@/lib/google/permisos'
import type { AccionGoogle } from '@/lib/google/tipos'

/**
 * Autorización de una acción sobre Google. Se apoya en el guard del portal —que ya resuelve
 * sesión, rol y ámbito— y le suma la tabla de §6.
 *
 * Igual que `requireITManagerPerms`, hay que invocarlo al inicio de CADA Server Action. Lo que el
 * cliente muestre u oculte es cosmético.
 */
export async function requireAccionGoogle(accion: AccionGoogle) {
  const contexto = await requireITManagerPerms()
  if (!puedeGoogle(contexto.perms.role, accion)) {
    throw new Error('No tienes permiso para esta acción sobre Google Workspace')
  }
  return contexto
}
```

- [ ] **Step 6: Verificar que compila**

Run: `npx tsc --noEmit`
Expected: sin errores.

- [ ] **Step 7: Commit**

```bash
git add lib/google/permisos.ts lib/google/permisos.test.ts lib/it-manager/google-guard.ts
git commit -m "feat(google): permisos por rol y guard de acciones"
```

---

### Task 7: Alta de usuario

**Files:**
- Create: `lib/it-manager/google-actions.ts`
- Test: `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: `requireAccionGoogle`, `tenantDeEmpresa`, `crearUsuario`, `proponerCorreo`, `generarContrasena`, `logActivity`
- Produces: `altaGoogle(entrada: { employeeId: string; correo: string; ou?: string }): Promise<ResultadoCon<{ correo: string; contrasena: string }>>`; `correoSugerido(employeeId: string): Promise<ResultadoCon<{ correo: string; dominio: string; ou: string }>>`

> `logActivity` hoy es privada en `lib/it-manager/actions.ts`. Exportarla (`export async function logActivity`) sin cambiar su firma ni su cuerpo: es la única modificación a ese archivo en todo el plan.

- [ ] **Step 1: Escribir los tests**

Crear `lib/it-manager/google-actions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const requireAccionGoogle = vi.fn()
const tenantDeEmpresa = vi.fn()
const crearUsuario = vi.fn()
const logActivity = vi.fn()
const empleado = vi.fn()

vi.mock('./google-guard', () => ({ requireAccionGoogle }))
vi.mock('@/lib/google/tenants', () => ({ tenantDeEmpresa, tenantsDeEmpresas: vi.fn() }))
vi.mock('@/lib/google/directorio', () => ({
  crearUsuario,
  obtenerUsuario: vi.fn(),
  actualizarUsuario: vi.fn(),
  generarCodigos: vi.fn(),
  cerrarSesiones: vi.fn(),
  ErrorGoogle: class extends Error {},
}))
vi.mock('./actions', () => ({ logActivity }))
vi.mock('@/lib/supabase/server', () => ({
  getSupabase: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: empleado }) }),
      update: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
    }),
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('./realtime', () => ({ notifyITManagerChange: vi.fn() }))

import { altaGoogle } from './google-actions'

const TENANT = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

beforeEach(() => {
  vi.clearAllMocks()
  requireAccionGoogle.mockResolvedValue({ email: 'jefe@mpl.hn', perms: { role: 'admin' } })
  tenantDeEmpresa.mockResolvedValue(TENANT)
  empleado.mockResolvedValue({
    data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: '', empresa_id: 'e1' },
  })
  crearUsuario.mockResolvedValue({ primaryEmail: 'ana.paz@mpl.hn' })
})

describe('altaGoogle', () => {
  it('crea la cuenta y devuelve la contraseña una sola vez', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })

    expect(res.error).toBeUndefined()
    expect(res.data?.correo).toBe('ana.paz@mpl.hn')
    expect(res.data?.contrasena).toHaveLength(16)
  })

  it('la contraseña NO viaja al registro de actividad', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })

    const textoRegistrado = JSON.stringify(logActivity.mock.calls)
    expect(textoRegistrado).not.toContain(res.data!.contrasena)
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_user_create',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  // Review Focus 1: es el estado inicial de todas las empresas.
  it('sin tenant configurado, explica en vez de romper', async () => {
    tenantDeEmpresa.mockResolvedValue(null)
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toContain('no tiene Google Workspace')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('sin permiso, no llega a Google', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toContain('No tienes permiso')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('un correo fuera del dominio del tenant se rechaza antes de salir a la red', async () => {
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@gmail.com' })
    expect(res.error).toContain('mpl.hn')
    expect(crearUsuario).not.toHaveBeenCalled()
  })

  it('el error de Google llega traducido al resultado', async () => {
    crearUsuario.mockRejectedValue(new Error('Ya existe una cuenta con ese correo en mpl.hn'))
    const res = await altaGoogle({ employeeId: 'emp-1', correo: 'ana.paz@mpl.hn' })
    expect(res.error).toBe('Ya existe una cuenta con ese correo en mpl.hn')
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: FAIL — no existe `./google-actions`

- [ ] **Step 3: Exportar `logActivity`**

En `lib/it-manager/actions.ts:83`, cambiar `async function logActivity(` por `export async function logActivity(`. Nada más.

- [ ] **Step 4: Implementar el alta**

Crear `lib/it-manager/google-actions.ts`:

```ts
'use server'
import { revalidatePath } from 'next/cache'
import { getSupabase } from '@/lib/supabase/server'
import { requireAccionGoogle } from './google-guard'
import { logActivity } from './actions'
import { notifyITManagerChange } from './realtime'
import { tenantDeEmpresa } from '@/lib/google/tenants'
import { crearUsuario } from '@/lib/google/directorio'
import { proponerCorreo } from '@/lib/google/correo'
import { generarContrasena } from '@/lib/google/contrasena'
import type { TenantGoogle } from '@/lib/google/tipos'

// Se REUSAN los contratos de actions.ts en vez de redeclararlos: dos definiciones del mismo tipo
// en el mismo módulo divergen en cuanto alguien toque una.
import type { Resultado, ResultadoCon } from './actions'

const PATH = '/portales/it-manager'

const revalidate = async () => {
  revalidatePath(PATH, 'layout')
  await notifyITManagerChange()
}

/** El mensaje cuando la empresa todavía no tiene Workspace conectado. No es un error de sistema. */
const SIN_TENANT =
  'Esa empresa no tiene Google Workspace conectado. Cargá su tenant en google_tenants para habilitar estas acciones.'

interface FilaEmpleado {
  id: string
  first_name: string
  last_name: string
  email: string
  empresa_id: string
}

/** Lee el empleado y su tenant, o devuelve el error que corresponde. */
async function empleadoYTenant(
  employeeId: string,
): Promise<{ error: string } | { empleado: FilaEmpleado; tenant: TenantGoogle }> {
  const db = getSupabase()
  const { data } = await db
    .from('employees')
    .select('id,first_name,last_name,email,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()

  const empleado = data as FilaEmpleado | null
  if (!empleado) return { error: 'Ese empleado no existe' }

  const tenant = await tenantDeEmpresa(empleado.empresa_id)
  if (!tenant) return { error: SIN_TENANT }

  return { empleado, tenant }
}

/** Lo que hay que mostrar en el formulario de alta antes de que el admin confirme. */
export async function correoSugerido(
  employeeId: string,
): Promise<ResultadoCon<{ correo: string; dominio: string; ou: string }>> {
  try {
    await requireAccionGoogle('alta')
    const ctx = await empleadoYTenant(employeeId)
    if ('error' in ctx) return { error: ctx.error }

    return {
      data: {
        correo: proponerCorreo(ctx.empleado.first_name, ctx.empleado.last_name, ctx.tenant.dominio),
        dominio: ctx.tenant.dominio,
        ou: ctx.tenant.ou_por_defecto,
      },
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Crea la cuenta de Google del empleado.
 *
 * La contraseña temporal vuelve en `data` y NO se guarda en ninguna parte: ni en la base, ni en
 * `activity_log`, ni en un log. La pantalla la muestra una vez; si se pierde, se resetea de nuevo.
 */
export async function altaGoogle(entrada: {
  employeeId: string
  correo: string
  ou?: string
}): Promise<ResultadoCon<{ correo: string; contrasena: string }>> {
  try {
    const { email: actor } = await requireAccionGoogle('alta')

    const ctx = await empleadoYTenant(entrada.employeeId)
    if ('error' in ctx) return { error: ctx.error }
    const { empleado, tenant } = ctx

    const correo = entrada.correo.trim().toLowerCase()
    if (!correo.endsWith(`@${tenant.dominio}`)) {
      return { error: `El correo tiene que terminar en @${tenant.dominio}` }
    }

    const contrasena = generarContrasena()
    await crearUsuario(tenant, {
      correo,
      nombre: empleado.first_name,
      apellido: empleado.last_name,
      contrasena,
      ou: entrada.ou?.trim() || tenant.ou_por_defecto,
    })

    // Se completa el correo del empleado SOLO si estaba vacío: si ya tenía otro, esa diferencia la
    // decide una persona mirando la ficha, no esta acción.
    if (!empleado.email) {
      const db = getSupabase()
      await db.from('employees').update({ email: correo }).eq('id', empleado.id)
    }

    await logActivity(
      getSupabase(), empleado.empresa_id, actor, 'google_user_create',
      `Cuenta de Google creada: ${correo}`, { employeeId: empleado.id },
    )
    await revalidate()

    return { data: { correo, contrasena } }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
```

- [ ] **Step 5: Correr y ver que pasan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: PASS (6 tests)

- [ ] **Step 6: Commit**

```bash
git add lib/it-manager/google-actions.ts lib/it-manager/google-actions.test.ts lib/it-manager/actions.ts
git commit -m "feat(google): alta de usuario con contrasena temporal que no se persiste"
```

---

### Task 8: Suspender, reactivar y cerrar sesiones

**Files:**
- Modify: `lib/it-manager/google-actions.ts`
- Modify: `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: lo de la Task 7, más `obtenerUsuario`, `actualizarUsuario`, `cerrarSesiones` de `@/lib/google/directorio`
- Produces: `suspenderGoogle(entrada: { employeeId: string; cerrarSesiones?: boolean }): Promise<Resultado>`; `reactivarGoogle(entrada: { employeeId: string }): Promise<Resultado>`; `cerrarSesionesGoogle(entrada: { employeeId: string }): Promise<Resultado>`; `type Resultado = { error?: string; success?: true }`

- [ ] **Step 1: Escribir los tests**

Agregar a `lib/it-manager/google-actions.test.ts`. Ampliar primero el mock de `@/lib/google/directorio` para capturar las tres funciones nuevas:

```ts
// Reemplazar el bloque vi.mock('@/lib/google/directorio', ...) por este:
const obtenerUsuario = vi.fn()
const actualizarUsuario = vi.fn()
const generarCodigos = vi.fn()
const cerrarSesionesGoogleApi = vi.fn()

vi.mock('@/lib/google/directorio', () => ({
  crearUsuario,
  obtenerUsuario,
  actualizarUsuario,
  generarCodigos,
  cerrarSesiones: cerrarSesionesGoogleApi,
  ErrorGoogle: class extends Error {},
}))
```

Y agregar al final del archivo:

```ts
import { suspenderGoogle, reactivarGoogle } from './google-actions'

const CUENTA = {
  primaryEmail: 'ana.paz@mpl.hn',
  name: { givenName: 'Ana', familyName: 'Paz' },
  suspended: false, isAdmin: false, isDelegatedAdmin: false, isEnrolledIn2Sv: true,
  lastLoginTime: '2026-09-01T12:00:00.000Z', orgUnitPath: '/', creationTime: '2025-01-01T00:00:00.000Z',
}

describe('suspenderGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    actualizarUsuario.mockResolvedValue({ ...CUENTA, suspended: true })
  })

  it('suspende y registra', async () => {
    const res = await suspenderGoogle({ employeeId: 'emp-1' })

    expect(res.success).toBe(true)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', { suspended: true })
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_user_suspend',
      expect.stringContaining('ana.paz@mpl.hn'), { employeeId: 'emp-1' },
    )
  })

  it('con cerrarSesiones, también cierra las sesiones abiertas', async () => {
    await suspenderGoogle({ employeeId: 'emp-1', cerrarSesiones: true })
    expect(cerrarSesionesGoogleApi).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn')
  })

  // Si el signOut falla, la suspensión YA ocurrió: hay que decirlo, no fingir que falló todo.
  it('si falla el cierre de sesiones, avisa que la suspensión sí quedó', async () => {
    cerrarSesionesGoogleApi.mockRejectedValue(new Error('Google respondió 500: Boom'))
    const res = await suspenderGoogle({ employeeId: 'emp-1', cerrarSesiones: true })
    expect(res.error).toContain('quedó suspendida')
    expect(res.error).toContain('Boom')
  })

  // Constraint global: el candado de super admins (§11 del diseño).
  it('se niega a suspender a un super admin de Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('administrador')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('tampoco a un admin delegado', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isDelegatedAdmin: true })
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  // Review Focus 4: employees.email vacío.
  it('con el empleado sin correo, no arma una ruta vacía', async () => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: '', empresa_id: 'e1' },
    })
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('no tiene correo')
    expect(obtenerUsuario).not.toHaveBeenCalled()
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('si la cuenta no existe en Google, lo dice', async () => {
    obtenerUsuario.mockResolvedValue(null)
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('no existe')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })

  it('el técnico no puede suspender', async () => {
    requireAccionGoogle.mockRejectedValue(new Error('No tienes permiso para esta acción sobre Google Workspace'))
    const res = await suspenderGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('No tienes permiso')
  })
})

describe('reactivarGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue({ ...CUENTA, suspended: true })
    actualizarUsuario.mockResolvedValue(CUENTA)
  })

  it('reactiva y registra con su propio tipo', async () => {
    const res = await reactivarGoogle({ employeeId: 'emp-1' })

    expect(res.success).toBe(true)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', { suspended: false })
    expect(logActivity).toHaveBeenCalledWith(
      expect.anything(), 'e1', 'jefe@mpl.hn', 'google_user_restore',
      expect.any(String), { employeeId: 'emp-1' },
    )
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: FAIL — `suspenderGoogle` y `reactivarGoogle` no están exportadas

- [ ] **Step 3: Implementar**

Agregar a `lib/it-manager/google-actions.ts`:

```ts
import { obtenerUsuario, actualizarUsuario, cerrarSesiones as cerrarSesionesApi } from '@/lib/google/directorio'
import type { UsuarioGoogle } from '@/lib/google/tipos'

/**
 * El candado de §11: las cuentas que en Google son admin no se tocan desde el portal.
 *
 * Cuesta una llamada y cierra el peor escenario de tener la llave en Vercel — que alguien con rol
 * `admin` en IT Manager se resetee la contraseña del super admin del dominio y herede el tenant.
 * No aplica al alta: esa crea una cuenta que todavía no existe, y nace sin privilegios.
 */
const ES_ADMIN_GOOGLE =
  'Esa cuenta es administrador en Google. Por seguridad, el portal no la toca: hacelo desde admin.google.com.'

/** Resuelve empleado + tenant + cuenta viva, aplicando el candado. */
async function cuentaExistente(
  employeeId: string,
): Promise<
  | { error: string }
  | { empleado: FilaEmpleado; tenant: TenantGoogle; cuenta: UsuarioGoogle; correo: string }
> {
  const ctx = await empleadoYTenant(employeeId)
  if ('error' in ctx) return ctx

  const correo = ctx.empleado.email.trim().toLowerCase()
  if (!correo) {
    return { error: 'Ese empleado no tiene correo cargado en el portal, así que no hay cuenta que buscar.' }
  }

  const cuenta = await obtenerUsuario(ctx.tenant, correo)
  if (!cuenta) return { error: `La cuenta ${correo} no existe en ${ctx.tenant.dominio}` }
  if (cuenta.isAdmin || cuenta.isDelegatedAdmin) return { error: ES_ADMIN_GOOGLE }

  return { ...ctx, cuenta, correo }
}

export async function suspenderGoogle(entrada: {
  employeeId: string
  cerrarSesiones?: boolean
}): Promise<Resultado> {
  try {
    const { email: actor } = await requireAccionGoogle('suspender')

    const ctx = await cuentaExistente(entrada.employeeId)
    if ('error' in ctx) return { error: ctx.error }

    await actualizarUsuario(ctx.tenant, ctx.correo, { suspended: true })
    await logActivity(
      getSupabase(), ctx.empleado.empresa_id, actor, 'google_user_suspend',
      `Cuenta de Google suspendida: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )

    // Suspender no cierra las sesiones abiertas de inmediato en todos los productos. Si este paso
    // falla, la suspensión YA ocurrió: el mensaje tiene que decirlo o parece que no pasó nada.
    if (entrada.cerrarSesiones) {
      try {
        await cerrarSesionesApi(ctx.tenant, ctx.correo)
        await logActivity(
          getSupabase(), ctx.empleado.empresa_id, actor, 'google_signout',
          `Sesiones cerradas: ${ctx.correo}`, { employeeId: ctx.empleado.id },
        )
      } catch (e) {
        await revalidate()
        return {
          error: `La cuenta quedó suspendida, pero no se pudieron cerrar sus sesiones abiertas: ${(e as Error).message}`,
        }
      }
    }

    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export async function reactivarGoogle(entrada: { employeeId: string }): Promise<Resultado> {
  try {
    const { email: actor } = await requireAccionGoogle('reactivar')

    const ctx = await cuentaExistente(entrada.employeeId)
    if ('error' in ctx) return { error: ctx.error }

    await actualizarUsuario(ctx.tenant, ctx.correo, { suspended: false })
    await logActivity(
      getSupabase(), ctx.empleado.empresa_id, actor, 'google_user_restore',
      `Cuenta de Google reactivada: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )
    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

export async function cerrarSesionesGoogle(entrada: { employeeId: string }): Promise<Resultado> {
  try {
    const { email: actor } = await requireAccionGoogle('cerrar_sesiones')

    const ctx = await cuentaExistente(entrada.employeeId)
    if ('error' in ctx) return { error: ctx.error }

    await cerrarSesionesApi(ctx.tenant, ctx.correo)
    await logActivity(
      getSupabase(), ctx.empleado.empresa_id, actor, 'google_signout',
      `Sesiones cerradas: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )
    await revalidate()
    return { success: true }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: PASS (15 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/google-actions.ts lib/it-manager/google-actions.test.ts
git commit -m "feat(google): suspender, reactivar y cerrar sesiones, con candado de super admins"
```

---

### Task 9: Reseteo de contraseña y códigos de verificación

**Files:**
- Modify: `lib/it-manager/google-actions.ts`
- Modify: `lib/it-manager/google-actions.test.ts`

**Interfaces:**
- Consumes: lo de las Tasks 7 y 8, más `generarCodigos` de `@/lib/google/directorio`
- Produces: `resetearGoogle(entrada: { employeeId: string }): Promise<ResultadoCon<{ correo: string; contrasena: string }>>`; `codigosGoogle(entrada: { employeeId: string }): Promise<ResultadoCon<{ correo: string; codigos: string[] }>>`

- [ ] **Step 1: Escribir los tests**

Agregar a `lib/it-manager/google-actions.test.ts`:

```ts
import { resetearGoogle, codigosGoogle } from './google-actions'

describe('resetearGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    actualizarUsuario.mockResolvedValue(CUENTA)
  })

  it('manda contraseña nueva y cambio obligatorio al ingresar', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1' })

    expect(res.data?.contrasena).toHaveLength(16)
    expect(actualizarUsuario).toHaveBeenCalledWith(expect.anything(), 'ana.paz@mpl.hn', {
      password: res.data!.contrasena,
      changePasswordAtNextLogin: true,
    })
  })

  // La regla más importante del incremento.
  it('la contraseña no aparece en el registro de actividad', async () => {
    const res = await resetearGoogle({ employeeId: 'emp-1' })
    expect(JSON.stringify(logActivity.mock.calls)).not.toContain(res.data!.contrasena)
  })

  it('el técnico SÍ puede resetear', async () => {
    requireAccionGoogle.mockResolvedValue({ email: 'tecnico@mpl.hn', perms: { role: 'tecnico' } })
    const res = await resetearGoogle({ employeeId: 'emp-1' })
    expect(res.error).toBeUndefined()
  })

  it('no resetea la contraseña de un admin de Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isAdmin: true })
    const res = await resetearGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('administrador')
    expect(actualizarUsuario).not.toHaveBeenCalled()
  })
})

describe('codigosGoogle', () => {
  beforeEach(() => {
    empleado.mockResolvedValue({
      data: { id: 'emp-1', first_name: 'Ana', last_name: 'Paz', email: 'ana.paz@mpl.hn', empresa_id: 'e1' },
    })
    obtenerUsuario.mockResolvedValue(CUENTA)
    generarCodigos.mockResolvedValue(['11111111', '22222222'])
  })

  it('devuelve los códigos y registra el hecho sin los códigos', async () => {
    const res = await codigosGoogle({ employeeId: 'emp-1' })

    expect(res.data?.codigos).toEqual(['11111111', '22222222'])
    expect(JSON.stringify(logActivity.mock.calls)).not.toContain('11111111')
  })

  // Evita salir a la red para recibir un 412 que ya se podía anticipar.
  it('sin 2FA en la cuenta, avisa antes de llamar a Google', async () => {
    obtenerUsuario.mockResolvedValue({ ...CUENTA, isEnrolledIn2Sv: false })
    const res = await codigosGoogle({ employeeId: 'emp-1' })
    expect(res.error).toContain('verificación en dos pasos')
    expect(generarCodigos).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: FAIL — `resetearGoogle` y `codigosGoogle` no están exportadas

- [ ] **Step 3: Implementar**

Agregar a `lib/it-manager/google-actions.ts`:

```ts
import { generarCodigos as generarCodigosApi } from '@/lib/google/directorio'

/**
 * Contraseña nueva, con cambio obligatorio al ingresar.
 *
 * Vuelve en `data` y muere ahí: la pantalla la muestra una vez con botón de copiar. Si se pierde,
 * se resetea de nuevo —cuesta un clic—, que es mucho mejor que guardarla en algún lado.
 */
export async function resetearGoogle(entrada: {
  employeeId: string
}): Promise<ResultadoCon<{ correo: string; contrasena: string }>> {
  try {
    const { email: actor } = await requireAccionGoogle('resetear')

    const ctx = await cuentaExistente(entrada.employeeId)
    if ('error' in ctx) return { error: ctx.error }

    const contrasena = generarContrasena()
    await actualizarUsuario(ctx.tenant, ctx.correo, {
      password: contrasena,
      changePasswordAtNextLogin: true,
    })

    // Se registra el HECHO, nunca el secreto.
    await logActivity(
      getSupabase(), ctx.empleado.empresa_id, actor, 'google_password_reset',
      `Contraseña de Google restablecida: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )
    await revalidate()

    return { data: { correo: ctx.correo, contrasena } }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/**
 * Diez códigos de respaldo nuevos, que invalidan los anteriores.
 *
 * Se chequea `isEnrolledIn2Sv` acá porque la cuenta ya se leyó: sin eso, la única forma de saberlo
 * sería salir a la red para recibir un 412.
 */
export async function codigosGoogle(entrada: {
  employeeId: string
}): Promise<ResultadoCon<{ correo: string; codigos: string[] }>> {
  try {
    const { email: actor } = await requireAccionGoogle('codigos')

    const ctx = await cuentaExistente(entrada.employeeId)
    if ('error' in ctx) return { error: ctx.error }

    if (!ctx.cuenta.isEnrolledIn2Sv) {
      return {
        error: 'Esa persona todavía no activó la verificación en dos pasos, así que Google no puede generarle códigos de respaldo.',
      }
    }

    const codigos = await generarCodigosApi(ctx.tenant, ctx.correo)
    await logActivity(
      getSupabase(), ctx.empleado.empresa_id, actor, 'google_codes_generate',
      `Códigos de respaldo generados: ${ctx.correo}`, { employeeId: ctx.empleado.id },
    )

    return { data: { correo: ctx.correo, codigos } }
  } catch (e) {
    return { error: (e as Error).message }
  }
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/it-manager/google-actions.test.ts`
Expected: PASS (21 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/it-manager/google-actions.ts lib/it-manager/google-actions.test.ts
git commit -m "feat(google): reseteo de contrasena y codigos de respaldo"
```

---

### Task 10: Las licencias asignadas

**Files:**
- Create: `lib/google/licencias.ts`
- Test: `lib/google/licencias.test.ts`

**Interfaces:**
- Consumes: `tokenPara`, `leerFallo`/`traducirError`, `TenantGoogle`/`AsignacionLicencia`
- Produces: `asignacionesDeTenant(tenant: TenantGoogle): Promise<Map<string, string>>` (correo en minúsculas → `skuName`); `limpiarCacheDeLicencias(): void`

> **Límite verificado de la API, que no se puede sortear:** no existe un método "licencias de este usuario" —`get` exige el SKU, los listados son por producto— ni forma de saber cuántos asientos se compraron. Por eso: **una** llamada por tenant, cacheada, y **no** se promete "licencias pagadas sin dueño".

- [ ] **Step 1: Escribir los tests**

Crear `lib/google/licencias.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { TenantGoogle } from './tipos'

vi.mock('./cliente', () => ({ tokenPara: vi.fn().mockResolvedValue('tok-1') }))

import { asignacionesDeTenant, limpiarCacheDeLicencias } from './licencias'

const TENANT: TenantGoogle = {
  id: 't1', empresa_id: 'e1', dominio: 'mpl.hn',
  admin_subject: 'servicios@mpl.hn', ou_por_defecto: '/', activo: true,
}

const ok = (cuerpo: unknown) => ({ ok: true, status: 200, json: async () => cuerpo }) as unknown as Response

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  limpiarCacheDeLicencias()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('asignacionesDeTenant', () => {
  it('indexa por correo en minúsculas', async () => {
    fetchMock.mockResolvedValue(ok({
      items: [{ userId: 'Ana.Paz@MPL.hn', productId: 'Google-Apps', skuId: '1010020027', skuName: 'Enterprise Plus' }],
    }))

    const mapa = await asignacionesDeTenant(TENANT)
    expect(mapa.get('ana.paz@mpl.hn')).toBe('Enterprise Plus')
  })

  it('pagina hasta agotar nextPageToken', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ items: [{ userId: 'a@mpl.hn', skuName: 'Enterprise Plus' }], nextPageToken: 'p2' }))
      .mockResolvedValueOnce(ok({ items: [{ userId: 'b@mpl.hn', skuName: 'Enterprise Standard' }] }))

    const mapa = await asignacionesDeTenant(TENANT)
    expect(mapa.size).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('cachea: la segunda llamada no vuelve a la red', async () => {
    fetchMock.mockResolvedValue(ok({ items: [] }))

    await asignacionesDeTenant(TENANT)
    await asignacionesDeTenant(TENANT)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  // El panel de huérfanos no puede caerse porque las licencias no estén disponibles.
  it('si la API de licencias falla, devuelve un mapa vacío en vez de lanzar', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) } as unknown as Response)
    await expect(asignacionesDeTenant(TENANT)).resolves.toEqual(new Map())
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/licencias.test.ts`
Expected: FAIL — no existe `./licencias`

- [ ] **Step 3: Implementar**

Crear `lib/google/licencias.ts`:

```ts
import 'server-only'
import { tokenPara } from './cliente'
import type { TenantGoogle } from './tipos'

/**
 * Qué licencia tiene cada quien.
 *
 * ── Los dos límites de la Licensing API, verificados ──
 * 1. No hay método "licencias de este usuario": `get` exige el SKU y los listados son por producto.
 *    Por eso se trae TODO el producto de una vez y se indexa en memoria.
 * 2. No hay forma de saber cuántos asientos se compraron: la API informa asignaciones, no
 *    inventario. Entonces "licencias pagadas sin dueño" NO se puede calcular, y no se promete.
 *    Lo que sí cuesta plata y sí se puede ver es "licencia asignada a alguien que ya se fue".
 */

const BASE = 'https://licensing.googleapis.com/apps/licensing/v1'
const PRODUCTO = 'Google-Apps'
const TTL_MS = 5 * 60_000

interface EntradaCache {
  mapa: Map<string, string>
  expira: number
}

const cache = new Map<string, EntradaCache>()

/** Solo para los tests. */
export function limpiarCacheDeLicencias(): void {
  cache.clear()
}

/**
 * Correo en minúsculas → nombre del SKU.
 *
 * Nunca lanza: si la API de licencias no responde, devuelve un mapa vacío. La licencia es un dato
 * accesorio de la ficha y del panel, y ninguno de los dos puede caerse por ella.
 */
export async function asignacionesDeTenant(tenant: TenantGoogle): Promise<Map<string, string>> {
  const guardada = cache.get(tenant.admin_subject)
  if (guardada && guardada.expira > Date.now()) return guardada.mapa

  const mapa = new Map<string, string>()

  try {
    const token = await tokenPara(tenant)
    let pageToken: string | undefined

    do {
      const params = new URLSearchParams({ customerId: 'my_customer', maxResults: '1000' })
      if (pageToken) params.set('pageToken', pageToken)

      const respuesta = await fetch(`${BASE}/product/${PRODUCTO}/users?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!respuesta.ok) break

      const pagina = (await respuesta.json()) as {
        items?: { userId: string; skuName?: string }[]
        nextPageToken?: string
      }
      for (const item of pagina.items ?? []) {
        mapa.set(item.userId.toLowerCase(), item.skuName ?? '')
      }
      pageToken = pagina.nextPageToken
    } while (pageToken)
  } catch {
    // Se devuelve lo que se haya juntado, aunque sea nada.
  }

  cache.set(tenant.admin_subject, { mapa, expira: Date.now() + TTL_MS })
  return mapa
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/google/licencias.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add lib/google/licencias.ts lib/google/licencias.test.ts
git commit -m "feat(google): licencias asignadas por tenant, cacheadas y sin lanzar"
```

---

### Task 11: El estado vivo en la ficha del empleado

**Files:**
- Create: `lib/google/cruce.ts` (solo `ultimoAccesoReal` en esta tarea; `cruzarCuentas` llega en la Task 13)
- Test: `lib/google/cruce.test.ts`
- Create: `app/api/it-manager/google/usuario/route.ts`
- Create: `components/it-manager/google/panel-cuenta.tsx`
- Test: `components/it-manager/google/panel-cuenta.test.tsx`
- Modify: `components/it-manager/employees-view.tsx`

**Interfaces:**
- Consumes: `obtenerUsuario`, `tenantDeEmpresa`, `asignacionesDeTenant`, `ensureITManagerAccess`
- Produces: `ultimoAccesoReal(lastLoginTime: string): string | null`; el tipo `EstadoCuentaGoogle`; el componente `<PanelCuentaGoogle employeeId empresaId />`

- [ ] **Step 1: Escribir el test de `ultimoAccesoReal`**

Crear `lib/google/cruce.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { ultimoAccesoReal } from './cruce'

describe('ultimoAccesoReal', () => {
  // Google devuelve el epoch cuando la persona NUNCA entró. Sin esto la pantalla
  // diría que el último acceso fue en 1970.
  it('el epoch de Google significa "nunca entró"', () => {
    expect(ultimoAccesoReal('1970-01-01T00:00:00.000Z')).toBeNull()
  })

  it('cualquier fecha del epoch cuenta como nunca', () => {
    expect(ultimoAccesoReal('1970-01-01T00:00:00Z')).toBeNull()
  })

  it('una fecha real se devuelve tal cual', () => {
    expect(ultimoAccesoReal('2026-09-01T12:00:00.000Z')).toBe('2026-09-01T12:00:00.000Z')
  })

  it('la cadena vacía es nunca', () => {
    expect(ultimoAccesoReal('')).toBeNull()
  })
})
```

- [ ] **Step 2: Correr y ver que falla**

Run: `npx vitest run lib/google/cruce.test.ts`
Expected: FAIL — no existe `./cruce`

- [ ] **Step 3: Implementar**

Crear `lib/google/cruce.ts`:

```ts
/**
 * Lo que se decide sobre los datos de Google. Módulo PURO: recibe arreglos, devuelve listas.
 */

/**
 * `lastLoginTime` de una cuenta que nunca inició sesión vuelve como el epoch. Se traduce a `null`
 * o la pantalla informa que el último acceso fue en 1970.
 */
export function ultimoAccesoReal(lastLoginTime: string): string | null {
  if (!lastLoginTime) return null
  return Date.parse(lastLoginTime) <= 0 ? null : lastLoginTime
}
```

- [ ] **Step 4: Correr y ver que pasa**

Run: `npx vitest run lib/google/cruce.test.ts`
Expected: PASS (4 tests)

- [ ] **Step 5: Escribir el route handler**

Crear `app/api/it-manager/google/usuario/route.ts`:

```ts
import { NextRequest, NextResponse } from 'next/server'
import { ensureITManagerAccess } from '@/lib/it-manager/guard'
import { getSupabase } from '@/lib/supabase/server'
import { tenantDeEmpresa } from '@/lib/google/tenants'
import { obtenerUsuario } from '@/lib/google/directorio'
import { asignacionesDeTenant } from '@/lib/google/licencias'
import { ultimoAccesoReal } from '@/lib/google/cruce'

/**
 * El estado vivo de una cuenta. NADA se guarda: es una consulta en vivo.
 *
 * Por eso mismo la ficha del empleado no puede depender de esta respuesta para renderizar: el
 * componente carga después y muestra su propio error si Google no contesta.
 */
export async function GET(req: NextRequest) {
  if (!(await ensureITManagerAccess())) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }

  const employeeId = req.nextUrl.searchParams.get('employeeId')
  if (!employeeId) {
    return NextResponse.json({ error: 'Falta employeeId' }, { status: 400 })
  }

  const db = getSupabase()
  const { data } = await db
    .from('employees')
    .select('id,email,empresa_id')
    .eq('id', employeeId)
    .maybeSingle()

  const empleado = data as { id: string; email: string; empresa_id: string } | null
  if (!empleado) return NextResponse.json({ error: 'Ese empleado no existe' }, { status: 404 })

  const tenant = await tenantDeEmpresa(empleado.empresa_id)
  if (!tenant) return NextResponse.json({ conectado: false })

  const correo = empleado.email.trim().toLowerCase()
  if (!correo) {
    return NextResponse.json({ conectado: true, existe: false, dominio: tenant.dominio })
  }

  try {
    const cuenta = await obtenerUsuario(tenant, correo)
    if (!cuenta) {
      return NextResponse.json({ conectado: true, existe: false, dominio: tenant.dominio })
    }

    const licencias = await asignacionesDeTenant(tenant)

    return NextResponse.json({
      conectado: true,
      existe: true,
      dominio: tenant.dominio,
      correo: cuenta.primaryEmail,
      suspendido: cuenta.suspended,
      esAdmin: cuenta.isAdmin || cuenta.isDelegatedAdmin,
      tiene2FA: cuenta.isEnrolledIn2Sv,
      ultimoAcceso: ultimoAccesoReal(cuenta.lastLoginTime),
      ou: cuenta.orgUnitPath,
      licencia: licencias.get(correo) ?? null,
    })
  } catch (e) {
    // 502: el portal está bien, quien no contestó fue Google.
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
```

- [ ] **Step 6: Escribir los tests del componente**

Crear `components/it-manager/google/panel-cuenta.test.tsx`:

```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PanelCuentaGoogle } from './panel-cuenta'

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

const respuesta = (cuerpo: unknown, ok = true, status = 200) =>
  ({ ok, status, json: async () => cuerpo }) as unknown as Response

describe('PanelCuentaGoogle', () => {
  // Review Focus 1: es el estado inicial de TODAS las empresas.
  it('sin tenant configurado, lo dice sin parecer un error', async () => {
    fetchMock.mockResolvedValue(respuesta({ conectado: false }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no tiene Google Workspace conectado/i)).toBeTruthy()
  })

  // Review Focus 2: Google caído no puede dejar sin ficha al empleado.
  it('si Google no responde, muestra el aviso y el botón de reintentar', async () => {
    fetchMock.mockResolvedValue(respuesta({ error: 'Google respondió 503: sin detalle' }, false, 502))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no se pudo consultar/i)).toBeTruthy()
    expect(screen.getByRole('button', { name: /reintentar/i })).toBeTruthy()
  })

  it('si la red se cae del todo, tampoco rompe', async () => {
    fetchMock.mockRejectedValue(new Error('Failed to fetch'))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no se pudo consultar/i)).toBeTruthy()
  })

  it('una cuenta activa muestra su estado', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: true,
      ultimoAcceso: '2026-09-01T12:00:00.000Z', ou: '/', licencia: 'Enterprise Plus',
    }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText('ana.paz@mpl.hn')).toBeTruthy()
    expect(screen.getByText(/activa/i)).toBeTruthy()
    expect(screen.getByText('Enterprise Plus')).toBeTruthy()
  })

  it('una cuenta que no existe invita a darla de alta', async () => {
    fetchMock.mockResolvedValue(respuesta({ conectado: true, existe: false, dominio: 'mpl.hn' }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/no tiene cuenta/i)).toBeTruthy()
  })

  it('nunca muestra 1970 como último acceso', async () => {
    fetchMock.mockResolvedValue(respuesta({
      conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
      suspendido: false, esAdmin: false, tiene2FA: false, ultimoAcceso: null, ou: '/', licencia: null,
    }))
    render(<PanelCuentaGoogle employeeId="emp-1" />)
    expect(await screen.findByText(/nunca/i)).toBeTruthy()
    expect(screen.queryByText(/1970/)).toBeNull()
  })
})
```

- [ ] **Step 7: Correr y ver que fallan**

Run: `npx vitest run components/it-manager/google/panel-cuenta.test.tsx`
Expected: FAIL — no existe `./panel-cuenta`

- [ ] **Step 8: Implementar el componente**

Crear `components/it-manager/google/panel-cuenta.tsx`. Es un componente cliente que consulta el route handler en un `useEffect` y mantiene tres estados: `cargando`, `error`, `datos`. Seguir el estilo visual de `components/it-manager/ui.tsx` para tarjetas y etiquetas.

```tsx
'use client'
import { useCallback, useEffect, useState } from 'react'

export interface EstadoCuentaGoogle {
  conectado: boolean
  existe?: boolean
  dominio?: string
  correo?: string
  suspendido?: boolean
  esAdmin?: boolean
  tiene2FA?: boolean
  ultimoAcceso?: string | null
  ou?: string
  licencia?: string | null
}

const fmt = new Intl.DateTimeFormat('es-HN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa',
})

export function PanelCuentaGoogle({ employeeId }: { employeeId: string }) {
  const [datos, setDatos] = useState<EstadoCuentaGoogle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)

  const consultar = useCallback(async () => {
    setCargando(true)
    setError(null)
    try {
      const r = await fetch(`/api/it-manager/google/usuario?employeeId=${encodeURIComponent(employeeId)}`)
      const cuerpo = await r.json()
      if (!r.ok) throw new Error(cuerpo?.error ?? 'Sin detalle')
      setDatos(cuerpo as EstadoCuentaGoogle)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCargando(false)
    }
  }, [employeeId])

  useEffect(() => { void consultar() }, [consultar])

  if (cargando) return <p className="text-sm text-gray-500">Consultando Google…</p>

  // Google caído no puede dejar sin ficha al empleado: este bloque falla solo.
  if (error) {
    return (
      <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm">
        <p className="text-amber-800">No se pudo consultar Google: {error}</p>
        <button type="button" onClick={() => void consultar()} className="mt-2 text-amber-900 underline">
          Reintentar
        </button>
      </div>
    )
  }

  if (!datos?.conectado) {
    return (
      <p className="text-sm text-gray-500">
        Esta empresa no tiene Google Workspace conectado.
      </p>
    )
  }

  if (!datos.existe) {
    return (
      <p className="text-sm text-gray-600">
        Esta persona no tiene cuenta en {datos.dominio}.
      </p>
    )
  }

  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      <dt className="text-gray-500">Cuenta</dt>
      <dd className="font-medium">{datos.correo}</dd>

      <dt className="text-gray-500">Estado</dt>
      <dd>{datos.suspendido ? 'Suspendida' : 'Activa'}</dd>

      <dt className="text-gray-500">Verificación en dos pasos</dt>
      <dd>{datos.tiene2FA ? 'Activa' : 'Sin activar'}</dd>

      <dt className="text-gray-500">Último acceso</dt>
      <dd>{datos.ultimoAcceso ? fmt.format(new Date(datos.ultimoAcceso)) : 'Nunca'}</dd>

      <dt className="text-gray-500">Unidad organizativa</dt>
      <dd>{datos.ou}</dd>

      <dt className="text-gray-500">Licencia</dt>
      <dd>{datos.licencia ?? 'Sin licencia asignada'}</dd>

      {datos.esAdmin && (
        <>
          <dt className="text-gray-500">Aviso</dt>
          <dd className="text-amber-700">
            Es administrador en Google: el portal no ejecuta acciones sobre esta cuenta.
          </dd>
        </>
      )}
    </dl>
  )
}
```

- [ ] **Step 9: Correr y ver que pasan**

Run: `npx vitest run components/it-manager/google/panel-cuenta.test.tsx`
Expected: PASS (6 tests)

- [ ] **Step 10: Montarlo en la ficha como una pestaña más**

El panel de detalle ya trabaja con pestañas (`usePestanas`), así que Google entra como la quinta. Cuatro cambios puntuales en `components/it-manager/employees-view.tsx`:

`:83` — agregar el valor al tipo:

```ts
type ViewTab = 'perfil' | 'equipos' | 'licencias' | 'historial' | 'google'
```

`:108` — agregarlo a la tupla de `usePestanas`:

```ts
  const aria = usePestanas(['perfil', 'equipos', 'licencias', 'historial', 'google'] as const, viewTab, setViewTab)
```

`:114` — agregarlo al `map` y su etiqueta, junto a las otras cuatro (importar `Cloud` de `lucide-react`):

```tsx
        {(['perfil','equipos','licencias','historial','google'] as ViewTab[]).map(tab => (
```

```tsx
            {tab === 'google'    && <span className="inline-flex items-center gap-1.5"><Cloud className="w-4 h-4" strokeWidth={2} aria-hidden /> Google</span>}
```

`:303` — después del bloque de `historial`, dentro del mismo contenedor de contenido:

```tsx
        {viewTab === 'google' && (
          <PanelCuentaGoogle employeeId={selected.id} />
        )}
```

E importar el componente arriba, junto a `AsyncActivityFeed`:

```ts
import { PanelCuentaGoogle } from './google/panel-cuenta'
```

> Esta tarea entrega **solo el estado**, que es lo que sus tests cubren. Los botones que ejecutan las acciones llegan en la Task 12, sobre este mismo panel.

- [ ] **Step 11: Verificar que nada se rompió**

Run: `npx vitest run components/it-manager/`
Expected: PASS, incluidos los tests preexistentes de `employees-view.test.tsx`.

- [ ] **Step 12: Commit**

```bash
git add lib/google/cruce.ts lib/google/cruce.test.ts app/api/it-manager/google/usuario/route.ts components/it-manager/google/ components/it-manager/employees-view.tsx
git commit -m "feat(google): estado vivo de la cuenta en la ficha del empleado"
```

---

### Task 12: Los botones de acción en la ficha

**Files:**
- Create: `components/it-manager/google/acciones-cuenta.tsx`
- Test: `components/it-manager/google/acciones-cuenta.test.tsx`
- Modify: `components/it-manager/google/panel-cuenta.tsx`

**Interfaces:**
- Consumes: `altaGoogle`, `correoSugerido`, `suspenderGoogle`, `reactivarGoogle`, `resetearGoogle`, `codigosGoogle` de `@/lib/it-manager/google-actions`; `puedeGoogle` de `@/lib/google/permisos`; `usePerms` de `../permission-context`
- Produces: `<AccionesCuentaGoogle employeeId estado alRefrescar />`; `<SecretoUnaVez titulo valor />`

- [ ] **Step 1: Escribir los tests**

Crear `components/it-manager/google/acciones-cuenta.test.tsx`:

```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const resetearGoogle = vi.fn()
const suspenderGoogle = vi.fn()
const reactivarGoogle = vi.fn()
const codigosGoogle = vi.fn()
const altaGoogle = vi.fn()
const correoSugerido = vi.fn()

vi.mock('@/lib/it-manager/google-actions', () => ({
  resetearGoogle, suspenderGoogle, reactivarGoogle, codigosGoogle, altaGoogle, correoSugerido,
  cerrarSesionesGoogle: vi.fn(),
}))

const rol = { actual: 'admin' as 'admin' | 'tecnico' | 'viewer' }
vi.mock('../permission-context', () => ({ usePerms: () => ({ role: rol.actual }) }))

import { AccionesCuentaGoogle } from './acciones-cuenta'

const ACTIVA = {
  conectado: true, existe: true, dominio: 'mpl.hn', correo: 'ana.paz@mpl.hn',
  suspendido: false, esAdmin: false, tiene2FA: true,
  ultimoAcceso: '2026-09-01T12:00:00.000Z', ou: '/', licencia: 'Enterprise Plus',
}

beforeEach(() => {
  vi.clearAllMocks()
  rol.actual = 'admin'
})

describe('AccionesCuentaGoogle', () => {
  it('el admin ve suspender, resetear y códigos', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /suspender/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /restablecer contraseña/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /códigos/i })).toBeTruthy()
  })

  it('el técnico NO ve suspender, pero sí resetear', () => {
    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /suspender/i })).toBeNull()
    expect(screen.getByRole('button', { name: /restablecer contraseña/i })).toBeTruthy()
  })

  it('el viewer no ve ninguna acción', () => {
    rol.actual = 'viewer'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('una cuenta que es admin en Google no ofrece acciones', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, esAdmin: true }} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /suspender/i })).toBeNull()
    expect(screen.getByText(/administrador en Google/i)).toBeTruthy()
  })

  it('una cuenta suspendida ofrece reactivar, no suspender', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, suspendido: true }} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /reactivar/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^suspender/i })).toBeNull()
  })

  it('el reseteo muestra la contraseña una sola vez y avisa que no se vuelve a ver', async () => {
    resetearGoogle.mockResolvedValue({ data: { correo: 'ana.paz@mpl.hn', contrasena: 'Ab3-Xy7_Qw9#Zr2%' } })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect(await screen.findByText('Ab3-Xy7_Qw9#Zr2%')).toBeTruthy()
    expect(screen.getByText(/no se vuelve a mostrar/i)).toBeTruthy()
  })

  it('el error de la acción se muestra tal cual vino del servidor', async () => {
    resetearGoogle.mockResolvedValue({ error: 'Esa cuenta es administrador en Google.' })
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /restablecer contraseña/i }))

    expect(await screen.findByText(/es administrador en Google/i)).toBeTruthy()
  })

  it('los códigos avisan que invalidan los anteriores ANTES de generarlos', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={vi.fn()} />)
    expect(screen.getByText(/invalida los códigos anteriores/i)).toBeTruthy()
  })

  it('sin 2FA, el botón de códigos está deshabilitado y explica por qué', () => {
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={{ ...ACTIVA, tiene2FA: false }} alRefrescar={vi.fn()} />)
    const boton = screen.getByRole('button', { name: /códigos/i }) as HTMLButtonElement
    expect(boton.disabled).toBe(true)
    expect(screen.getByText(/verificación en dos pasos/i)).toBeTruthy()
  })

  it('una cuenta inexistente ofrece el alta, y solo al admin', () => {
    const sinCuenta = { conectado: true, existe: false, dominio: 'mpl.hn' }
    const { unmount } = render(<AccionesCuentaGoogle employeeId="emp-1" estado={sinCuenta} alRefrescar={vi.fn()} />)
    expect(screen.getByRole('button', { name: /crear cuenta/i })).toBeTruthy()
    unmount()

    rol.actual = 'tecnico'
    render(<AccionesCuentaGoogle employeeId="emp-1" estado={sinCuenta} alRefrescar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /crear cuenta/i })).toBeNull()
  })

  it('tras una acción exitosa refresca el estado', async () => {
    suspenderGoogle.mockResolvedValue({ success: true })
    const alRefrescar = vi.fn()
    const user = userEvent.setup()

    render(<AccionesCuentaGoogle employeeId="emp-1" estado={ACTIVA} alRefrescar={alRefrescar} />)
    await user.click(screen.getByRole('button', { name: /suspender/i }))

    expect(alRefrescar).toHaveBeenCalled()
  })
})
```

> `user-event.type` hace clic antes de escribir: si un caso futuro llena un campo, tenerlo presente. Acá todo es clic.

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run components/it-manager/google/acciones-cuenta.test.tsx`
Expected: FAIL — no existe `./acciones-cuenta`

- [ ] **Step 3: Implementar**

Crear `components/it-manager/google/acciones-cuenta.tsx`:

```tsx
'use client'
import { useState, useTransition } from 'react'
import { usePerms } from '../permission-context'
import { puedeGoogle } from '@/lib/google/permisos'
import {
  altaGoogle, correoSugerido, suspenderGoogle, reactivarGoogle, resetearGoogle, codigosGoogle,
} from '@/lib/it-manager/google-actions'
import type { EstadoCuentaGoogle } from './panel-cuenta'

/**
 * Un secreto que se muestra UNA vez.
 *
 * No se persiste en ningún lado: si se pierde, se genera de nuevo. Por eso el aviso es parte del
 * componente y no un detalle de la pantalla que lo usa.
 */
function SecretoUnaVez({ titulo, valores }: { titulo: string; valores: string[] }) {
  return (
    <div className="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <p className="font-medium text-emerald-900">{titulo}</p>
      <ul className="mt-2 space-y-1 font-mono text-emerald-950">
        {valores.map(v => <li key={v}>{v}</li>)}
      </ul>
      <button
        type="button"
        onClick={() => void navigator.clipboard?.writeText(valores.join('\n'))}
        className="mt-2 text-emerald-900 underline"
      >
        Copiar
      </button>
      <p className="mt-2 text-xs text-emerald-800">
        Guardalo ahora: no se vuelve a mostrar. Si se pierde, generá uno nuevo.
      </p>
    </div>
  )
}

export function AccionesCuentaGoogle({
  employeeId,
  estado,
  alRefrescar,
}: {
  employeeId: string
  estado: EstadoCuentaGoogle
  alRefrescar: () => void
}) {
  const { role } = usePerms()
  const [pendiente, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [secreto, setSecreto] = useState<{ titulo: string; valores: string[] } | null>(null)

  // Lo que se muestra u oculta acá es COSMÉTICO: quien decide es `requireAccionGoogle` en el
  // servidor. Esto solo evita ofrecer un botón que va a ser rechazado.
  const puede = (accion: Parameters<typeof puedeGoogle>[1]) => puedeGoogle(role, accion)

  // El candado de §11: una cuenta que es admin en Google no se toca desde el portal.
  if (estado.esAdmin) {
    return (
      <p className="text-sm text-amber-700">
        Esta cuenta es administrador en Google. Por seguridad, el portal no ejecuta acciones sobre
        ella: hacelo desde admin.google.com.
      </p>
    )
  }

  const correr = (fn: () => Promise<{ error?: string; data?: unknown; success?: true }>, titulo?: string) => {
    setError(null)
    setSecreto(null)
    startTransition(async () => {
      const res = await fn()
      if (res.error) { setError(res.error); return }

      const data = res.data as { contrasena?: string; codigos?: string[] } | undefined
      if (titulo && data?.contrasena) setSecreto({ titulo, valores: [data.contrasena] })
      else if (titulo && data?.codigos) setSecreto({ titulo, valores: data.codigos })

      alRefrescar()
    })
  }

  if (!estado.existe) {
    if (!puede('alta')) return null
    return (
      <div className="space-y-2">
        <button
          type="button"
          disabled={pendiente}
          onClick={() => correr(async () => {
            const sugerido = await correoSugerido(employeeId)
            if (sugerido.error) return { error: sugerido.error }
            return altaGoogle({ employeeId, correo: sugerido.data!.correo, ou: sugerido.data!.ou })
          }, 'Contraseña temporal')}
          className="bg-brand-hover hover:bg-brand text-ink-0 text-sm font-semibold px-4 py-2 rounded-sm disabled:opacity-40"
        >
          Crear cuenta de Google
        </button>
        {error && <p className="text-sm text-red-700">{error}</p>}
        {secreto && <SecretoUnaVez titulo={secreto.titulo} valores={secreto.valores} />}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {puede('resetear') && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => resetearGoogle({ employeeId }), 'Contraseña temporal')}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Restablecer contraseña
          </button>
        )}

        {puede('codigos') && (
          <button type="button" disabled={pendiente || !estado.tiene2FA}
            onClick={() => correr(() => codigosGoogle({ employeeId }), 'Códigos de respaldo')}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Generar códigos de respaldo
          </button>
        )}

        {puede('suspender') && !estado.suspendido && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => suspenderGoogle({ employeeId, cerrarSesiones: true }))}
            className="border border-red-200 text-red-700 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Suspender cuenta
          </button>
        )}

        {puede('reactivar') && estado.suspendido && (
          <button type="button" disabled={pendiente}
            onClick={() => correr(() => reactivarGoogle({ employeeId }))}
            className="border border-brand-10 text-sm px-3 py-1.5 rounded-sm disabled:opacity-40">
            Reactivar cuenta
          </button>
        )}
      </div>

      {/* Los dos avisos van ANTES de apretar, no después: los dos son irreversibles a su manera. */}
      {puede('codigos') && estado.tiene2FA && (
        <p className="text-xs text-ink-60">
          Generar códigos invalida los códigos anteriores de esa persona.
        </p>
      )}
      {puede('codigos') && !estado.tiene2FA && (
        <p className="text-xs text-ink-60">
          No se pueden generar códigos: esta persona todavía no activó la verificación en dos pasos.
        </p>
      )}

      {error && <p className="text-sm text-red-700">{error}</p>}
      {secreto && <SecretoUnaVez titulo={secreto.titulo} valores={secreto.valores} />}
    </div>
  )
}
```

- [ ] **Step 4: Montarlo dentro del panel**

En `components/it-manager/google/panel-cuenta.tsx`, exportar el estado y renderizar las acciones debajo de la lista de datos. Reemplazar el `return` final del componente por:

```tsx
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <dt className="text-gray-500">Cuenta</dt>
        <dd className="font-medium">{datos.correo}</dd>

        <dt className="text-gray-500">Estado</dt>
        <dd>{datos.suspendido ? 'Suspendida' : 'Activa'}</dd>

        <dt className="text-gray-500">Verificación en dos pasos</dt>
        <dd>{datos.tiene2FA ? 'Activa' : 'Sin activar'}</dd>

        <dt className="text-gray-500">Último acceso</dt>
        <dd>{datos.ultimoAcceso ? fmt.format(new Date(datos.ultimoAcceso)) : 'Nunca'}</dd>

        <dt className="text-gray-500">Unidad organizativa</dt>
        <dd>{datos.ou}</dd>

        <dt className="text-gray-500">Licencia</dt>
        <dd>{datos.licencia ?? 'Sin licencia asignada'}</dd>
      </dl>

      <AccionesCuentaGoogle employeeId={employeeId} estado={datos} alRefrescar={() => void consultar()} />
    </div>
  )
```

Y el bloque de `!datos.existe` pasa a renderizar también las acciones:

```tsx
  if (!datos.existe) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-600">Esta persona no tiene cuenta en {datos.dominio}.</p>
        <AccionesCuentaGoogle employeeId={employeeId} estado={datos} alRefrescar={() => void consultar()} />
      </div>
    )
  }
```

Importar arriba: `import { AccionesCuentaGoogle } from './acciones-cuenta'`. El aviso de `esAdmin` sale del `<dl>` porque ahora lo muestra `AccionesCuentaGoogle`.

- [ ] **Step 5: Correr los dos archivos de tests del componente**

Run: `npx vitest run components/it-manager/google/`
Expected: PASS — los 6 de `panel-cuenta` (ajustando el caso de `esAdmin`, que ahora lo renderiza el hijo) y los 11 de `acciones-cuenta`.

- [ ] **Step 6: Commit**

```bash
git add components/it-manager/google/acciones-cuenta.tsx components/it-manager/google/acciones-cuenta.test.tsx components/it-manager/google/panel-cuenta.tsx
git commit -m "feat(google): botones de alta, suspension, reseteo y codigos en la ficha"
```

---

### Task 13: El panel de huérfanos

**Files:**
- Modify: `lib/google/cruce.ts`
- Modify: `lib/google/cruce.test.ts`
- Create: `app/portales/it-manager/google/page.tsx`
- Create: `components/it-manager/google/huerfanos-view.tsx`
- Modify: `components/it-manager/sidebar.tsx:36-42`

**Interfaces:**
- Consumes: `listarUsuarios`, `tenantsDeEmpresas`, `asignacionesDeTenant`, `requireITManagerPerms`
- Produces: `cruzarCuentas(cuentas: UsuarioGoogle[], empleados: EmpleadoCruce[], esperadas: string[]): Cruce`; `interface Cruce { activasDeSalidos; sinEmpleado; sinCuenta }`

- [ ] **Step 1: Escribir los tests del cruce**

Agregar a `lib/google/cruce.test.ts`:

```ts
import { cruzarCuentas } from './cruce'
import type { UsuarioGoogle } from './tipos'

const cuenta = (correo: string, extra: Partial<UsuarioGoogle> = {}): UsuarioGoogle => ({
  primaryEmail: correo,
  name: { givenName: 'X', familyName: 'Y' },
  suspended: false, isAdmin: false, isDelegatedAdmin: false, isEnrolledIn2Sv: true,
  lastLoginTime: '2026-09-01T12:00:00.000Z', orgUnitPath: '/', creationTime: '2025-01-01T00:00:00.000Z',
  ...extra,
})

const emp = (id: string, email: string, status: 'active' | 'inactive') =>
  ({ id, email, status, first_name: 'A', last_name: 'B', empresa_id: 'e1' })

describe('cruzarCuentas', () => {
  it('cuenta activa de alguien que ya salió: la lista que justifica el panel', () => {
    const r = cruzarCuentas([cuenta('ana@mpl.hn')], [emp('1', 'ana@mpl.hn', 'inactive')], [])
    expect(r.activasDeSalidos.map(x => x.correo)).toEqual(['ana@mpl.hn'])
    expect(r.sinEmpleado).toEqual([])
    expect(r.sinCuenta).toEqual([])
  })

  it('una cuenta ya suspendida de alguien que salió NO aparece: está resuelta', () => {
    const r = cruzarCuentas([cuenta('ana@mpl.hn', { suspended: true })], [emp('1', 'ana@mpl.hn', 'inactive')], [])
    expect(r.activasDeSalidos).toEqual([])
  })

  it('cuenta que nadie reclama', () => {
    const r = cruzarCuentas([cuenta('info@mpl.hn')], [], [])
    expect(r.sinEmpleado.map(x => x.correo)).toEqual(['info@mpl.hn'])
  })

  it('una cuenta marcada como esperada deja de aparecer', () => {
    const r = cruzarCuentas([cuenta('info@mpl.hn')], [], ['info@mpl.hn'])
    expect(r.sinEmpleado).toEqual([])
  })

  it('la marca de esperada también ignora la capitalización', () => {
    const r = cruzarCuentas([cuenta('Info@MPL.hn')], [], ['info@mpl.hn'])
    expect(r.sinEmpleado).toEqual([])
  })

  it('empleado activo sin cuenta: el alta que falta', () => {
    const r = cruzarCuentas([], [emp('1', 'nuevo@mpl.hn', 'active')], [])
    expect(r.sinCuenta.map(x => x.email)).toEqual(['nuevo@mpl.hn'])
  })

  // Sin esto, media plantilla aparecería como "sin cuenta".
  it('cruza sin importar mayúsculas ni espacios', () => {
    const r = cruzarCuentas([cuenta('Ana.Paz@MPL.hn')], [emp('1', '  ana.paz@mpl.hn  ', 'active')], [])
    expect(r.sinCuenta).toEqual([])
    expect(r.sinEmpleado).toEqual([])
    expect(r.activasDeSalidos).toEqual([])
  })

  it('un empleado activo sin correo cargado no cuenta como "sin cuenta"', () => {
    const r = cruzarCuentas([], [emp('1', '', 'active')], [])
    expect(r.sinCuenta).toEqual([])
  })

  it('un empleado inactivo sin cuenta no aparece en ninguna lista', () => {
    const r = cruzarCuentas([], [emp('1', 'viejo@mpl.hn', 'inactive')], [])
    expect(r.sinCuenta).toEqual([])
    expect(r.activasDeSalidos).toEqual([])
  })
})
```

- [ ] **Step 2: Correr y ver que fallan**

Run: `npx vitest run lib/google/cruce.test.ts`
Expected: FAIL — `cruzarCuentas` no está exportada

- [ ] **Step 3: Implementar el cruce**

Agregar a `lib/google/cruce.ts`:

```ts
import type { UsuarioGoogle } from './tipos'

/** Lo mínimo que el cruce necesita de un empleado. */
export interface EmpleadoCruce {
  id: string
  first_name: string
  last_name: string
  email: string
  status: 'active' | 'inactive'
  empresa_id: string
}

export interface Cruce {
  /** Cuenta sin suspender de alguien que ya no trabaja acá. La que justifica el panel. */
  activasDeSalidos: { correo: string; empleadoId: string; nombre: string }[]
  /** Existe en Google y nadie la reclama: buzones compartidos, cuentas de servicio, alias. */
  sinEmpleado: { correo: string }[]
  /** Empleado activo al que le falta el alta. */
  sinCuenta: EmpleadoCruce[]
}

const normalizar = (correo: string) => correo.trim().toLowerCase()

/**
 * Las tres listas. PURO: recibe arreglos, devuelve listas, no toca la red ni la base.
 *
 * Toda la lógica que importa del panel vive acá justamente para poder probarla sin Google.
 */
export function cruzarCuentas(
  cuentas: UsuarioGoogle[],
  empleados: EmpleadoCruce[],
  esperadas: string[],
): Cruce {
  const porCorreo = new Map(empleados.filter(e => e.email.trim()).map(e => [normalizar(e.email), e]))
  const cuentasPorCorreo = new Map(cuentas.map(c => [normalizar(c.primaryEmail), c]))
  const esperadasSet = new Set(esperadas.map(normalizar))

  const activasDeSalidos: Cruce['activasDeSalidos'] = []
  const sinEmpleado: Cruce['sinEmpleado'] = []

  for (const cuenta of cuentas) {
    const correo = normalizar(cuenta.primaryEmail)
    const empleado = porCorreo.get(correo)

    if (!empleado) {
      if (!esperadasSet.has(correo)) sinEmpleado.push({ correo: cuenta.primaryEmail })
      continue
    }

    // Ya suspendida es el caso RESUELTO: no hay nada que hacer, no ensucia la lista.
    if (empleado.status === 'inactive' && !cuenta.suspended) {
      activasDeSalidos.push({
        correo: cuenta.primaryEmail,
        empleadoId: empleado.id,
        nombre: `${empleado.first_name} ${empleado.last_name}`,
      })
    }
  }

  const sinCuenta = empleados.filter(
    e => e.status === 'active' && e.email.trim() && !cuentasPorCorreo.has(normalizar(e.email)),
  )

  return { activasDeSalidos, sinEmpleado, sinCuenta }
}
```

- [ ] **Step 4: Correr y ver que pasan**

Run: `npx vitest run lib/google/cruce.test.ts`
Expected: PASS (13 tests)

- [ ] **Step 5: Escribir la página**

Crear `app/portales/it-manager/google/page.tsx`:

```tsx
import { requireITManagerPerms } from '@/lib/it-manager/guard'
import { puedeGoogle } from '@/lib/google/permisos'
import { tenantsDeEmpresas } from '@/lib/google/tenants'
import { listarUsuarios } from '@/lib/google/directorio'
import { cruzarCuentas, type Cruce, type EmpleadoCruce } from '@/lib/google/cruce'
import { getSupabase } from '@/lib/supabase/server'
import { nombresDeEmpresa } from '@/lib/empresas/ambito'
import { HuerfanosView, type BloqueEmpresa } from '@/components/it-manager/google/huerfanos-view'

export const dynamic = 'force-dynamic'

export default async function GooglePage() {
  const { perms, ambito, empresas } = await requireITManagerPerms()

  if (!puedeGoogle(perms.role, 'ver')) {
    return <p className="p-6 text-sm text-ink-60">No tienes acceso a la información de Google Workspace.</p>
  }

  const empresaIds = ambito.tipo === 'una' ? [ambito.empresaId] : ambito.empresaIds
  const tenants = await tenantsDeEmpresas(empresaIds)
  const nombres = nombresDeEmpresa(empresas)
  const db = getSupabase()

  const bloques: BloqueEmpresa[] = []

  for (const tenant of tenants) {
    const nombre = nombres.get(tenant.empresa_id) ?? tenant.dominio

    // Cada tenant se resuelve por separado: uno que falle NO puede tumbar la página entera.
    try {
      const [cuentas, empleadosRes, esperadasRes] = await Promise.all([
        listarUsuarios(tenant),
        db.from('employees')
          .select('id,first_name,last_name,email,status,empresa_id')
          .eq('empresa_id', tenant.empresa_id),
        db.from('google_cuentas_esperadas').select('correo').eq('empresa_id', tenant.empresa_id),
      ])

      const empleados = (empleadosRes.data ?? []) as EmpleadoCruce[]
      const esperadas = ((esperadasRes.data ?? []) as { correo: string }[]).map(e => e.correo)

      bloques.push({
        empresaId: tenant.empresa_id,
        empresa: nombre,
        dominio: tenant.dominio,
        cruce: cruzarCuentas(cuentas, empleados, esperadas),
      })
    } catch (e) {
      bloques.push({
        empresaId: tenant.empresa_id,
        empresa: nombre,
        dominio: tenant.dominio,
        error: (e as Error).message,
      })
    }
  }

  return <HuerfanosView bloques={bloques} sinTenants={tenants.length === 0} />
}
```

> `nombresDeEmpresa` ya existe en `lib/empresas/ambito.ts:193` y devuelve `Map<string, string>`. Es el mismo helper que usa el selector de empresa; no crear otro.

- [ ] **Step 6: Escribir la vista**

Crear `components/it-manager/google/huerfanos-view.tsx`:

```tsx
'use client'
import { useTransition, useState } from 'react'
import type { Cruce } from '@/lib/google/cruce'
import { suspenderGoogle } from '@/lib/it-manager/google-actions'

export interface BloqueEmpresa {
  empresaId: string
  empresa: string
  dominio: string
  cruce?: Cruce
  error?: string
}

export function HuerfanosView({ bloques, sinTenants }: { bloques: BloqueEmpresa[]; sinTenants: boolean }) {
  if (sinTenants) {
    return (
      <div className="p-6">
        <h1 className="text-lg font-semibold">Google Workspace</h1>
        <p className="mt-2 text-sm text-ink-60">
          Ninguna de tus empresas tiene Google Workspace conectado todavía. Cargá su tenant en
          <code className="mx-1">google_tenants</code> para habilitar este panel.
        </p>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-8">
      <h1 className="text-lg font-semibold">Google Workspace</h1>
      {bloques.map(b => <BloqueDeEmpresa key={b.empresaId} bloque={b} />)}
    </div>
  )
}

function BloqueDeEmpresa({ bloque }: { bloque: BloqueEmpresa }) {
  const [pendiente, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (bloque.error) {
    return (
      <section>
        <h2 className="font-medium">{bloque.empresa} <span className="text-ink-60">({bloque.dominio})</span></h2>
        <p className="mt-2 text-sm text-amber-700">No se pudo consultar Google: {bloque.error}</p>
      </section>
    )
  }

  const c = bloque.cruce!

  return (
    <section className="space-y-4">
      <h2 className="font-medium">{bloque.empresa} <span className="text-ink-60">({bloque.dominio})</span></h2>

      {/* Primero la lista que justifica el panel: accesos vivos de gente que ya se fue. */}
      <Lista titulo={`Cuentas activas de personas que ya salieron (${c.activasDeSalidos.length})`} vacia="Ninguna. Todo en orden.">
        {c.activasDeSalidos.map(x => (
          <li key={x.correo} className="flex items-center justify-between py-1.5">
            <span>{x.correo} <span className="text-ink-60">— {x.nombre}</span></span>
            <button
              type="button"
              disabled={pendiente}
              onClick={() => startTransition(async () => {
                const res = await suspenderGoogle({ employeeId: x.empleadoId, cerrarSesiones: true })
                if (res.error) setError(res.error)
              })}
              className="border border-red-200 text-red-700 text-xs px-2 py-1 rounded-sm disabled:opacity-40"
            >
              Suspender
            </button>
          </li>
        ))}
      </Lista>

      <Lista titulo={`Cuentas sin empleado (${c.sinEmpleado.length})`} vacia="Ninguna.">
        {c.sinEmpleado.map(x => (
          <li key={x.correo} className="py-1.5">{x.correo}</li>
        ))}
      </Lista>

      <Lista titulo={`Empleados activos sin cuenta (${c.sinCuenta.length})`} vacia="Ninguno.">
        {c.sinCuenta.map(e => (
          <li key={e.id} className="py-1.5">
            {e.first_name} {e.last_name} <span className="text-ink-60">— {e.email}</span>
          </li>
        ))}
      </Lista>

      {error && <p className="text-sm text-red-700">{error}</p>}
    </section>
  )
}

function Lista({ titulo, vacia, children }: { titulo: string; vacia: string; children: React.ReactNode[] }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-ink-80">{titulo}</h3>
      {children.length === 0
        ? <p className="mt-1 text-sm text-ink-60">{vacia}</p>
        : <ul className="mt-1 divide-y divide-brand-10 text-sm">{children}</ul>}
    </div>
  )
}
```

> La marca "cuenta esperada" tiene su tabla desde la Task 1, pero el botón que la escribe **no** entra en este incremento: la lista ya es útil como lectura, y agregar la acción pedía otra Server Action con su guard y sus tests. Queda anotado como el primer follow-up.

- [ ] **Step 7: Agregar el enlace al sidebar**

En `components/it-manager/sidebar.tsx`, en la sección "Reportes", después de "Historial":

```tsx
      { label: 'Google Workspace', href: '/portales/it-manager/google', icon: Cloud },
```

Importar `Cloud` de `lucide-react` junto a los demás iconos.

- [ ] **Step 8: Verificar que compila y que la suite sigue verde**

Run: `rm -rf .next && npm run build && npx vitest run`
Expected: build sin errores; tests con los mismos 4 fallos preexistentes de `lib/rrhh/edicion.test.ts` y ninguno más.

> El `rm -rf .next` no es decorativo: al agregar rutas en `app/`, `tsc` da TS2307 falsos si el build anterior quedó en caché.

- [ ] **Step 9: Commit**

```bash
git add lib/google/cruce.ts lib/google/cruce.test.ts app/portales/it-manager/google/ components/it-manager/google/huerfanos-view.tsx components/it-manager/sidebar.tsx
git commit -m "feat(google): panel de cuentas huerfanas por empresa"
```

---

### Task 14: La documentación de configuración y la verificación manual

**Files:**
- Create: `docs/google-workspace-configuracion.md`
- Modify: `.env.example` (si existe; si no, crearlo con solo estas dos variables comentadas)

**Interfaces:**
- Consumes: todo lo anterior
- Produces: nada de código

- [ ] **Step 1: Escribir el documento**

Crear `docs/google-workspace-configuracion.md` con los seis pasos de §4.4 del diseño, escritos para que los siga alguien que no participó de esto:

1. Crear (o reusar) un proyecto en Google Cloud con `soportetecnico@mpl.hn`.
2. Habilitar **Admin SDK API** y **Enterprise License Manager API**.
3. Crear una service account, generar una llave JSON, anotar el **client ID** numérico.
4. En **cada** tenant: `admin.google.com` → Seguridad → Control de API → Delegación de todo el dominio → agregar el client ID con **exactamente** estos tres scopes, separados por coma:
   `https://www.googleapis.com/auth/admin.directory.user,https://www.googleapis.com/auth/admin.directory.user.security,https://www.googleapis.com/auth/apps.licensing`
5. Cargar `GOOGLE_SA_EMAIL` y `GOOGLE_SA_PRIVATE_KEY` en Vercel (los tres entornos) y en `.env.local`.
6. Insertar una fila en `google_tenants` por empresa, con su dominio y el correo del admin a impersonar.

Incluir una sección "Cuando algo no funciona" con los tres errores que el módulo traduce y qué revisar en cada caso.

- [ ] **Step 2: Verificación manual, una vez, contra un tenant real**

Con un empleado de prueba, en este orden:

1. Dar de alta la cuenta → confirmar que existe en `admin.google.com`.
2. Resetear la contraseña → entrar con ella y confirmar que pide cambiarla.
3. Activar 2FA en esa cuenta y generar códigos → confirmar que Google los lista.
4. Suspender con cierre de sesiones → confirmar que queda suspendida.
5. Reactivar.
6. Abrir el panel de huérfanos y confirmar que las tres listas tienen sentido.
7. Entrar con un usuario `tecnico` y confirmar que ve el estado y puede resetear, pero no ve los botones de alta ni suspensión — y que si igual se invoca la acción, el servidor la rechaza.

- [ ] **Step 3: Verificación final de la rama**

```bash
npm run lint
rm -rf .next && npm run build
npx vitest run
```

Expected: lint en cero; build sin errores; tests con exactamente los 4 fallos preexistentes de `lib/rrhh/edicion.test.ts`.

- [ ] **Step 4: Commit**

```bash
git add docs/google-workspace-configuracion.md .env.example
git commit -m "docs(google): pasos de configuracion de la service account y los tenants"
```
