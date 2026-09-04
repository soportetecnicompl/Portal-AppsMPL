# Entrega de Reclamos a un dev externo — plan de implementación

> **Para trabajadores agénticos:** SUB-SKILL REQUERIDA: usa
> superpowers:subagent-driven-development (recomendada) o
> superpowers:executing-plans para ejecutar este plan tarea por tarea. Los
> pasos usan casillas (`- [ ]`) para seguimiento.

**Meta:** construir el repositorio privado `mpl-reclamos-handoff`, autocontenido
y saneado, con el módulo de Reclamos del portal y un documento de entrada
escrito para un equipo externo que está construyendo un core sustituto de
Salesforce.

**Arquitectura:** se construye en un directorio de trabajo con git (para poder
revisar tarea por tarea) y, al final, el árbol terminado se copia a un
repositorio nuevo con un único commit inicial, de modo que el entregable no
lleve historial. El repositorio del portal nunca se modifica: la fuente es un
worktree en modo desprendido sobre `origin/main`.

**Stack:** Next.js 16 (App Router), React 19, TypeScript 5, Tailwind 3,
NextAuth 5 beta (Google OAuth), Supabase JS 2, zod 4, vitest 4.

**Spec:** `docs/superpowers/specs/2026-09-04-entrega-reclamos-dev-externo-design.md`

## Restricciones globales

- **Origen obligatorio:** `origin/main` o posterior. Contiene `f692036`, el
  arreglo de path traversal en `lib/reclamos/adjuntos.ts`. Construir desde la
  copia local atrasada entregaría código vulnerable.
- **El repositorio del portal no se modifica.** Ninguna tarea escribe dentro de
  `C:/Users/IT/OneDrive/Aplicaciones/Portal-AppsMPL` salvo este plan y su spec.
- **Nada fuera de Reclamos y Seguros.** Si un archivo copiado importa algo de
  rrhh, it-manager, soporte o admin, se recorta la referencia; nunca se copia
  el otro portal.
- **Cero secretos, cero datos reales.** Sin `.env.local`. Ningún nombre,
  número de identidad, diagnóstico, número de reclamo, correo real, URL de
  instancia interna ni identificador de credencial en ningún archivo.
- **Todo en español**, igual que el resto del proyecto: código, comentarios,
  documentación y mensajes de commit.
- **Rutas de trabajo** (fuera de OneDrive, para que no sincronice
  `node_modules`):
  - Fuente: `C:/Users/IT/mpl-origen` (worktree desprendido en `origin/main`)
  - Construcción: `C:/Users/IT/mpl-reclamos-build`
  - Entregable: `C:/Users/IT/mpl-reclamos-handoff`
- **Dominios y cadenas prohibidas** en el entregable, verificadas por script:
  `mplasesores.com`, `mpl.hn`, `supabase.co`, `eyJ`, `GOCSPX-`, `re_`, `gho_`,
  `soportetecnico`, `appsjeff`.
  (`mpl.hn` aparece legítimamente en `auth.ts` como dominio permitido; esa
  única ocurrencia se documenta como excepción en la Tarea 7.)
- **La palabra `n8n` no está prohibida.** Es el nombre de una herramienta, no
  un secreto, y el paquete incluye a propósito el flujo de n8n y lo describe en
  la documentación. Lo prohibido es la URL de nuestra instancia, que ya cae con
  `mplasesores.com`. Por lo mismo, la variable `N8N_WEBHOOK_SECRET` conserva su
  nombre.

---

### Tarea 1: Fuente verificada y esqueleto del repositorio

**Archivos:**
- Crear: `C:/Users/IT/mpl-origen` (worktree, no se edita)
- Crear: `C:/Users/IT/mpl-reclamos-build/` con `package.json`, `tsconfig.json`,
  `next.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`,
  `eslint.config.mjs`, `vitest.config.ts`, `.gitignore`, `app/layout.tsx`,
  `app/globals.css`, `app/page.tsx`

**Interfaces:**
- Consume: nada.
- Produce: un árbol que instala y compila, y del que las tareas siguientes
  cuelgan código. `app/page.tsx` exporta un componente por defecto que redirige
  a `/portales/seguros/reclamos`.

- [ ] **Paso 1: Limpiar worktrees huérfanos y crear el worktree de origen**

Al hacer commits en el repo del portal apareció
`failed to delete '.git/worktrees/stoic-bose-0fb317': Permission denied`, un
worktree que OneDrive dejó bloqueado. Se limpia antes de crear el nuevo.

```bash
cd /c/Users/IT/OneDrive/Aplicaciones/Portal-AppsMPL
git worktree prune
git worktree add --detach /c/Users/IT/mpl-origen origin/main
```

- [ ] **Paso 2: Verificar que el origen trae el arreglo de seguridad**

```bash
cd /c/Users/IT/mpl-origen
git log --oneline -1
git log --oneline -1 f692036 -- lib/reclamos/adjuntos.ts
grep -n "replace\|split\|basename\|/" lib/reclamos/adjuntos.ts | head -20
```

Esperado: el HEAD del worktree es `6bb56cf` o posterior, y `adjuntos.ts`
contiene el saneo del nombre de archivo. Si `f692036` no es ancestro del HEAD,
**detente**: el origen está mal y todo lo demás se construiría sobre código
vulnerable.

- [ ] **Paso 3: Crear el directorio de construcción con git**

```bash
mkdir -p /c/Users/IT/mpl-reclamos-build
cd /c/Users/IT/mpl-reclamos-build
git init -b main
```

