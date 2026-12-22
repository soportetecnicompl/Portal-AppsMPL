-- ============================================================
-- RRHH — onboarding: «Contrato firmado» pasa a ser un paso DERIVADO de la firma
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- Reverso: reverso-20261222-rrhh-onboarding-contrato-derivado.sql.
-- Verificador: verificar-20261222-rrhh-onboarding-contrato-derivado.sql (una sola consulta).
--
-- Qué cambia: el paso `contrato_firmado` del onboarding de RRHH deja de ser una tarea de firma por
-- plantilla ('firma') o una casilla ('declarativa') y pasa a 'derivada': el motor de procesos lo
-- comprueba solo, mirando el contrato vigente de la persona y si ya está firmado. Sin marca a mano,
-- sin tipo de documento, sin plantilla de firma y sin dato requerido.
--
-- ORDEN DE DESPLIEGUE (importa):
--   1. PRIMERO el código: el PR de la rama feat/contrato-firmado-derivado en producción. El motor
--      viejo no conoce `contrato_firmado` como derivada y la reportaría «no comprobable».
--   2. DESPUÉS esta migración.
--
-- Solo afecta a procesos NUEVOS: la checklist se copia al crear el proceso, así que las tareas de
-- procesos ya creados se quedan como están.
--
-- NO volver a correr 20261216000000_rrhh_onboarding_soportes.sql DESPUÉS de esta: su `do update`
-- devolvería `contrato_firmado` a 'firma' (o 'declarativa' si no hay plantilla de contrato). Si
-- alguna vez hay que re-correr la 20261216, se vuelve a correr esta enseguida.
--
-- Restricciones de la base que esta fila respeta: `rrhh_plantilla_derivada_es_de_it` ya se soltó en
-- 20261216 (una derivada puede ser del carril RRHH); las de clase 'subida' / 'firma' no aplican a una
-- 'derivada'; y `rrhh_tarea_derivada_no_se_marca` (completada = false) vive en rrhh_proceso_tareas y no
-- se toca aquí.

begin;

update rrhh_plantilla_tareas
   set clase = 'derivada',
       tipo_documento = '',
       plantilla_firma_id = null,
       dato_requerido = ''
 where tipo_proceso = 'onboarding'
   and clave = 'contrato_firmado';

commit;

-- Para comprobar a ojo después de correrla (el verificador hace lo mismo con números):
--   select clave, clase, tipo_documento, dato_requerido, plantilla_firma_id
--     from rrhh_plantilla_tareas
--    where tipo_proceso = 'onboarding' and carril = 'rrhh' order by orden;
