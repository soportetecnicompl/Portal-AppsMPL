-- ============================================================
-- Verificador de 20261209000000_plantillas_modulo.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Solo lee: no deja nada escrito.
--
-- Devuelve UNA tabla con una fila por chequeo (el SQL Editor no muestra los NOTICE, por eso todo sale
-- en una sola consulta). Las filas `informativo` NO bloquean: su `esperado` viene en null.

with chequeos as (

  select 1 as orden,
         'rrhh_plantillas_documento.empresa_id existe y es NOT NULL' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_plantillas_documento'
             and column_name = 'empresa_id' and is_nullable = 'NO') as obtenido,
         1 as esperado,
         'Una version sin empresa escaparia del aislamiento entre empresas' as por_que

  union all
  select 2,
         'rrhh_plantillas_documento: ninguna fila sin empresa',
         (select count(*)::int from rrhh_plantillas_documento where empresa_id is null),
         0,
         'Las filas globales se copian a cada empresa y se borran'

  union all
  select 3,
         'rrhh_plantillas_documento.empresa_id referencia rrhh_empresas',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'f' and t.relname = 'rrhh_plantillas_documento'
             and c.confrelid = 'public.rrhh_empresas'::regclass
             and pg_get_constraintdef(c.oid) like 'FOREIGN KEY (empresa_id)%'),
         1,
         'Sin la FK, una version podria apuntar a una empresa que no existe'

  union all
  select 4,
         'rrhh_plantillas_documento: unico (empresa_id, codigo, version)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'u' and t.relname = 'rrhh_plantillas_documento'
             and c.conname = 'rrhh_plantillas_documento_empresa_version_uq'
             and pg_get_constraintdef(c.oid) = 'UNIQUE (empresa_id, codigo, version)'),
         1,
         'Una version de un codigo existe una sola vez por empresa'

  union all
  select 5,
         'rrhh_plantillas_documento: el unico viejo (codigo, version) ya no existe',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'u' and t.relname = 'rrhh_plantillas_documento'
             and pg_get_constraintdef(c.oid) = 'UNIQUE (codigo, version)'),
         0,
         'Con el unico global puesto, dos empresas no podrian tener la misma version'

  union all
  select 6,
         'rrhh_plantillas_documento: indice unico parcial una activa por (empresa_id, codigo)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_plantillas_documento'
             and indexname = 'rrhh_plantillas_documento_una_activa_empresa_uq'
             and indexdef like 'CREATE UNIQUE INDEX%'
             and indexdef like '%(empresa_id, codigo)%'
             and indexdef like '%WHERE activa%'),
         1,
         'Garantiza que el texto vigente de cada empresa es uno solo'

  union all
  select 7,
         'el indice parcial viejo (solo por codigo) ya no existe',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_plantillas_documento'
             and indexname = 'rrhh_plantillas_documento_una_activa_uq'),
         0,
         'Con el indice global puesto, solo una empresa podria tener texto activo'

  union all
  select 8,
         'a lo sumo una plantilla activa por empresa y codigo',
         (select count(*)::int from (
            select empresa_id, codigo from rrhh_plantillas_documento
             where activa group by empresa_id, codigo having count(*) > 1) d),
         0,
         'Mas de una activa haria ambigua la version que se firma'

  union all
  select 9,
         'cada empresa tiene hoja_responsabilidad_equipos con una version activa',
         (select count(*)::int from rrhh_empresas e
           where not exists (
             select 1 from rrhh_plantillas_documento p
              where p.empresa_id = e.id and p.codigo = 'hoja_responsabilidad_equipos' and p.activa)),
         0,
         'Una empresa sin hoja activa no puede pedir la firma de equipos. Cuenta las empresas que NO la tienen'

  union all
  select 10,
         'cada empresa tiene la version 1 de la hoja',
         (select count(*)::int from rrhh_empresas e
           where not exists (
             select 1 from rrhh_plantillas_documento p
              where p.empresa_id = e.id and p.codigo = 'hoja_responsabilidad_equipos' and p.version = 1)),
         0,
         'La v1 sembrada se copio a todas las empresas. Cuenta las empresas que NO la tienen'

  union all
  select 11,
         'las dos tablas existen',
         (select count(*)::int from information_schema.tables
           where table_schema = 'public'
             and table_name in ('rrhh_plantillas_documento', 'rrhh_plantillas_gestores')),
         2,
         'Sin ellas no hay textos por empresa ni quien los gestione'

  union all
  select 12,
         'RLS activa en las dos',
         (select count(*)::int from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relrowsecurity
             and c.relname in ('rrhh_plantillas_documento', 'rrhh_plantillas_gestores')),
         2,
         'Sin RLS, la llave publica del navegador podria leerlas'

  union all
  select 13,
         'anon y authenticated sin ningun privilegio sobre las dos',
         (select count(*)::int
            from unnest(array['rrhh_plantillas_documento', 'rrhh_plantillas_gestores']) as t(tabla)
           cross join unnest(array['anon', 'authenticated']) as r(rol)
           where has_table_privilege(r.rol, 'public.' || t.tabla,
                   'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
         0,
         'El unico camino a estas tablas es el servidor con service_role'

  union all
  select 14,
         'service_role con acceso a las dos',
         (select count(*)::int
            from unnest(array['rrhh_plantillas_documento', 'rrhh_plantillas_gestores']) as t(tabla)
           where has_table_privilege('service_role', 'public.' || t.tabla, 'SELECT,INSERT,UPDATE,DELETE')),
         2,
         'El servidor las lee y escribe con service_role'

  union all
  select 15,
         'rrhh_plantillas_gestores: empresa_id NOT NULL con FK a rrhh_empresas',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_plantillas_gestores'
             and column_name = 'empresa_id' and is_nullable = 'NO')
         + (select count(*)::int from pg_constraint c
              join pg_class t on t.oid = c.conrelid
             where c.contype = 'f' and t.relname = 'rrhh_plantillas_gestores'
               and c.confrelid = 'public.rrhh_empresas'::regclass
               and pg_get_constraintdef(c.oid) like 'FOREIGN KEY (empresa_id)%'),
         2,
         'Un gestor sin empresa, o de una empresa que no existe, escaparia del aislamiento'

  union all
  select 16,
         'rrhh_plantillas_gestores: unico (empresa_id, lower(email))',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_plantillas_gestores'
             and indexname = 'rrhh_plantillas_gestores_empresa_email_uq'
             and indexdef like 'CREATE UNIQUE INDEX%'
             and indexdef like '%(empresa_id, lower(email))%'),
         1,
         'Una persona es gestora una sola vez por empresa, sin importar mayusculas'

  union all
  select 17,
         'rrhh_plantillas_gestores: columnas habilitado, creado_por y updated_at',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_plantillas_gestores'
             and ((column_name = 'habilitado' and data_type = 'boolean' and is_nullable = 'NO')
               or (column_name = 'creado_por' and data_type = 'text' and is_nullable = 'NO')
               or (column_name = 'updated_at' and data_type = 'timestamp with time zone'))),
         3,
         'El servidor lee y escribe estas columnas'

  union all
  select 18,
         'funcion rrhh_plantilla_nueva_version(uuid, text, text, text) existe y devuelve integer',
         (select count(*)::int from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_plantilla_nueva_version'
             and pg_get_function_identity_arguments(p.oid) = 'p_empresa uuid, p_codigo text, p_titulo text, p_texto text'
             and p.prorettype = 'integer'::regtype),
         1,
         'Sin ella no se puede crear una version nueva de forma atomica'

  union all
  select 19,
         'la funcion solo la ejecuta service_role (anon, authenticated y public no)',
         (select (case when has_function_privilege('service_role',
                      'public.rrhh_plantilla_nueva_version(uuid, text, text, text)', 'EXECUTE') then 0 else 1 end)
               + (case when has_function_privilege('anon',
                      'public.rrhh_plantilla_nueva_version(uuid, text, text, text)', 'EXECUTE') then 1 else 0 end)
               + (case when has_function_privilege('authenticated',
                      'public.rrhh_plantilla_nueva_version(uuid, text, text, text)', 'EXECUTE') then 1 else 0 end)),
         0,
         'Cualquiera con la llave publica podria crear versiones de los textos de una empresa'

  union all
  select 20,
         'la funcion usa search_path vacio',
         (select count(*)::int from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_plantilla_nueva_version'
             and p.proconfig is not null
             and exists (select 1 from unnest(p.proconfig) c where c = 'search_path=""')),
         1,
         'Un search_path abierto permitiria suplantar objetos'

  union all
  select 21,
         'trigger de inmutabilidad en rrhh_plantillas_documento (update y delete)',
         (select count(*)::int from pg_trigger tg
            join pg_class t on t.oid = tg.tgrelid
           where t.relname = 'rrhh_plantillas_documento' and not tg.tgisinternal
             and tg.tgname = 'rrhh_plantillas_documento_inmutable'
             and (tg.tgtype & 16) = 16   -- UPDATE
             and (tg.tgtype & 8) = 8     -- DELETE
             and (tg.tgtype & 2) = 2     -- BEFORE
             and (tg.tgtype & 1) = 1),   -- por fila
         1,
         'Lo que una hoja firmada dice que se uso no se puede reescribir ni borrar'

  union all
  select 22,
         'trigger que impide TRUNCATE en rrhh_plantillas_documento',
         (select count(*)::int from pg_trigger tg
            join pg_class t on t.oid = tg.tgrelid
           where t.relname = 'rrhh_plantillas_documento' and not tg.tgisinternal
             and tg.tgname = 'rrhh_plantillas_documento_no_truncar'
             and (tg.tgtype & 32) = 32   -- TRUNCATE
             and (tg.tgtype & 2) = 2     -- BEFORE
             and (tg.tgtype & 1) = 0),   -- por sentencia
         1,
         'Un TRUNCATE saltaria el trigger por fila y vaciaria el historial de versiones'

  union all
  select 23,
         'INFORMATIVO — filas: versiones de plantilla / empresas / gestores',
         (select count(*)::int from rrhh_plantillas_documento),
         null::int,
         'Versiones en obtenido; ' ||
           (select count(*) from rrhh_empresas) || ' empresas y ' ||
           (select count(*) from rrhh_plantillas_gestores) || ' gestores'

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
--     Resultado: ____ OK de 22, ____ FALLA.  Informativo 23: ______________________