- [ ] **Paso 4: Copiar la configuración y el `.gitignore`**

```bash
cd /c/Users/IT/mpl-reclamos-build
for f in tsconfig.json next.config.ts tailwind.config.ts postcss.config.mjs \
         eslint.config.mjs vitest.config.ts .gitignore package.json package-lock.json; do
  cp /c/Users/IT/mpl-origen/$f .
done
```

- [ ] **Paso 5: Quitar `resend` del `package.json`**

`resend` lo usa solamente `lib/portal-admin/bienvenida.ts`, que pertenece a la
administración de usuarios y no viaja en el paquete. Editar `package.json` y
borrar la línea de `"resend"` de `dependencies`. Después regenerar el lock:

```bash
cd /c/Users/IT/mpl-reclamos-build
rm -f package-lock.json
npm install
```

Se regenera el lock en vez de editarlo a mano: un lock inconsistente rompe
`npm ci`, que es justamente lo que el equipo externo va a ejecutar primero.

- [ ] **Paso 6: Copiar el armazón de la aplicación**

```bash
cd /c/Users/IT/mpl-reclamos-build
mkdir -p app
cp /c/Users/IT/mpl-origen/app/layout.tsx app/
cp /c/Users/IT/mpl-origen/app/globals.css app/
```

- [ ] **Paso 7: Escribir `app/page.tsx` como redirección**

La portada original es el selector de portales con login; en el paquete no hay
más portal que Seguros, así que la raíz redirige. Crear
`app/page.tsx` con exactamente esto:

```tsx
import { redirect } from 'next/navigation'

/**
 * En el portal completo esta ruta es el selector de portales. Aquí solo existe
 * Seguros, así que la raíz manda directo al módulo de Reclamos.
 */
export default function Home() {
  redirect('/portales/seguros/reclamos')
}
```

- [ ] **Paso 8: Verificar que instala y que TypeScript está contento**

```bash
cd /c/Users/IT/mpl-reclamos-build
npx tsc --noEmit
```

Esperado: sin errores. (`app/page.tsx` no importa nada del proyecto todavía.)

- [ ] **Paso 9: Commit**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "chore: esqueleto del paquete de entrega de Reclamos"
```

---

### Tarea 2: Infraestructura compartida, recortada a Seguros

**Archivos:**
- Crear: `auth.ts`, `proxy.ts`
- Crear: `lib/supabase/client.ts`, `lib/supabase/server.ts`
- Crear: `lib/portal-admin/queries.ts`, `lib/portal-admin/types.ts`
- Crear: `lib/formato.ts`, `lib/formato.test.ts`
- Crear: `lib/navegacion.ts`, `lib/navegacion.test.ts` (ambos recortados)
- Crear: `lib/portales.ts`, `lib/portales.test.ts` (ambos recortados)
- Crear: `components/header.tsx`, `components/migaja.tsx`,
  `components/portal-card.tsx`, `components/portal-icon.tsx`,
  `components/volver-a.tsx`
- Crear: `app/api/auth/[...nextauth]/route.ts`
- Crear: `app/portales/page.tsx` (recortado)

**Interfaces:**
- Consume: el esqueleto de la Tarea 1.
- Produce, y de esto dependen las Tareas 3 y 4:
  - `auth()` desde `@/auth` — devuelve la sesión de NextAuth o `null`.
  - `getSupabase()` desde `@/lib/supabase/server` — cliente con service role.
  - `getPortalUserByEmail(email: string)` y
    `getPortalRoleByKey(portalId: string, roleKey: string)` desde
    `@/lib/portal-admin/queries`.
  - `ROLE_COLORS` y los tipos `PortalUser`, `UserPortalAccess`, `PortalRoleDB`
    desde `@/lib/portal-admin/types`.
  - `GRUPO_SEGUROS`, `portalesDeSeguros()`, `portalesDeSegurosVisibles()`,
    `buscarPortalPorId()`, `puedeVerSeguros()` y el tipo `Portal` desde
    `@/lib/portales`.
  - `<Header />` desde `@/components/header`, `<PortalCard portal={...} />`
    desde `@/components/portal-card`, `<VolverA ... />` desde
    `@/components/volver-a`.

- [ ] **Paso 1: Copiar los archivos que no requieren recorte**

```bash
cd /c/Users/IT/mpl-reclamos-build
mkdir -p lib/supabase lib/portal-admin components "app/api/auth/[...nextauth]" app/portales
cp /c/Users/IT/mpl-origen/auth.ts .
cp /c/Users/IT/mpl-origen/proxy.ts .
cp /c/Users/IT/mpl-origen/lib/supabase/client.ts lib/supabase/
cp /c/Users/IT/mpl-origen/lib/supabase/server.ts lib/supabase/
cp /c/Users/IT/mpl-origen/lib/portal-admin/queries.ts lib/portal-admin/
cp /c/Users/IT/mpl-origen/lib/portal-admin/types.ts lib/portal-admin/
cp /c/Users/IT/mpl-origen/lib/formato.ts /c/Users/IT/mpl-origen/lib/formato.test.ts lib/
cp /c/Users/IT/mpl-origen/lib/navegacion.ts /c/Users/IT/mpl-origen/lib/navegacion.test.ts lib/
cp /c/Users/IT/mpl-origen/lib/portales.ts /c/Users/IT/mpl-origen/lib/portales.test.ts lib/
cp /c/Users/IT/mpl-origen/components/header.tsx components/
cp /c/Users/IT/mpl-origen/components/migaja.tsx components/
cp /c/Users/IT/mpl-origen/components/portal-card.tsx components/
cp /c/Users/IT/mpl-origen/components/portal-icon.tsx components/
cp /c/Users/IT/mpl-origen/components/volver-a.tsx components/
cp "/c/Users/IT/mpl-origen/app/api/auth/[...nextauth]/route.ts" "app/api/auth/[...nextauth]/"
cp /c/Users/IT/mpl-origen/app/portales/page.tsx app/portales/
```

Sólo se copian `queries.ts` y `types.ts` de `lib/portal-admin/`. Los demás
archivos de esa carpeta (`actions.ts`, `bienvenida.ts`, `guard.ts`,
`super-admin.ts`, `permisos.test.ts`) son de la administración de usuarios;
`bienvenida.ts` además arrastra `resend`, que ya se quitó.

- [ ] **Paso 2: Escribir primero el test recortado de `lib/portales.ts`**

`lib/portales.test.ts` menciona rrhh, it-manager y soporte en diez lugares.
Reescribirlo para que describa el catálogo recortado, antes de tocar
`portales.ts`. Reemplazar el contenido del archivo por:

```ts
import { describe, it, expect } from 'vitest'
import {
  portales,
  GRUPO_SEGUROS,
  portalesDeSeguros,
  portalesDeSegurosVisibles,
  buscarPortalPorId,
  puedeVerSeguros,
} from './portales'

