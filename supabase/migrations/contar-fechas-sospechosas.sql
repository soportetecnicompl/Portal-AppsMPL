-- ============================================================
-- Cuantas filas quedaron con la fecha corrida un dia
-- ============================================================
-- Se corre en el SQL Editor de Supabase. Es de SOLO LECTURA: no modifica nada.
-- Acompana a 20261011000000_fechas_en_honduras.sql, que arregla el bug de aca en adelante pero
-- NO toca lo ya escrito.
--
-- ── Como se detecta ──
--
-- No hace falta adivinar. Cada fecha mal escrita se grabo en la misma transaccion que una fila
-- con `created_at timestamptz`, y `created_at` SI es correcto (timestamptz guarda el instante
-- absoluto; el bug era solo de `current_date`/`toISOString`, que recortan el dia en la zona
-- equivocada).
--
-- Entonces: si la fecha guardada no coincide con el dia de Honduras del instante en que se
-- escribio, la fila se escribio en la ventana de las 18:00 a la medianoche y esta corrida.
--
--   fecha_guardada - (created_at at time zone 'America/Tegucigalpa')::date  =  1  →  corrida
--
-- La diferencia del bug es SIEMPRE exactamente +1 dia. Por eso cada chequeo devuelve dos
-- numeros: `corridas_un_dia` (la firma exacta del bug, el numero que importa) y
-- `otra_diferencia` (cualquier otro desfase, que NO es este bug sino una fecha escrita a mano).
--
-- ── Lo que NO distingue ──
--
-- En `assets.assigned_date` y en `rrhh_movimientos.fecha` la fecha tambien se puede escribir a
-- mano desde el formulario. Una fila con diferencia +1 puede ser el bug o puede ser alguien que
-- tecleo el dia siguiente a proposito. Por eso la columna se llama `sospechosas` y no
-- `incorrectas`: antes de corregir una, mirarla.
--
-- En `license_assignments` y en el `end_date` del offboarding no hay formulario que ponga la
-- fecha: ahi un +1 es el bug, sin otra explicacion posible.

with
-- ── 1. Asignaciones de licencia ──────────────────────────────
-- La fecha la pone siempre el servidor (el RPC de onboarding o assignLicense). Sin formulario de
-- por medio: un +1 aca es el bug.
licencias as (
  select
    count(*) filter (
      where assigned_date - (created_at at time zone 'America/Tegucigalpa')::date = 1
    ) as corridas_un_dia,
    count(*) filter (
      where assigned_date - (created_at at time zone 'America/Tegucigalpa')::date not in (0, 1)
    ) as otra_diferencia,
    count(*) as total
  from license_assignments
  where assigned_date is not null
),

-- ── 2. Bajas: employees.end_date ─────────────────────────────
-- `employees` no guarda cuando se hizo la baja, pero el offboarding escribe end_date y la fila
-- de activity_log en la MISMA transaccion. Se toma la ultima fila 'offboarding' de cada persona.
bajas as (
  select
    count(*) filter (where e.end_date - (a.creado at time zone 'America/Tegucigalpa')::date = 1) as corridas_un_dia,
    count(*) filter (where e.end_date - (a.creado at time zone 'America/Tegucigalpa')::date not in (0, 1)) as otra_diferencia,
    count(*) as total
  from employees e
  join lateral (
    select created_at as creado
      from activity_log
     where employee_id = e.id and type = 'offboarding'
     order by created_at desc
     limit 1
  ) a on true
  where e.end_date is not null
),

-- ── 3. Equipos: assets.assigned_date ─────────────────────────
-- Igual que las bajas, contra la ultima fila 'asset_assign' de ese equipo. OJO: esta fecha
-- TAMBIEN se puede editar a mano en el formulario de equipos, asi que un +1 aca es sospecha, no
-- certeza.
equipos as (
  select
    count(*) filter (where s.assigned_date - (a.creado at time zone 'America/Tegucigalpa')::date = 1) as corridas_un_dia,
    count(*) filter (where s.assigned_date - (a.creado at time zone 'America/Tegucigalpa')::date not in (0, 1)) as otra_diferencia,
    count(*) as total
  from assets s
  join lateral (
    select created_at as creado
      from activity_log
     where asset_id = s.id and type = 'asset_assign'
     order by created_at desc
     limit 1
  ) a on true
  where s.assigned_date is not null
),

