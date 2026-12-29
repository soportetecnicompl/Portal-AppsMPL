-- ============================================================
-- Verificador de 20261229000003_rrhh_prenatal_postnatal.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.

with chequeos as (
  select 1 as orden, 'el CHECK de tipo admite prenatal, postnatal y maternidad' as chequeo,
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_incapacidades_tipo_check'
             and pg_get_constraintdef(oid) like '%prenatal%'
             and pg_get_constraintdef(oid) like '%postnatal%'
             and pg_get_constraintdef(oid) like '%maternidad%') as obtenido,
         1 as esperado, 'Sin el, el portal no puede registrar los dos tipos nuevos' as por_que
  union all
  select 2, 'los dos parametros estan sembrados',
         (select count(distinct clave)::int from rrhh_parametros_legales
           where clave in ('incapacidad.prenatal.dias_patrono', 'incapacidad.postnatal.dias_patrono')),
         2, 'Se cargan en Catalogos, Parametros legales'
)
select orden, case when obtenido = esperado then 'OK' else 'FALLA' end as resultado,
       chequeo, obtenido, esperado, por_que
  from chequeos order by orden;
