-- IT Manager — núcleo (auditoría 2026-08-21).
--
-- 1) Trazabilidad: quién hizo cada movimiento (activity_log.actor_email) y
--    quién reportó cada ticket (tickets.created_by_email).
-- 2) Índices que faltaban para los ORDER BY / filtros más usados.
-- 3) Vista de conteos, para no traer license_assignments completa solo para
--    contar.
-- 4) Cupo de licencias: hasta ahora solo lo comprobaba el navegador.
-- 5) Onboarding y offboarding atómicos: antes eran 3-4 escrituras sueltas más
--    un SELECT por equipo y por licencia dentro de un bucle en Node.
--
-- Idempotente: se puede correr más de una vez.

begin;

-- ── 1. Trazabilidad ───────────────────────────────────────────
alter table activity_log add column if not exists actor_email text not null default '';
alter table tickets      add column if not exists created_by_email text not null default '';

comment on column activity_log.actor_email is
  'Correo del usuario del portal que originó el movimiento. Vacío = registro anterior a la auditoría 2026-08-21.';
comment on column tickets.created_by_email is
  'Correo (de la sesión) de quien reportó el ticket. Permite la vista "mis solicitudes".';

-- ── 2. Índices ────────────────────────────────────────────────
-- Todas las consultas de historial ordenan por created_at desc. Los índices de
-- activity_log(employee_id/asset_id/license_id) ya existen (migración 20240103)
-- y los de tickets también (20240105).
create index if not exists idx_activity_created_at      on activity_log(created_at desc);
create index if not exists idx_assets_assigned_to       on assets(assigned_to_id) where assigned_to_id is not null;
create index if not exists idx_license_assignments_emp  on license_assignments(employee_id);
create index if not exists idx_tickets_created_by_email on tickets(created_by_email) where created_by_email <> '';

-- ── 3. Conteo de asignaciones por licencia ────────────────────
create or replace view license_assignment_counts as
  select license_id, count(*)::int as assigned_count
  from license_assignments
  group by license_id;

revoke all on license_assignment_counts from public, anon, authenticated;
grant select on license_assignment_counts to service_role;

-- ── 4. Cupo de licencias ──────────────────────────────────────
create or replace function it_verificar_cupo_licencia()
returns trigger
language plpgsql
as $$
declare
  v_cupo   integer;
  v_nombre text;
  v_usados integer;
begin
  -- FOR UPDATE serializa las asignaciones de la MISMA licencia: sin el lock,
  -- dos inserciones simultáneas podrían pasar las dos la comprobación.
  select total_units, name into v_cupo, v_nombre
  from licenses where id = new.license_id
  for update;

  if v_cupo is null then
    raise exception 'La licencia indicada no existe.';
  end if;

  select count(*) into v_usados from license_assignments where license_id = new.license_id;

  if v_usados >= v_cupo then
    raise exception 'La licencia % no tiene cupo disponible (% de % asignadas). Aumenta las unidades o libera una.',
      v_nombre, v_usados, v_cupo;
  end if;

  return new;
end;
$$;

drop trigger if exists license_assignments_cupo on license_assignments;
create trigger license_assignments_cupo
  before insert on license_assignments
  for each row execute function it_verificar_cupo_licencia();

-- ── 5. Onboarding atómico ─────────────────────────────────────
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
  v_hoy       date := current_date;
  v_equipos   integer := coalesce(array_length(p_asset_ids, 1), 0);
  v_licencias integer := coalesce(array_length(p_license_ids, 1), 0);
  r           record;
begin
  select first_name || ' ' || last_name into v_nombre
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
      insert into activity_log (type, description, employee_id, asset_id, actor_email)
      values ('asset_assign', r.brand || ' ' || r.model || ' asignado a ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;
  end if;

  if v_licencias > 0 then
    -- El trigger de cupo se dispara por fila; si una licencia está llena,
    -- toda la función revierte.
    insert into license_assignments (license_id, employee_id, assigned_date)
    select unnest(p_license_ids), p_employee_id, v_hoy;

    for r in select id, name from licenses where id = any(p_license_ids) loop
      insert into activity_log (type, description, employee_id, license_id, actor_email)
      values ('license_assign', 'Licencia ' || r.name || ' asignada a ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;
  end if;

  insert into activity_log (type, description, employee_id, actor_email)
  values ('onboarding',
          'Onboarding: ' || v_nombre || ' — ' || v_equipos || ' equipo(s), ' || v_licencias || ' licencia(s)',
          p_employee_id, p_actor);
end;
$$;

-- ── 6. Offboarding atómico ────────────────────────────────────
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
  v_equipos   integer := coalesce(array_length(p_asset_ids, 1), 0);
  v_licencias integer := coalesce(array_length(p_license_ids, 1), 0);
  r           record;
begin
  select first_name || ' ' || last_name into v_nombre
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
      insert into activity_log (type, description, employee_id, asset_id, actor_email)
      values ('asset_return', r.brand || ' ' || r.model || ' devuelto por ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;
  end if;

  if v_licencias > 0 then
    -- El log va ANTES del delete: después de borrar la asignación seguimos
    -- teniendo la licencia, pero así queda claro el orden de los hechos.
    for r in select id, name from licenses where id = any(p_license_ids) loop
      insert into activity_log (type, description, employee_id, license_id, actor_email)
      values ('license_revoke', 'Licencia ' || r.name || ' revocada de ' || v_nombre,
              p_employee_id, r.id, p_actor);
    end loop;

    delete from license_assignments
     where employee_id = p_employee_id
       and license_id = any(p_license_ids);
  end if;

  update employees
     set status = 'inactive',
         end_date = current_date
   where id = p_employee_id;

  insert into activity_log (type, description, employee_id, actor_email)
  values ('offboarding',
          'Offboarding: ' || v_nombre || ' — ' || v_equipos || ' equipo(s) recuperado(s), ' || v_licencias || ' licencia(s) revocada(s)',
          p_employee_id, p_actor);
end;
$$;

-- ── 7. Permisos de las funciones nuevas ───────────────────────
-- Son `security invoker` (el default), así que un anon no podría tocar las
-- tablas ni llamándolas; se revoca igual para no dejar superficie de más.
revoke all on function it_verificar_cupo_licencia()                         from public, anon, authenticated;
revoke all on function it_onboarding_confirmar(uuid, uuid[], uuid[], text)   from public, anon, authenticated;
revoke all on function it_offboarding_confirmar(uuid, uuid[], uuid[], text)  from public, anon, authenticated;
grant execute on function it_onboarding_confirmar(uuid, uuid[], uuid[], text)  to service_role;
grant execute on function it_offboarding_confirmar(uuid, uuid[], uuid[], text) to service_role;

commit;
