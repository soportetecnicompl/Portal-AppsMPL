-- Endurecimiento de seguridad — auditoría 2026-08-17, hallazgo C1.
--
-- Estado previo: `20240102000000_grants.sql` otorgaba GRANT ALL a `anon` sobre
-- todo el esquema public, y varias tablas con PII tenían políticas `allow_all
-- using(true)`; además `tickets`/`ticket_comments` no tenían RLS. Como la clave
-- anónima viaja en el bundle del navegador, cualquiera podía leer/escribir esas
-- tablas vía /rest/v1/ sin pasar por NextAuth.
--
-- Todo el acceso a datos de la app es server-side con `service_role` (ver
-- lib/supabase/server.ts), que ignora RLS y conserva sus privilegios. El realtime
-- de it-manager pasó a un canal público de Broadcast sin datos, que no requiere
-- permisos de tabla. Por tanto `anon`/`authenticated` no necesitan NINGÚN
-- privilegio: dejamos deny-por-defecto.

begin;

-- 1) Quitar las políticas permisivas. RLS queda activo sin política => denegado
--    para anon/authenticated; service_role sigue ignorando RLS.
drop policy if exists "allow_all" on employees;
drop policy if exists "allow_all" on assets;
drop policy if exists "allow_all" on licenses;
drop policy if exists "allow_all" on license_assignments;
drop policy if exists "allow_all" on activity_log;
drop policy if exists "allow_all" on portal_users;
drop policy if exists "allow_all" on user_portal_access;
drop policy if exists "allow_all" on portal_roles;

-- 2) tickets/ticket_comments no tenían RLS: activarlo (sin políticas = denegado
--    para anon/authenticated; la app entra con service_role).
alter table tickets         enable row level security;
alter table ticket_comments enable row level security;

-- 3) Revocar todos los privilegios de anon/authenticated en el esquema public.
--    service_role los conserva (no se revoca).
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all routines  in schema public from anon, authenticated;

-- 4) Revertir los privilegios por defecto para objetos futuros.
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on routines  from anon, authenticated;

commit;
