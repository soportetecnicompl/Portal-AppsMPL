-- ============================================================
-- Verificador de 20261210100000_devolucion_equipos.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Solo lee: no deja nada escrito.
--
-- Devuelve UNA tabla con una fila por chequeo (el SQL Editor no muestra los NOTICE, por eso todo sale
-- en una sola consulta). Las filas `informativo` NO bloquean: su `esperado` viene en null.

with chequeos as (

  select 1 as orden,
         'rrhh_solicitud_equipos.tipo existe, es NOT NULL y su default es hoja' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_solicitud_equipos'
             and column_name = 'tipo' and data_type = 'text' and is_nullable = 'NO'
             and column_default like '''hoja''%') as obtenido,
         1 as esperado,
         'El codigo viejo no manda tipo: sin el default, sus insertes de hojas fallarian' as por_que

  union all
  select 2,
         'CHECK rrhh_solicitud_equipos_tipo_ck existe y esta validado',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_solicitud_equipos'
             and c.conname = 'rrhh_solicitud_equipos_tipo_ck'
             and c.convalidated),
         1,
         'Sin el CHECK, tipo podria guardar cualquier texto'

  union all
  select 3,
         'rrhh_solicitud_equipos: ninguna fila con tipo nulo',
         (select count(*)::int from rrhh_solicitud_equipos where tipo is null),
         0,
         'Las filas existentes quedan como hoja por el default'

  union all
  select 4,
         'rrhh_solicitud_equipos: ninguna fila con un tipo fuera de hoja y devolucion',
         (select count(*)::int from rrhh_solicitud_equipos where tipo not in ('hoja', 'devolucion')),
         0,
         'Un tipo desconocido no se sabria leer ni mostrar'

  union all
  select 5,
         'indice rrhh_solicitud_equipos_tipo_asset_idx sobre (tipo, asset_id)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_solicitud_equipos'
             and indexname = 'rrhh_solicitud_equipos_tipo_asset_idx'
             and indexdef like '%(tipo, asset_id)%'),
         1,
         'Acelera saber si un equipo tiene una hoja o una devolucion pendiente'

  union all
  select 6,
         'cada empresa tiene exactamente una version activa de devolucion_equipos',
         (select count(*)::int from rrhh_empresas e
           where (select count(*) from rrhh_plantillas_documento p
                   where p.empresa_id = e.id and p.codigo = 'devolucion_equipos' and p.activa) <> 1),
         0,
         'Una empresa sin constancia activa no puede pedir la firma de una devolucion. Cuenta las empresas que NO tienen exactamente una'

  union all
  select 7,
         'cada empresa tiene la version 1 de devolucion_equipos',
         (select count(*)::int from rrhh_empresas e
           where not exists (
             select 1 from rrhh_plantillas_documento p
              where p.empresa_id = e.id and p.codigo = 'devolucion_equipos' and p.version = 1)),
         0,
         'La v1 sembrada llego a todas las empresas. Cuenta las empresas que NO la tienen'

  union all
  select 8,
         'a lo sumo una devolucion_equipos activa por empresa',
         (select count(*)::int from (
            select empresa_id from rrhh_plantillas_documento
             where codigo = 'devolucion_equipos' and activa
             group by empresa_id having count(*) > 1) d),
         0,
         'Mas de una activa haria ambigua la version que se firma'

  union all
  select 9,
         'cada empresa sigue con hoja_responsabilidad_equipos (conteo por empresa >= 1)',
         (select count(*)::int from rrhh_empresas e
           where (select count(*) from rrhh_plantillas_documento p
                   where p.empresa_id = e.id and p.codigo = 'hoja_responsabilidad_equipos') < 1),
         0,
         'Esta migracion no toca las hojas: una empresa sin ninguna version de la hoja la perdio por otra causa. Cuenta las empresas que NO la tienen'

  union all
  select 10,
         'INFORMATIVO — filas de rrhh_solicitud_equipos con tipo hoja',
         (select count(*)::int from rrhh_solicitud_equipos where tipo = 'hoja'),
         null::int,
         'Todas las filas anteriores a la migracion cuentan aqui'

  union all
  select 11,
         'INFORMATIVO — filas de rrhh_solicitud_equipos con tipo devolucion',
         (select count(*)::int from rrhh_solicitud_equipos where tipo = 'devolucion'),
         null::int,
         'Debe ser 0 hasta que se pida la primera devolucion'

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
--     Resultado: ____ OK de 9, ____ FALLA.  Informativos 10 y 11: ______________________
