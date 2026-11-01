-- ============================================================
-- Verificador de 20261022000000_rrhh_casos.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. SOLO LECTURA.
-- Devuelve una fila por chequeo; si alguna dice FALLA, la migracion no quedo como se esperaba.
--
-- Molde: verificar-20261018-notificaciones.sql. No basta con que las cosas existan con el nombre
-- correcto: un trigger con su nombre pero una funcion vacia, un check con su nombre pero debilitado o
-- un grant de mas pasarian un chequeo por nombre. Por eso se compara la DEFINICION completa de los
-- checks y de los indices unicos, a que funcion apunta cada trigger (tgfoid, por firma y esquema), que
-- no tengan WHEN ni lista de columnas, y el cuerpo de cada funcion: sus fragmentos y ademas su md5.
-- Los permisos se preguntan con has_*_privilege (lo que Postgres decide de verdad).
--
-- Lo que mas importa aqui es el anonimato: el chequeo 6 dice FALLA si alguna de las cinco tablas que
-- tocan a quien reporta gana una columna con hora, o si alguna de las nueve gana un id secuencial; el
-- 8, si alguna apunta a employees; el 4, si service_role gana un DELETE donde no debe.
--
-- tgtype: 1 = por fila, 2 = BEFORE, 16 = UPDATE. 19 = BEFORE por fila solo en update.
-- Las definiciones esperadas son el texto de pg_get_constraintdef / pg_get_indexdef en Postgres 15 con
-- los espacios normalizados; si una version futura lo imprime distinto, el chequeo 5, 7 o 13 dira FALLA
-- con el texto sano: compararlo a ojo antes de alarmarse.
--
-- El chequeo 11 compara el md5 del cuerpo de cada funcion SIN comentarios y con los espacios
-- normalizados (los fragmentos solos no ven un `if false then raise exception`). Los diez md5, el
-- literal del default de los *_dia (chequeo 6) y las definiciones de los chequeos 5, 7 y 13 salen de
-- correr la migracion en Docker (Task 2, Postgres 15.19; 17.11 imprime lo mismo, y los md5 no cambian
-- si la migracion se pega con fines de linea CRLF). Si alguien cambia una funcion en una
-- migracion nueva, esa migracion trae su propio verificador; este dira FALLA a proposito.
--
-- El chequeo 8 envuelve cada to_regclass en coalesce(..., 0::regclass): `x not in (oid, NULL)` nunca
-- es verdadero, asi que con una de las dos tablas renombrada o ausente la lista blanca se apagaria y
-- una FK a employees pasaria.
--
-- Si falta una tabla, el chequeo 1 dice FALLA y los demas la saltan (to_regclass) en vez de abortar.
--
-- El chequeo 15 cierra la lista de columnas de las nueve (nombre y tipo, format_type): una columna
-- `hora text` o `nota text` de mas pasaria el 6, que solo mira tipos con hora y defaults. El 16 busca
-- 'rrhh_caso' en el cuerpo de TODA funcion de cualquier esquema que no sea una de las nueve (tambien
-- las begin atomic, con pg_get_function_sqlbody): una plpgsql no deja rastro en pg_depend, asi que el
-- 3 no ve una funcion ajena que lea o copie un caso.

