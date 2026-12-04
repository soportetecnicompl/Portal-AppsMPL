-- ============================================================
-- RRHH — firma electrónica: contador atómico de intentos por IP
-- ============================================================
-- Spec: docs/superpowers/specs/2026-12-04-firma-documentos-onboarding-design.md (§5.3)
--
-- Idempotente. Se corre a mano en el SQL Editor. PRECONDICIÓN: 20261204000001_rrhh_firma.sql.
--
-- Por qué una función y no un upsert desde supabase-js: contar un intento es «sumar 1 al contador de
-- esta IP en esta ventana». PostgREST solo sabe sobrescribir (DO UPDATE SET cuenta = <valor>), no
-- incrementar, y leer-y-escribir deja una carrera: diez peticiones en paralelo leerían 0 y todas
-- escribirían 1. `insert ... on conflict do update set cuenta = cuenta + 1 returning cuenta` es una
-- sola sentencia y Postgres serializa el conflicto sobre la fila: cada llamada recibe un número
-- distinto.
--
-- SECURITY INVOKER (el valor por defecto) a propósito: la ejecuta service_role, que ya tiene todos
-- los permisos sobre rrhh_firma_intentos; no hace falta elevar nada. EXECUTE solo para service_role.
begin;

create or replace function rrhh_firma_registrar_intento(p_ip text, p_ventana timestamptz)
returns integer
language sql
set search_path = ''
as $$
  insert into public.rrhh_firma_intentos as i (ip, ventana, cuenta)
  values (p_ip, p_ventana, 1)
  on conflict (ip, ventana) do update set cuenta = i.cuenta + 1
  returning i.cuenta;
$$;

revoke all on function rrhh_firma_registrar_intento(text, timestamptz) from public, anon, authenticated;
grant execute on function rrhh_firma_registrar_intento(text, timestamptz) to service_role;

commit;
