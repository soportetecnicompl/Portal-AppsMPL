-- ============================================================
-- Verificador de 20261211000001_evaluaciones360_respuestas.sql (Evaluaciones 360, parte 2)
-- ============================================================
-- Se corre DESPUES de la migracion (que a su vez corre despues de 20261211000000), en el SQL Editor
-- de Supabase. Es de SOLO LECTURA.
--
-- Devuelve UNA tabla con una fila por chequeo. Es UNA sola consulta a proposito: el SQL Editor de
-- Supabase muestra el resultado del ULTIMO select y no muestra los NOTICE.
--
-- A diferencia del verificador de la parte 1, los chequeos de definicion comparan la definicion
-- REAL (pg_get_constraintdef y confdeltype), no solo que exista un nombre.
--
-- Las filas `informativo` NO bloquean: se reconocen porque su `esperado` viene en null.
--
-- La tabla solo se consulta de frente en el informativo, guardado por to_regclass: si la migracion
-- no corrio, los chequeos dicen FALLA en vez de abortar la consulta entera.
--
-- Al pie hay una plantilla de acta (docs/operacion/gramatica-del-acta.md).

with chequeos as (

  select 1 as orden,
         'la tabla rrhh_eval_respuestas existe' as chequeo,
         (select count(*)::int where to_regclass('public.rrhh_eval_respuestas') is not null) as obtenido,
         1 as esperado,
         'Sin la tabla no hay donde guardar lo que la gente responde' as por_que

  union all
  select 2,
         'RLS encendida',
         (select count(*)::int from pg_class c
            join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
           where c.relname = 'rrhh_eval_respuestas' and c.relrowsecurity),
         1,
         'Sin RLS, quien reponga los privilegios por defecto la deja legible con la llave publica'

  union all
  select 3,
         'service_role tiene los cuatro verbos (select, insert, update, delete)',
         (select count(*)::int where to_regclass('public.rrhh_eval_respuestas') is not null
             and has_table_privilege('service_role', 'public.rrhh_eval_respuestas', 'SELECT')
             and has_table_privilege('service_role', 'public.rrhh_eval_respuestas', 'INSERT')
             and has_table_privilege('service_role', 'public.rrhh_eval_respuestas', 'UPDATE')
             and has_table_privilege('service_role', 'public.rrhh_eval_respuestas', 'DELETE')),
         1,
         'El portal solo la toca con service_role: sin los cuatro verbos, guardar o enviar falla'

  union all
  select 4,
         'anon y authenticated no tienen NINGUN privilegio',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'rrhh_eval_respuestas'
             and grantee in ('anon', 'authenticated')),
         0,
         'Cualquier privilegio aqui abre las respuestas a quien tenga la llave publica'

  union all
  select 5,
         'empresa_id existe y es NOT NULL',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_eval_respuestas'
             and column_name = 'empresa_id' and is_nullable = 'NO'),
         1,
         'Es lo que impide que nazca una respuesta sin empresa que nadie ve'

  union all
  select 6,
         'empresa_id no tiene default',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_eval_respuestas'
             and column_name = 'empresa_id' and column_default is not null),
         0,
         'Una escritura sin empresa tiene que fallar, no caer en una por casualidad'

  union all
  select 7,
         'FK compuesta (asignacion_id, empresa_id) -> rrhh_eval_asignaciones (id, empresa_id) con restrict',
         (select count(*)::int from pg_constraint
           where contype = 'f'
             and conname = 'rrhh_eval_respuestas_asignacion_empresa_fk'
             and conrelid = to_regclass('public.rrhh_eval_respuestas')
             and confrelid = to_regclass('public.rrhh_eval_asignaciones')
             and confdeltype = 'r'
             and conkey = array[
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_respuestas') and attname = 'asignacion_id'),
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_respuestas') and attname = 'empresa_id')]
             and confkey = array[
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_asignaciones') and attname = 'id'),
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_asignaciones') and attname = 'empresa_id')]),
         1,
         'Con cascade, borrar una asignacion arrastraria lo respondido; y sin el par, una respuesta podria quedar con la empresa de otra'

  union all
  select 16,
         'unico (id, empresa_id) en rrhh_eval_asignaciones',
         (select count(*)::int from pg_constraint
           where contype = 'u'
             and conname = 'rrhh_eval_asignaciones_id_empresa_unica'
             and conrelid = to_regclass('public.rrhh_eval_asignaciones')
             and conkey = array[
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_asignaciones') and attname = 'id'),
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_asignaciones') and attname = 'empresa_id')]),
         1,
         'Es el destino de la llave foranea compuesta: sin el, la FK no se puede crear y el upsert por derivacion queda sin respaldo en la base'

  union all
  select 8,
         'FK ciclo_pregunta_id -> rrhh_eval_ciclo_preguntas con restrict',
         (select count(*)::int from pg_constraint
           where contype = 'f'
             and conrelid = to_regclass('public.rrhh_eval_respuestas')
             and confrelid = to_regclass('public.rrhh_eval_ciclo_preguntas')
             and confdeltype = 'r'
             and conkey = array[(select attnum from pg_attribute
                                  where attrelid = to_regclass('public.rrhh_eval_respuestas')
                                    and attname = 'ciclo_pregunta_id')]),
         1,
         'Con cascade, borrar una pregunta del ciclo borraria las respuestas ya dadas'

  union all
  select 9,
         'FK empresa_id -> rrhh_empresas con restrict',
         (select count(*)::int from pg_constraint
           where contype = 'f'
             and conrelid = to_regclass('public.rrhh_eval_respuestas')
             and confrelid = to_regclass('public.rrhh_empresas')
             and confdeltype = 'r'),
         1,
         'Una empresa con respuestas no se borra'

  union all
  select 10,
         'unico (asignacion_id, ciclo_pregunta_id), en ese orden',
         (select count(*)::int from pg_constraint
           where contype = 'u'
             and conrelid = to_regclass('public.rrhh_eval_respuestas')
             and conkey = array[
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_respuestas') and attname = 'asignacion_id'),
                   (select attnum from pg_attribute where attrelid = to_regclass('public.rrhh_eval_respuestas') and attname = 'ciclo_pregunta_id')]),
         1,
         'Sin el, una pregunta puede tener dos respuestas en la misma asignacion y el guardado (upsert) no tiene sobre que resolverse'

  union all
  select 11,
         'check: valor nulo o entre 1 y 6 (texto completo)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_respuestas_valor_rango' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_respuestas')
             and pg_get_constraintdef(oid) = 'CHECK (((valor IS NULL) OR ((valor >= 1) AND (valor <= 6))))'),
         1,
         'Un valor fuera de rango no corresponde a ningun nivel de ninguna pregunta'

  union all
  select 12,
         'check: sin_info y valor no van juntos (texto completo)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_respuestas_sin_info_sin_valor' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_respuestas')
             and pg_get_constraintdef(oid) = 'CHECK ((NOT (sin_info AND (valor IS NOT NULL))))'),
         1,
         'Una respuesta que dice no tener informacion y a la vez trae una nota se lee de dos formas'

  union all
  select 13,
         'check: comentario de hasta 2000 caracteres (texto completo)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_respuestas_comentario_largo' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_respuestas')
             and pg_get_constraintdef(oid) = 'CHECK ((char_length(comentario) <= 2000))'),
         1,
         'Sin el, un comentario sin tope llena la tabla y las pantallas de lectura'

  union all
  select 14,
         'indices por empresa_id y por asignacion_id',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_eval_respuestas'
             and indexname in ('rrhh_eval_respuestas_empresa_idx', 'rrhh_eval_respuestas_asignacion_idx')),
         2,
         'Sin ellos, abrir una asignacion o leer un ciclo recorre la tabla entera'

  -- ── Informativo ────────────────────────────────────────────────────────
  union all
  select 99, 'INFORMATIVO — respuestas',
         (select case when to_regclass('public.rrhh_eval_respuestas') is not null
                      then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_eval_respuestas', false, true, '')))[1]::text::int
                      else null end),
         null::int, 'Recien migrada debe dar 0'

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
--   Corrida 1 (despues de la migracion, antes del merge)
--                                  Fecha: ______  Quien: ______  Commit: ______
--     Resultado: ____ OK de 15, ____ FALLA.  Informativo 99: ______________________
