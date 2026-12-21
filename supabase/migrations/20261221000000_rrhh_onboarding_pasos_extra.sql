-- ============================================================
-- RRHH — onboarding: tres pasos más del carril de RRHH (examen médico, seguro privado y registro
-- ante la Secretaría de Trabajo)
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase. Reverso: reverso-20261221-rrhh-onboarding-pasos-extra.sql.
-- No depende del código nuevo: son filas de la plantilla con columnas que ya existen.
--
-- Pendiente de la reforma del onboarding: Jeffrey confirmó (2026-12-21) que los tres pasos se
-- siembran como casillas que RRHH marca a mano ('declarativa'), obligatorios y sin bloquear el
-- cierre del proceso, igual que «Alta en IHSS» y «Alta en RAP» antes de la reforma.
--
--   examen_medico                 (orden 42)  Examen médico de ingreso
--   seguro_privado                (orden 44)  Inscripción en el seguro privado
--   registro_secretaria_trabajo   (orden 46)  Registro del contrato ante la Secretaría de Trabajo
--
-- Solo afecta a procesos NUEVOS: la checklist se copia al crear el proceso. Si RRHH ya creó un paso con
-- la misma clave, se respeta (`on conflict do nothing`): no se pisa lo que haya ajustado a mano.
-- Cualquiera de los tres se puede cambiar después a «subida» con documento desde
-- «Pasos de los procesos» (menú de RRHH).

begin;

insert into rrhh_plantilla_tareas
  (tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre, ticket_type)
values
  ('onboarding', 'rrhh', 'declarativa', 'examen_medico',
     'Examen médico', 'Examen médico de ingreso realizado y resultado recibido.',
     42, true, false, ''),
  ('onboarding', 'rrhh', 'declarativa', 'seguro_privado',
     'Seguro privado', 'Persona inscrita en el seguro privado de la empresa.',
     44, true, false, ''),
  ('onboarding', 'rrhh', 'declarativa', 'registro_secretaria_trabajo',
     'Registro en la Secretaría de Trabajo', 'Contrato registrado ante la Secretaría de Trabajo.',
     46, true, false, '')
on conflict (tipo_proceso, clave) do nothing;

commit;

-- Para comprobar a ojo después de correrla (el verificador hace lo mismo con números):
--   select clave, clase, orden, obligatoria, bloquea_cierre
--     from rrhh_plantilla_tareas
--    where tipo_proceso = 'onboarding' and carril = 'rrhh' order by orden;
