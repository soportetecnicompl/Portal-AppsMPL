-- ============================================================
-- Trámites: las ausencias huérfanas de un permiso que pierde la carrera
-- ============================================================
-- Incremental sobre 20261015000000_rrhh_tramites.sql (que NO se edita: su PR ya está abierto).
--
-- Idempotente. Se corre A MANO en el SQL Editor de Supabase, DESPUÉS de 20261015000000 (y de
-- 20261016000000). Después se corre verificar-20261017-tramites.sql (solo lectura): todo tiene que
-- decir OK.
--
-- EL PROBLEMA. Aprobar un permiso especial crea N filas en rrhh_ausencias (permiso_con_sueldo,
-- origen 'directa'), enlazadas con tramite_id mientras el trámite sigue pendiente, y recién después
-- actualiza el trámite a aprobada con la ausencia ancla. Si en ese intervalo otra persona de RRHH lo
-- cancela o lo rechaza, la aprobación pierde: debe deshacer sus N filas, pero el trigger
-- rrhh_ausencias_tramite_no_borrar rechazaba borrar filas de CUALQUIER trámite no pendiente. Los días
-- quedaban como permiso con sueldo real en el calendario y en la analítica, sin trámite aprobado.
--
-- LA REGLA NUEVA. Una ausencia enlazada se puede borrar salvo que su trámite esté APROBADO:
--   * trámite pendiente, rechazado o cancelado: borrable (los días del que perdió la carrera);
--   * trámite aprobado: protegida, el ancla y también los días 2..N (la clave única
--     (employee_id, fecha, tipo) las comparte con una aprobación que compite: borrar uno de esos días
--     dejaría pasar a la otra);
--   * ausencias con tramite_id null (solicitudes, incapacidades): este trigger no las toca;
--   * el borrado en cascada de la persona sigue funcionando (el empleado ya no existe).
-- Se calcula con el tramite_id de la PROPIA fila: no sirve para borrar ausencias de otro trámite.
--
-- Solo se reemplaza la función; el trigger ya existe y sigue apuntando a ella. Mismo mensaje que el
-- original. Sin grants nuevos, SECURITY INVOKER, search_path fijo.

begin;

create or replace function rrhh_ausencias_tramite_no_borrar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.tramite_id is not null
     and exists (select 1 from employees e where e.id = old.employee_id)
     and exists (select 1 from rrhh_tramites t where t.id = old.tramite_id and t.estado = 'aprobada') then
    raise exception 'La ausencia de un trámite resuelto no se borra';
  end if;
  return old;
end $$;

commit;
