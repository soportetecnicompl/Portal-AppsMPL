# RRHH · Entrega 2: la jefatura resuelve desde su Inicio

**Goal:** que quien tiene un equipo vea arriba de su Inicio lo que debe decidir y lo apruebe ahí mismo, pasando la solicitud a RRHH sin pasos intermedios.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` (entrega 2, «Inicio de la jefatura»).

## Cambios
1. `lib/rrhh/por-resolver-equipo.ts` (puro): `porResolverDelEquipo(solicitudes, acciones, hoy)` elige las solicitudes guiadas pendientes que la persona puede aprobar como jefe (según `accionesDeSolicitudes`, las mismas reglas que validan las acciones), la más vieja primero, con si pasan a RRHH y los días que llevan esperando. Cuenta aparte las de una sola etapa, que se resuelven en la bandeja. `diasEsperando` cuenta días de calendario sin zona horaria.
2. `components/rrhh/por-resolver-equipo.tsx`: la franja «Por resolver de tu equipo». Reutiliza `AccionesGuiadas` (aprobar, rechazar con motivo, sueldo cuando toca); `AccionesGuiadas` gana la prop opcional `etiquetaAprobar` para decir «Aprobar y pasar a RRHH».
3. `app/portales/rrhh/inicio/page.tsx`: lee las solicitudes pendientes solo si `perms.canApprove` y el alcance es `equipo`. RRHH (alcance `todos`) tiene su bandeja y un colaborador no aprueba nada.

## No incluido (a propósito)
- Evaluaciones del equipo sin responder en la franja: no hay hoy una lectura barata de eso.
- «Quién está fuera hoy y mañana»: el tablero del Inicio ya lo muestra con el alcance de la jefatura.
- Una sección «Mi equipo» en el menú: la jefatura sigue viendo el espacio «Administrar RRHH». Cómo llamarlo para ella es una decisión pendiente.
- El nombre de la jefatura en el recorrido del colaborador y el atraso a 3 días: entrega 3.