describe('catálogo de portales del paquete de Reclamos', () => {
  it('solo contiene los tres módulos de Seguros', () => {
    expect(portales.map(p => p.id).sort()).toEqual(
      ['ordenes-trabajo', 'polizas', 'reclamos'],
    )
  })

  it('los tres módulos pertenecen al grupo Seguros', () => {
    expect(portales.every(p => p.grupo === 'seguros')).toBe(true)
  })

  it('portalesDeSeguros devuelve los tres', () => {
    expect(portalesDeSeguros()).toHaveLength(3)
  })

  it('buscarPortalPorId encuentra reclamos y no inventa lo que no existe', () => {
    expect(buscarPortalPorId('reclamos')?.nombre).toBeTruthy()
    expect(buscarPortalPorId('rrhh')).toBeUndefined()
  })

  it('el grupo Seguros no es un módulo del catálogo', () => {
    expect(portales.some(p => p.id === GRUPO_SEGUROS.id)).toBe(false)
  })

  it('puedeVerSeguros exige acceso a algún módulo, y el super admin siempre pasa', () => {
    expect(puedeVerSeguros(new Set(), false)).toBe(false)
    expect(puedeVerSeguros(new Set(['reclamos']), false)).toBe(true)
    expect(puedeVerSeguros(new Set(), true)).toBe(true)
  })

  it('portalesDeSegurosVisibles solo muestra los módulos concedidos', () => {
    expect(portalesDeSegurosVisibles(new Set(['polizas']), false).map(p => p.id))
      .toEqual(['polizas'])
    expect(portalesDeSegurosVisibles(new Set(), true)).toHaveLength(3)
  })
})
```

- [ ] **Paso 3: Correr el test y verlo fallar**

```bash
cd /c/Users/IT/mpl-reclamos-build
npx vitest run lib/portales.test.ts
```

Esperado: FALLA. El primer caso reporta que `portales` todavía contiene
`rrhh`, `nomina`, `inventario` e `it-manager`.

- [ ] **Paso 4: Recortar `lib/portales.ts`**

Borrar del arreglo `portales` las cuatro entradas cuyos `id` son `rrhh`,
`nomina`, `inventario` e `it-manager` (líneas 37, 47, 55 y 63 del archivo
original y sus objetos completos). Conservar `reclamos`, `polizas` y
`ordenes-trabajo`, el `GRUPO_SEGUROS`, y las siete funciones exportadas sin
cambios. De `PortalIconName` conservar solo los nombres de icono que sigan en
uso, para que `portal-icon.tsx` no quede con ramas muertas.

Añadir arriba del arreglo este comentario, para que el lector externo entienda
por qué el catálogo es tan corto:

```ts
// En el portal completo este catálogo lista todos los módulos de la empresa.
// Este paquete solo incluye el grupo Seguros, así que el catálogo va recortado
// a sus tres módulos.
```

- [ ] **Paso 5: Correr el test y verlo pasar**

```bash
cd /c/Users/IT/mpl-reclamos-build
npx vitest run lib/portales.test.ts
```

Esperado: PASA, siete casos en verde.

- [ ] **Paso 6: Recortar `lib/navegacion.ts` y su test igual que el anterior**

`navegacion.ts` traduce segmentos de ruta a etiquetas de migaja e incluye
segmentos de otros portales (`usuarios`, y los de rrhh e it-manager). Quitar
del mapa toda entrada que no aparezca en una ruta de
`/portales/seguros/...`, y ajustar `lib/navegacion.test.ts` para que solo
ejercite rutas de Seguros. Correr:

```bash
cd /c/Users/IT/mpl-reclamos-build
npx vitest run lib/navegacion.test.ts
```

Esperado: PASA.

- [ ] **Paso 7: Recortar `app/portales/page.tsx`**

El selector de portales enlaza a `/portales/admin` con un icono de engranaje y
pinta los portales raíz. En el paquete no existe admin y el único portal raíz
es el grupo Seguros. Recortar el componente para que: pinte únicamente la
tarjeta de `GRUPO_SEGUROS` cuando `puedeVerSeguros(...)` sea verdadero,
conserve el aviso de `sin_acceso`, y elimine el enlace a administración junto
con el import de `Settings`.

- [ ] **Paso 8: Verificar tipos y tests**

```bash
cd /c/Users/IT/mpl-reclamos-build
npx tsc --noEmit
npx vitest run
```

Esperado: `tsc` sin errores y los tests copiados en verde. Si `tsc` reporta un
import que no existe, la regla es recortar la referencia, nunca copiar código
de otro portal.

- [ ] **Paso 9: Commit**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "feat: infraestructura compartida recortada al grupo Seguros"
```

