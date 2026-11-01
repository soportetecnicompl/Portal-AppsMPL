-- ============================================================
-- Verificador de 20261018000000_rrhh_notificaciones.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. SOLO LECTURA.
-- Devuelve una fila por chequeo; si alguna dice FALLA, la migracion no quedo como se esperaba.
-- AVISO: desde 20261022000000_rrhh_casos.sql el CHECK de tipos incluye caso_novedad; re-correr la
-- 20261018 lo quita (si no hay filas de ese tipo), y aqui el chequeo 5 da FALLA a proposito.
--
-- No basta con que las cosas existan con el nombre correcto: un trigger con su nombre pero una funcion
-- vacia, o un check con su nombre pero debilitado, pasarian un chequeo por nombre. Por eso se compara
-- la DEFINICION completa de los checks y del indice unico, a que funcion apunta el trigger (tgfoid,
-- por firma y esquema), que no tenga WHEN ni lista de columnas, y el cuerpo de cada funcion: sus
-- fragmentos y ademas su md5. Los permisos se preguntan con has_*_privilege (lo que Postgres decide de
-- verdad), no con information_schema.
--
-- tgtype: 1 = por fila, 2 = BEFORE, 16 = UPDATE. 19 = BEFORE por fila solo en update.
-- Las definiciones esperadas son el texto de pg_get_constraintdef / pg_get_indexdef en Postgres 15 con
-- los espacios normalizados; si una version futura lo imprime distinto, el chequeo 5 o el 7 diran FALLA
-- con el texto sano: compararlo a ojo antes de alarmarse.
--
-- El chequeo 10 compara el md5 del cuerpo de cada funcion SIN comentarios y con los espacios
-- normalizados (los fragmentos solos no ven un `if false then raise exception`). Si alguien cambia la
-- funcion en una migracion nueva, esa migracion trae su propio verificador; este dira FALLA a proposito.

