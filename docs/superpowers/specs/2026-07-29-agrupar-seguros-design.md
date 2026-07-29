# Agrupar Reclamos, Pólizas y Órdenes de Trabajo bajo "Seguros"

Fecha: 2026-07-29
Estado: aprobado por el usuario, pendiente de plan de implementación

## Objetivo

Limpiar la pantalla principal (`/portales`) y agrupar los tres módulos del negocio de seguros
bajo una sola entrada, sin tocar el modelo de permisos ni la administración de accesos.

1. Quitar de la pantalla principal los módulos **Reportes** y **CRM**.
2. Crear el módulo **Seguros**, que al abrirse muestra **Reclamos**, **Pólizas** y
   **Órdenes de Trabajo** en una pantalla equivalente a la principal.

## Decisiones tomadas

| Decisión | Elección | Motivo |
|---|---|---|
| Alcance del borrado | Solo Reportes y CRM | RRHH, Nómina e Inventario siguen como "Próximamente": son módulos previstos. |
| Permisos | Seguros agrupa; el permiso sigue siendo por módulo | Conserva la granularidad (dar Pólizas sin Reclamos) y no requiere migrar datos. |
| Direcciones | Los tres módulos se mueven dentro de `/portales/seguros/` | Coherencia entre jerarquía y dirección, con redirecciones permanentes desde las viejas. |

## Contexto del código actual

`lib/portales.ts` exporta un único array `portales` que hoy cumple **dos** papeles a la vez:

- la lista de tarjetas de la pantalla principal (`app/portales/page.tsx`);
- el catálogo de módulos asignables del admin (`app/portales/admin/usuarios/page.tsx` y
  `app/portales/admin/roles/page.tsx`).

Los permisos viven en la tabla `user_portal_access` (`user_id`, `portal_id`, `role`) y los
roles por módulo en `portal_roles`. Cada módulo aplica su propio guard en su `layout.tsx` con su
`PORTAL_ID`. Pólizas y Órdenes de Trabajo son hoy pantallas "Módulo en construcción";
Reclamos es el único con funcionalidad real y acaba de entrar a producción.

`PortalCard` ya distingue tres estados: disponible (muestra la categoría), sin acceso
(`locked`) y "Próximamente" (`url === "#"`). Se reutiliza sin cambios.

## Arquitectura

### Separar el catálogo de la navegación

El riesgo central es el doble papel de `portales`: quitar los tres módulos de ese array los
borraría también del admin, dejando sin forma de asignar sus accesos. Por eso:

- **`portales`** conserva su significado: *los módulos que tienen permiso propio*, que es
  exactamente lo que el admin necesita. Se le añade un campo opcional `grupo?: "seguros"` a
  Reclamos, Pólizas y Órdenes de Trabajo. **El admin no requiere ningún cambio.**
- **`GRUPO_SEGUROS`** se define como una constante `Portal` **fuera** del array `portales`.
  Al no estar en el catálogo, Seguros no aparece como módulo asignable en el admin, que es
  el comportamiento deseado: no tiene permiso propio.
- Las vistas se derivan con helpers, no duplicando datos.

Se descartó mantener dos arrays separados: duplicaría los datos de cada módulo y obligaría
al admin a unirlos.

### Interfaz de `lib/portales.ts`

```ts
export type PortalIconName = /* … */ | "Umbrella"   // nuevo, para Seguros

export interface Portal {
  id: string
  nombre: string
  descripcion: string
  url: string
  icon: PortalIconName
  categoria: string
  grupo?: "seguros"        // nuevo: marca los módulos que viven dentro de Seguros
}

export const portales: Portal[]          // catálogo de módulos con permiso propio (sin crm ni reportes)
export const GRUPO_SEGUROS: Portal       // tarjeta de Seguros; NO forma parte de `portales`

export function portalesRaiz(): Portal[]        // los de `portales` sin `grupo`
export function portalesDeSeguros(): Portal[]   // los de `portales` con grupo === "seguros"
export function buscarPortalPorId(id: string): Portal | undefined  // busca en `portales` + GRUPO_SEGUROS
export function puedeVerSeguros(accessSet: Set<string>, isSuperAdmin: boolean): boolean
```

`buscarPortalPorId` existe porque el aviso de acceso denegado resuelve el nombre a partir del
id que llega en `?sin_acceso=`. Como `GRUPO_SEGUROS` no está en `portales`, una búsqueda solo
sobre el array mostraría el id crudo (`seguros`) en lugar de "Seguros".

`puedeVerSeguros` devuelve `true` si `isSuperAdmin`, o si el usuario tiene acceso a al menos
uno de los tres módulos.

### Pantallas

**`/portales`** muestra `portalesRaiz()` más la tarjeta `GRUPO_SEGUROS`: RRHH, Nómina,
Inventario (los tres "Próximamente"), IT Manager y Seguros. La tarjeta de Seguros se pasa
como `locked={!puedeVerSeguros(...)}`, de modo que un usuario sin acceso a ninguno de los
tres la ve como "Sin acceso", igual que cualquier otro módulo hoy.

**`/portales/seguros`** replica la estructura de la principal —mismo `Header`, misma grilla,
mismo `PortalCard`— con los tres módulos, cada uno con `locked` según *su propio* acceso.
Incluye:

- **Guard propio:** si no es super admin y no tiene acceso a ninguno de los tres, redirige a
  `/portales?sin_acceso=seguros`.
- **Aviso de acceso denegado:** el mismo bloque que la principal, alimentado por
  `?sin_acceso=`, para que cuando el guard de un módulo rechace al usuario el mensaje
  aparezca en Seguros y no dos niveles más arriba.
