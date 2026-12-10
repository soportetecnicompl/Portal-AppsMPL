-- ============================================================
-- Verificador de 20261210000000_checklist_firma_nombre.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Solo lee: no deja nada escrito.
--
-- Devuelve UNA tabla con una fila por chequeo. Las filas `informativo` NO bloquean: su `esperado`
-- viene en null.

with chequeos as (

  select 1 as orden,
         'plantilla_firma_nombre existe en rrhh_plantilla_tareas y rrhh_proceso_tareas' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'plantilla_firma_nombre'
             and data_type = 'text'
             and table_name in ('rrhh_plantilla_tareas', 'rrhh_proceso_tareas')) as obtenido,
         2 as esperado,
         'Sin la columna, el selector de la checklist no tiene donde guardar el nombre' as por_que

  union all
  select 2,
         'ninguna tarea de plantilla de clase firma sin nombre',
         (select count(*)::int from rrhh_plantilla_tareas
           where clase = 'firma'
             and (plantilla_firma_nombre is null or btrim(plantilla_firma_nombre) = '')),
         0,
         'Una tarea de firma sin nombre no sabria que documento pedir'

  union all
  select 3,
         'rrhh_plantilla_tareas: ninguna fila con plantilla_firma_id y sin nombre',
         (select count(*)::int from rrhh_plantilla_tareas
           where plantilla_firma_id is not null and plantilla_firma_nombre is null),
         0,
         'El relleno debio copiar el nombre de toda fila que ya apuntaba a una plantilla'

  union all
  select 4,
         'rrhh_proceso_tareas: ninguna fila con plantilla_firma_id y sin nombre',
         (select count(*)::int from rrhh_proceso_tareas
           where plantilla_firma_id is not null and plantilla_firma_nombre is null),
         0,
         'Las tareas de proceso ya creadas tambien deben quedar con su nombre'

  union all
  select 5,
         'existe el CHECK rrhh_plantilla_firma_exige_nombre en rrhh_plantilla_tareas',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_plantilla_tareas'
             and c.conname = 'rrhh_plantilla_firma_exige_nombre'
             and c.convalidated),
         1,
         'Sin el CHECK se podria guardar una tarea de firma sin nombre'

  union all
  select 6,
         'ya no existe el CHECK rrhh_plantilla_firma_exige_plantilla',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_plantilla_tareas'
             and c.conname = 'rrhh_plantilla_firma_exige_plantilla'),
         0,
         'Con el CHECK viejo puesto, una tarea de firma por nombre seria rechazada por no traer id'

  union all
  select 7,
         'INFORMATIVO — tareas de firma en la checklist y con que nombres',
         (select count(*)::int from rrhh_plantilla_tareas where clase = 'firma'),
         null::int,
         'Tareas de firma en obtenido. Nombres: ' ||
           coalesce((select string_agg(distinct plantilla_firma_nombre, ', ' order by plantilla_firma_nombre)
                       from rrhh_plantilla_tareas where clase = 'firma'), '(ninguno)')

)
select
  orden,
  case
    when esperado is null    then 'informativo'
    when obtenido = esperado then 'OK'
    else '>>> FALLA <<<'
  end as resultado,
  chequeo,
  obtenido,
  esperado,
  por_que
from chequeos
order by
  case
    when esperado is null    then 3   -- los informativos al final
    when obtenido = esperado then 2
    else 1                            -- las fallas primero
  end,
  orden;

-- ──────────────────────────────────────────────────────────────
-- Acta — llenar al correr
-- ──────────────────────────────────────────────────────────────
--   Fecha: ______  Quien: ______  Commit: ______
--     Resultado: ____ OK de 6, ____ FALLA.  Informativo 7: ______________________
