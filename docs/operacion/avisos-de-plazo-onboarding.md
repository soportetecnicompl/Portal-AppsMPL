# Avisos de plazo del onboarding

Los avisa el cron diario existente (`/api/rrhh/avisos-diarios`, 13:00 UTC, ver `vercel.json`) como
**sexto paso**: `correrAvisosDePlazoDeProcesos` en `lib/rrhh/avisos-server.ts`. No hay un cron nuevo.

## Qué avisa

Solo onboardings abiertos o bloqueados con fecha de ingreso, y solo al **carril** (RRHH o IT) que
tiene tareas obligatorias sin hacer. La regla es `avisosDeProceso` (`lib/rrhh/avisos.ts`):

| Faltan para ingresar | Aviso | A quién |
| --- | --- | --- |
| 1 a 3 días | `proceso_ingreso_pendiente` | solo el carril con pendientes |
| 0 (hoy) | `proceso_ingresa_hoy_sin_listo` | cada carril con pendientes |
| 4 o más, vencido, sin fecha, cerrado | nada | — |

`proceso_fecha_cambiada` va a IT cuando se inicia un onboarding con fecha, o se cambia su fecha
(`cambiarFechaProceso`), si el proceso tiene tareas de IT. No se repite por día.

## A quién le llega

A todas las personas **activas** con el rol del carril **y acceso a la empresa del proceso**
(más los super admin): RRHH = `admin_rrhh`, `analista_rrhh`; IT = `admin`, `tecnico`.
Es un **correo** por persona: la campana (`rrhh_notificaciones`) es del portal de RRHH y IT no la ve.

## No se repite

Antes de enviar se reserva `proceso:<id>:<tipo>:<carril>:<día>` en `rrhh_avisos_enviados`; si el
envío falla se libera. Correr el job dos veces el mismo día no manda nada de nuevo. Si un carril no
tiene a nadie con el rol, no se reserva y se reintenta al día siguiente.

## Correos

No salen hasta verificar el dominio en Resend (pendiente a propósito). La reserva y el resultado
del cron funcionan igual: el cuerpo trae `plazos: { enviados, fallidos, yaAvisados, evaluados }`
sin nombres ni correos.
