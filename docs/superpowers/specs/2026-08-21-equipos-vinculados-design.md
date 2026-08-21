# Equipos vinculados (monitores y periféricos) — spec

Casi todo colaborador recibe computadora **y** monitor, y a veces periféricos.
Hoy el portal ya permite registrar y asignar equipos de tipo `monitor`,
`accessory` y `other` sin límite de cantidad por persona — lo que falta es saber
**qué venía con qué**: que el monitor cuelgue de la computadora y que asignar o
devolver la computadora arrastre el conjunto.

## Decisiones tomadas (2026-08-21)

1. **Modelo padre-hijo con `assets.parent_id`** (autorreferencia), no una tabla
   de kits. El usuario lo describió como "el monitor cuelga de la computadora",
   que es exactamente una jerarquía; una tabla `asset_kits` daría flexibilidad
   que nadie pidió (kits sin equipo principal) a cambio de una tabla, sus
   acciones y su pantalla.
2. **Un solo nivel.** Un hijo no puede tener hijos. Sin esto, nada impide una
   cadena de cinco equipos que después nadie entiende, y la cascada tendría que
   ser recursiva.
3. **Cualquier equipo puede ser padre.** No se restringe a `laptop`/`desktop`:
   una base de dock con periféricos colgando es un caso real.
4. **La cascada pregunta, no impone.** Asignar o devolver el padre propone
   arrastrar a los hijos y el usuario confirma. Si declina, se mueve solo el
   padre y los hijos quedan libres pero **siguen vinculados**.
5. **Un hijo se puede mover solo, sin desvincularlo.** A veces el monitor se
   queda en el escritorio y la laptop cambia de manos.
6. **Eliminar el padre no borra a los hijos**: quedan sueltos
   (`on delete set null`).

## Modelo de datos

```sql
alter table assets add column if not exists parent_id uuid
  references assets(id) on delete set null;
```

Dos invariantes que **se hacen cumplir en la base**, no solo en la app, porque
un ciclo o una cadena rompen la cascada y son irreparables desde la interfaz:

- **Un equipo no puede colgar de sí mismo** (`parent_id <> id`).
- **Un solo nivel**: si `A.parent_id = B`, entonces `B.parent_id` debe ser null,
  y ningún equipo puede tener a `A` como padre. Lo garantiza un trigger
  `assets_un_solo_nivel` que rechaza el UPDATE/INSERT con un mensaje en español.

Índice: `idx_assets_parent on assets(parent_id) where parent_id is not null`.

## Comportamiento

### Vincular y desvincular

Dos entradas, porque las dos son naturales según de dónde vengas:

- **Desde la ficha del equipo principal**: acción "Vincular equipos" que lista
  los **candidatos a hijo** y permite marcar varios.
- **Desde el formulario del equipo**: campo "Pertenece a", con los **candidatos
  a padre**.

Por la regla de un solo nivel, los dos conjuntos son distintos y conviene
nombrarlos sin ambigüedad:

- **Candidato a hijo** de `P`: cualquier equipo que no sea `P`, que no tenga ya
  un padre, y que no tenga hijos (si los tiene, ya es padre y no puede pasar a
  ser hijo).
- **Candidato a padre** de `H`: cualquier equipo que no sea `H` y que no tenga
  padre. Que ya tenga otros hijos está bien: eso es justamente un kit.

Desvincular es quitar el `parent_id`. No mueve ni libera nada.

### Asignar el padre

`assignAsset(assetId, employeeId)` sigue asignando **solo** el equipo indicado.
La cascada es una acción aparte, explícita:

```
asignarConVinculados(assetId, employeeId): asigna el padre y todos sus hijos
```

La vista pide confirmación **antes** de llamarla, con el `ConfirmDialog` que ya
existe, enumerando los hijos por marca, modelo y serie. Si el usuario declina,
se llama a `assignAsset` a secas.

El diálogo distingue un caso que de otro modo sorprende: un hijo que **ya está asignado
a otra persona**. Se lista aparte —"Dell P2419 · SN123, hoy con Ana López"—
porque confirmar se lo quita a esa persona, y eso no debe pasar en silencio.

Esto deja la action vieja intacta para el caso de mover un hijo solo, y hace
que la cascada sea imposible de disparar sin querer.

### Devolver el padre

Misma mecánica: `assignAsset(id, null)` libera solo ese equipo;
`asignarConVinculados(id, null)` libera al padre y a los hijos. La vista
pregunta igual.

### Onboarding

En el wizard, marcar un equipo con hijos **marca también a los hijos** y los
muestra anidados bajo el padre, deshabilitados (se mueven con él). El paso de
resumen ya enumera todo lo que se va a asignar, así que la confirmación es la
del propio wizard y no hace falta un diálogo extra dentro del flujo.

`it_onboarding_confirmar` no cambia: recibe la lista completa de ids, y los
hijos ya vienen incluidos.

### Offboarding

No cambia. El paso de equipos a recuperar lista lo que tiene `assigned_to_id`
de esa persona, y los hijos asignados aparecen ahí por sí mismos. Se añade solo
una señal visual de que un equipo cuelga de otro, para que no parezca duplicado.

### Historial

Vincular y desvincular se registran en `activity_log` con los tipos nuevos
`asset_link` y `asset_unlink`, con el actor, igual que el resto.

## Superficie afectada

| Archivo | Cambio |
|---|---|
| `supabase/migrations/20260823000000_assets_vinculados.sql` | columna, índice, trigger de un solo nivel |
| `lib/it-manager/types.ts` | `Asset.parent_id`, y los embebidos `Asset.parent?` / `Asset.children?` (en inglés, como el `employee?` que ya existe); dos `ActivityType` nuevos |
| `lib/it-manager/schemas.ts` | `parent_id` en los esquemas de equipo; esquema de vinculación |
| `lib/it-manager/queries.ts` | `getAssets` trae padre e hijos |
| `lib/it-manager/actions.ts` | `vincularEquipos`, `desvincularEquipo`, `asignarConVinculados` |
| `lib/it-manager/vinculos.ts` (nuevo, puro) | qué equipos pueden ser padre, qué arrastra una asignación, texto de las consecuencias |
| `components/it-manager/assets-view.tsx` | columna/insignia de vínculo, acción de vincular, cascada con confirmación |
| `components/it-manager/employees-view.tsx` | los hijos se muestran anidados bajo su padre |
| `components/it-manager/onboarding-wizard.tsx` | marcar el padre marca los hijos |
| `components/it-manager/offboarding-wizard.tsx` | señal visual de vínculo |
| `components/it-manager/activity-feed.tsx` | iconos y etiquetas de los dos tipos nuevos |

## Fuera de alcance

- **Jerarquías de más de un nivel.** Decisión 2.
- **Periféricos por cantidad** ("10 mouse, 3 asignados"). Es la otra lectura que
  se descartó al elegir esta; si hace falta, es su propio spec.
- **Plantillas de kit** ("kit de oficina" = laptop + monitor + teclado) para
  crear varios equipos de una vez.

## Restricciones del proyecto

- Todo el texto de interfaz y los mensajes de error, en español.
- Supabase solo server-side con `service_role`; no reintroducir grants a
  `anon`/`authenticated`.
- zod 4, con la separación campos/defaults de `lib/it-manager/schemas.ts`: los
  esquemas de edición **no** llevan `.default()`.
- Migraciones idempotentes, aplicadas a mano en el SQL Editor.
- Las funciones de Postgres nuevas se revocan de `public`, `anon` y
  `authenticated`.
- Los tests puros van en `lib/**/*.test.ts`, que es lo único que recoge vitest.
