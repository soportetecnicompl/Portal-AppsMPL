# RRHH · Entrega 1: Inicio con acciones primero y "Vacaciones y permisos"

**Goal:** que el colaborador vea al entrar qué puede hacer y en qué van sus solicitudes, y que haya una sola puerta para pedir vacaciones.

**Spec:** `docs/superpowers/specs/2026-12-14-rediseno-rrhh-design.md` (entrega 1).

**Decisiones del usuario:** opción A: se quitan las 10 tarjetas de «Mi espacio» y quedan 4 botones de acción (el resto ya está en el menú).

## Cambios
1. `lib/rrhh/seguimiento-solicitud.ts` (puro): `PASOS_SOLICITUD` (Enviada → Con tu jefe → Con RRHH → Lista) y `seguimientoDe(estado)`. Cancelada no tiene recorrido; rechazada se corta sin llegar a «Lista».
2. `components/rrhh/seguimiento-solicitud.tsx`: el recorrido de 4 pasos (servidor, sin estado).
3. `components/rrhh/acciones-inicio.tsx` reemplaza a `mi-espacio.tsx`: Pedir vacaciones o un permiso (va a `/mis-vacaciones/nueva`, ya no a la bandeja `/vacaciones`), Reportar incapacidad, Pedir constancia, Pedir soporte de TI. Mismos permisos que el menú.
4. `solicitudes-recientes.tsx`: «Mis solicitudes» con el recorrido de cada una.
5. `mis-vacaciones-view.tsx` + página: botón «Pedir vacaciones o permiso» (uno solo) y dos pestañas por URL (`?vista=saldo`): «Mis solicitudes» y «Mi saldo y mi historial». Cada solicitud muestra su recorrido.
6. Copy: «(vos)» → «(usted)» en el tablero.

## No incluido (a propósito)
- El nombre de la jefatura en «Con tu jefe» y los días que lleva ahí: llegan con la entrega 2 (Mi equipo) y la 3 (atrasadas).
- El aviso «Te esperan» es el panel «Esperando respuesta» que ya existía en el tablero; no se creó otro.
- «Historial» no es una pestaña aparte: el libro mayor del saldo ya vive dentro de «Mi saldo y mi historial».
