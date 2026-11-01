-- ============================================================
-- Fechas en hora de Honduras, no en la del servidor
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- ── El problema ──
--
-- Supabase corre con TimeZone = UTC. Honduras es UTC-6 y no tiene horario de verano, así que
-- entre las 18:00 y la medianoche de Honduras el servidor YA ESTÁ en el día siguiente. Todo
-- `current_date` dentro de la base devuelve, en esas seis horas, el día de mañana.
--
-- Es la misma clase de bug que el PR #12 cerró del lado de TypeScript con `fechaEnHonduras()`
-- (lib/fechas.ts). Lo que quedó sin tocar es la mitad que vive en Postgres.
--
-- Probado en Docker con el contenedor en UTC: un offboarding confirmado a las 18:30 de Honduras
-- grababa `end_date` con la fecha del día siguiente.
--
-- Cuatro lugares, no dos — `grep -n "current_date" supabase/migrations/*.sql`:
--
--   1) it_onboarding_confirmar  — `v_hoy := current_date`, que va a `assets.assigned_date` y a
--      `license_assignments.assigned_date`.
--   2) it_offboarding_confirmar — `end_date = current_date` en `employees`.
--   3) license_assignments.assigned_date, DEFAULT de columna (20240101000000_init.sql). Hoy está
--      dormido: los tres caminos que insertan ahí pasan la fecha explícita. Se arregla igual, para
--      que el día que alguien omita la columna no herede el bug.
--   4) rrhh_movimientos.fecha, DEFAULT de columna (20260822000000_rrhh_expediente.sql). Este NO
--      está dormido: tres inserts de RRHH omiten `fecha` a propósito (traslado, cambio de puesto y
--      cambio de jefatura, en lib/rrhh/actions.ts y lib/rrhh/expediente-actions.ts), así que la
--      bitácora del expediente fecha mal esos tres movimientos.
--
-- Y un quinto, de otra familia: `reclamos_set_numero` numera con `to_char(now(), 'YYYY')`. Un
-- reclamo entrado después de las 18:00 del 31 de diciembre se numeraría REC-<año+1>-00001 y se
-- llevaría la primera numeración del año entrante. Seis horas al año, pero el número es visible
-- para el cliente y queda escrito para siempre.
--
-- ── El arreglo ──
--
-- `(now() at time zone 'America/Tegucigalpa')::date` en los cinco.
--
-- `now()` devuelve timestamptz (un instante absoluto, correcto siempre); `at time zone` lo baja a
-- la hora de pared de Honduras; `::date` recorta. El resultado NO depende del TimeZone del
-- servidor, así que sigue siendo correcto si Supabase algún día cambia esa opción.
--
-- NO sale de un parámetro nuevo que TypeScript pase con `fechaEnHonduras()`, aunque esa sea la
-- convención del PR #12 en el lado de TypeScript. Tres motivos:
--
--   (a) Agregar un parámetro cambia la firma, y eso crea una SOBRECARGA: la versión de cuatro
--       argumentos (uuid, uuid[], uuid[], text) seguiría viva con su grant a service_role. Habría
--       que hacerle `drop function` explícito.
--   (b) Firma nueva = función nueva: los grants NO se heredan. Habría que volver a otorgar
--       `execute` a service_role, un paso más que se puede olvidar y que deja el RPC muerto.
--   (c) Pondría la corrección en manos del que llama. Hoy el único camino es
--       confirmOnboarding/confirmOffboarding, pero el SQL Editor, un script o un server action
--       que se escriba mañana se saltearían el arreglo. Adentro de la función no hay forma de
--       saltearlo.
--
-- Es el mismo criterio con el que 20260911000002 rechazó un parámetro `p_empresa_id`.
--
-- `create or replace` con la MISMA firma no cambia el oid ni toca los grants otorgados en
-- 20260821010000_it_manager_nucleo.sql. No hace falta ningún `drop function` ni volver a otorgar
-- nada.
--
-- ── Qué NO hace ──
--
-- No arregla las filas ya escritas mal. Para contarlas está
-- supabase/migrations/contar-fechas-sospechosas.sql, que sólo lee.
--
-- Los cuerpos de las dos funciones se copian TAL CUAL de
-- 20260911000002_multiempresa_fix_rpc_onboarding_empresa.sql — misma lógica, mismos mensajes,
-- mismo orden, mismos comentarios. Lo único que cambia es de dónde sale la fecha. No se editan
-- las migraciones viejas: las de este repo no se tocan retroactivamente.

begin;

-- ── 1. Onboarding atómico ─────────────────────────────────────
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
  -- La fecha de Honduras, no la del servidor. Ver la cabecera de esta migración.
  v_hoy       date := (now() at time zone 'America/Tegucigalpa')::date;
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

-- ── 2. Offboarding atómico ────────────────────────────────────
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
         -- La fecha de Honduras, no la del servidor. Ver la cabecera de esta migración.
         end_date = (now() at time zone 'America/Tegucigalpa')::date
   where id = p_employee_id;

  insert into activity_log (type, description, employee_id, actor_email, empresa_id)
  values ('offboarding',
          'Offboarding: ' || v_nombre || ' — ' || v_equipos || ' equipo(s) recuperado(s), ' || v_licencias || ' licencia(s) revocada(s)',
          p_employee_id, p_actor, v_empresa);
end;
$$;

-- ── 3 y 4. Los DEFAULT de columna ─────────────────────────────
-- `alter column ... set default` es idempotente por naturaleza: reemplaza el default anterior,
-- corra una vez o cinco. No reescribe la tabla ni toca una sola fila existente.
alter table license_assignments
  alter column assigned_date set default (now() at time zone 'America/Tegucigalpa')::date;

alter table rrhh_movimientos
  alter column fecha set default (now() at time zone 'America/Tegucigalpa')::date;

-- ── 5. La numeración de reclamos ──────────────────────────────
-- Mismo cuerpo que 20260720000000_reclamos_incremento1.sql; sólo cambia de dónde sale el año.
create or replace function reclamos_set_numero() returns trigger as $$
declare
  -- El año de Honduras. Con `now()` a secas, un reclamo entrado después de las 18:00 del 31 de
  -- diciembre se llevaba el REC-<año+1>-00001.
  y text := to_char(now() at time zone 'America/Tegucigalpa', 'YYYY');
  n int;
begin
  if new.numero is null then
    select coalesce(max((split_part(numero, '-', 3))::int), 0) + 1
      into n
      from reclamos
      where numero like 'REC-' || y || '-%';
    new.numero := 'REC-' || y || '-' || lpad(n::text, 5, '0');
  end if;
  return new;
end;
$$ language plpgsql;

commit;

-- ──────────────────────────────────────────────────────────────
-- Verificación — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
-- supabase/migrations/verificar-20261011-fechas.sql devuelve una fila por chequeo. Correrlo
-- DESPUÉS de esta migración y confirmar cero FALLA.
--
-- La prueba de comportamiento es en Docker, con el contenedor en UTC y el reloj puesto en la
-- ventana peligrosa (18:00-23:59 de Honduras). Ver el reporte de esta tarea.
