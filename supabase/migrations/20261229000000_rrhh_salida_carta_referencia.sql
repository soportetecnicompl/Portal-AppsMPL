-- ============================================================
-- RRHH — salida de personal: carta de referencia y baja del seguro médico privado
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase. Reverso:
-- reverso-20261229-rrhh-salida-carta-referencia.sql. No depende del código nuevo.
--
-- Lo pidió Recursos Humanos: al salir se entrega una CARTA DE REFERENCIA LABORAL, no una constancia
-- (la constancia indica el sueldo), y falta dar de baja a la persona en el seguro médico privado.
--
--   constancia_entregada   cambia su título y su descripción. La CLAVE no cambia: los procesos
--                          abiertos guardan la suya y el historial sigue apuntando a la misma tarea.
--   baja_seguro_privado    (orden 35) casilla obligatoria que no bloquea el cierre, igual que
--                          «Baja en IHSS» y «Baja en RAP».
--
-- Solo se reescribe un texto que siga siendo el original: lo que RRHH haya ajustado desde «Pasos de
-- los procesos» se respeta. Solo afecta a procesos NUEVOS: la checklist se copia al crear el proceso.

begin;

update rrhh_plantilla_tareas
   set titulo = 'Carta de referencia laboral'
 where tipo_proceso = 'offboarding' and clave = 'constancia_entregada'
   and titulo = 'Constancia de trabajo';

update rrhh_plantilla_tareas
   set descripcion = 'Carta de referencia laboral entregada a la persona. No indica el sueldo.'
 where tipo_proceso = 'offboarding' and clave = 'constancia_entregada'
   and descripcion = 'Constancia laboral entregada a la persona.';

insert into rrhh_plantilla_tareas
  (tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre, ticket_type)
values
  ('offboarding', 'rrhh', 'declarativa', 'baja_seguro_privado',
     'Baja en el seguro médico privado', 'Persona dada de baja en el seguro médico privado de la empresa.',
     35, true, false, '')
on conflict (tipo_proceso, clave) do nothing;

commit;
