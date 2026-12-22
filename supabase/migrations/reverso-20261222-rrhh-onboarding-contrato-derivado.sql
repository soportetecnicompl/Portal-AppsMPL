-- REVERSO de 20261222000000_rrhh_onboarding_contrato_derivado.sql
--
-- NO es una migración (por eso empieza con `reverso-`): se pega en el SQL Editor solo si hay que
-- volver atrás. Es idempotente.
--
-- Devuelve el paso `contrato_firmado` del onboarding a 'declarativa' (casilla que RRHH marca a mano),
-- sin tipo de documento y sin plantilla de firma. Solo la PLANTILLA: las tareas de procesos ya
-- creados quedan como están. Si después se quiere volver a una tarea de firma por plantilla, se
-- configura a mano con docs/operacion/firma-configurar-tareas.md.
--
-- Ojo: si el código nuevo sigue desplegado, un proceso nuevo traerá este paso como casilla y el motor
-- lo tratará como declarativa; no rompe nada, pero ya no se comprobará solo.

begin;

update rrhh_plantilla_tareas
   set clase = 'declarativa',
       tipo_documento = '',
       plantilla_firma_id = null
 where tipo_proceso = 'onboarding'
   and clave = 'contrato_firmado';

commit;