---

### Tarea 3: El dominio de Reclamos

**Archivos:**
- Crear: `lib/reclamos/` — los 34 archivos, 13 de ellos de test.

**Interfaces:**
- Consume: `@/auth`, `@/lib/supabase/server`, `@/lib/portal-admin/queries` y
  `@/lib/portal-admin/types` de la Tarea 2.
- Produce, y de esto depende la Tarea 4: los tipos `Reclamo`, `ReclamoTipo`,
  `ReclamoNota`, `ReclamoAdjunto`, `EstadoReclamo` y `SyncEstado` de
  `@/lib/reclamos/types`; `ESTADO_META`, `transicionesValidas()` y
  `puedeTransicionar()` de `@/lib/reclamos/estados`; las acciones de servidor de
  `@/lib/reclamos/actions`; las consultas de `@/lib/reclamos/queries`;
  `buildPerms()` y el tipo `Perms` de `@/lib/reclamos/permissions`.

- [ ] **Paso 1: Copiar el dominio completo**

```bash
cd /c/Users/IT/mpl-reclamos-build
cp -r /c/Users/IT/mpl-origen/lib/reclamos lib/
```

- [ ] **Paso 2: Confirmar que llegaron los 34 archivos y los 13 tests**

```bash
cd /c/Users/IT/mpl-reclamos-build
find lib/reclamos -type f | wc -l
find lib/reclamos -name '*.test.ts' | wc -l
```

Esperado: `34` y `13`.

- [ ] **Paso 3: Confirmar que llegó el arreglo de path traversal**

```bash
cd /c/Users/IT/mpl-reclamos-build
npx vitest run lib/reclamos/adjuntos.test.ts
```

Esperado: PASA, e incluye los casos que `f692036` agregó sobre nombres de
archivo con barras. Si esos casos no existen, el origen estaba mal: vuelve a la
Tarea 1.

- [ ] **Paso 4: Correr todo el dominio**

```bash
cd /c/Users/IT/mpl-reclamos-build
npx vitest run
npx tsc --noEmit
```

Esperado: todos los tests en verde y `tsc` sin errores.

- [ ] **Paso 5: Commit**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "feat: dominio de Reclamos con sus tests"
```

---

### Tarea 4: La interfaz de Seguros y Reclamos

**Archivos:**
- Crear: `components/reclamos/` — los 6 componentes.
- Crear: `app/portales/seguros/` — landing, reclamos (`page`, `layout`,
  `nuevo/page`, `[id]/page`), pólizas y órdenes de trabajo.
- Crear: `lib/polizas/permissions.ts`, `lib/ordenes-trabajo/permissions.ts`

**Interfaces:**
- Consume: todo lo que producen las Tareas 2 y 3.
- Produce: el árbol de rutas navegable. Nada depende de esta tarea salvo la
  documentación.

- [ ] **Paso 1: Copiar la interfaz**

```bash
cd /c/Users/IT/mpl-reclamos-build
mkdir -p lib/polizas lib/ordenes-trabajo
cp -r /c/Users/IT/mpl-origen/components/reclamos components/
cp -r /c/Users/IT/mpl-origen/app/portales/seguros app/portales/
cp /c/Users/IT/mpl-origen/lib/polizas/permissions.ts lib/polizas/
cp /c/Users/IT/mpl-origen/lib/ordenes-trabajo/permissions.ts lib/ordenes-trabajo/
```

- [ ] **Paso 2: Compilar de verdad**

```bash
cd /c/Users/IT/mpl-reclamos-build
rm -rf .next
npm run build
```

Esperado: build exitoso. Se borra `.next` primero porque al mover rutas de
`app/`, `tsc` y Next arrastran caché y dan errores TS2307 falsos.

- [ ] **Paso 3: Pasar el lint**

```bash
cd /c/Users/IT/mpl-reclamos-build
npm run lint
```

Esperado: cero advertencias y cero errores.

- [ ] **Paso 4: Correr la suite completa**

```bash
cd /c/Users/IT/mpl-reclamos-build
npm test
```

Esperado: verde.

- [ ] **Paso 5: Commit**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "feat: interfaz de Seguros y Reclamos"
```

---

### Tarea 5: Migración consolidada

**Archivos:**
- Crear: `supabase/migrations/0001_reclamos.sql`
- Crear: `supabase/README.md`

**Interfaces:**
- Consume: nada del código.
- Produce: un esquema aplicable de cero, que la Tarea 6 documenta tabla por
  tabla.

- [ ] **Paso 1: Reunir las piezas de origen**

Las sentencias salen de estos archivos de `/c/Users/IT/mpl-origen/supabase/migrations/`:

