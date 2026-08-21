-- Verificación de las migraciones del 2026-08-21:
--   20260821000000_super_admin_guardrail.sql
--   20260821010000_it_manager_nucleo.sql
--
-- SOLO LECTURA: no escribe ni modifica nada. Pegar completo en
-- Supabase → SQL Editor → New query → Run. Todas las filas deben decir OK.

with chequeos(orden, chequeo, estado, detalle) as (

  -- ── Super admin ────────────────────────────────────────────
  select 1, 'Hay al menos un super admin ACTIVO',
         case when count(*) > 0 then 'OK' else 'FALTA' end,
         coalesce(string_agg(email, ', '), 'ninguno')
    from portal_users where is_super_admin and active

  union all
  select 2, 'soportetecnico@mpl.hn es super admin activo',
         case when exists (
           select 1 from portal_users
            where email = 'soportetecnico@mpl.hn' and is_super_admin and active
         ) then 'OK' else 'FALTA' end,
         ''

  union all
  select 3, 'Trigger portal_users_ultimo_super_admin',
         case when exists (
           select 1 from pg_trigger
            where tgname = 'portal_users_ultimo_super_admin' and not tgisinternal
         ) then 'OK' else 'FALTA' end,
         ''

  union all
  select 4, 'Función portal_users_proteger_ultimo_super_admin',
         case when exists (
           select 1 from pg_proc where proname = 'portal_users_proteger_ultimo_super_admin'
         ) then 'OK' else 'FALTA' end,
         ''

  -- ── Trazabilidad ───────────────────────────────────────────
  union all
  select 5, 'Columna activity_log.actor_email',
         case when exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'activity_log' and column_name = 'actor_email'
         ) then 'OK' else 'FALTA' end,
         ''

  union all
  select 6, 'Columna tickets.created_by_email',
         case when exists (
           select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'tickets' and column_name = 'created_by_email'
         ) then 'OK' else 'FALTA' end,
         ''

  -- ── Vista de conteos ───────────────────────────────────────
  union all
  select 7, 'Vista license_assignment_counts',
         case when exists (
           select 1 from information_schema.views
            where table_schema = 'public' and table_name = 'license_assignment_counts'
         ) then 'OK' else 'FALTA' end,
         ''

  -- ── Cupo de licencias ──────────────────────────────────────
  union all
  select 8, 'Trigger license_assignments_cupo',
         case when exists (
           select 1 from pg_trigger
            where tgname = 'license_assignments_cupo' and not tgisinternal
         ) then 'OK' else 'FALTA' end,
         ''

  -- ── RPC atómicas ───────────────────────────────────────────
  union all
  select 9, 'Función it_onboarding_confirmar',
         case when exists (select 1 from pg_proc where proname = 'it_onboarding_confirmar')
              then 'OK' else 'FALTA' end,
         ''

  union all
  select 10, 'Función it_offboarding_confirmar',
         case when exists (select 1 from pg_proc where proname = 'it_offboarding_confirmar')
              then 'OK' else 'FALTA' end,
         ''

  -- ── Índices ────────────────────────────────────────────────
  union all
  select 11, 'Índices nuevos (esperados 4)',
         case when count(*) = 4 then 'OK' else 'FALTA' end,
         count(*) || ' de 4: ' || coalesce(string_agg(indexname, ', ' order by indexname), 'ninguno')
    from pg_indexes
   where schemaname = 'public'
     and indexname in ('idx_activity_created_at', 'idx_assets_assigned_to',
                       'idx_license_assignments_emp', 'idx_tickets_created_by_email')

  -- ── Seguridad (migración 20260820, que no se debe haber roto) ──
  union all
  select 12, 'anon/authenticated sin privilegios de tabla',
         case when count(*) = 0 then 'OK' else 'REVISAR' end,
         count(*) || ' privilegio(s) encontrado(s)'
    from information_schema.role_table_grants
   where table_schema = 'public' and grantee in ('anon', 'authenticated')

  union all
  select 13, 'RLS activo en las tablas de IT Manager',
         case when count(*) = 7 then 'OK' else 'REVISAR' end,
         count(*) || ' de 7 con RLS'
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('employees','assets','licenses','license_assignments',
                       'activity_log','tickets','ticket_comments')
     and c.relrowsecurity
)
select chequeo, estado, detalle
  from chequeos
 order by orden;