with chequeos as (
  select 1 as orden,
         'La tabla rrhh_notificaciones existe' as chequeo,
         (select count(*)::int from information_schema.tables
           where table_schema = 'public' and table_name = 'rrhh_notificaciones') as obtenido,
         1 as esperado,
         'Sin ella la campana falla al abrirse y ninguna accion puede notificar' as por_que
  union all
  select 2, 'La tabla tiene RLS activada y NINGUNA politica (pg_policies)',
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname = 'rrhh_notificaciones' and c.relrowsecurity)
         - (select count(*)::int from pg_policies
             where schemaname = 'public' and tablename = 'rrhh_notificaciones'),
         1, 'Sin RLS, o con una politica, la clave anon podria leerla por la API'
  union all
  select 3, 'anon y authenticated no tienen NINGUN permiso sobre la tabla ni sobre sus columnas (has_table_privilege y has_any_column_privilege)',
         (select count(*)::int
            from (values ('anon'), ('authenticated')) as r (rol)
            cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) as p (priv)
           where has_table_privilege(r.rol, 'public.rrhh_notificaciones', p.priv))
         + (select count(*)::int
              from (values ('anon'), ('authenticated')) as r (rol)
              cross join (values ('select'), ('insert'), ('update'), ('references')) as p (priv)
             where has_any_column_privilege(r.rol, 'public.rrhh_notificaciones', p.priv)),
         0, 'Dice quien pidio que y quien lo resuelve, en todas las empresas: nadie fuera del servidor la lee'
  union all
  select 4, 'service_role tiene select, insert, update y delete, y NADA mas (ni truncate, trigger, references)',
         (select count(*)::int
            from (values ('select', true), ('insert', true), ('update', true), ('delete', true),
                         ('truncate', false), ('references', false), ('trigger', false)) as p (priv, debe)
           where has_table_privilege('service_role', 'public.rrhh_notificaciones', p.priv) = p.debe),
         7, 'El servidor escribe lo que necesita y no puede vaciar la tabla'
  union all
  select 5, 'Los seis checks dicen EXACTAMENTE lo esperado (definicion completa)',
         (select count(*)::int
            from (values
              ('rrhh_notificaciones_tipo_check', $e$CHECK ((tipo = ANY (ARRAY['solicitud_nueva'::text, 'solicitud_resuelta'::text, 'incapacidad_nueva'::text, 'incapacidad_resuelta'::text, 'tramite_nuevo'::text, 'tramite_resuelto'::text])))$e$),
              ('rrhh_notificaciones_destinatario_normalizado', $e$CHECK (((destinatario_email = lower(btrim(destinatario_email))) AND (destinatario_email <> ''::text)))$e$),
              ('rrhh_notificaciones_href_interno', $e$CHECK ((href ~~ '/portales/rrhh/%'::text))$e$),
              ('rrhh_notificaciones_titulo_acotado', $e$CHECK (((char_length(titulo) >= 1) AND (char_length(titulo) <= 200)))$e$),
              ('rrhh_notificaciones_correo_estado_check', $e$CHECK ((correo_estado = ANY (ARRAY['pendiente'::text, 'enviado'::text, 'fallido'::text, 'deshabilitado'::text])))$e$),
              ('rrhh_notificaciones_correo_error_acotado', $e$CHECK ((char_length(correo_error) <= 500))$e$)
            ) as esperados (nombre, definicion)
            join pg_constraint c on c.conname = esperados.nombre
             and c.conrelid = 'public.rrhh_notificaciones'::regclass and c.contype = 'c'
           where regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g') = esperados.definicion),
         6, 'Son la ultima barrera si el codigo se equivoca: un check debilitado con el mismo nombre no puede pasar'
  union all
  select 6, 'empresa_id es NOT NULL y tiene FK a rrhh_empresas',
         (select count(*)::int
            from pg_attribute a
            join pg_constraint c on c.conrelid = a.attrelid and c.contype = 'f'
             and c.conkey = array[a.attnum] and c.confrelid = 'public.rrhh_empresas'::regclass
           where a.attrelid = 'public.rrhh_notificaciones'::regclass and a.attname = 'empresa_id'
             and a.attnotnull and not a.attisdropped),
         1, 'Sin empresa, una notificacion de AISA podria aparecer en la campana de MPL'
  union all
  select 7, 'Una sola notificacion por (destinatario, tipo, referencia): indice unico, completo (sin WHERE) y valido',
         (select count(*)::int
            from pg_index i
           where i.indexrelid = to_regclass('public.rrhh_notificaciones_una_por_evento')
             and i.indrelid = 'public.rrhh_notificaciones'::regclass
             and i.indisvalid and i.indisready
             and regexp_replace(pg_get_indexdef(i.indexrelid), '\s+', ' ', 'g')
                 = 'CREATE UNIQUE INDEX rrhh_notificaciones_una_por_evento ON public.rrhh_notificaciones USING btree (destinatario_email, tipo, referencia_id)'),
         1, 'Sin el, un reintento manda dos correos por la misma solicitud'
  union all
  select 8, 'El trigger: nombre, FUNCION a la que apunta (por firma en public), tipo (tgtype = 19), activo, sin WHEN y sin lista de columnas',
         (select count(*)::int
            from pg_trigger g
           where g.tgrelid = 'public.rrhh_notificaciones'::regclass
             and g.tgname = 'rrhh_notificaciones_solo_estado'
             and g.tgfoid = to_regprocedure('public.rrhh_notificaciones_solo_estado()')
             and not g.tgisinternal and g.tgenabled = 'O' and g.tgtype = 19
             and g.tgqual is null
             and coalesce(array_length(g.tgattr::int2[], 1), 0) = 0),
         1, 'Un trigger que apunta a otra funcion, con WHEN (false) o solo para algunas columnas no protege nada'
  union all
  select 9, 'Solo existen las dos funciones rrhh_notificaciones_* en public, con search_path fijo y sin security definer',
         (select case when count(*) = 2 then count(*) filter (
                        where p.proname in ('rrhh_notificaciones_solo_estado', 'rrhh_notificaciones_purgar')
                          and p.proconfig = '{search_path=public}'::text[]
                          and not p.prosecdef)
                      else -count(*) end::int
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and starts_with(p.proname, 'rrhh_notificaciones_')),
         2, 'Una funcion security definer (o un overload que lo sea) correria con permisos del dueno'
  union all
  select 10, 'El cuerpo de cada funcion, sin comentarios, contiene cada fragmento de su regla (catorce) y su md5 es el esperado (dos)',
         (select count(*)::int
            from (values
              ('rrhh_notificaciones_solo_estado', $f$new.id is distinct from old.id$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.empresa_id is distinct from old.empresa_id$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.destinatario_email is distinct from old.destinatario_email$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.tipo is distinct from old.tipo$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.referencia_id is distinct from old.referencia_id$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.titulo is distinct from old.titulo$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.href is distinct from old.href$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.creada_el is distinct from old.creada_el$f$),
              ('rrhh_notificaciones_solo_estado', $f$new.leida_el := old.leida_el$f$),
              ('rrhh_notificaciones_solo_estado', $f$raise exception$f$),
              ('rrhh_notificaciones_purgar', $f$leida_el is not null$f$),
              ('rrhh_notificaciones_purgar', $f$leida_el < now() - make_interval(days => p_dias)$f$),
              ('rrhh_notificaciones_purgar', $f$p_dias < 30$f$),
              ('rrhh_notificaciones_purgar', $f$raise exception$f$)
            ) as esperados (funcion, fragmento)
            join pg_proc p on p.proname = esperados.funcion
            join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
           where position(esperados.fragmento in regexp_replace(p.prosrc, '--[^\n]*', '', 'g')) > 0)
         + (select count(*)::int
              from (values
                ('public.rrhh_notificaciones_solo_estado()', '95dfbf80abf07d7582f20e09e3ae3dd5'),
                ('public.rrhh_notificaciones_purgar(integer)', '2829358c8454768069eff3bb9f95c4b1')
              ) as esperados (firma, hash)
              join pg_proc p on p.oid = to_regprocedure(esperados.firma)
             where md5(btrim(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')))
                   = esperados.hash),
         16, 'Una funcion vaciada (return new), con una columna menos o con la regla bajo un if false conserva su nombre y su trigger pero ya no protege nada'
  union all
  select 11, 'La purga: anon, authenticated y PUBLIC no la ejecutan; service_role si (has_function_privilege y ACL)',
         (select count(*)::int
            from (values ('anon', false), ('authenticated', false), ('service_role', true)) as r (rol, debe)
           where has_function_privilege(r.rol, 'public.rrhh_notificaciones_purgar(integer)', 'execute') = r.debe)
         - (select count(*)::int from pg_proc p,
              lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             where p.oid = 'public.rrhh_notificaciones_purgar(integer)'::regprocedure
               and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
         3, 'Cualquiera podria borrar el historial de la campana'
)
select orden, chequeo, obtenido, esperado,
       case when obtenido = esperado then 'OK' else 'FALLA' end as veredicto,
       por_que
  from chequeos
 order by orden;