| Objeto | Viene de |
|---|---|
| función `set_updated_at()` | `20240101000000_init.sql` |
| `portal_users`, `user_portal_access` + trigger | `20240110000000_portal_users.sql` |
| `portal_roles` + trigger | `20240115000000_portal_roles.sql` |
| trigger del último super admin | `20260821000000_super_admin_guardrail.sql` |
| `audit_log` | `20260707_fase0_reclamos_polizas_ot_portal_cliente.sql` |
| `reclamo_tipos`, `reclamos`, `reclamo_notas`, función `reclamos_set_numero()`, sus triggers e índices | `20260720000000_reclamos_incremento1.sql` |
| `reclamo_adjuntos`, `reclamo_busquedas`, índices, columna `fecha_gasto` | `20260729000000_reclamos_incremento2.sql` |
| columna `sf_case_id` | `20260821000000_reclamos_sf_case_id.sql` |

Las columnas que en el original llegan por `alter table` (`fecha_gasto`,
`sf_case_id`, y las de `portal_roles`) se escriben ya dentro del
`create table` correspondiente: es una migración inicial, no hay historia que
respetar.

**No se copian** `usuarios`, `tipo_endoso` ni `adjuntos_temporales`: son de la
fase cero del portal de clientes, que nunca se construyó, y ningún archivo del
paquete las consulta. Tampoco `assets`, `employees`, `licenses`,
`license_assignments`, `activity_log`, `tickets` ni `ticket_comments`.

- [ ] **Paso 2: Escribir `supabase/migrations/0001_reclamos.sql`**

Orden obligatorio: extensiones y función `set_updated_at()`, luego
`portal_users`, `user_portal_access`, `portal_roles`, luego `audit_log`, luego
`reclamo_tipos`, `reclamos`, `reclamo_notas`, `reclamo_adjuntos`,
`reclamo_busquedas`; después índices, funciones y triggers; al final
`alter table ... enable row level security` y las políticas.

Encabezar el archivo con este comentario:

```sql
-- Esquema del módulo de Reclamos del portal MPL.
--
-- Es una consolidación: en el portal original estas tablas nacieron en cuatro
-- migraciones distintas, entreveradas con las de otros módulos. Aquí se
-- reescribieron como una migración inicial única, con las columnas que allá
-- llegaron por ALTER ya incorporadas a su CREATE TABLE.
--
-- Las tablas portal_users, user_portal_access y portal_roles no son de
-- Reclamos: son el modelo de permisos del portal, y se incluyen porque el
-- código de Reclamos consulta los permisos en cada petición.
```

Cada tabla lleva un comentario de una línea que diga qué guarda.

- [ ] **Paso 3: Aplicar la migración contra una base limpia**

Contra una base desechable: una rama de Supabase creada para esto, o un
PostgreSQL local. El paquete **no lleva `supabase/config.toml`** (contiene el
identificador de nuestro proyecto), así que la migración se aplica con `psql`
directamente y no con el CLI de Supabase:

```bash
cd /c/Users/IT/mpl-reclamos-build
psql "<url de la base desechable>" -v ON_ERROR_STOP=1 -f supabase/migrations/0001_reclamos.sql
```

Esperado: aplica sin errores. `ON_ERROR_STOP=1` es obligatorio: sin él `psql`
sigue tras el primer fallo y termina dando una impresión de éxito sobre un
esquema a medio crear. Si falla por orden de dependencias, reordenar y aplicar
otra vez **desde una base vacía**, nunca encima de la anterior.

- [ ] **Paso 4: Verificar que están las nueve tablas**

```sql
select table_name from information_schema.tables
where table_schema = 'public' order by table_name;
```

Esperado exactamente: `audit_log`, `portal_roles`, `portal_users`,
`reclamo_adjuntos`, `reclamo_busquedas`, `reclamo_notas`, `reclamo_tipos`,
`reclamos`, `user_portal_access`.

- [ ] **Paso 5: Escribir `supabase/README.md`**

Cuatro párrafos: qué es la migración, cómo aplicarla contra una base limpia,
por qué es una consolidación y no el historial real, y la advertencia de que no
hay semillas con datos porque el dominio maneja identidad nacional y
diagnósticos médicos.

