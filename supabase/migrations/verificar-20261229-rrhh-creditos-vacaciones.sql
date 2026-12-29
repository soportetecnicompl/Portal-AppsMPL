-- ============================================================
-- Verificador de 20261229000001_rrhh_creditos_vacaciones.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.

with chequeos as (
  select 1 as orden, 'la tabla existe con RLS encendida' as chequeo,
         (select count(*)::int from pg_class where oid = to_regclass('public.rrhh_creditos_vacaciones') and relrowsecurity) as obtenido,
         1 as esperado, 'Sin la tabla el portal no puede calcular ningun saldo' as por_que
  union all
  select 2, 'anon y authenticated no tienen ningun permiso',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'rrhh_creditos_vacaciones' and grantee in ('anon', 'authenticated')),
         0, 'Solo el servidor la toca'
  union all
  select 3, 'service_role lee, inserta y actualiza, y no puede borrar',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'rrhh_creditos_vacaciones' and grantee = 'service_role'),
         3, 'Un credito se anula, no se borra'
  union all
  select 4, 'el trigger que impide editar esta puesto',
         (select count(*)::int from pg_trigger where tgname = 'rrhh_creditos_solo_avanza' and not tgisinternal),
         1, 'Lo registrado no se edita'
  union all
  select 5, 'los cinco CHECK de la tabla',
         (select count(*)::int from pg_constraint
           where conname in ('rrhh_creditos_estado_check', 'rrhh_creditos_dias_check', 'rrhh_creditos_horas_check',
                             'rrhh_creditos_motivo_check', 'rrhh_creditos_rastro_check')),
         5, 'Dias de medio en medio, motivo y rastro obligatorios'
  union all
  select 6, 'un dia no se compensa dos veces (indice unico)',
         (select count(*)::int from pg_indexes
           where indexname = 'rrhh_creditos_un_vivo_por_dia' and indexdef ilike 'create unique index%'),
         1, 'La jefatura lo pide y RRHH ademas lo agrega'
  union all
  select 7, 'la campana admite los tres avisos',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_notificaciones_tipo_check'
             and pg_get_constraintdef(oid) like '%credito_nuevo%'
             and pg_get_constraintdef(oid) like '%credito_resuelto%'
             and pg_get_constraintdef(oid) like '%credito_propio%'),
         1, 'Sin ellos el aviso no se guarda'
)
select orden, case when obtenido = esperado then 'OK' else 'FALLA' end as resultado,
       chequeo, obtenido, esperado, por_que
  from chequeos order by orden;
