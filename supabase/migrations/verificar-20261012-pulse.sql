-- ============================================================
-- Verificador de 20261012000000_rrhh_pulse.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase.
-- Es de SOLO LECTURA: no modifica nada, se puede correr las veces que haga falta.
--
-- Devuelve UNA tabla con una fila por chequeo y una columna `veredicto`.
-- Si alguna fila dice FALLA, la migracion no quedo aplicada como se esperaba.
--
-- Molde: verificar-20261011-fechas.sql.

with chequeos as (

  select 1 as orden,
         'Las seis tablas del Pulse existen' as chequeo,
         (select count(*)::int from information_schema.tables
           where table_schema = 'public'
             and table_name in ('rrhh_pulse_preguntas', 'rrhh_pulse_rondas', 'rrhh_pulse_ronda_preguntas',
                                'rrhh_pulse_participacion', 'rrhh_pulse_respuestas', 'rrhh_pulse_contactos')) as obtenido,
         6 as esperado,
         'Sin alguna de ellas el Pulse falla al abrirse' as por_que

  union all
  select 2,
         'Las seis tienen RLS activada',
         (select count(*)::int
            from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relrowsecurity
             and c.relname in ('rrhh_pulse_preguntas', 'rrhh_pulse_rondas', 'rrhh_pulse_ronda_preguntas',
                               'rrhh_pulse_participacion', 'rrhh_pulse_respuestas', 'rrhh_pulse_contactos')),
         6,
         'Sin RLS, la clave anon podria leerlas por la API'

  union all
  select 3,
         'Las respuestas NO tienen la columna de la persona',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_pulse_respuestas'
             and column_name like '%employee%'),
         0,
         'Es lo que hace anonima una respuesta'

  union all
  select 4,
         'Las respuestas NO tienen hora',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_pulse_respuestas'
             and (data_type like 'timestamp%' or data_type like 'time %' or data_type = 'time'
                  or column_name in ('employee_id', 'created_at', 'updated_at', 'fecha', 'hora'))),
         0,
         'Con hora o con dia se podrian cruzar con la participacion (que si guarda su fecha)'

  union all
  select 5,
         'Una sola participacion por persona y ronda (llave primaria)',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_pulse_participacion_una_vez' and contype = 'p'),
         1,
         'Es lo que impide responder dos veces, tambien con dos pestanas a la vez'

  union all
  select 6,
         'Escala 1-5 y eNPS 0-10 por check',
         (select count(*)::int from pg_constraint
           where conname = 'rrhh_pulse_respuestas_valor_por_tipo' and contype = 'c'),
         1,
         'Un valor fuera de rango tiene que revertir la respuesta entera'

  union all
  select 7,
         'Existe la funcion que escribe participacion y respuestas juntas',
         (select count(*)::int
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_pulse_responder'),
         1,
         'El portal responde SOLO por esta funcion'

  union all
  select 8,
         'La funcion inserta en orden aleatorio y con la fecha de Honduras',
         (select case
                   when pg_get_functiondef(p.oid) like '%order by random()%'
                    and pg_get_functiondef(p.oid) like '%America/Tegucigalpa%'
                    and pg_get_functiondef(p.oid) not like '%current_date%' then 1
                   else 0
                 end
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_pulse_responder'
           limit 1),
         1,
         'Sin el orden aleatorio, las filas de una persona quedarian juntas y en orden'

  union all
  select 9,
         'anon y authenticated NO pueden llamar la funcion',
         (select (case when has_function_privilege('anon', 'public.rrhh_pulse_responder(uuid, uuid, jsonb, text)', 'execute') then 1 else 0 end)
               + (case when has_function_privilege('authenticated', 'public.rrhh_pulse_responder(uuid, uuid, jsonb, text)', 'execute') then 1 else 0 end)),
         0,
         'Si pudieran, cualquiera con la clave publica responderia por otra persona'

  union all
  select 10,
         'service_role SI puede llamarla',
         (select case when has_function_privilege('service_role', 'public.rrhh_pulse_responder(uuid, uuid, jsonb, text)', 'execute') then 1 else 0 end),
         1,
         'Es la clave con la que llama el servidor del portal'

  union all
  select 11,
         'El catalogo tiene preguntas (6 si nadie las toco todavia)',
         (select case when count(*) > 0 then 1 else 0 end from rrhh_pulse_preguntas),
         1,
         'Sin preguntas no se puede crear ninguna ronda'

  union all
  select 12,
         'anon y authenticated NO tienen ningun privilegio sobre las seis tablas',
         (select count(*)::int
            from (values ('rrhh_pulse_preguntas'), ('rrhh_pulse_rondas'), ('rrhh_pulse_ronda_preguntas'),
                         ('rrhh_pulse_participacion'), ('rrhh_pulse_respuestas'), ('rrhh_pulse_contactos')) t(nombre)
            cross join (values ('anon'), ('authenticated')) r(rol)
            cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) p(privilegio)
           where has_table_privilege(r.rol, 'public.' || t.nombre, p.privilegio)),
         0,
         'Con cualquier privilegio, la clave publica podria leer o escribir por la API'

  union all
  select 13,
         'Las dos funciones NO son ejecutables por anon ni authenticated, y SI por service_role',
         (select (case when has_function_privilege('anon', 'public.rrhh_pulse_mezclar(uuid)', 'execute') then 1 else 0 end)
               + (case when has_function_privilege('authenticated', 'public.rrhh_pulse_mezclar(uuid)', 'execute') then 1 else 0 end)
               + (case when has_function_privilege('service_role', 'public.rrhh_pulse_mezclar(uuid)', 'execute') then 0 else 1 end)
               + (case when has_function_privilege('anon', 'public.rrhh_pulse_responder(uuid, uuid, jsonb, text)', 'execute') then 1 else 0 end)
               + (case when has_function_privilege('authenticated', 'public.rrhh_pulse_responder(uuid, uuid, jsonb, text)', 'execute') then 1 else 0 end)
               + (case when has_function_privilege('service_role', 'public.rrhh_pulse_responder(uuid, uuid, jsonb, text)', 'execute') then 0 else 1 end)),
         0,
         'Mezclar y responder solo las llama el servidor del portal'

  union all
  select 14,
         'El id de las respuestas es uuid con gen_random_uuid()',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_pulse_respuestas'
             and column_name = 'id' and data_type = 'uuid'
             and column_default like '%gen_random_uuid()%'),
         1,
         'Un id secuencial o con hora delataria el orden en que se respondio'

  union all
  select 15,
         'Las respuestas no tienen triggers',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_pulse_respuestas'::regclass and not tgisinternal),
         0,
         'Un trigger podria copiar quien o cuando responde a otra tabla'

  union all
  select 16,
         'La participacion no guarda respuestas (valor, texto, tipo)',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_pulse_participacion'
             and column_name in ('valor', 'texto', 'tipo', 'orden', 'orden_pregunta')),
         0,
         'Participacion dice quien respondio, nunca que'

  union all
  select 17,
         'Las rondas tienen mezclada_el',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_pulse_rondas'
             and column_name = 'mezclada_el'),
         1,
         'Sin ella rrhh_pulse_mezclar falla'

  union all
  select 18,
         'Las dos funciones fijan el search_path',
         (select count(*)::int
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('rrhh_pulse_responder', 'rrhh_pulse_mezclar')
             and p.proconfig::text like '%search_path=public%'),
         2,
         'Sin search_path fijo, un esquema ajeno podria sustituir tablas de la funcion'

  union all
  select 20,
         'Las respuestas tienen EXACTAMENTE las 10 columnas esperadas (sobran + faltan = 0)',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_pulse_respuestas'
             and column_name not in ('id', 'ronda_id', 'orden_pregunta', 'tipo', 'valor', 'texto',
                                     'empresa_id', 'departamento_id', 'sede', 'jefe_id'))
         + (10 - (select count(*)::int from information_schema.columns
                   where table_schema = 'public' and table_name = 'rrhh_pulse_respuestas'
                     and column_name in ('id', 'ronda_id', 'orden_pregunta', 'tipo', 'valor', 'texto',
                                         'empresa_id', 'departamento_id', 'sede', 'jefe_id'))),
         0,
         'Cualquier columna de mas puede identificar o fechar una respuesta'

  union all
  select 21,
         'Ninguna columna de las respuestas toma su valor de una secuencia',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_pulse_respuestas'
             and (column_default like 'nextval%' or is_identity = 'YES')),
         0,
         'Una secuencia delataria el orden en que se respondio'

  union all
  select 22,
         'anon y authenticated NO tienen privilegios por columna sobre las respuestas',
         (select count(*)::int from information_schema.column_privileges
           where table_schema = 'public' and table_name = 'rrhh_pulse_respuestas'
             and grantee in ('anon', 'authenticated'))
         + (select count(*)::int
              from information_schema.columns c
              cross join (values ('anon'), ('authenticated')) r(rol)
              cross join (values ('select'), ('insert'), ('update'), ('references')) p(privilegio)
             where c.table_schema = 'public' and c.table_name = 'rrhh_pulse_respuestas'
               and has_column_privilege(r.rol, 'public.rrhh_pulse_respuestas', c.column_name, p.privilegio)),
         0,
         'Un grant por columna se saltaria el revoke de la tabla'

  union all
  select 23,
         'Rondas terminadas sin mezclar (cerradas, o con cierra ya pasado en Honduras)',
         (select count(*)::int from rrhh_pulse_rondas
           where mezclada_el is null
             and (estado = 'cerrada'
                  or (estado <> 'borrador' and cierra < (now() at time zone 'America/Tegucigalpa')::date))),
         0,
         'Si no es 0, falta llamar rrhh_pulse_mezclar en esas rondas: sus respuestas conservan la huella de la transaccion'

  union all
  select 19,
         'La participacion no se borra en cascada con la persona',
         (select count(*)::int from pg_constraint
           where conrelid = 'public.rrhh_pulse_participacion'::regclass
             and contype = 'f' and confrelid = 'public.employees'::regclass and confdeltype = 'r'),
         1,
         'En cascada, borrar a una persona falsearia la tasa de participacion'

  union all
  select 24,
         'Las rondas tienen corte (text, not null, default departamento, check departamento/sede)',
         (select count(*)::int
            from information_schema.columns c
           where c.table_schema = 'public' and c.table_name = 'rrhh_pulse_rondas'
             and c.column_name = 'corte' and c.data_type = 'text' and c.is_nullable = 'NO'
             and c.column_default like '%''departamento''%'
             and exists (select 1 from pg_constraint k
                          where k.conrelid = 'public.rrhh_pulse_rondas'::regclass
                            and k.conname = 'rrhh_pulse_rondas_corte_check' and k.contype = 'c'
                            and pg_get_constraintdef(k.oid) like '%departamento%'
                            and pg_get_constraintdef(k.oid) like '%sede%')),
         1,
         'Un solo corte por ronda: publicar departamento Y sede permitiria restar un nivel del otro'

  union all
  select 25,
         'El corte no se puede cambiar fuera de un borrador (trigger before update en las rondas)',
         (select count(*)::int from pg_trigger t
            join pg_proc p on p.oid = t.tgfoid
           where t.tgrelid = 'public.rrhh_pulse_rondas'::regclass and not t.tgisinternal
             and t.tgname = 'rrhh_pulse_rondas_corte_fijo'
             and (t.tgtype & 1) = 1 and (t.tgtype & 2) = 2 and (t.tgtype & 16) = 16
             and (t.tgtype & (4 | 8 | 32)) = 0
             and t.tgenabled = 'O'
             and p.proname = 'rrhh_pulse_rondas_corte_fijo'
             and p.proconfig::text like '%search_path=public%'),
         1,
         'Tiene que ser por fila, ANTES de actualizar, solo en update, activo y con search_path fijo; si no, el corte se podria cambiar'

  union all
  select 26,
         'La funcion del trigger impide cambiar el corte fuera de un borrador y volver a borrador',
         (select case
                   when pg_get_functiondef(p.oid) like '%new.corte <> old.corte and old.estado <> ''borrador''%'
                    and pg_get_functiondef(p.oid) like '%old.estado <> ''borrador'' and new.estado = ''borrador''%' then 1
                   else 0
                 end
            from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_pulse_rondas_corte_fijo'
           limit 1),
         1,
         'Sin la segunda regla, una ronda publicada podria volver a borrador, cambiar de corte y republicarse'
)
select orden, chequeo, obtenido, esperado,
       case when obtenido = esperado then 'OK' else 'FALLA' end as veredicto,
       por_que
  from chequeos
 order by orden;
