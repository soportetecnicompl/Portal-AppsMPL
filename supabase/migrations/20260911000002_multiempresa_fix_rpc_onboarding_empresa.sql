-- ============================================================
-- Multiempresa — Incremento 2, arreglo de los RPC de onboarding/offboarding
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- ── El problema ──
--
-- 20260911000000_multiempresa_it_manager.sql (Task 3 de este incremento) puso empresa_id NOT
-- NULL en assets, licenses, tickets, activity_log, license_assignments y ticket_comments.
--
-- it_onboarding_confirmar() e it_offboarding_confirmar() (20260821010000_it_manager_nucleo.sql)
-- insertan en activity_log y license_assignments SIN empresa_id. Con la columna en NOT NULL,
-- esos inserts fallan: onboarding y offboarding quedan rotos en cuanto alguien los use, con un
-- error de Postgres en pantalla ("null value in column empresa_id violates not-null
-- constraint"). No lo atrapa ningún test (son funciones de Postgres) ni el guardián de
-- lib/empresas/tablas.test.ts (solo lee TypeScript).
--
-- No se edita 20260821010000_it_manager_nucleo.sql: las migraciones de este repo no se editan
-- retroactivamente. Se recrean las dos funciones acá, con create or replace, mismo nombre y
-- misma firma (uuid, uuid[], uuid[], text) — no hace falta un drop function primero.
--
-- ── El arreglo ──
--
-- La empresa sale de employees.empresa_id (NOT NULL desde el Incremento 1): la bitácora y la
-- asignación de licencia que genera el onboarding/offboarding de una persona pertenecen a la
-- empresa de esa persona. Se lee una sola vez al principio de cada función (junto con el
-- nombre, en el mismo select) y se agrega a cada insert existente.
--
-- Conservado igual a como estaba en 20260821010000: toda la lógica de negocio, los mensajes, el
-- orden de las operaciones, los comentarios existentes. Lo único que cambia es que cada insert
-- en activity_log/license_assignments ahora lleva empresa_id.
--
-- Grep de todo el repo para confirmar que no hay más inserts en las seis tablas
-- (assets/licenses/license_assignments/tickets/activity_log/ticket_comments) sin empresa_id en
-- ninguna migración:
--   grep -rn "insert into \(assets\|licenses\|license_assignments\|tickets\|activity_log\|ticket_comments\)" supabase/migrations/*.sql
-- Solo devuelve las 7 líneas de estas dos funciones. Nada más que arreglar.

begin;

-- ── Onboarding atómico (con empresa_id) ───────────────────────
create or replace function it_onboarding_confirmar(
  p_employee_id uuid,
  p_asset_ids   uuid[],
  p_license_ids uuid[],
  p_actor       text
)
returns void
language plpgsql
as $$
declare
  v_nombre    text;
  v_empresa   uuid;
  v_hoy       date := current_date;
  v_equipos   integer := coalesce(array_length(p_asset_ids, 1), 0);
  v_licencias integer := coalesce(array_length(p_license_ids, 1), 0);
  r           record;
begin
  select first_name || ' ' || last_name, empresa_id into v_nombre, v_empresa
  from employees where id = p_employee_id;

  if v_nombre is null then
    raise exception 'El empleado indicado no existe.';
  end if;

  if v_equipos > 0 then
    update assets
       set status = 'assigned',
           assigned_to_id = p_employee_id,
           assigned_date = v_hoy
     where id = any(p_asset_ids);

    for r in select id, brand, model from assets where id = any(p_asset_ids) loop
      insert into activity_log (type, description, employee_id, asset_id, actor_email, empresa_id)
      values ('asset_assign', r.brand || ' ' || r.model || ' asignado a ' || v_nombre,
              p_employee_id, r.id, p_actor, v_empresa);
    end loop;
  end if;

  if v_licencias > 0 then
    -- El trigger de cupo se dispara por fila; si una licencia está llena,
    -- toda la función revierte.
    insert into license_assignments (license_id, employee_id, assigned_date, empresa_id)
    select unnest(p_license_ids), p_employee_id, v_hoy, v_empresa;

    for r in select id, name from licenses where id = any(p_license_ids) loop
      insert into activity_log (type, description, employee_id, license_id, actor_email, empresa_id)
      values ('license_assign', 'Licencia ' || r.name || ' asignada a ' || v_nombre,
              p_employee_id, r.id, p_actor, v_empresa);
    end loop;
  end if;

  insert into activity_log (type, description, employee_id, actor_email, empresa_id)
  values ('onboarding',
          'Onboarding: ' || v_nombre || ' — ' || v_equipos || ' equipo(s), ' || v_licencias || ' licencia(s)',
          p_employee_id, p_actor, v_empresa);
end;
$$;

-- ── Offboarding atómico (con empresa_id) ──────────────────────
create or replace function it_offboarding_confirmar(
  p_employee_id uuid,
  p_asset_ids   uuid[],
  p_license_ids uuid[],
  p_actor       text
)
returns void
language plpgsql
as $$
declare
  v_nombre    text;
  v_empresa   uuid;
  v_equipos   integer := coalesce(array_length(p_asset_ids, 1), 0);
  v_licencias integer := coalesce(array_length(p_license_ids, 1), 0);
  r           record;
begin
  select first_name || ' ' || last_name, empresa_id into v_nombre, v_empresa
  from employees where id = p_employee_id;

  if v_nombre is null then
    raise exception 'El empleado indicado no existe.';
  end if;

  if v_equipos > 0 then
    update assets
       set status = 'available',
           assigned_to_id = null,
           assigned_date = null
     where id = any(p_asset_ids);

    for r in select id, brand, model from assets where id = any(p_asset_ids) loop
      insert into activity_log (type, description, employee_id, asset_id, actor_email, empresa_id)
      values ('asset_return', r.brand || ' ' || r.model || ' devuelto por ' || v_nombre,
              p_employee_id, r.id, p_actor, v_empresa);
    end loop;
  end if;

  if v_licencias > 0 then
    -- El log va ANTES del delete: después de borrar la asignación seguimos
    -- teniendo la licencia, pero así queda claro el orden de los hechos.
    for r in select id, name from licenses where id = any(p_license_ids) loop
      insert into activity_log (type, description, employee_id, license_id, actor_email, empresa_id)
      values ('license_revoke', 'Licencia ' || r.name || ' revocada de ' || v_nombre,
              p_employee_id, r.id, p_actor, v_empresa);
    end loop;

    delete from license_assignments
     where employee_id = p_employee_id
       and license_id = any(p_license_ids);
  end if;

  update employees
     set status = 'inactive',
         end_date = current_date
   where id = p_employee_id;

  insert into activity_log (type, description, employee_id, actor_email, empresa_id)
  values ('offboarding',
          'Offboarding: ' || v_nombre || ' — ' || v_equipos || ' equipo(s) recuperado(s), ' || v_licencias || ' licencia(s) revocada(s)',
          p_employee_id, p_actor, v_empresa);
end;
$$;

commit;

-- ──────────────────────────────────────────────────────────────
-- Verificación — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
--   select proname from pg_proc
--    where proname in ('it_onboarding_confirmar', 'it_offboarding_confirmar');
--     -- las dos existen (create or replace no cambia el oid ni los grants ya otorgados
--     -- en 20260821010000_it_manager_nucleo.sql a service_role, porque la firma no cambió)
--
-- La prueba real es de extremo a extremo, en Docker: llamar a los dos RPC contra un fixture con
-- las seis tablas en NOT NULL y confirmar que activity_log y license_assignments quedan con el
-- empresa_id del empleado. Ver el reporte de esta tarea para las dos corridas (antes y después
-- del arreglo).