- [ ] **Paso 6: Commit**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "feat: migracion consolidada del esquema de Reclamos"
```

---

### Tarea 6: El documento de entrada

**Archivos:**
- Crear: `docs/RECLAMOS.md`
- Crear: `README.md`

**Interfaces:**
- Consume: el código y el esquema de las Tareas 3, 4 y 5.
- Produce: la pieza que el equipo externo lee primero.

- [ ] **Paso 1: Escribir las siete secciones de `docs/RECLAMOS.md`**

1. **Glosario del negocio** — póliza, detalle de póliza, titular, dependiente,
   endoso, reclamo, Case de Salesforce, aseguradora, agente.
2. **Modelo de datos** — las nueve tablas, columna por columna, con el porqué
   de las que no son obvias: `numero` lo genera un trigger, `datos_tipo` es
   JSON con los campos propios de cada tipo de reclamo, `sf_reclamo_id` y
   `sf_case_id` son los dos identificadores distintos que devuelve Salesforce,
   `sf_sync_estado` y `sf_sync_error` registran el resultado del envío.
3. **Máquina de estados** — los siete estados
   (`nuevo`, `documentacion_incompleta`, `en_proceso`, `enviado_aseguradora`,
   `aprobado`, `rechazado`, `pagado_cerrado`), las transiciones permitidas tal
   como las declara `TRANSICIONES` en `lib/reclamos/estados.ts`, y la única
   excepción: desde `pagado_cerrado` solo un administrador puede volver a
   `en_proceso`.
4. **Roles y permisos** — cómo se resuelve el rol en cada petición
   (`portal_users` → `user_portal_access` → `portal_roles`, con
   `buildPerms()` como respaldo en código si la fila no existe), y qué habilita
   cada permiso.
5. **Flujos de usuario** — buscar póliza por identidad, crear un reclamo con el
   asistente, y dar seguimiento con notas y adjuntos.
6. **Contratos de integración** — los dos webhooks. Para
   `consultar-polizas`: qué se envía y qué devuelve, incluido el detalle de que
   ya devuelve reclamos que el portal hoy ignora. Para
   `reclamo-gastos-medicos`: el `multipart/form-data` con los campos exactos
   `identidad`, `iddetalle`, `Diagnostico`, `total`, `dependienteid`,
   `reclamo_id`, `creador_email`, `fecha_gasto` y los `archivoN`, respetando
   las mayúsculas y minúsculas raras del flujo; la cabecera
   `x-mpl-webhook-secret`; la deduplicación por `reclamo_id`; el tiempo de
   espera de 120 000 ms; y que los adjuntos terminan en Google Drive, no en
   Salesforce.
7. **Qué tendría que ofrecer su core** — las capacidades, escritas como
   necesidades y no como una API: consultar pólizas vigentes por identidad de
   titular, resolver dependientes, crear el equivalente a un Case y devolver un
   identificador estable, aceptar adjuntos y decir dónde quedaron, admitir
   reintentos idempotentes por `reclamo_id`, y notificar cambios de estado
   originados fuera del portal.

Todos los ejemplos van con datos inventados y que se vean inventados.

- [ ] **Paso 2: Escribir `README.md`**

Corto: qué es el paquete, cómo levantarlo (`npm ci`, copiar
`.env.local.example`, aplicar la migración, `npm run dev`), cómo correr los
tests, un índice de dónde está cada cosa, y una sección **"Qué no incluye"**
que diga explícitamente que faltan los demás módulos del portal, el historial
de git, las credenciales y cualquier dato real, para que no pierdan tiempo
buscándolos.

- [ ] **Paso 3: Verificar los enlaces internos y los nombres citados**

```bash
cd /c/Users/IT/mpl-reclamos-build
grep -ohE "lib/[a-z-]+/[a-z-]+\.ts|components/[a-z-]+/[a-z-]+\.tsx" docs/RECLAMOS.md README.md \
  | sort -u | while read -r f; do [ -e "$f" ] || echo "NO EXISTE: $f"; done
```

Esperado: sin salida. Un documento que cita archivos inexistentes le hace
perder la confianza al lector en la primera hora.

- [ ] **Paso 4: Commit**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "docs: documento de entrada y README del paquete"
```

---

### Tarea 7: Integraciones sanitizadas y variables de entorno

**Archivos:**
- Crear: `docs/integraciones/flujo-n8n-reclamos-gm.json`
- Crear: `docs/integraciones/campos-salesforce-poliza-detalle.csv`
- Crear: `docs/integraciones/README.md`
- Crear: `.env.local.example`
- Crear: `scripts/verificar-saneamiento.sh` (herramienta interna; ver Tarea 8
  para si viaja o no)

**Interfaces:**
- Consume: nada del código.
- Produce: el material que la Tarea 8 verifica.

- [ ] **Paso 1: Escribir primero el verificador de saneamiento**

Crear `scripts/verificar-saneamiento.sh`:

```bash
#!/usr/bin/env bash
# Falla si el árbol contiene secretos, dominios internos o datos reales.
# Excepción documentada: auth.ts contiene el dominio mpl.hn como dominio
# permitido de inicio de sesión; sin él la autenticación no se entiende.
set -u
prohibidas=(mplasesores.com supabase.co eyJ GOCSPX- gho_ soportetecnico appsjeff)
fallas=0

for aguja in "${prohibidas[@]}"; do
  if git grep -In --fixed-strings -- "$aguja" -- . ':!scripts/verificar-saneamiento.sh' > /tmp/hits.txt 2>/dev/null; then
    echo "PROHIBIDO: $aguja"
    cat /tmp/hits.txt
    fallas=1
  fi
done

# mpl.hn solo puede aparecer en auth.ts
if git grep -In --fixed-strings -- "mpl.hn" -- . ':!auth.ts' ':!scripts/verificar-saneamiento.sh' > /tmp/hits.txt 2>/dev/null; then
  echo "PROHIBIDO: mpl.hn fuera de auth.ts"
  cat /tmp/hits.txt
  fallas=1
fi

if [ "$fallas" -eq 0 ]; then echo "Saneamiento: limpio"; fi
exit "$fallas"
```

- [ ] **Paso 2: Correrlo y verlo fallar**

```bash
cd /c/Users/IT/mpl-reclamos-build
chmod +x scripts/verificar-saneamiento.sh
./scripts/verificar-saneamiento.sh
```

Esperado: FALLA. `proxy.ts` menciona `supabase.co` en la política de seguridad
de contenido, y puede haber comentarios con dominios internos en el código
copiado. Anotar cada hallazgo: son exactamente los que hay que atender.

- [ ] **Paso 3: Atender cada hallazgo**

