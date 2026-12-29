-- ============================================================
-- Verificador de 20261229000002_rrhh_alerta_jefatura.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.

with chequeos as (
  select 1 as orden, 'la politica existe, en dias habiles' as chequeo,
         (select count(*)::int from rrhh_politicas
           where clave = 'vacaciones.alerta_jefatura_dias' and unidad = 'dias_habiles') as obtenido,
         1 as esperado, 'Se edita en Catalogos, Politicas. Sin valor no se avisa a nadie' as por_que
  union all
  select 2, 'la campana admite la alerta y los tres avisos de compensacion',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_notificaciones_tipo_check'
             and pg_get_constraintdef(oid) like '%alerta_vacaciones%'
             and pg_get_constraintdef(oid) like '%credito_propio%'),
         1, 'Sin ella el aviso no se guarda'
)
select orden, case when obtenido = esperado then 'OK' else 'FALLA' end as resultado,
       chequeo, obtenido, esperado, por_que
  from chequeos order by orden;
