-- ============================================================
-- Verificador de 20261121000000_nomina_catalogo_rls.sql
-- ============================================================
-- Se corre DESPUÉS de la migración, en el SQL Editor de Supabase. Es de SOLO LECTURA.
--
-- Devuelve UNA tabla con una fila por chequeo. Es UNA sola consulta a propósito: el SQL Editor de
-- Supabase muestra el resultado del ÚLTIMO select y no muestra los NOTICE, así que un verificador
-- de varias partes se ve entero en psql y deja ver una sola cosa en el editor real. Es la lección
-- que dejó escrita la cabecera de `verificar-estado-base.sql`.
--
-- ── El chequeo 0 existe por una trampa concreta ──
--
-- Los chequeos 2 y 3 cuentan privilegios de `anon` y `authenticated` y esperan CERO. Si esos roles
-- NO EXISTEN —lo que pasa en un Postgres recién levantado, no en Supabase—, esas consultas
-- devuelven cero filas SIEMPRE y el verificador da verde sin haber verificado nada. El chequeo 0
-- lo impide: cuenta los tres roles y espera 3. Un verificador que puede dar verde por vacío no es
-- un verificador.
--
-- ── Qué se espera ──
--
--   0. Los tres roles de Supabase existen ..................... 3
--   1. Las cuatro tablas con RLS encendida ................... 4
--   2. Privilegios de anon sobre las cuatro .................. 0
--   3. Privilegios de authenticated sobre las cuatro ......... 0
--   4. Privilegios de service_role: 4 verbos × 4 tablas ..... 16
--   5. service_role NO tiene TRUNCATE/TRIGGER/REFERENCES ..... 0
--   6. Políticas de RLS (cero, a propósito) .................. 0
--   7. INFORMATIVO: filas en las cuatro tablas (esperado hoy: 0, pero no bloquea)
--
-- Las tablas se buscan con `to_regclass`: si faltara una, el verificador devuelve igual sus ocho
-- filas (con FALLA) en vez de cortarse con un error que no dice cuál.

with tablas as (
  select unnest(array[
    'rrhh_conceptos', 'rrhh_concepto_bases', 'rrhh_concepto_tramos', 'rrhh_concepto_escalas'
  ]) as t
),
chequeos as (

  select 0 as orden,
         'los tres roles de Supabase existen (sin ellos, los chequeos 2 y 3 darían verde por vacío)' as chequeo,
         (select count(*)::int from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) as obtenido,
         3 as esperado,
         'Un verificador que puede dar verde porque la consulta no encuentra nada no verifica nada' as por_que

  union all
  select 1,
         'las cuatro tablas del catálogo de nómina tienen RLS encendida',
         (select count(*)::int from pg_class c
           join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
          where c.relname in (select t from tablas) and c.relrowsecurity),
         4,
         'Sin RLS, cualquier rol con privilegios de tabla lee el catálogo entero de todas las empresas'

  union all
  select 2,
         'anon no tiene NINGÚN privilegio sobre las cuatro',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name in (select t from tablas) and grantee = 'anon'),
         0,
         'anon es la llave que viaja al navegador: acá se van a guardar las tasas y los tramos del ISR'

  union all
  select 3,
         'authenticated tampoco',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name in (select t from tablas) and grantee = 'authenticated'),
         0,
         'Este portal no usa el auth de Supabase: nada tiene que llegar por ese rol'

  union all
  select 4,
         'service_role tiene SELECT, INSERT, UPDATE y DELETE sobre las cuatro (4 × 4)',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name in (select t from tablas)
             and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')),
         16,
         'Es el rol del servidor: sin estos cuatro verbos el catálogo no se puede ni leer ni cargar'

  union all
  select 5,
         'service_role NO tiene TRUNCATE, TRIGGER ni REFERENCES',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and table_name in (select t from tablas)
             and grantee = 'service_role'
             and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')),
         0,
         'TRUNCATE sobre el catálogo es el borrado masivo de los conceptos de TODAS las empresas en una llamada'

  union all
  select 6,
         'cero políticas de RLS, como las otras 50 tablas del esquema',
         (select count(*)::int from pg_policies
           where schemaname = 'public' and tablename in (select t from tablas)),
         0,
         'El filtro de este portal vive en TypeScript; una política acá daría la impresión contraria'

  union all
  select 7,
         'INFORMATIVO — filas cargadas en las cuatro tablas',
         (select coalesce(sum(n), 0)::int from (
            select (xpath('/row/c/text()', query_to_xml(
              format('select count(*) as c from public.%I', t), false, true, '')))[1]::text::bigint as n
              from tablas
              where to_regclass('public.' || t) is not null
          ) s),
         null::int,
         'Estaban vacías cuando se corrigieron los permisos. Si ya hay filas, no es un problema: es un dato'

)
select
  orden,
  case
    when esperado is null    then 'informativo'
    when obtenido = esperado then 'OK'
    else '>>> FALLA <<<'
  end as veredicto,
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
