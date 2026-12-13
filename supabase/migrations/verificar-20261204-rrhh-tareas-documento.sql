-- ============================================================
-- Verificador de 20261204000000_rrhh_tareas_documento.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.
--
-- Devuelve UNA tabla con una fila por chequeo. Es UNA sola consulta a proposito: el SQL Editor de
-- Supabase muestra el resultado del ULTIMO select y no muestra los NOTICE.
--
-- Las filas `informativo` NO bloquean: son numeros para leer y anotar. Se reconocen porque su
-- `esperado` viene en null.
--
-- Los chequeos de CHECK leen la definicion con pg_get_constraintdef y buscan los literales
-- 'subida' y 'firma' en ella: si la migracion quedo a medias, el CHECK viejo no los contiene.

with chequeos as (

  -- ── Columnas ───────────────────────────────────────────────────────────
  select 1 as orden,
         'employees.correo_personal existe' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'employees'
             and column_name = 'correo_personal') as obtenido,
         1 as esperado,
         'Sin la columna no hay a donde mandarle a la persona lo que debe firmar' as por_que

  union all
  select 2,
         'tipo_documento existe en la plantilla y en la tarea (las dos, NOT NULL)',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'tipo_documento'
             and is_nullable = 'NO'
             and table_name in ('rrhh_plantilla_tareas','rrhh_proceso_tareas')),
         2,
         'Es lo que le dice a la tarea que tipo de documento la cumple'

  union all
  select 3,
         'rrhh_documentos.proceso_tarea_id existe',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_documentos'
             and column_name = 'proceso_tarea_id'),
         1,
         'Sin el vinculo no se sabe que tarea cumple cada documento'

  -- ── CHECK de clase ensanchado, en las dos tablas ───────────────────────
  union all
  select 4,
         'el CHECK de clase acepta subida y firma (las dos tablas)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c'
             and ((t.relname = 'rrhh_plantilla_tareas' and c.conname = 'rrhh_plantilla_tareas_clase_check')
               or (t.relname = 'rrhh_proceso_tareas'   and c.conname = 'rrhh_proceso_tareas_clase_check'))
             and pg_get_constraintdef(c.oid) like '%''subida''%'
             and pg_get_constraintdef(c.oid) like '%''firma''%'),
         2,
         'Con el CHECK viejo, insertar una tarea de subida o de firma falla'

  -- ── CHECK de coherencia nuevos ─────────────────────────────────────────
  union all
  select 5,
         'CHECK: una tarea de subida o firma no se marca a mano (rrhh_proceso_tareas)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_proceso_tareas'
             and c.conname = 'rrhh_tarea_documento_no_se_marca'),
         1,
         'Sin el, una casilla marcada a mano pasaria por cumplida sin documento'

  union all
  select 6,
         'CHECK: una plantilla de subida exige tipo_documento (rrhh_plantilla_tareas)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_plantilla_tareas'
             and c.conname = 'rrhh_plantilla_subida_exige_tipo'),
         1,
         'Sin el, una plantilla de subida no sabria que documento pedir'

  -- ── Indice ─────────────────────────────────────────────────────────────
  union all
  select 7,
         'indice por rrhh_documentos(proceso_tarea_id)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_documentos'
             and indexname = 'rrhh_documentos_proceso_tarea_idx'),
         1,
         'Es por donde se busca el documento que cumple una tarea'

  -- ── Informativos: filas por clase ──────────────────────────────────────
  union all
  select 8,
         'INFORMATIVO — plantillas de tarea por clase: ' ||
           coalesce((select string_agg(clase || '=' || n, ', ' order by clase)
                       from (select clase, count(*)::int as n
                               from rrhh_plantilla_tareas group by clase) s), '(ninguna)'),
         (select count(*)::int from rrhh_plantilla_tareas),
         null::int,
         'Total en obtenido, detalle por clase en el nombre. Tras la migracion no hay de subida ni de firma: las crea RRHH despues'

  union all
  select 9,
         'INFORMATIVO — tareas de proceso por clase: ' ||
           coalesce((select string_agg(clase || '=' || n, ', ' order by clase)
                       from (select clase, count(*)::int as n
                               from rrhh_proceso_tareas group by clase) s), '(ninguna)'),
         (select count(*)::int from rrhh_proceso_tareas),
         null::int,
         'Total en obtenido, detalle por clase en el nombre'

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
--     Resultado: ____ OK de 7, ____ FALLA.  Informativos 8-9: ______________________
