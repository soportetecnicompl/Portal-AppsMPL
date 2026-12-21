-- Reverso de 20261221000000_rrhh_onboarding_pasos_extra.sql
-- Quita los tres pasos de la plantilla. No toca las tareas de procesos ya creados: esas filas
-- viven en rrhh_proceso_tareas y se quedan como están.
begin;

delete from rrhh_plantilla_tareas
 where tipo_proceso = 'onboarding'
   and clave in ('examen_medico', 'seguro_privado', 'registro_secretaria_trabajo');

commit;
