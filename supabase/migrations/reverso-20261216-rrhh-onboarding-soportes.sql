-- REVERSO de 20261216000000_rrhh_onboarding_soportes.sql
--
-- NO es una migración (por eso empieza con `reverso-`): se pega en el SQL Editor solo si hay que
-- volver atrás. Es idempotente.
--
-- Qué hace, en este orden (el orden importa: los CHECK viejos solo se pueden recrear cuando ya no
-- queda ninguna fila que los incumpla):
--   1. Vuelve a 'declarativa' toda tarea 'derivada' del carril RRHH, en la plantilla y en las tareas
--      de proceso (`completada` ya es false en las derivadas, así que no choca con nada).
--   2. Devuelve los pasos del onboarding de RRHH a su seed original: contrato_firmado, alta_ihss y
--      alta_rap vuelven a 'declarativa', sin tipo_documento, sin dato_requerido y sin plantilla de
--      firma. Solo la PLANTILLA; las tareas de procesos ya creados quedan como están.
--   3. Recrea rrhh_plantilla_derivada_es_de_it y rrhh_tarea_derivada_es_de_it con su definición
--      original (20260823000000_rrhh_procesos.sql; ninguna migración posterior las tocó).
--   4. Quita los CHECK y las columnas dato_requerido (las dos tablas) y valor.
--
-- PERDIDA DE DATOS: `rrhh_proceso_tareas.valor` guarda lo que IT anotó (cuentas de correo, accesos);
-- al borrar la columna eso se pierde. Antes de correr el reverso, si importa, respaldarlo:
--
--   select id, proceso_id, clave, valor from rrhh_proceso_tareas where valor <> '';
--
-- Lo mismo con dato_requerido de las tareas ya creadas. El número de afiliación en sí NO se pierde:
-- vive en rrhh_expediente (num_ihss / num_rap).
--
-- Ojo con el paso 2: si RRHH ya había puesto su propia plantilla de firma en contrato_firmado antes
-- de esta migración, el reverso la deja en 'declarativa' igual (el seed original no la tenía).
-- Volver a ponerla a mano con firma-configurar-tareas.md.

begin;

-- ── 1. Derivadas de RRHH → declarativas ────────────────────────────────────
update rrhh_plantilla_tareas
   set clase = 'declarativa'
 where clase = 'derivada' and carril = 'rrhh';

update rrhh_proceso_tareas
   set clase = 'declarativa'
 where clase = 'derivada' and carril = 'rrhh';

-- ── 2. Pasos de RRHH del onboarding a su seed original ─────────────────────
-- En un bloque porque, si el reverso ya corrió, dato_requerido ya no existe y un update plano fallaría.
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'rrhh_plantilla_tareas'
                and column_name = 'dato_requerido') then
    update rrhh_plantilla_tareas
       set clase              = 'declarativa',
           tipo_documento     = '',
           dato_requerido     = '',
           plantilla_firma_id = null
     where tipo_proceso = 'onboarding'
       and clave in ('contrato_firmado', 'alta_ihss', 'alta_rap');
  end if;
end $$;

-- ── 3. Las restricciones «derivada es de IT», como estaban ─────────────────
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_derivada_es_de_it;
alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_derivada_es_de_it check (clase <> 'derivada' or carril = 'it');

alter table rrhh_proceso_tareas
  drop constraint if exists rrhh_tarea_derivada_es_de_it;
alter table rrhh_proceso_tareas
  add constraint rrhh_tarea_derivada_es_de_it check (clase <> 'derivada' or carril = 'it');

-- ── 4. Fuera los CHECK y las columnas nuevas ───────────────────────────────
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_dato_requerido_valido;
alter table rrhh_proceso_tareas
  drop constraint if exists rrhh_tarea_dato_requerido_valido;

alter table rrhh_plantilla_tareas drop column if exists dato_requerido;
alter table rrhh_proceso_tareas   drop column if exists dato_requerido;
alter table rrhh_proceso_tareas   drop column if exists valor;

commit;
