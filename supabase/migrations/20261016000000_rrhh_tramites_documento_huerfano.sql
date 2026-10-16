-- ============================================================
-- Trámites: el documento huérfano de quien pierde la carrera al aprobar
-- ============================================================
-- Incremental sobre 20261015000000_rrhh_tramites.sql (que NO se edita: su PR ya está abierto).
--
-- Idempotente. Se corre A MANO en el SQL Editor de Supabase, DESPUÉS de 20261015000000. Después se
-- corre verificar-20261016-tramites.sql (solo lectura) y todo tiene que decir OK.
--
-- EL PROBLEMA. Dos personas de RRHH aprueban la misma constancia a la vez. Las dos insertan su fila en
-- rrhh_documentos (tipo 'constancia', tramite_id = el trámite, mientras sigue pendiente) y generan su
-- PDF. Gana una: su update deja el trámite aprobado con documento_id = su documento. La que pierde
-- intenta borrar su fila, pero el trigger rrhh_documentos_tramite_no_borrar rechaza borrar cualquier
-- fila de un trámite ya resuelto: queda un documento huérfano, pegado a un trámite aprobado y
-- invisible en la lista del expediente.
--
-- LA REGLA NUEVA. Borrar un documento con tramite_id se permite SOLO si el trámite ya está resuelto, es
-- una constancia y el documento NO es el emitido (rrhh_tramites.documento_id distinto del id del
-- documento): es decir, el huérfano de quien perdió. Todo lo demás sigue protegido como antes:
--   * el documento emitido de una constancia aprobada,
--   * los adjuntos de un trámite libre o de un permiso resuelto,
--   * las filas de un trámite pendiente se pueden borrar (como antes),
--   * y el borrado en cascada de la persona sigue funcionando (el empleado ya no existe).
-- La regla se calcula con el tramite_id y el id del PROPIO documento: no hay forma de usarla para
-- borrar el documento de otro trámite.
--
-- Solo se reemplaza la función; el trigger ya existe y sigue apuntando a ella. Sin grants nuevos,
-- SECURITY INVOKER, search_path fijo, igual que el original.

begin;

create or replace function rrhh_documentos_tramite_no_borrar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Se rechaza si el documento cuelga de un trámite resuelto, la persona sigue existiendo y NO se trata
  -- del huérfano de una constancia (resuelta, constancia, y este no es el documento emitido).
  if old.tramite_id is not null
     and exists (select 1 from employees e where e.id = old.employee_id)
     and exists (
       select 1 from rrhh_tramites t
        where t.id = old.tramite_id and t.estado <> 'pendiente'
          and not (t.tipo in ('constancia_sin_sueldo', 'constancia_con_sueldo')
                   and t.documento_id is distinct from old.id)) then
    raise exception 'El documento de un trámite resuelto no se borra';
  end if;
  return old;
end $$;

commit;
