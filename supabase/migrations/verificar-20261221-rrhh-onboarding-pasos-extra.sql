-- ============================================================
-- Verificador de 20261221000000_rrhh_onboarding_pasos_extra.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.
-- Devuelve UNA tabla con una fila por chequeo (el SQL Editor muestra solo el ultimo select).

with chequeos as (
  select 1 as orden,
         'los tres pasos existen en la plantilla de onboarding de RRHH' as chequeo,
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and carril = 'rrhh'
             and clave in ('examen_medico', 'seguro_privado', 'registro_secretaria_trabajo')) as obtenido,
         3 as esperado,
         'Sin ellos los ingresos nuevos no traen estos pasos' as por_que

  union all
  select 2,
         'los tres son obligatorios y no bloquean el cierre',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding'
             and clave in ('examen_medico', 'seguro_privado', 'registro_secretaria_trabajo')
             and obligatoria and not bloquea_cierre),
         3,
         'Es lo que Jeffrey confirmo: igual que IHSS y RAP antes de la reforma'

  union all
  select 3,
         'ninguna plantilla de OFFBOARDING recibio estos pasos',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso <> 'onboarding'
             and clave in ('examen_medico', 'seguro_privado', 'registro_secretaria_trabajo')),
         0,
         'Solo se tocan los ingresos'
)
select orden,
       case when esperado is null then 'informativo'
            when obtenido = esperado then 'OK' else 'FALLA' end as resultado,
       chequeo, obtenido, esperado, por_que
  from chequeos
 order by orden;
