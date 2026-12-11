-- ============================================================
-- Verificador de 20261211000000_evaluaciones360_banco_ciclos.sql (Evaluaciones 360, parte 1)
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.
--
-- Devuelve UNA tabla con una fila por chequeo. Es UNA sola consulta a proposito: el SQL Editor de
-- Supabase muestra el resultado del ULTIMO select y no muestra los NOTICE, asi que un verificador
-- de varias partes se ve entero en psql y deja ver una sola cosa en el editor real.
--
-- Las filas `informativo` NO bloquean: son numeros para leer y anotar. Se reconocen porque su
-- `esperado` viene en null.
--
-- Ninguna tabla se consulta de frente (salvo en los informativos, guardados por to_regclass): si
-- la migracion no corrio, los chequeos dicen FALLA en vez de abortar la consulta entera.
--
-- Las seis tablas, en el orden en que se crean:
--   rrhh_eval_secciones, rrhh_eval_preguntas, rrhh_eval_pregunta_versiones,
--   rrhh_eval_ciclos, rrhh_eval_ciclo_preguntas, rrhh_eval_asignaciones
--
-- Al pie hay una plantilla de acta. Llenarla al correr, con la gramatica de
-- docs/operacion/gramatica-del-acta.md.

with tablas(nombre) as (
  values ('rrhh_eval_secciones'), ('rrhh_eval_preguntas'), ('rrhh_eval_pregunta_versiones'),
         ('rrhh_eval_ciclos'), ('rrhh_eval_ciclo_preguntas'), ('rrhh_eval_asignaciones')
),
chequeos as (

  -- ── Las tablas ─────────────────────────────────────────────────────────
  select 1 as orden,
         'las seis tablas existen' as chequeo,
         (select count(*)::int from tablas where to_regclass('public.' || nombre) is not null) as obtenido,
         6 as esperado,
         'Sin las tablas el banco de preguntas y los ciclos no tienen donde vivir' as por_que

  union all
  select 2,
         'las seis tienen RLS encendida',
         (select count(*)::int from pg_class c
            join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
           where c.relname in (select nombre from tablas) and c.relrowsecurity),
         6,
         'Sin RLS, quien reponga los privilegios por defecto las deja legibles con la llave que viaja al navegador'

  union all
  select 3,
         'service_role tiene los cuatro verbos (select, insert, update, delete) en las seis',
         (select count(*)::int from tablas
           where to_regclass('public.' || nombre) is not null
             and has_table_privilege('service_role', 'public.' || nombre, 'SELECT')
             and has_table_privilege('service_role', 'public.' || nombre, 'INSERT')
             and has_table_privilege('service_role', 'public.' || nombre, 'UPDATE')
             and has_table_privilege('service_role', 'public.' || nombre, 'DELETE')),
         6,
         'El portal solo toca estas tablas con service_role: sin los cuatro verbos, alguna pantalla falla'

  union all
  select 4,
         'anon y authenticated no tienen NINGUN privilegio sobre las seis',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public'
             and table_name in (select nombre from tablas)
             and grantee in ('anon', 'authenticated')),
         0,
         'Cualquier privilegio aqui abre las evaluaciones a quien tenga la llave publica'

  union all
  select 5,
         'empresa_id existe y es NOT NULL en las seis',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id' and is_nullable = 'NO'
             and table_name in (select nombre from tablas)),
         6,
         'Es lo que impide que nazca una fila sin empresa que nadie ve'

  union all
  select 6,
         'empresa_id no tiene default en ninguna de las seis',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id' and column_default is not null
             and table_name in (select nombre from tablas)),
         0,
         'Una escritura sin empresa tiene que fallar, no caer en una por casualidad'

  -- ── Indices y constraints ──────────────────────────────────────────────
  union all
  select 7,
         'indice unico de secciones por empresa y nombre normalizado',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_eval_secciones_nombre_uq'
             and indexdef ilike '%unique%' and indexdef ilike '%rrhh_normalizar_nombre%'),
         1,
         'Sin el, una empresa puede tener la misma seccion dos veces con distinta mayuscula o acento'

  union all
  select 8,
         'indice unico PARCIAL: un solo ciclo abierto por empresa',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_eval_ciclos_un_abierto_uq'
             and indexdef ilike '%unique%' and indexdef ilike '%empresa_id%'
             and indexdef ilike '%where%' and indexdef ilike '%abierto%'),
         1,
         'Sin el, dos ciclos abiertos a la vez mezclan las respuestas y las bandejas'

  union all
  select 9,
         'indice unico de versiones (pregunta_id, version)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_eval_pregunta_versiones_uq'
             and indexdef ilike '%unique%'),
         1,
         'Sin el, dos ediciones simultaneas crean la misma version'

  union all
  select 10,
         'indice unico de preguntas del ciclo (ciclo_id, version_id)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_eval_ciclo_preguntas_uq'
             and indexdef ilike '%unique%'),
         1,
         'Sin el, una pregunta aparece dos veces en un ciclo'

  union all
  select 11,
         'indice unico de asignaciones (ciclo, tipo, evaluador, evaluado)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_eval_asignaciones_uq'
             and indexdef ilike '%unique%'),
         1,
         'Sin el, alguien recibe la misma evaluacion dos veces'

  union all
  select 12,
         'check: la pregunta aplica al menos a un tipo de evaluador',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_preguntas_aplica_alguien' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_preguntas')),
         1,
         'Una pregunta que no aplica a nadie no se contestaria nunca'

  union all
  select 13,
         'check: tipo de pregunta y niveles coherentes (niveles de 2 a 6; otro tipo, ninguno)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_pregunta_versiones_niveles_coherentes' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_pregunta_versiones')
             and pg_get_constraintdef(oid) ilike '%jsonb_array_length%'),
         1,
         'Sin el, una pregunta de niveles puede quedar con uno solo, o una de texto con niveles que nadie ve'

  union all
  select 14,
         'check: el tipo de pregunta es niveles, escala5 o texto',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_pregunta_versiones_tipo_valido' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_pregunta_versiones')),
         1,
         'Un tipo desconocido no se pinta en ninguna pantalla'

  union all
  select 15,
         'check: el cierre del ciclo no es anterior a su inicio',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_ciclos_fechas_coherentes' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_ciclos')),
         1,
         'Un ciclo que cierra antes de empezar nunca estaria abierto'

  union all
  select 16,
         'check: el estado del ciclo es borrador, abierto o cerrado',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_ciclos_estado_valido' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_ciclos')),
         1,
         'El indice de ciclo abierto solo protege si el estado es uno de los tres'

  union all
  select 17,
         'check: la autoevaluacion es la unica con evaluador = evaluado',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_eval_asignaciones_auto_coherente' and contype = 'c'
             and conrelid = to_regclass('public.rrhh_eval_asignaciones')),
         1,
         'Sin el, alguien puede evaluarse a si mismo como jefatura, o una autoevaluacion puede ser de otra persona'

  union all
  select 18,
         'checks de tipo y estado de la asignacion',
         (select count(*)::int from pg_constraint
           where contype = 'c'
             and conname in ('rrhh_eval_asignaciones_tipo_valido', 'rrhh_eval_asignaciones_estado_valido')
             and conrelid = to_regclass('public.rrhh_eval_asignaciones')),
         2,
         'Un tipo o un estado fuera de la lista no lo entiende ninguna bandeja'

  union all
  -- La FK de version_id es `restrict`: una version usada por un ciclo no se puede borrar.
  select 19,
         'version_id de las preguntas del ciclo es FK con restrict (no se borra una version en uso)',
         (select count(*)::int from pg_constraint
           where contype = 'f'
             and conrelid = to_regclass('public.rrhh_eval_ciclo_preguntas')
             and confrelid = to_regclass('public.rrhh_eval_pregunta_versiones')
             and confdeltype = 'r'),
         1,
         'Con cascade, borrar una version borraria la foto de un ciclo ya cerrado'

  -- ── Informativos ───────────────────────────────────────────────────────
  union all
  select 20, 'INFORMATIVO — secciones',
         (select case when to_regclass('public.rrhh_eval_secciones') is not null
                      then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_eval_secciones', false, true, '')))[1]::text::int
                      else null end),
         null::int, 'Recien migrada debe dar 0 hasta que se siembre el banco'
  union all
  select 21, 'INFORMATIVO — ciclos',
         (select case when to_regclass('public.rrhh_eval_ciclos') is not null
                      then (xpath('/row/c/text()', query_to_xml('select count(*) as c from rrhh_eval_ciclos', false, true, '')))[1]::text::int
                      else null end),
         null::int, ''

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
--     Resultado: ____ OK de 19, ____ FALLA.  Informativos 20-21: ______________________
