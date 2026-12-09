-- ============================================================
-- Verificador de 20261205000000_hoja_equipos.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Solo lee: no deja nada escrito.
--
-- Devuelve UNA tabla con una fila por chequeo (el SQL Editor no muestra los NOTICE, por eso todo sale
-- en una sola consulta). Las filas `informativo` NO bloquean: su `esperado` viene en null.
--
-- NOTA (20261209): despues de correr 20261209000000_plantillas_modulo.sql, los chequeos 11, 12, 14 y 15
-- (y el 13, que cuenta filas de la v1) de este verificador quedan SUPERADOS por
-- verificar-20261209-plantillas.sql: la tabla de textos deja de ser global (unico y activa pasan a ser
-- por empresa) y la v1 deja de ser una sola fila. Con la migracion nueva aplicada esos pueden marcar FALLA y no es una regresion; el verificador nuevo es el que manda.

with chequeos as (

  select 1 as orden,
         'assets.condicion existe (text, nullable)' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'assets' and column_name = 'condicion'
             and data_type = 'text' and is_nullable = 'YES') as obtenido,
         1 as esperado,
         'Sin la columna, el formulario de equipos y la hoja no pueden leer ni guardar la condicion' as por_que

  union all
  select 2,
         'CHECK de assets.condicion (nueva, buena, usada, reacondicionada)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'assets'
             and c.conname = 'assets_condicion_check'
             and pg_get_constraintdef(c.oid) like '%nueva%'
             and pg_get_constraintdef(c.oid) like '%buena%'
             and pg_get_constraintdef(c.oid) like '%usada%'
             and pg_get_constraintdef(c.oid) like '%reacondicionada%'),
         1,
         'Un valor fuera de los cuatro se imprimiria tal cual en un documento firmado'

  union all
  select 3,
         'las dos tablas existen',
         (select count(*)::int from information_schema.tables
           where table_schema = 'public'
             and table_name in ('rrhh_plantillas_documento', 'rrhh_solicitud_equipos')),
         2,
         'Sin ellas no hay texto de la hoja ni vinculo entre la solicitud y los equipos'

  union all
  select 4,
         'RLS activa en las dos',
         (select count(*)::int from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relrowsecurity
             and c.relname in ('rrhh_plantillas_documento', 'rrhh_solicitud_equipos')),
         2,
         'Sin RLS, la llave publica del navegador podria leerlas'

  union all
  select 5,
         'anon y authenticated sin ningun privilegio sobre las dos',
         (select count(*)::int
            from unnest(array['rrhh_plantillas_documento', 'rrhh_solicitud_equipos']) as t(tabla)
           cross join unnest(array['anon', 'authenticated']) as r(rol)
           where has_table_privilege(r.rol, 'public.' || t.tabla,
                   'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
         0,
         'El unico camino a estas tablas es el servidor con service_role'

  union all
  select 6,
         'service_role con acceso a las dos',
         (select count(*)::int
            from unnest(array['rrhh_plantillas_documento', 'rrhh_solicitud_equipos']) as t(tabla)
           where has_table_privilege('service_role', 'public.' || t.tabla, 'SELECT,INSERT,UPDATE,DELETE')),
         2,
         'El servidor las lee y escribe con service_role'

  union all
  select 7,
         'rrhh_solicitud_equipos.empresa_id NOT NULL',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_solicitud_equipos'
             and column_name = 'empresa_id' and is_nullable = 'NO'),
         1,
         'Una fila sin empresa escaparia del aislamiento entre empresas'

  union all
  select 8,
         'rrhh_solicitud_equipos: unico (solicitud_id, asset_id)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'u' and t.relname = 'rrhh_solicitud_equipos'
             and pg_get_constraintdef(c.oid) = 'UNIQUE (solicitud_id, asset_id)'),
         1,
         'Un equipo no se repite dentro de la misma hoja'

  union all
  select 9,
         'rrhh_solicitud_equipos: FK a solicitudes y assets con on delete restrict',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'f' and t.relname = 'rrhh_solicitud_equipos'
             and c.confdeltype = 'r'
             and c.confrelid in ('public.rrhh_solicitudes_firma'::regclass, 'public.assets'::regclass)),
         2,
         'Ni la solicitud ni el equipo de una hoja se borran en cascada'

  union all
  select 10,
         'indice por asset_id en rrhh_solicitud_equipos',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_solicitud_equipos'
             and indexname = 'rrhh_solicitud_equipos_asset_idx'),
         1,
         'Es por donde se busca «¿este equipo ya tiene solicitud?»'

  union all
  select 11,
         'rrhh_plantillas_documento: unico (codigo, version)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'u' and t.relname = 'rrhh_plantillas_documento'
             and pg_get_constraintdef(c.oid) = 'UNIQUE (codigo, version)'),
         1,
         'Una version de un codigo existe una sola vez'

  union all
  select 12,
         'rrhh_plantillas_documento: indice unico parcial una activa por codigo',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_plantillas_documento'
             and indexname = 'rrhh_plantillas_documento_una_activa_uq'
             and indexdef like 'CREATE UNIQUE INDEX%'
             and indexdef like '%(codigo)%'
             and indexdef like '%WHERE activa%'),
         1,
         'Garantiza que el texto vigente es uno solo'

  union all
  select 13,
         'plantilla hoja_responsabilidad_equipos v1 existe y esta activa',
         (select count(*)::int from rrhh_plantillas_documento
           where codigo = 'hoja_responsabilidad_equipos' and version = 1 and activa),
         1,
         'Sin ella no se puede generar la hoja'

  union all
  select 14,
         'la plantilla contiene los cinco marcadores del cuerpo',
         (select count(*)::int from rrhh_plantillas_documento
           where codigo = 'hoja_responsabilidad_equipos' and version = 1
             and texto like '%{{fecha}}%'
             and texto like '%{{persona_nombre}}%'
             and texto like '%{{empresa_nombre}}%'
             and texto like '%{{departamento_cobro}}%'
             and texto like '%{{equipos}}%'),
         1,
         'Un marcador ausente deja un dato sin imprimir. {{encargado_nombre}} no va en el texto: lo resuelve el generador del PDF para el bloque de firmas'

  union all
  select 15,
         'a lo sumo una plantilla activa por codigo',
         (select count(*)::int from (
            select codigo from rrhh_plantillas_documento
             where activa group by codigo having count(*) > 1) d),
         0,
         'Mas de una activa haria ambigua la version que se firma'

  union all
  select 16,
         'rrhh_solicitud_equipos.empresa_id referencia rrhh_empresas',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'f' and t.relname = 'rrhh_solicitud_equipos'
             and c.confrelid = 'public.rrhh_empresas'::regclass
             and pg_get_constraintdef(c.oid) like 'FOREIGN KEY (empresa_id)%'),
         1,
         'Sin la FK, una fila podria apuntar a una empresa que no existe'

  union all
  select 17,
         'INFORMATIVO — filas: plantillas / equipos vinculados / equipos con condicion',
         (select count(*)::int from rrhh_plantillas_documento),
         null::int,
         'Plantillas en obtenido; ' ||
           (select count(*) from rrhh_solicitud_equipos) || ' equipos vinculados y ' ||
           (select count(*) from assets where condicion is not null) || ' equipos con condicion'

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
--     Resultado: ____ OK de 16, ____ FALLA.  Informativo 17: ______________________
