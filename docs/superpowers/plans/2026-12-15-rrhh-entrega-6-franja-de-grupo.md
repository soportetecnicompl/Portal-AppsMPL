# RRHH · Entrega 6: la franja del grupo y los títulos como el menú

**Goal:** que las pantallas de un mismo grupo del menú (Desempeño y clima, Documentos, Personas, Ausencias, Mis ausencias, Mi expediente) se sientan como un grupo: una franja con las hermanas arriba de cada pantalla, y títulos que coincidan con el menú. Opción A elegida en la muestra.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` (entrega 6).

## Cambios
1. `lib/rrhh/menu-espacios.ts`: `hermanasDelGrupo(pathname, menu, preferido)` (puro, con tests). Sale del mismo menú organizado que la barra lateral, así que no ofrece nada que el menú de esa persona no tenga. `null` para enlaces directos, rutas ajenas o grupos de una sola entrada.
2. `components/rrhh/franja-grupo.tsx` (cliente) y su montaje en `app/portales/rrhh/layout.tsx`, con las mismas opciones que la barra lateral. Para rutas que están en los dos espacios (p. ej. Desempeño) usa el espacio que dejó elegido el interruptor (cookie).
3. Títulos como el menú: «Evaluaciones 360», «Clima (Pulse)» y «Archivos».

## No incluido
- Casos: su texto es igual para todos a propósito (estar en el menú no dice nada de quien mira).
- Firmas y Plantillas: la franja las muestra como hermanas de Documentos, pero sus pantallas no se tocan (otra sesión tiene PRs abiertos: #142 a #145 y #132).
- Sin cambios de permisos ni de las pantallas por dentro. Sin migraciones.
