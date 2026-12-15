# RRHH · Entrega 7: Catálogos en pestañas

**Goal:** que Catálogos deje de ser una página de ocho secciones apiladas y se vea una pestaña por tema. Opción A elegida en la muestra. Analítica ya tiene sus pestañas y no se toca.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` (entrega 7).

## Cambios
1. `lib/rrhh/secciones-catalogos.ts` (puro, con tests): las cinco pestañas (Estructura · Políticas y reglas · Plantillas · Clima · Casos), cuáles existen para cada persona y cuál se abre.
2. `components/rrhh/secciones-catalogos.tsx` (cliente): elige qué sección se ve; las demás quedan montadas y ocultas para no perder lo que se estaba escribiendo. La pestaña queda en `?seccion=`.
3. `app/portales/rrhh/catalogos/page.tsx`: las mismas secciones, con las mismas lecturas y las mismas condiciones de permiso, repartidas en pestañas. Clima solo para quien administra el Pulse; Casos solo para el super admin activo. Pedir por la URL una pestaña que no se tiene abre la primera.
4. El título «Catálogos» pasa de `CatalogosView` a la página (si no, desaparecía al cambiar de pestaña).

## Lo que no cambia
Permisos, consultas, acciones, datos. Las pruebas estructurales que leen la página siguen valiendo tal cual (las líneas de cada condición se conservaron). Solo la prueba de receptores de casos abre su pestaña (`?seccion=casos`).

Sin migraciones.
