-- Reverso de 20261229000000_rrhh_salida_carta_referencia.sql
-- Quita el paso del seguro y repone los textos, solo si siguen siendo los que puso la migración.
-- No toca las tareas de procesos ya creados (viven en rrhh_proceso_tareas).
begin;

delete from rrhh_plantilla_tareas
 where tipo_proceso = 'offboarding' and clave = 'baja_seguro_privado';

update rrhh_plantilla_tareas
   set titulo = 'Constancia de trabajo'
 where tipo_proceso = 'offboarding' and clave = 'constancia_entregada'
   and titulo = 'Carta de referencia laboral';

update rrhh_plantilla_tareas
   set descripcion = 'Constancia laboral entregada a la persona.'
 where tipo_proceso = 'offboarding' and clave = 'constancia_entregada'
   and descripcion = 'Carta de referencia laboral entregada a la persona. No indica el sueldo.';

commit;
