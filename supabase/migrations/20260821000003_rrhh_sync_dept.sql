-- ============================================================
-- RRHH Incremento 0 (D) — sincronizar dept desde el catálogo
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- ── Por qué la columna dept NO se borra ──
-- Dos consultas en producción la nombran EXPLÍCITAMENTE en un select anidado de PostgREST:
--   lib/it-manager/ticket-queries.ts:7      -> employee:employees(...,sede,dept)
--   app/portales/it-manager/costs/page.tsx  -> employee:employees(...,sede,dept)
-- y las dos devuelven `data ?? []`. Si la columna desapareciera, PostgREST daría error 400 y
-- esas funciones devolverían LISTA VACÍA sin lanzar nada: la cola de tickets de IT y el reporte
-- de costos se mostrarían vacíos, sin un solo mensaje de error. Ni tsc ni los tests lo verían.
--
-- Por eso la dirección es departamento_id -> dept (desnormalizar el nombre) y no al revés: las
-- cinco lecturas de dept siguen funcionando sin tocarlas, y de hecho MEJORAN — hoy 31 de 44
-- empleados caen en 'Sin departamento' en el reporte de costos.
--
-- ── Por qué BEFORE y no AFTER ──
-- Realtime está suscrito a `employees` con event:'*' y dispara router.refresh() en todos los
-- navegadores abiertos de IT Manager (components/it-manager/realtime-provider.tsx). Un trigger
-- AFTER que hiciera `update employees set dept = ...` generaría un SEGUNDO evento por cada
-- guardado: doble refresh en todas las pantallas y riesgo de recursión. Un BEFORE que solo muta
-- NEW es invisible para realtime.
--
-- ── Por qué nunca escribe NULL ──
-- Solo escribe cuando departamento_id NO es nulo. Un `set dept = null` vaciaría el dept de los
-- 31 empleados sin ligar y colapsaría la pestaña "Por Departamento" del reporte de costos en una
-- sola barra 'Sin departamento'.
create or replace function rrhh_sincronizar_dept()
returns trigger language plpgsql as $$
begin
  if new.departamento_id is not null then
    select d.nombre into new.dept
    from rrhh_departamentos d
    where d.id = new.departamento_id;
  end if;
  return new;
end;
$$;

-- El nombre empieza con 'b_' para fijar el orden: ya existen employees_updated_at (BEFORE
-- UPDATE) y a_rrhh_empresa_por_defecto (BEFORE INSERT), y Postgres ejecuta los triggers de un
-- mismo evento en orden ALFABÉTICO por nombre. Este va después del de empresa y antes de
-- employees_updated_at, que es lo que se quiere: primero se normaliza la fila, después se sella
-- la marca de tiempo.
drop trigger if exists b_rrhh_sincronizar_dept on employees;
create trigger b_rrhh_sincronizar_dept before insert or update on employees
  for each row execute function rrhh_sincronizar_dept();

-- Alinear el dept de las filas ya ligadas por el backfill. Sin esto, un empleado cuyo dept se
-- escribió 'produccion ' seguiría mostrando ese texto hasta la próxima vez que alguien lo edite.
update employees e
set dept = d.nombre
from rrhh_departamentos d
where e.departamento_id = d.id
  and e.dept <> d.nombre;
