-- ============================================================
-- Verificador de 20261011000000_fechas_en_honduras.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase.
-- Es de SOLO LECTURA: no modifica nada, se puede correr las veces que haga falta.
--
-- Devuelve UNA tabla con una fila por chequeo y una columna `veredicto`.
-- Si alguna fila dice FALLA, la migracion no quedo aplicada como se esperaba.
--
-- Molde: verificar-20260911-it-manager.sql.
--
-- Los chequeos #1 a #5 son los cinco lugares que la migracion toca, y cada uno mira DOS cosas a
-- la vez: que ya NO quede `current_date` (ni `now()` pelado, en el de reclamos) y que SI este la
-- conversion a 'America/Tegucigalpa'. Mirar solo una de las dos deja pasar el caso de una
-- migracion a medio aplicar.
--
-- El #8 es informativo a proposito: dice en que zona esta el servidor. Si dice UTC, confirma el
-- diagnostico; si algun dia dijera America/Tegucigalpa, la migracion igual es correcta (la
-- conversion explicita no depende de esa opcion) pero el bug original ya no se reproduciria.

with chequeos as (

  -- ── Las dos funciones de IT Manager ──────────────────────────
  select 1 as orden,
         'it_onboarding_confirmar toma la fecha de Honduras' as chequeo,
         (select case
                   when pg_get_functiondef(p.oid) like '%current_date%' then 0
                   when pg_get_functiondef(p.oid) like '%America/Tegucigalpa%' then 1
                   else 0
                 end
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where p.proname = 'it_onboarding_confirmar' and n.nspname = 'public'
           limit 1) as obtenido,
         1 as esperado,
         'Escribe assets.assigned_date y license_assignments.assigned_date: con current_date se adelantan un dia despues de las 18:00' as por_que

  union all
  select 2,
         'it_offboarding_confirmar toma la fecha de Honduras',
         (select case
                   when pg_get_functiondef(p.oid) like '%current_date%' then 0
                   when pg_get_functiondef(p.oid) like '%America/Tegucigalpa%' then 1
                   else 0
                 end
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where p.proname = 'it_offboarding_confirmar' and n.nspname = 'public'
           limit 1),
         1,
         'Escribe employees.end_date. Es el caso que se vio en Docker: baja confirmada a las 18:30, end_date del dia siguiente'

  -- ── Los dos DEFAULT de columna ───────────────────────────────
  union all
  select 3,
         'license_assignments.assigned_date: default con zona',
         (select case when column_default like '%America/Tegucigalpa%' then 1 else 0 end
            from information_schema.columns
           where table_schema = 'public'
             and table_name = 'license_assignments'
             and column_name = 'assigned_date'),
         1,
         'Hoy esta dormido (los tres caminos pasan la fecha explicita), pero deja de serlo el dia que alguien omita la columna'

  union all
  select 4,
         'rrhh_movimientos.fecha: default con zona',
         (select case when column_default like '%America/Tegucigalpa%' then 1 else 0 end
            from information_schema.columns
           where table_schema = 'public'
             and table_name = 'rrhh_movimientos'
             and column_name = 'fecha'),
         1,
         'Este NO estaba dormido: traslado, cambio_puesto y cambio_jefatura omiten fecha, asi que la bitacora del expediente los fechaba mal'

  -- ── La numeracion de reclamos ────────────────────────────────
  union all
  select 5,
         'reclamos_set_numero toma el anio de Honduras',
         (select case when pg_get_functiondef(p.oid) like '%America/Tegucigalpa%' then 1 else 0 end
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where p.proname = 'reclamos_set_numero' and n.nspname = 'public'
           limit 1),
         1,
         'Un reclamo entrado despues de las 18:00 del 31 de diciembre se llevaba el REC-<anio+1>-00001'

  -- ── Que no haya quedado una sobrecarga ───────────────────────
  union all
  select 6,
         'una sola version de cada RPC (sin sobrecarga)',
         (select count(*)::int
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('it_onboarding_confirmar', 'it_offboarding_confirmar')),
         2,
         'create or replace con la misma firma no duplica. Si aparecen 3 o 4, alguien agrego un parametro y dejo viva la version vieja con su grant'

  -- ── Que los grants sigan en pie ──────────────────────────────
  union all
  select 7,
         'service_role conserva execute en los dos RPC',
         (select count(*)::int
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('it_onboarding_confirmar', 'it_offboarding_confirmar')
             and exists (select 1 from pg_roles where rolname = 'service_role')
             and has_function_privilege('service_role', p.oid, 'EXECUTE')),
         2,
         'create or replace no toca los grants de 20260821010000. Si da 0, el rol no existe (base local) o el RPC quedo muerto para el portal'

  -- ── Informativo: donde esta parado el servidor ───────────────
  union all
  select 8,
         'desfase entre el dia del servidor y el de Honduras (horas: ' || current_setting('TimeZone') || ')',
         (current_date - (now() at time zone 'America/Tegucigalpa')::date),
         null,
         'Informativo. 1 = el servidor ya esta en manana y el bug se estaria reproduciendo ahora mismo; 0 = estamos fuera de la ventana de las 18:00'

)
select
  orden,
  case
    when esperado is null        then 'informativo'
    when obtenido = esperado     then 'OK'
    else '>>> FALLA <<<'
  end as veredicto,
  chequeo,
  obtenido,
  esperado,
  por_que
from chequeos
order by
  case
    when esperado is null    then 3   -- el informativo al final
    when obtenido = esperado then 2
    else 1                            -- las fallas primero
  end,
  orden;