Regla: un dominio o identificador interno se sustituye por un marcador de
posición evidente (`ejemplo.invalid`, `<url-del-webhook>`), nunca se borra la
línea, porque la línea explica cómo funciona la cosa. Si el hallazgo está en un
comentario que remite a un documento interno del portal
(`ver docs/superpowers/specs/...`), reescribir el comentario para que se
explique solo: el paquete no lleva esos documentos.

- [ ] **Paso 4: Escribir `.env.local.example` recortado**

Solo las variables que el paquete usa, con valores de ejemplo evidentes y sin
dominios reales:

```bash
# Supabase — Project Settings -> API
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.ejemplo.invalid
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu_anon_key
SUPABASE_SERVICE_ROLE_KEY=tu_service_role_key

# Google OAuth — console.cloud.google.com -> Credentials
AUTH_GOOGLE_ID=tu_client_id
AUTH_GOOGLE_SECRET=tu_client_secret

# NextAuth — generar con: openssl rand -base64 32
AUTH_SECRET=tu_clave_secreta_aleatoria

# Consulta de pólizas. Hoy es un webhook que llega a Salesforce; es una de las
# dos integraciones que el core sustituto tendría que ofrecer.
CONSULTAR_POLIZAS_URL=

# Creación del reclamo. Recibe multipart/form-data y reenvía los adjuntos a
# Google Drive. La segunda integración a sustituir.
RECLAMO_GM_WEBHOOK_URL=

# Secreto compartido que autentica las dos llamadas anteriores, en la cabecera
# x-mpl-webhook-secret.
N8N_WEBHOOK_SECRET=
```

La última variable se llama `N8N_WEBHOOK_SECRET`, tal como la lee
`lib/reclamos/webhook-auth.ts`. No se renombra: el ejemplo y el código tienen
que coincidir, y un `.env.example` que no corresponde al código es peor que no
tenerlo.

- [ ] **Paso 5: Sanitizar el flujo de n8n**

Copiar
`/c/Users/IT/mpl-origen/legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json`
a `docs/integraciones/flujo-n8n-reclamos-gm.json` y quitar: la URL de la
instancia, los objetos `credentials` con sus identificadores y nombres, los
identificadores de carpeta de Google Drive, el identificador de organización de
Salesforce, los `webhookId`, y cualquier correo real. Sustituir cada uno por un
marcador de posición.

- [ ] **Paso 6: Copiar el catálogo de campos de Salesforce**

```bash
cd /c/Users/IT/mpl-reclamos-build
cp "/c/Users/IT/mpl-origen/legado-miniportal/referencias/camposreclamospolizaypolizadetalledelimitado.csv" \
   docs/integraciones/campos-salesforce-poliza-detalle.csv
```

Abrirlo y confirmar que es un catálogo de nombres de campo y no un volcado de
registros. **Si contiene filas de datos reales, no viaja**: se reemplaza por una
tabla escrita a mano solo con los nombres de campo y su tipo.

- [ ] **Paso 7: Escribir `docs/integraciones/README.md`**

Dos párrafos: qué es cada archivo, y el aviso de que ambos están sanitizados —
que las URLs, credenciales e identificadores fueron sustituidos y que la
estructura es fiel pero los valores no.

- [ ] **Paso 8: Correr el verificador y verlo pasar**

```bash
cd /c/Users/IT/mpl-reclamos-build
./scripts/verificar-saneamiento.sh
```

Esperado: `Saneamiento: limpio`, código de salida 0.

- [ ] **Paso 9: Confirmar que el código sigue compilando tras las sustituciones**

```bash
cd /c/Users/IT/mpl-reclamos-build
rm -rf .next && npm run build && npm test && npm run lint
```

Esperado: los cuatro en verde.

