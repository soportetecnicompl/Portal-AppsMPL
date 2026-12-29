-- ============================================================
-- Verificador de 20261229000000_rrhh_salida_carta_referencia.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.

with chequeos as (
  select 1 as orden,
         'la salida ya no pide la constancia de trabajo original' as chequeo,
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'offboarding' and clave = 'constancia_entregada'
             and (titulo = 'Constancia de trabajo' or descripcion = 'Constancia laboral entregada a la persona.')) as obtenido,
         0 as esperado,
         'La constancia indica el sueldo; en la salida se entrega la carta de referencia' as por_que

  union all
  select 2, 'el paso conserva su clave',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'offboarding' and clave = 'constancia_entregada'),
         1, 'Los procesos abiertos apuntan a esa clave'

  union all
  select 3, 'existe la baja del seguro privado, obligatoria y sin bloquear el cierre',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'offboarding' and carril = 'rrhh' and clave = 'baja_seguro_privado'
             and obligatoria and not bloquea_cierre),
         1, 'Igual que IHSS y RAP. Si RRHH la ajusto despues, este chequeo puede dar FALLA sin ser un error'
)
select orden, case when obtenido = esperado then 'OK' else 'FALLA' end as resultado,
       chequeo, obtenido, esperado, por_que
  from chequeos order by orden;