- Un enlace de vuelta a `/portales`.

### Direcciones y redirecciones

Las tres carpetas se mueven con `git mv` (preserva la historia) dentro de
`app/portales/seguros/`. Los guards mantienen su `PORTAL_ID` actual: los permisos no cambian.

En `next.config.ts` se añade `redirects()` con tres reglas permanentes. El comodín `:path*`
cubre también la ruta base, así que `/portales/reclamos` y `/portales/reclamos/<id>` quedan
ambos atendidos:

```
/portales/reclamos/:path*         → /portales/seguros/reclamos/:path*          (permanent)
/portales/polizas/:path*          → /portales/seguros/polizas/:path*           (permanent)
/portales/ordenes-trabajo/:path*  → /portales/seguros/ordenes-trabajo/:path*   (permanent)
```

## Archivos afectados

**Nuevos**

- `app/portales/seguros/page.tsx` — índice de Seguros con guard y aviso de acceso denegado.
- `lib/portales.test.ts` — tests de los helpers.

**Modificados**

- `lib/portales.ts` — quitar `reportes` y `crm`; añadir `grupo` a los tres módulos y
  actualizar sus `url` a `/portales/seguros/…`; añadir `GRUPO_SEGUROS`, `"Umbrella"` al
  union de iconos y los cuatro helpers.
- `components/portal-icon.tsx` — importar y registrar `Umbrella` en el mapa `ICONS`.
- `app/portales/page.tsx` — usar `portalesRaiz()` + `GRUPO_SEGUROS`, y `buscarPortalPorId`
  para el aviso.
- `next.config.ts` — añadir las tres redirecciones.

**Movidos** (`git mv`), con sus enlaces internos actualizados

| Origen | Destino |
|---|---|
| `app/portales/reclamos/` | `app/portales/seguros/reclamos/` |
| `app/portales/polizas/` | `app/portales/seguros/polizas/` |
| `app/portales/ordenes-trabajo/` | `app/portales/seguros/ordenes-trabajo/` |

Enlaces y redirecciones internas a corregir tras el movimiento:

- `reclamos/page.tsx` — `href="/portales/reclamos/nuevo"`
- `reclamos/nuevo/page.tsx` — `href="/portales/reclamos"` y `redirect('/portales/reclamos')`
- `reclamos/[id]/page.tsx` — `href="/portales/reclamos"`
- los tres `layout.tsx` — `redirect('/portales?sin_acceso=…')` pasa a
  `redirect('/portales/seguros?sin_acceso=…')`

## Verificación

- **Tests unitarios** de los helpers (funciones puras): que `portalesRaiz()` no incluya CRM,
  Reportes ni ninguno de los tres hijos; que `portalesDeSeguros()` devuelva exactamente los
  tres; que `buscarPortalPorId("seguros")` resuelva la tarjeta de grupo; y que
  `puedeVerSeguros` acierte con super admin, acceso a un solo módulo, y sin ningún acceso.
- **`npx tsc --noEmit`** — el cambio de `PortalIconName` y del tipo `Portal` toca el admin por
  tipos, así que el compilador es el que confirma que nada quedó suelto.
- **Build en worktree limpio con `npm ci`** antes de mergear, según
  `verificar-build-en-worktree-limpio`: un build local con el árbol sucio ya produjo un falso
  verde en este repo.
- **Comprobación de las redirecciones** en el preview: que `/portales/reclamos` y
  `/portales/reclamos/<id>` respondan 308 al destino nuevo.

## Integración

El trabajo va en una rama propia, `feature/agrupar-seguros`, partiendo de `main`. **No se
commitea en `main`: auto-despliega a producción en Vercel.** La integración es por PR, con el
build verificado en worktree limpio antes de mergear.

## Fuera de alcance

- Cualquier cambio al modelo de permisos, a `user_portal_access` o a `portal_roles`.
- Los paneles de admin (`usuarios`, `roles`): siguen operando sobre el catálogo `portales`.
- Construir la funcionalidad de Pólizas y Órdenes de Trabajo: siguen como "en construcción".
- Los módulos RRHH, Nómina e Inventario: se quedan como "Próximamente".

## Accesos huérfanos: verificado, no hay

**Resuelto el 2026-07-29: la consulta volvió vacía.** No existen accesos de usuario ni roles
configurados para `crm` ni `reportes`, así que quitarlos del catálogo no deja registros
huérfanos y **el plan no incluye ningún paso de limpieza de datos**. Se conserva abajo el
razonamiento y la consulta por si el caso reaparece al retirar otro módulo del catálogo.

### Razonamiento (para futuras retiradas de módulos)

El admin permite asignar acceso a cualquier módulo del catálogo, incluidos los que están en
"Próximamente". Si existen filas de `user_portal_access` (accesos de usuarios) o de
`portal_roles` (roles configurados) con `portal_id` en `('crm','reportes')`, al quitarlos del
catálogo esos registros quedan en la base pero **invisibles en el admin**, imposibles de
revocar desde la interfaz. No rompen nada, porque no hay rutas que proteger, pero queda
basura. El usuario correrá:

```sql
select 'user_portal_access' as tabla, portal_id, count(*)
from user_portal_access where portal_id in ('crm','reportes') group by portal_id
union all
select 'portal_roles', portal_id, count(*)
from portal_roles where portal_id in ('crm','reportes') group by portal_id;
```

Si en un caso futuro devuelve filas, hay que revocar esos accesos antes de retirar el módulo
del catálogo, porque después ya no son visibles en el admin.
