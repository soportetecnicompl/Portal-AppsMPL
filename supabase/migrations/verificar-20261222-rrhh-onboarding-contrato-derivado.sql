-- ============================================================
-- Verificador de 20261222000000_rrhh_onboarding_contrato_derivado.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.
-- Devuelve UNA tabla con una fila por chequeo (el SQL Editor muestra solo el ultimo select).

with chequeos as (
  select 1 as orden,
         'contrato_firmado es derivada del carril rrhh en la plantilla de onboarding' as chequeo,
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and carril = 'rrhh'
             and clave = 'contrato_firmado' and clase = 'derivada') as obtenido,
         1 as esperado,
         'Si sigue como firma o declarativa, el motor no lo comprueba solo' as por_que

  union all
  select 2,
         'contrato_firmado no lleva tipo_documento ni plantilla_firma_id',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'contrato_firmado'
             and tipo_documento = '' and plantilla_firma_id is null),
         1,
         'Una derivada no pide documento ni plantilla: lo deriva de la firma del contrato'

  union all
  select 3,
         'alta_ihss y alta_rap siguen siendo de subida',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave in ('alta_ihss', 'alta_rap') and clase = 'subida'),
         2,
         'Esta migracion solo toca contrato_firmado'

  union all
  select 4,
         'expediente_completo sigue siendo derivada',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'expediente_completo' and clase = 'derivada'),
         1,
         'Esta migracion solo toca contrato_firmado'

  union all
  select 5,
         'induccion sigue siendo declarativa',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'induccion' and clase = 'declarativa'),
         1,
         'Esta migracion solo toca contrato_firmado'
)
select orden,
       case when esperado is null then 'informativo'
            when obtenido = esperado then 'OK' else 'FALLA' end as resultado,
       chequeo, obtenido, esperado, por_que
  from chequeos
 order by orden;