-- ── 4. Bitacora del expediente: rrhh_movimientos.fecha ───────
-- SOLO los tres tipos que omiten `fecha` y dejan que la ponga el DEFAULT de la columna. Los
-- demas tipos (ascenso, aumento, ingreso, salida, cambio_contrato) traen una fecha elegida por
-- quien carga el movimiento, que legitimamente no tiene por que coincidir con created_at.
movimientos as (
  select
    count(*) filter (where fecha - (created_at at time zone 'America/Tegucigalpa')::date = 1) as corridas_un_dia,
    count(*) filter (where fecha - (created_at at time zone 'America/Tegucigalpa')::date not in (0, 1)) as otra_diferencia,
    count(*) as total
  from rrhh_movimientos
  where tipo in ('traslado', 'cambio_puesto', 'cambio_jefatura')
),

-- ── 5. Numeracion de reclamos ────────────────────────────────
-- Aca la firma es distinta: no es un dia corrido sino un ANIO. Un reclamo entrado despues de las
-- 18:00 del 31 de diciembre quedo con el anio siguiente en su numero.
reclamos_numero as (
  select
    count(*) filter (
      where split_part(numero, '-', 2) <> to_char(created_at at time zone 'America/Tegucigalpa', 'YYYY')
    ) as corridas_un_dia,
    0 as otra_diferencia,
    count(*) as total
  from reclamos
  where numero is not null and numero like 'REC-%'
)

select 1 as orden, 'license_assignments.assigned_date' as donde,
       corridas_un_dia as sospechosas, otra_diferencia, total,
       'La pone siempre el servidor: un +1 es el bug, sin otra explicacion' as como_leerlo
  from licencias
union all
select 2, 'employees.end_date (offboarding)',
       corridas_un_dia, otra_diferencia, total,
       'No hay formulario que la escriba: un +1 es el bug'
  from bajas
union all
select 3, 'assets.assigned_date',
       corridas_un_dia, otra_diferencia, total,
       'Tambien se edita a mano: un +1 es sospecha, mirar la fila antes de corregir'
  from equipos
union all
select 4, 'rrhh_movimientos.fecha (3 tipos sin fecha propia)',
       corridas_un_dia, otra_diferencia, total,
       'Solo traslado/cambio_puesto/cambio_jefatura, que heredan el DEFAULT'
  from movimientos
union all
select 5, 'reclamos.numero (anio, no dia)',
       corridas_un_dia, otra_diferencia, total,
       'Numero con un anio distinto al de su created_at en Honduras. Solo puede pasar el 31/12 despues de las 18:00'
  from reclamos_numero
order by orden;

-- ──────────────────────────────────────────────────────────────
-- Para VER las filas, no solo contarlas
-- ──────────────────────────────────────────────────────────────
-- Cambiar el `count(*) filter (...)` por el select de abajo, una tabla a la vez. Ejemplo con las
-- bajas, que es el caso sin ambiguedad:
--
--   select e.id, e.first_name || ' ' || e.last_name as persona, e.end_date,
--          (a.created_at at time zone 'America/Tegucigalpa')::date as dia_real_en_honduras,
--          a.created_at
--     from employees e
--     join lateral (
--       select created_at from activity_log
--        where employee_id = e.id and type = 'offboarding'
--        order by created_at desc limit 1
--     ) a on true
--    where e.end_date is not null
--      and e.end_date - (a.created_at at time zone 'America/Tegucigalpa')::date = 1
--    order by a.created_at desc;
--
-- La correccion de cada fila es restarle un dia:
--   update employees set end_date = end_date - 1 where id = '<uuid>';
--
-- No se deja como script automatico a proposito: son pocas filas, cada una es un hecho laboral
-- (la fecha de salida de una persona) y conviene mirarlas antes de tocarlas.