with tablas (nombre, del_reportante, permitidos) as (
  values
    ('rrhh_casos',                   true,  array['select', 'insert', 'update']),
    ('rrhh_caso_involucrados',       true,  array['select', 'insert']),
    ('rrhh_caso_designados',         true,  array['select', 'insert', 'update']),
    ('rrhh_caso_mensajes',           true,  array['select', 'insert']),
    ('rrhh_caso_documentos',         true,  array['select', 'insert']),
    ('rrhh_caso_accesos',            false, array['select', 'insert']),
    ('rrhh_caso_receptores',         false, array['select', 'insert', 'delete']),
    ('rrhh_caso_receptores_cambios', false, array['select', 'insert']),
    ('rrhh_caso_intentos',           false, array['select', 'insert', 'update', 'delete'])
),
dias (tabla, columna) as (
  values
    ('rrhh_casos', 'creado_dia'),
    ('rrhh_casos', 'actualizado_dia'),
    ('rrhh_caso_designados', 'designado_dia'),
    ('rrhh_caso_mensajes', 'creado_dia'),
    ('rrhh_caso_documentos', 'creado_dia')
),
columnas (tabla, columna, tipo) as (
  values
    ('rrhh_casos', 'id', 'uuid'),
    ('rrhh_casos', 'empresa_id', 'uuid'),
    ('rrhh_casos', 'tipo', 'text'),
    ('rrhh_casos', 'estado', 'text'),
    ('rrhh_casos', 'descripcion', 'text'),
    ('rrhh_casos', 'fecha_hechos', 'date'),
    ('rrhh_casos', 'reportado_por_employee_id', 'uuid'),
    ('rrhh_casos', 'codigo_hash', 'text'),
    ('rrhh_casos', 'creado_dia', 'date'),
    ('rrhh_casos', 'actualizado_dia', 'date'),
    ('rrhh_casos', 'resolucion', 'text'),
    ('rrhh_casos', 'resuelto_dia', 'date'),
    ('rrhh_casos', 'aviso_pendiente', 'boolean'),
    ('rrhh_caso_involucrados', 'id', 'uuid'),
    ('rrhh_caso_involucrados', 'caso_id', 'uuid'),
    ('rrhh_caso_involucrados', 'employee_id', 'uuid'),
    ('rrhh_caso_involucrados', 'nombre_libre', 'text'),
    ('rrhh_caso_designados', 'id', 'uuid'),
    ('rrhh_caso_designados', 'caso_id', 'uuid'),
    ('rrhh_caso_designados', 'employee_id', 'uuid'),
    ('rrhh_caso_designados', 'designado_por_email', 'text'),
    ('rrhh_caso_designados', 'designado_dia', 'date'),
    ('rrhh_caso_designados', 'quitado_dia', 'date'),
    ('rrhh_caso_designados', 'quitado_por_email', 'text'),
    ('rrhh_caso_mensajes', 'id', 'uuid'),
    ('rrhh_caso_mensajes', 'caso_id', 'uuid'),
    ('rrhh_caso_mensajes', 'n', 'integer'),
    ('rrhh_caso_mensajes', 'tipo', 'text'),
    ('rrhh_caso_mensajes', 'texto', 'text'),
    ('rrhh_caso_mensajes', 'autor_employee_id', 'uuid'),
    ('rrhh_caso_mensajes', 'creado_dia', 'date'),
    ('rrhh_caso_documentos', 'id', 'uuid'),
    ('rrhh_caso_documentos', 'caso_id', 'uuid'),
    ('rrhh_caso_documentos', 'storage_path', 'text'),
    ('rrhh_caso_documentos', 'nombre', 'text'),
    ('rrhh_caso_documentos', 'tipo_mime', 'text'),
    ('rrhh_caso_documentos', 'tamano_bytes', 'integer'),
    ('rrhh_caso_documentos', 'subido_por', 'text'),
    ('rrhh_caso_documentos', 'autor_employee_id', 'uuid'),
    ('rrhh_caso_documentos', 'creado_dia', 'date'),
    ('rrhh_caso_accesos', 'id', 'uuid'),
    ('rrhh_caso_accesos', 'caso_id', 'uuid'),
    ('rrhh_caso_accesos', 'actor_email', 'text'),
    ('rrhh_caso_accesos', 'accion', 'text'),
    ('rrhh_caso_accesos', 'objetivo_employee_id', 'uuid'),
    ('rrhh_caso_accesos', 'creado_el', 'timestamp with time zone'),
    ('rrhh_caso_receptores', 'id', 'uuid'),
    ('rrhh_caso_receptores', 'empresa_id', 'uuid'),
    ('rrhh_caso_receptores', 'employee_id', 'uuid'),
    ('rrhh_caso_receptores_cambios', 'id', 'uuid'),
    ('rrhh_caso_receptores_cambios', 'empresa_id', 'uuid'),
    ('rrhh_caso_receptores_cambios', 'employee_id', 'uuid'),
    ('rrhh_caso_receptores_cambios', 'accion', 'text'),
    ('rrhh_caso_receptores_cambios', 'por_email', 'text'),
    ('rrhh_caso_receptores_cambios', 'creado_el', 'timestamp with time zone'),
    ('rrhh_caso_intentos', 'clave', 'text'),
    ('rrhh_caso_intentos', 'dia', 'date'),
    ('rrhh_caso_intentos', 'fallidos', 'integer')
),
-- Las nueve funciones del caso, por firma: las unicas que pueden nombrar rrhh_caso en su cuerpo
-- (rrhh_fichas_de_empresa lee employees y no lo nombra: no esta aqui; la cuentan el 10, 11 y 12).
funciones (firma) as (
  values
    ('public.rrhh_casos_reglas()'),
    ('public.rrhh_caso_designados_reglas()'),
    ('public.rrhh_casos_crear(uuid, text, text, date, uuid, text, jsonb)'),
    ('public.rrhh_casos_mensaje(uuid, text, text, uuid)'),
    ('public.rrhh_casos_tomar_avisos()'),
    ('public.rrhh_caso_intento_fallido(text)'),
    ('public.rrhh_casos_por_codigo(text)'),
    ('public.rrhh_caso_mensajes_para_reportante(uuid)'),
    ('public.rrhh_caso_documentos_registrados(text[])')
),
existentes as (
  select t.nombre, t.del_reportante, t.permitidos, to_regclass('public.' || t.nombre) as rel
    from tablas t
   where to_regclass('public.' || t.nombre) is not null
),
chequeos as (
  select 1 as orden,
         'Las nueve tablas de casos existen' as chequeo,
         (select count(*)::int from existentes) as obtenido,
         9 as esperado,
         'Sin alguna de ellas, reportar o atender un caso falla' as por_que
  union all
  select 2, 'Las nueve tienen RLS activada y NINGUNA politica (pg_policies)',
         (select count(*)::int from existentes e join pg_class c on c.oid = e.rel where c.relrowsecurity)
         - (select count(*)::int from pg_policies
             where schemaname = 'public' and tablename in (select nombre from tablas)),
         9, 'Sin RLS, o con una politica, la clave anon podria leer un caso por la API'
  union all
  select 3, 'anon y authenticated no tienen NINGUN permiso sobre las nueve ni sobre sus columnas (has_table_privilege y has_any_column_privilege); ninguna vista ni funcion ajena depende de ellas; ninguna en supabase_realtime',
         (select count(*)::int
            from existentes e
            cross join (values ('anon'), ('authenticated')) as r (rol)
            cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) as p (priv)
           where has_table_privilege(r.rol, e.rel, p.priv))
         + (select count(*)::int
              from existentes e
              cross join (values ('anon'), ('authenticated')) as r (rol)
              cross join (values ('select'), ('insert'), ('update'), ('references')) as p (priv)
             where has_any_column_privilege(r.rol, e.rel, p.priv))
         -- Ninguna vista lee las nueve (una vista con otro dueno saltaria la RLS y los revoke).
         + (select count(distinct r.ev_class)::int
              from pg_depend d
              join pg_rewrite r on r.oid = d.objid
             where d.classid = 'pg_rewrite'::regclass
               and d.refobjid in (select rel from existentes)
               and r.ev_class not in (select rel from existentes))
         -- Ninguna funcion de otro nombre depende de ellas (cuerpos SQL estandar, tipos de fila).
         + (select count(distinct p.oid)::int
              from pg_depend d
              join pg_proc p on p.oid = d.objid
             where d.classid = 'pg_proc'::regclass
               and d.refobjid in (select rel from existentes)
               and p.proname not in ('rrhh_casos_reglas', 'rrhh_caso_designados_reglas', 'rrhh_casos_crear',
                                     'rrhh_casos_mensaje', 'rrhh_casos_tomar_avisos', 'rrhh_caso_intento_fallido',
                                     'rrhh_casos_por_codigo', 'rrhh_caso_mensajes_para_reportante',
                                     'rrhh_caso_documentos_registrados'))
         -- Ninguna esta en Realtime: cada insert llegaria a los suscriptores, con su hora.
         + (select count(*)::int
              from pg_publication_tables pt
             where pt.pubname = 'supabase_realtime' and pt.schemaname = 'public'
               and pt.tablename in (select nombre from tablas)),
         0, 'Un caso dice quien denuncia a quien: nadie fuera del servidor lo lee, ni por una vista, ni por Realtime'
  union all
  select 4, 'service_role tiene EXACTAMENTE su matriz en las nueve: lo que no figura (delete donde no va, truncate, trigger, references, columnas sueltas) en false',
         (select count(*)::int
            from existentes e
            cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) as p (priv)
           where has_table_privilege('service_role', e.rel, p.priv) = (p.priv = any (e.permitidos)))
         + (select count(*)::int
              from existentes e
              cross join (values ('select'), ('insert'), ('update'), ('references')) as p (priv)
             where has_any_column_privilege('service_role', e.rel, p.priv) = (p.priv = any (e.permitidos))),
         99, 'Nada se borra (Ruling 3): un DELETE de mas en una tabla del caso borraria el rastro'
  union all
  select 5, 'Los diecinueve checks y la unique de receptores de las tablas de casos dicen EXACTAMENTE lo esperado (definicion completa)',
         (select count(*)::int
            from (values
              ('rrhh_casos', 'rrhh_casos_tipo_check', $e$CHECK ((tipo = ANY (ARRAY['queja'::text, 'conflicto'::text, 'acoso'::text, 'otro'::text])))$e$),
              ('rrhh_casos', 'rrhh_casos_estado_check', $e$CHECK ((estado = ANY (ARRAY['nuevo'::text, 'en_atencion'::text, 'resuelto'::text, 'archivado'::text])))$e$),
              ('rrhh_casos', 'rrhh_casos_nombre_o_codigo', $e$CHECK (((reportado_por_employee_id IS NULL) <> (codigo_hash IS NULL)))$e$),
              ('rrhh_casos', 'rrhh_casos_codigo_hash_forma', $e$CHECK ((codigo_hash ~ '^[0-9a-f]{64}$'::text))$e$),
              ('rrhh_casos', 'rrhh_casos_descripcion_acotada', $e$CHECK (((char_length(descripcion) >= 20) AND (char_length(descripcion) <= 5000)))$e$),
              ('rrhh_casos', 'rrhh_casos_resolucion_al_cerrar', $e$CHECK (((estado <> ALL (ARRAY['resuelto'::text, 'archivado'::text])) OR ((resolucion IS NOT NULL) AND (char_length(btrim(resolucion)) > 0) AND (resuelto_dia IS NOT NULL))))$e$),
              ('rrhh_caso_involucrados', 'rrhh_caso_involucrados_uno', $e$CHECK (((employee_id IS NULL) <> (nombre_libre IS NULL)))$e$),
              ('rrhh_caso_involucrados', 'rrhh_caso_involucrados_nombre_acotado', $e$CHECK (((char_length(nombre_libre) >= 1) AND (char_length(nombre_libre) <= 120)))$e$),
              ('rrhh_caso_mensajes', 'rrhh_caso_mensajes_tipo_check', $e$CHECK ((tipo = ANY (ARRAY['nota_interna'::text, 'a_quien_reporta'::text, 'de_quien_reporta'::text])))$e$),
              ('rrhh_caso_mensajes', 'rrhh_caso_mensajes_autor', $e$CHECK (((tipo = 'de_quien_reporta'::text) = (autor_employee_id IS NULL)))$e$),
              ('rrhh_caso_mensajes', 'rrhh_caso_mensajes_texto_acotado', $e$CHECK (((char_length(texto) >= 1) AND (char_length(texto) <= 5000)))$e$),
              ('rrhh_caso_designados', 'rrhh_caso_designados_quitado_completo', $e$CHECK (((quitado_dia IS NULL) = (quitado_por_email IS NULL)))$e$),
              ('rrhh_caso_documentos', 'rrhh_caso_documentos_path', $e$CHECK ((storage_path ~ '^casos/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'::text))$e$),
              ('rrhh_caso_documentos', 'rrhh_caso_documentos_subido_por_check', $e$CHECK ((subido_por = ANY (ARRAY['quien_reporta'::text, 'rrhh'::text])))$e$),
              ('rrhh_caso_documentos', 'rrhh_caso_documentos_autor', $e$CHECK (((subido_por = 'quien_reporta'::text) = (autor_employee_id IS NULL)))$e$),
              ('rrhh_caso_accesos', 'rrhh_caso_accesos_accion_check', $e$CHECK ((accion = ANY (ARRAY['abrir'::text, 'no_involucrado'::text, 'excusarse'::text, 'designar'::text, 'quitar_designado'::text, 'cambiar_estado'::text])))$e$),
              ('rrhh_caso_accesos', 'rrhh_caso_accesos_actor_normalizado', $e$CHECK ((actor_email = lower(btrim(actor_email))))$e$),
              ('rrhh_caso_receptores_cambios', 'rrhh_caso_receptores_cambios_accion_check', $e$CHECK ((accion = ANY (ARRAY['agregar'::text, 'quitar'::text])))$e$),
              ('rrhh_caso_intentos', 'rrhh_caso_intentos_clave_forma', $e$CHECK ((clave ~ '^[0-9a-f]{64}$'::text))$e$),
              ('rrhh_caso_receptores', 'rrhh_caso_receptores_unico', $e$UNIQUE (empresa_id, employee_id)$e$)
            ) as esperados (tabla, nombre, definicion)
            join existentes e on e.nombre = esperados.tabla
            join pg_constraint c on c.conname = esperados.nombre and c.conrelid = e.rel and c.contype in ('c', 'u')
           where regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g') = esperados.definicion),
         20, 'Son la ultima barrera si el codigo se equivoca: un check debilitado con el mismo nombre no puede pasar'
  union all
  select 6, 'Sin hora ni orden en lo que toca a quien reporta: ninguna columna timestamp/timestamptz/time en las cinco; ninguna serial ni identity en las nueve; el id de las ocho con id es EXACTAMENTE gen_random_uuid(); los cinco *_dia tienen EXACTAMENTE el default del dia de Honduras; ninguna otra columna de las cinco tiene un default con reloj o uuid con hora',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public'
             and table_name in (select nombre from tablas where del_reportante)
             and data_type like 'time%')
         + (select count(*)::int from information_schema.columns
             where table_schema = 'public'
               and table_name in (select nombre from tablas)
               and (column_default like '%nextval%' or is_identity = 'YES'))
         -- El id: un default uuid_generate_v1() o uuidv7() lleva la hora adentro del propio id.
         + (select count(*)::int
              from existentes e
              left join pg_attribute a on a.attrelid = e.rel and a.attname = 'id' and not a.attisdropped
              left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
             where e.nombre <> 'rrhh_caso_intentos'
               and pg_get_expr(d.adbin, d.adrelid) is distinct from 'gen_random_uuid()')
         -- Los dias: el literal es lo que imprime pg_get_expr(adbin, adrelid) en Postgres 15 (Task 2).
         + (select count(*)::int
              from dias dd
              left join existentes e on e.nombre = dd.tabla
              left join pg_attribute a on a.attrelid = e.rel and a.attname = dd.columna and not a.attisdropped
              left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
             where pg_get_expr(d.adbin, d.adrelid)
                   is distinct from $e$((now() AT TIME ZONE 'America/Tegucigalpa'::text))::date$e$)
         -- Cualquier otro default con reloj en las cinco (p. ej. un text default now()::text).
         + (select count(*)::int
              from existentes e
              join pg_attrdef d on d.adrelid = e.rel
              join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum and not a.attisdropped
             where e.del_reportante
               and (e.nombre, a.attname::text) not in (select tabla, columna from dias)
               and pg_get_expr(d.adbin, d.adrelid)
                   ~* '(now|clock_|timestamp|current_time|current_date|localtime|uuid_generate_v1|uuidv7)'),
         0, 'Una hora, un id correlativo o un uuid con la hora adentro permiten cruzar un reporte anonimo con los registros de acceso'
  union all
  select 7, 'Los cinco indices unicos (codigo, n por caso, designacion vigente, path, receptor por empresa): definicion exacta, con su WHERE o sin el, y validos',
         (select count(*)::int
            from (values
              ('rrhh_casos_codigo_hash_unico', 'CREATE UNIQUE INDEX rrhh_casos_codigo_hash_unico ON public.rrhh_casos USING btree (codigo_hash)'),
              ('rrhh_caso_mensajes_n_unico', 'CREATE UNIQUE INDEX rrhh_caso_mensajes_n_unico ON public.rrhh_caso_mensajes USING btree (caso_id, n)'),
              ('rrhh_caso_designados_vigente_unico', 'CREATE UNIQUE INDEX rrhh_caso_designados_vigente_unico ON public.rrhh_caso_designados USING btree (caso_id, employee_id) WHERE (quitado_dia IS NULL)'),
              ('rrhh_caso_documentos_path_unico', 'CREATE UNIQUE INDEX rrhh_caso_documentos_path_unico ON public.rrhh_caso_documentos USING btree (storage_path)'),
              ('rrhh_caso_receptores_unico', 'CREATE UNIQUE INDEX rrhh_caso_receptores_unico ON public.rrhh_caso_receptores USING btree (empresa_id, employee_id)')
            ) as esperados (nombre, definicion)
            join pg_index i on i.indexrelid = to_regclass('public.' || esperados.nombre)
           where i.indisvalid and i.indisready and i.indisunique
             and regexp_replace(pg_get_indexdef(i.indexrelid), '\s+', ' ', 'g') = esperados.definicion),
         5, 'Sin ellos, dos casos comparten codigo, dos mensajes el mismo n o una persona queda designada dos veces'
  union all
  select 8, 'Las FK de las nueve solo apuntan a rrhh_casos o a rrhh_empresas (ni employees, ni portal_users, ni auth.users), y las cinco hijas apuntan a rrhh_casos por caso_id sin cascada',
         (select case
                   when (select count(*) from pg_constraint c join existentes e on e.rel = c.conrelid
                          where c.contype = 'f'
                            and c.confrelid not in (coalesce(to_regclass('public.rrhh_casos'), 0::regclass), coalesce(to_regclass('public.rrhh_empresas'), 0::regclass))) > 0
                     or (select count(*) from pg_constraint c join existentes e on e.rel = c.conrelid
                          where c.contype = 'f' and c.confrelid = to_regclass('public.rrhh_casos')
                            and (c.confdeltype = 'c' or c.confupdtype = 'c')) > 0
                   then -1
                   else (select count(*)
                           from pg_constraint c
                           join existentes e on e.rel = c.conrelid
                           join pg_attribute a on a.attrelid = c.conrelid and c.conkey = array[a.attnum]
                          where c.contype = 'f' and c.confrelid = to_regclass('public.rrhh_casos')
                            and a.attname = 'caso_id' and a.attnotnull
                            and e.nombre in ('rrhh_caso_involucrados', 'rrhh_caso_designados', 'rrhh_caso_mensajes',
                                             'rrhh_caso_documentos', 'rrhh_caso_accesos'))
                 end)::int,
         5, 'Un 23503 al borrar a alguien del padron delataria que reporto o esta involucrado (Ruling 2); una cascada borraria un caso entero'
  union all
  select 9, 'Las nueve tienen EXACTAMENTE dos triggers no internos y ninguna regla (pg_rewrite); los dos: nombre, FUNCION a la que apuntan (por firma en public), tipo (tgtype = 19), activos, sin WHEN y sin lista de columnas',
         (select case
                   when (select count(*) from pg_trigger g join existentes e on e.rel = g.tgrelid
                          where not g.tgisinternal) <> 2
                     or (select count(*) from pg_rewrite r join existentes e on e.rel = r.ev_class) > 0
                   then -1
                   else (select count(*)
                           from (values
                             ('public.rrhh_casos', 'rrhh_casos_reglas', 'public.rrhh_casos_reglas()'),
                             ('public.rrhh_caso_designados', 'rrhh_caso_designados_reglas', 'public.rrhh_caso_designados_reglas()')
                           ) as esperados (tabla, nombre, funcion)
                           join pg_trigger g on g.tgrelid = to_regclass(esperados.tabla) and g.tgname = esperados.nombre
                          where g.tgfoid = to_regprocedure(esperados.funcion)
                            and not g.tgisinternal and g.tgenabled = 'O' and g.tgtype = 19
                            and g.tgqual is null
                            and coalesce(array_length(g.tgattr::int2[], 1), 0) = 0)
                 end)::int,
         2, 'Un trigger extra (after insert que copie la fila con su hora a otra tabla) o una regla filtran el reporte; uno que apunta a otra funcion, con WHEN (false) o solo para algunas columnas deja reescribirlo'
  union all
  select 10, 'Solo existen las nueve funciones rrhh_caso_* / rrhh_casos_* y rrhh_fichas_de_empresa en public (sin overloads), con search_path fijo y sin security definer',
         (select case when count(*) = 10 then count(*) filter (
                        where p.proname in ('rrhh_casos_reglas', 'rrhh_caso_designados_reglas', 'rrhh_casos_crear',
                                            'rrhh_casos_mensaje', 'rrhh_casos_tomar_avisos', 'rrhh_caso_intento_fallido',
                                            'rrhh_casos_por_codigo', 'rrhh_caso_mensajes_para_reportante',
                                            'rrhh_caso_documentos_registrados', 'rrhh_fichas_de_empresa')
                          and p.proconfig = '{search_path=public}'::text[]
                          and not p.prosecdef)
                      else -count(*) end::int
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and (starts_with(p.proname, 'rrhh_caso_') or starts_with(p.proname, 'rrhh_casos_')
                  or p.proname = 'rrhh_fichas_de_empresa')),
         10, 'Una funcion security definer (o un overload que lo sea) correria con permisos del dueno'
  union all
  select 11, 'El cuerpo de cada funcion, sin comentarios, contiene cada fragmento de su regla (cuarenta y siete) y su md5 es el esperado (diez)',
         (select count(*)::int
            from (values
              ('rrhh_casos_reglas', $f$new.id is distinct from old.id$f$),
              ('rrhh_casos_reglas', $f$new.empresa_id is distinct from old.empresa_id$f$),
              ('rrhh_casos_reglas', $f$new.tipo is distinct from old.tipo$f$),
              ('rrhh_casos_reglas', $f$new.descripcion is distinct from old.descripcion$f$),
              ('rrhh_casos_reglas', $f$new.fecha_hechos is distinct from old.fecha_hechos$f$),
              ('rrhh_casos_reglas', $f$new.reportado_por_employee_id is distinct from old.reportado_por_employee_id$f$),
              ('rrhh_casos_reglas', $f$new.codigo_hash is distinct from old.codigo_hash$f$),
              ('rrhh_casos_reglas', $f$new.creado_dia is distinct from old.creado_dia$f$),
              ('rrhh_casos_reglas', $f$(old.estado = 'nuevo' and new.estado = 'en_atencion')$f$),
              ('rrhh_casos_reglas', $f$(old.estado = 'en_atencion' and new.estado = 'resuelto')$f$),
              ('rrhh_casos_reglas', $f$(old.estado = 'resuelto' and new.estado = 'archivado')$f$),
              ('rrhh_casos_reglas', $f$raise exception$f$),
              ('rrhh_caso_designados_reglas', $f$new.id is distinct from old.id$f$),
              ('rrhh_caso_designados_reglas', $f$new.caso_id is distinct from old.caso_id$f$),
              ('rrhh_caso_designados_reglas', $f$new.employee_id is distinct from old.employee_id$f$),
              ('rrhh_caso_designados_reglas', $f$new.designado_por_email is distinct from old.designado_por_email$f$),
              ('rrhh_caso_designados_reglas', $f$new.designado_dia is distinct from old.designado_dia$f$),
              ('rrhh_caso_designados_reglas', $f$old.quitado_dia is not null or old.quitado_por_email is not null$f$),
              ('rrhh_caso_designados_reglas', $f$new.quitado_dia is null or new.quitado_por_email is null$f$),
              ('rrhh_caso_designados_reglas', $f$raise exception$f$),
              ('rrhh_casos_crear', $f$jsonb_typeof(p_involucrados) <> 'array'$f$),
              ('rrhh_casos_crear', $f$v_n <> 1$f$),
              ('rrhh_casos_crear', $f$v_hoy, v_hoy, true)$f$),
              ('rrhh_casos_crear', $f$insert into rrhh_caso_involucrados$f$),
              ('rrhh_casos_crear', $f$raise exception$f$),
              ('rrhh_casos_mensaje', $f$for update$f$),
              ('rrhh_casos_mensaje', $f$max(n)$f$),
              ('rrhh_casos_mensaje', $f$v_estado in ('resuelto', 'archivado')$f$),
              ('rrhh_casos_mensaje', $f$when p_tipo = 'de_quien_reporta' then true$f$),
              ('rrhh_casos_mensaje', $f$raise exception$f$),
              ('rrhh_casos_tomar_avisos', $f$set aviso_pendiente = false$f$),
              ('rrhh_casos_tomar_avisos', $f$where c.aviso_pendiente$f$),
              ('rrhh_casos_tomar_avisos', $f$returning c.id, c.empresa_id$f$),
              ('rrhh_caso_intento_fallido', $f$delete from rrhh_caso_intentos where dia < v_hoy$f$),
              ('rrhh_caso_intento_fallido', $f$on conflict (clave) do update set fallidos = rrhh_caso_intentos.fallidos + 1$f$),
              ('rrhh_caso_intento_fallido', $f$returning fallidos into v_total$f$),
              ('rrhh_casos_por_codigo', $f$from rrhh_casos c$f$),
              ('rrhh_casos_por_codigo', $f$where c.codigo_hash = p_hash$f$),
              ('rrhh_casos_por_codigo', $f$and c.reportado_por_employee_id is null$f$),
              ('rrhh_caso_mensajes_para_reportante', $f$from rrhh_caso_mensajes m$f$),
              ('rrhh_caso_mensajes_para_reportante', $f$where m.caso_id = p_caso$f$),
              ('rrhh_caso_mensajes_para_reportante', $f$and m.tipo in ('a_quien_reporta', 'de_quien_reporta')$f$),
              ('rrhh_caso_documentos_registrados', $f$from rrhh_caso_documentos d$f$),
              ('rrhh_caso_documentos_registrados', $f$where d.storage_path = any (p_paths)$f$),
              ('rrhh_fichas_de_empresa', $f$from employees e$f$),
              ('rrhh_fichas_de_empresa', $f$where e.id = any (p_ids)$f$),
              ('rrhh_fichas_de_empresa', $f$and e.empresa_id = p_empresa$f$)
            ) as esperados (funcion, fragmento)
            join pg_proc p on p.proname = esperados.funcion
            join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
           where position(esperados.fragmento in regexp_replace(p.prosrc, '--[^\n]*', '', 'g')) > 0)
         + (select count(*)::int
              from (values
                ('public.rrhh_casos_reglas()', 'a0838e01f6378f8610d18211cfc2f7a7'),
                ('public.rrhh_caso_designados_reglas()', '53ef8be1b53582f87280816f6461ff35'),
                ('public.rrhh_casos_crear(uuid, text, text, date, uuid, text, jsonb)', '8fa6251f54b2d78f1871025786cc69f2'),
                ('public.rrhh_casos_mensaje(uuid, text, text, uuid)', 'fc0050fce31f75d7c5a59db06144173b'),
                ('public.rrhh_casos_tomar_avisos()', 'db779a0cad78bb156b397f8147901cad'),
                ('public.rrhh_caso_intento_fallido(text)', 'bbae6cae934987afce768f85a0759f1b'),
                ('public.rrhh_casos_por_codigo(text)', '3f5addca04c897807a84ba67cf29acf0'),
                ('public.rrhh_caso_mensajes_para_reportante(uuid)', 'd76f2caa83ae9aa1352622bf8854294d'),
                ('public.rrhh_caso_documentos_registrados(text[])', '5f9b02fc2dfc3f1b4ea5c707860218a1'),
                ('public.rrhh_fichas_de_empresa(uuid[], uuid)', '4277dcb28da4ec170e42124d4ac8572a')
              ) as esperados (firma, hash)
              join pg_proc p on p.oid = to_regprocedure(esperados.firma)
             where md5(btrim(regexp_replace(regexp_replace(p.prosrc, '--[^\n]*', '', 'g'), '\s+', ' ', 'g')))
                   = esperados.hash),
         57, 'Una funcion vaciada (return new), con una columna menos o con la regla bajo un if false conserva su nombre y su trigger pero ya no protege nada'
  union all
  select 12, 'Las ocho funciones que se llaman por rpc: service_role las ejecuta; anon, authenticated y PUBLIC no (has_function_privilege y ACL)',
         (select count(*)::int
            from (values
              ('public.rrhh_casos_crear(uuid, text, text, date, uuid, text, jsonb)'),
              ('public.rrhh_casos_mensaje(uuid, text, text, uuid)'),
              ('public.rrhh_casos_tomar_avisos()'),
              ('public.rrhh_caso_intento_fallido(text)'),
              ('public.rrhh_casos_por_codigo(text)'),
              ('public.rrhh_caso_mensajes_para_reportante(uuid)'),
              ('public.rrhh_caso_documentos_registrados(text[])'),
              ('public.rrhh_fichas_de_empresa(uuid[], uuid)')
            ) as f (firma)
            cross join (values ('anon', false), ('authenticated', false), ('service_role', true)) as r (rol, debe)
           where to_regprocedure(f.firma) is not null
             and has_function_privilege(r.rol, to_regprocedure(f.firma), 'execute') = r.debe)
         - (select count(*)::int
              from (values
                ('public.rrhh_casos_crear(uuid, text, text, date, uuid, text, jsonb)'),
                ('public.rrhh_casos_mensaje(uuid, text, text, uuid)'),
                ('public.rrhh_casos_tomar_avisos()'),
                ('public.rrhh_caso_intento_fallido(text)'),
                ('public.rrhh_casos_por_codigo(text)'),
                ('public.rrhh_caso_mensajes_para_reportante(uuid)'),
                ('public.rrhh_caso_documentos_registrados(text[])'),
                ('public.rrhh_fichas_de_empresa(uuid[], uuid)')
              ) as f (firma)
              join pg_proc p on p.oid = to_regprocedure(f.firma),
              lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             where a.grantee = 0 and a.privilege_type = 'EXECUTE'),
         24, 'Con la clave anon cualquiera podria crear casos, escribir en uno, apagar los avisos, leer un caso por su codigo o preguntar por fichas'
  union all
  select 13, 'El CHECK de tipos de rrhh_notificaciones tiene los seis de 20261018 y caso_novedad (definicion completa)',
         (select count(*)::int
            from pg_constraint c
           where c.conname = 'rrhh_notificaciones_tipo_check' and c.contype = 'c'
             and c.conrelid = to_regclass('public.rrhh_notificaciones')
             and regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g')
                 = $e$CHECK ((tipo = ANY (ARRAY['solicitud_nueva'::text, 'solicitud_resuelta'::text, 'incapacidad_nueva'::text, 'incapacidad_resuelta'::text, 'tramite_nuevo'::text, 'tramite_resuelto'::text, 'caso_novedad'::text])))$e$),
         1, 'Sin caso_novedad, el aviso generico de casos no entra en la campana'
  union all
  select 14, 'empresa_id es NOT NULL y tiene FK a rrhh_empresas en rrhh_casos y en las dos tablas de receptores',
         (select count(*)::int
            from existentes e
            join pg_attribute a on a.attrelid = e.rel and a.attname = 'empresa_id' and a.attnotnull and not a.attisdropped
            join pg_constraint c on c.conrelid = a.attrelid and c.contype = 'f'
             and c.conkey = array[a.attnum] and c.confrelid = to_regclass('public.rrhh_empresas')
           where e.nombre in ('rrhh_casos', 'rrhh_caso_receptores', 'rrhh_caso_receptores_cambios')),
         3, 'Sin empresa, un caso de AISA podria aparecer en la bandeja de MPL'
  union all
  select 15, 'Las nueve tablas tienen EXACTAMENTE sus cincuenta y ocho columnas (nombre y tipo): ni una de mas, ni una de menos, ni con otro tipo',
         (select count(*)::int
            from existentes e
            join pg_attribute a on a.attrelid = e.rel and a.attnum > 0 and not a.attisdropped
            join columnas c on c.tabla = e.nombre and c.columna = a.attname::text
                           and c.tipo = format_type(a.atttypid, a.atttypmod))
         - (select count(*)::int
              from existentes e
              join pg_attribute a on a.attrelid = e.rel and a.attnum > 0 and not a.attisdropped
             where not exists (select 1 from columnas c
                                where c.tabla = e.nombre and c.columna = a.attname::text
                                  and c.tipo = format_type(a.atttypid, a.atttypmod))),
         58, 'Una columna de mas (un texto con la hora, el correo de quien reporta, una nota) no la ve el chequeo 6 y podria ligar un reporte anonimo con su autor'
  union all
  select 16, 'Ninguna funcion fuera de las nueve, en ningun esquema, nombra rrhh_caso en su cuerpo (prosrc o begin atomic)',
         (select count(*)::int
            from pg_proc p
            join pg_namespace n on n.oid = p.pronamespace
           where n.nspname not in ('pg_catalog', 'information_schema')
             and position('rrhh_caso' in lower(p.prosrc || coalesce(pg_get_function_sqlbody(p.oid), ''))) > 0
             and not exists (select 1 from funciones f where to_regprocedure(f.firma) = p.oid)),
         0, 'Una funcion plpgsql no deja rastro en pg_depend: otra que lea o copie un caso (un security definer de otro esquema, un trigger ajeno) no la ve el chequeo 3'
)
select orden, chequeo, obtenido, esperado,
       case when obtenido = esperado then 'OK' else 'FALLA' end as veredicto,
       por_que
  from chequeos
 order by orden;
