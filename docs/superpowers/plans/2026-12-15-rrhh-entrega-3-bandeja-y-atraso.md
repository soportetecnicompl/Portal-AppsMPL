# RRHH · Entrega 3: la bandeja en tres grupos, el atraso y el recordatorio

**Goal:** que RRHH vea de un vistazo qué espera a RRHH, qué está con una jefatura y qué ya está lista, y que pueda recordarle a una jefatura la solicitud que lleva más de 3 días.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` («El recorrido de una solicitud»).

## Cambios
1. `lib/rrhh/grupos-solicitudes.ts` (puro): `grupoDe` (Para RRHH / Con jefatura / Listas), `estaAtrasada` (más de `UMBRAL_ATRASO_DIAS = 3` días con la jefatura), `jefeDe` y `recordatorioMailto`.
2. `components/rrhh/solicitudes-view.tsx` (la bandeja de `/vacaciones`): las pestañas «Pendientes / Todas» pasan a «Para RRHH / Con jefatura / Listas / Todas». RRHH abre en «Para RRHH»; una jefatura, en «Con jefatura». Una solicitud atrasada muestra «Atrasada · N días con la jefatura» y, a RRHH, «Recordarle a [jefe]».
3. `/vacaciones?grupo=…` abre la bandeja en un grupo (lo usa el aviso de «Por atender»).
4. `lib/rrhh/atrasadas-server.ts` + `components/rrhh/aviso-atrasadas.tsx`: arriba de «Por atender», para RRHH, «N solicitudes atrasadas con la jefatura».

## Decisiones
- **El recordatorio es un correo ya escrito (`mailto:`) que RRHH manda desde su propio buzón.** No usa el correo del portal (Resend sigue sin dominio verificado) ni crea avisos nuevos en la base: eso exigiría una migración (el CHECK de `rrhh_notificaciones.tipo`), que no se aplica sin aprobación. No sube solo a RRHH ni se resuelve sin la jefatura.
- El correo dice quién, qué y las fechas; nunca el motivo.
- Si RRHH puede aprobar la etapa del jefe (no hay jefe vigente), la solicitud es de RRHH y no cuenta como atrasada con nadie.
- Sin jefe conocido o sin correo, no hay botón: no se inventa un destinatario.
- La de una sola etapa (`flujo 1`) no pasa por la jefatura: para RRHH va en «Para RRHH», para una jefatura en «Con jefatura»; no se marca atrasada.

## No incluido
- Los botones «➕ Nuevo…» de «Por atender»: van con la entrega 5, cuando existan las pantallas de altas.
- Un aviso dentro del portal al jefe (requiere migración; si se quiere, se pide aparte).