- [ ] **Paso 10: Commit**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "feat: integraciones sanitizadas y variables de entorno de ejemplo"
```

---

### Tarea 8: Verificación final en árbol limpio

**Archivos:**
- Modificar: ninguno, salvo lo que la verificación obligue a corregir.

**Interfaces:**
- Consume: el árbol completo.
- Produce: la evidencia de que el paquete está listo para salir.

- [ ] **Paso 1: Decidir si `scripts/verificar-saneamiento.sh` viaja**

Recomendación: **no viaja**. Es una herramienta nuestra y su lista de cadenas
prohibidas le dice al lector externo exactamente qué dominios y prefijos de
credencial usamos. Borrarlo del árbol antes del entregable y conservarlo en la
rama de este plan, dentro del repositorio del portal, en
`docs/superpowers/scripts/verificar-saneamiento.sh`.

- [ ] **Paso 2: Clonar a un árbol limpio y verificar ahí**

Un build sobre el directorio de trabajo da falsos verdes: arrastra `.next`,
`node_modules` y archivos sin seguimiento.

```bash
rm -rf /c/Users/IT/mpl-verificacion
git clone /c/Users/IT/mpl-reclamos-build /c/Users/IT/mpl-verificacion
cd /c/Users/IT/mpl-verificacion
npm ci
npm run build
npm test
npm run lint
```

Esperado: los cuatro en verde. Cualquier fallo se arregla en
`mpl-reclamos-build`, se commitea, y se vuelve a clonar desde cero.

- [ ] **Paso 3: Confirmar que no quedó nada de otros portales**

```bash
cd /c/Users/IT/mpl-verificacion
git grep -Iln -iE "rrhh|it-manager|it_manager|soporte|nomina|inventario|onboarding|offboarding|vacaciones|incapacidad|desempeno|organigrama|legado|PENDIENTES"
```

Esperado: sin salida.

- [ ] **Paso 4: Confirmar que no hay secretos ni archivos de entorno**

```bash
cd /c/Users/IT/mpl-verificacion
git ls-files | grep -E "^\.env" || echo "sin archivos .env versionados"
git grep -Iln -E "eyJ[A-Za-z0-9_-]{10,}|GOCSPX-|gho_|re_[A-Za-z0-9]{10,}"
```

Esperado: `.env.local.example` es el único `.env*` versionado, y la segunda
búsqueda no devuelve nada.

- [ ] **Paso 5: Buscar datos personales reales**

```bash
cd /c/Users/IT/mpl-verificacion
git grep -InE "[0-9]{4}-[0-9]{4}-[0-9]{5}|@mpl\.hn|@mplasesores\.com"
```

Esperado: sin salida (el formato de identidad hondureña es `NNNN-NNNN-NNNNN`).
Cualquier coincidencia se sustituye por un valor inventado.

- [ ] **Paso 6: Leer el árbol entero a mano**

```bash
cd /c/Users/IT/mpl-verificacion
git ls-files | wc -l
git ls-files
```

Recorrer la lista archivo por archivo y confirmar que cada uno tiene razón de
estar. Esta lectura no se delega ni se salta: es la última red antes de que el
paquete salga de la empresa.

- [ ] **Paso 7: Commit de las correcciones, si hubo**

```bash
cd /c/Users/IT/mpl-reclamos-build
git add -A
git commit -m "fix: correcciones de la verificacion final"
```

---

### Tarea 9: Publicación y acceso

**Archivos:**
- Crear: `C:/Users/IT/mpl-reclamos-handoff/` — el entregable, un commit.

**Interfaces:**
- Consume: el árbol verificado de la Tarea 8.
- Produce: el repositorio y el acceso de `GarsHn`.

- [ ] **Paso 1: Confirmar la cuenta de GitHub antes de crear nada**

El CLI está autenticado como `appsjeffhn`, que no tiene acceso a
`soportetecnicompl`. Crear el repositorio con esa sesión lo dejaría en la
cuenta equivocada.

```bash
gh auth status
```

Esperado: la cuenta activa es `soportetecnicompl`. Si no lo es, **detente** y
pídele al usuario que autentique esa cuenta (`gh auth login`) antes de seguir.

- [ ] **Paso 2: Construir el entregable sin historial**

```bash
rm -rf /c/Users/IT/mpl-reclamos-handoff
git clone /c/Users/IT/mpl-reclamos-build /c/Users/IT/mpl-reclamos-handoff
cd /c/Users/IT/mpl-reclamos-handoff
rm -rf .git node_modules .next
git init -b main
git add -A
git commit -m "Portal de Reclamos MPL — paquete de analisis para integracion"
git log --oneline
```

Esperado: exactamente un commit.

- [ ] **Paso 3: Confirmar que el historial no viajó**

```bash
cd /c/Users/IT/mpl-reclamos-handoff
git log --oneline | wc -l
git log --format='%an <%ae>' | sort -u
```

Esperado: `1`, y un solo autor. Si aparecen autores o commits del portal, el
`rm -rf .git` no se ejecutó: repetir el paso 2.

- [ ] **Paso 4: Crear el repositorio privado y subirlo**

```bash
cd /c/Users/IT/mpl-reclamos-handoff
gh repo create mpl-reclamos-handoff --private --source=. --remote=origin --push
```

- [ ] **Paso 5: Dar acceso de lectura a `GarsHn`**

```bash
gh api -X PUT "repos/soportetecnicompl/mpl-reclamos-handoff/collaborators/GarsHn" -f permission=pull
```

Antes de ejecutarlo, confirmar con el usuario el permiso exacto: `pull` es solo
lectura. Si se quiere que el repositorio sirva además de canal de preguntas,
hay que dejar los issues habilitados, que es el valor por defecto.

- [ ] **Paso 6: Verificar el resultado desde fuera**

```bash
gh repo view soportetecnicompl/mpl-reclamos-handoff --json name,visibility,isPrivate
gh api "repos/soportetecnicompl/mpl-reclamos-handoff/collaborators" --jq '.[].login'
```

Esperado: privado, y `GarsHn` en la lista.

- [ ] **Paso 7: Limpiar el worktree de origen**

```bash
cd /c/Users/IT/OneDrive/Aplicaciones/Portal-AppsMPL
git worktree remove /c/Users/IT/mpl-origen
git worktree prune
```

- [ ] **Paso 8: Avisar al usuario**

Reportar: la URL del repositorio, que `GarsHn` tiene lectura, el resultado de
las cuatro verificaciones del árbol limpio, y los directorios de trabajo que
quedaron en disco (`mpl-reclamos-build`, `mpl-verificacion`) por si quiere
borrarlos.

---

## Notas para quien ejecute

- **La Tarea 1 puede abortar el plan.** Si `f692036` no está en el origen, todo
  lo demás se construye sobre código con una vulnerabilidad ya corregida. No
  hay forma de compensarlo más adelante.
- **Nunca escribas en el repositorio del portal.** La única excepción es la
  rama de este plan, si hay que ajustar el plan o el spec.
- **Recortar gana a copiar.** Cuando falte un símbolo, la respuesta correcta
  casi siempre es quitar la referencia, no traer otro portal al paquete.
- **Los tests copiados son documentación.** Si uno falla tras un recorte,
  arréglalo de verdad; no lo marques como omitido.
