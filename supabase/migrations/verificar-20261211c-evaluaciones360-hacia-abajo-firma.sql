-- ============================================================
-- Verificador de 20261211000002_evaluaciones360_hacia_abajo_firma.sql (Evaluaciones 360, parte 3a)
-- ============================================================
-- Se corre DESPUES de la migracion (que a su vez corre despues de 20261211000001), en el SQL Editor
-- de Supabase. Es de SOLO LECTURA.
--
-- Devuelve UNA tabla con una fila por chequeo. Es UNA sola consulta a proposito: el SQL Editor de
-- Supabase muestra el resultado del ULTIMO select y no muestra los NOTICE.
--
-- Los chequeos de definicion comparan la definicion REAL (tipo y default de cada columna con
-- information_schema, pg_get_constraintdef de cada check, y en pg_proc / pg_trigger la forma de la
-- funcion y del trigger que dejan fijas las respuestas al firmar), no solo que exista un nombre.
--
-- Las filas `informativo` NO bloquean: se reconocen porque su `esperado` viene en null.
--
-- La tabla solo se consulta de frente en los informativos, guardados por to_regclass y por la
-- existencia de la columna: si la migracion no corrio, los chequeos dicen FALLA en vez de abortar
-- la consulta entera.
--
-- Al pie hay una plantilla de acta (docs/operacion/gramatica-del-acta.md).

with chequeos as (

  select 1 as orden,
         'comentario_jefatura: text, NOT NULL, default vacio' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_eval_asignaciones'
             and column_name = 'comentario_jefatura' and data_type = 'text'
             and is_nullable = 'NO' and column_default = '''''::text') as obtenido,
         1 as esperado,
         'Es donde el lider escribe su comentario sobre la persona; sin el default las asignaciones que ya existen no podrian cargar' as por_que

  union all
  select 2,
         'plan_accion: text, NOT NULL, default vacio',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_eval_asignaciones'
             and column_name = 'plan_accion' and data_type = 'text'
             and is_nullable = 'NO' and column_default = '''''::text'),
         1,
         'Es donde el lider escribe el plan de accion; sin el default las asignaciones que ya existen no podrian cargar'

  union all
  select 3,
         'comentario_colaborador: text, NOT NULL, default vacio',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_eval_asignaciones'
             and column_name = 'comentario_colaborador' and data_type = 'text'
             and is_nullable = 'NO' and column_default = '''''::text'),
         1,
         'Es lo que la persona escribe al firmar; sin el default firmar sin comentario fallaria'

  union all
  select 4,
         'firmada_el: timestamptz, nulable, sin default',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_eval_asignaciones'
             and column_name = 'firmada_el' and data_type = 'timestamp with time zone'
             and is_nullable = 'YES' and column_default is null),
         1,
         'Firmada = firmada_el no nulo. Con un default, toda asignacion nacería ya firmada'

  union all
  select 5,
         'firmada_por_email: text, nulable, sin default',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_eval_asignaciones'
             and column_name = 'firmada_por_email' and data_type = 'text'
             and is_nullable = 'YES' and column_default is null),
         1,
         'Deja constancia de con que cuenta se firmo; nulo mientras no se haya firmado'

  union all
  select 6,
         'check: los tres textos de hasta 2000 caracteres (texto completo)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_asignaciones_notas_largo' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_asignaciones')
             and pg_get_constraintdef(oid) = 'CHECK (((char_length(comentario_jefatura) <= 2000) AND (char_length(plan_accion) <= 2000) AND (char_length(comentario_colaborador) <= 2000)))'),
         1,
         'Sin el, un comentario sin tope llena la tabla y las pantallas de lectura'

  union all
  select 7,
         'check: firmada_el solo con tipo equipo y estado enviada (texto completo)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_asignaciones_firma_valida' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_asignaciones')
             and pg_get_constraintdef(oid) = 'CHECK (((firmada_el IS NULL) OR ((tipo = ''equipo''::text) AND (estado = ''enviada''::text))))'),
         1,
         'Sin el, una autoevaluacion, una evaluacion al lider o un borrador podrian quedar marcados como firmados'

  union all
  select 8,
         'el check de estado NO cambio: sigue siendo pendiente, en_curso, enviada (texto completo)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_asignaciones_estado_valido' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_asignaciones')
             and pg_get_constraintdef(oid) = 'CHECK ((estado = ANY (ARRAY[''pendiente''::text, ''en_curso''::text, ''enviada''::text])))'),
         1,
         'La firma no es un estado: si aqui aparece otro valor, algo reescribio el check y las lecturas que filtran por enviada ya no son fiables'

  union all
  select 9,
         'RLS sigue encendida y anon/authenticated sin ningun privilegio',
         (select count(*)::int where
            exists (select 1 from pg_class c
                      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
                     where c.relname = 'rrhh_eval_asignaciones' and c.relrowsecurity)
            and not exists (select 1 from information_schema.role_table_grants
                             where table_schema = 'public' and table_name = 'rrhh_eval_asignaciones'
                               and grantee in ('anon', 'authenticated'))),
         1,
         'Las columnas nuevas guardan comentarios y firmas: no pueden quedar legibles con la llave publica'

  union all
  select 10,
         'funcion rrhh_eval_respuestas_fijas_al_firmar: devuelve trigger, SECURITY INVOKER, search_path=public',
         (select count(*)::int from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
           where p.proname = 'rrhh_eval_respuestas_fijas_al_firmar'
             and p.prorettype = 'trigger'::regtype
             and not p.prosecdef
             and p.proconfig @> array['search_path=public']),
         1,
         'Es el respaldo en la base del bloqueo al firmar; SECURITY DEFINER o sin search_path fijo seria un riesgo'

  union all
  select 11,
         'trigger rrhh_eval_respuestas_fijas_al_firmar en rrhh_eval_respuestas: BEFORE, por fila, INSERT/UPDATE/DELETE, habilitado',
         (select count(*)::int from pg_trigger t
           where t.tgname = 'rrhh_eval_respuestas_fijas_al_firmar'
             and not t.tgisinternal
             and t.tgrelid = to_regclass('public.rrhh_eval_respuestas')
             and t.tgfoid = to_regprocedure('public.rrhh_eval_respuestas_fijas_al_firmar()')
             and t.tgtype = 31          -- 1 por fila + 2 BEFORE + 4 INSERT + 8 DELETE + 16 UPDATE
             and t.tgenabled = 'O'),
         1,
         'Sin el, un guardado del lider o de la persona que llega justo despues de la firma cambia una evaluacion ya firmada'

  -- ── Informativo ────────────────────────────────────────────────────────
  union all
  select 99, 'INFORMATIVO — asignaciones firmadas',
         (select case when exists (select 1 from information_schema.columns
                                    where table_schema = 'public' and table_name = 'rrhh_eval_asignaciones'
                                      and column_name = 'firmada_el')
                      then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_eval_asignaciones where firmada_el is not null', false, true, '')))[1]::text::int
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
--     Resultado: ____ OK de 11, ____ FALLA.  Informativo 99: ______________________
