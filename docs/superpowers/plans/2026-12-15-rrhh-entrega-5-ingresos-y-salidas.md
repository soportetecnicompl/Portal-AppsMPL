# RRHH · Entrega 5: Ingresos y salidas

**Goal:** que la pantalla de procesos de alta y baja se llame como su grupo del menú, se pueda filtrar por ingresos y salidas, y que RRHH pueda iniciar un ingreso o una baja desde ella.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` (entrega 5). Opción A elegida en la muestra del navegador.

## Cambios
1. `lib/rrhh/procesos.ts`: dos filtros nuevos, `ingresos` y `salidas` (por tipo y en cualquier estado, para no esconder lo cerrado).
2. `app/portales/rrhh/procesos/page.tsx`: título «Ingresos y salidas», conteo de bloqueados en el subtítulo, botón «Nuevo ingreso» y «Iniciar una baja». Solo con `canCreate` y alcance `todos`, el mismo criterio que la ficha y el alta.
3. `components/rrhh/iniciar-baja.tsx`: elegir persona y fecha de salida real; usa la misma acción `iniciarProceso` que la ficha, así que el servidor vuelve a comprobar alcance y que no haya otra baja abierta. La lista excluye a inactivos y a quien ya tiene una baja en curso.
4. `/colaboradores?nuevo=1` abre el formulario de alta (`AltaColaborador.abiertoInicial`). «Por atender» suma el atajo «Nuevo colaborador».

## No incluido
- «Nuevo trámite» y «Abrir caso»: los inicia el propio colaborador; no hay pantalla para que RRHH los abra a nombre de otro, y crearla es otra funcionalidad.
- Firmas y Plantillas: viven en Documentos (entrega 6) y otra sesión tiene PRs abiertos sobre ellas.
- Sin cambios de permisos ni migraciones.
