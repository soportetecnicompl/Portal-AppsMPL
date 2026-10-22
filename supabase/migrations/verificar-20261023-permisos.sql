-- ============================================================
-- Verificador de 20261023000000_rrhh_permisos_guiado.sql
-- ============================================================
-- Se corre DESPUES de la migracion y ANTES de desplegar, en el SQL Editor de Supabase. SOLO LECTURA.
-- Devuelve una fila por chequeo; si alguna dice FALLA, la migracion no quedo como se esperaba.
--
-- No basta con que las cosas existan con el nombre correcto: un check con su nombre pero debilitado
-- pasaria un chequeo por nombre. Por eso se compara la DEFINICION completa de cada check, FK e indice
-- (pg_get_constraintdef / pg_get_indexdef con los espacios normalizados), el tipo, el NOT NULL y el
-- default de cada columna, y los permisos con has_*_privilege (lo que Postgres decide de verdad).
-- Las definiciones esperadas son el texto de Postgres 15; si una version futura lo imprime distinto,
-- el chequeo dira FALLA con el texto sano: compararlo a ojo antes de alarmarse. Las tablas se buscan
-- con to_regclass: si falta una tabla o una columna, el verificador igual devuelve sus dieciocho filas
-- (con FALLA) en vez de cortarse con un error.
--
-- El chequeo 16 mira DATOS: justo despues de la migracion, todas las solicitudes son de flujo 1. Una
-- vez desplegado el PR, las solicitudes guiadas nacen con flujo 2 y ese chequeo deja de aplicar.
--
-- El chequeo 17 va en dos filas. 17a (orden 17): el indice unico de 4 columnas; tiene que decir OK
-- ANTES de desplegar el PR 1. 17b (orden 18): ningun unique de 3 columnas; es del SEGUNDO paso
-- (20261023000001, que corre con el despliegue del PR 2) y hasta entonces dice FALLA con obtenido 1,
-- a proposito. Antes de desplegar el PR 1: filas 1 a 17 OK. Despues de 20261023000001: las 18.

with chequeos as (
  select 1 as orden,
         'rrhh_solicitudes: las ocho columnas nuevas con su tipo, NOT NULL y default exactos (flujo smallint NOT NULL default 1)' as chequeo,
         (select count(*)::int
            from (values
              ('hora_desde', 'time without time zone', false, null),
              ('hora_hasta', 'time without time zone', false, null),
              ('destino', 'text', false, null),
              ('sueldo_propuesto', 'text', false, null),
              ('sueldo_confirmado', 'text', false, null),
              ('jefe_aprobo_email', 'text', false, null),
              ('jefe_resolvio_el', 'timestamp with time zone', false, null),
              ('flujo', 'smallint', true, '1')
            ) as esperadas (columna, tipo, no_nulo, por_defecto)
            join pg_attribute a on a.attrelid = to_regclass('public.rrhh_solicitudes')
             and a.attname = esperadas.columna and a.attnum > 0 and not a.attisdropped
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
           where format_type(a.atttypid, a.atttypmod) = esperadas.tipo
             and a.attnotnull = esperadas.no_nulo
             and coalesce(pg_get_expr(d.adbin, d.adrelid), '') = coalesce(esperadas.por_defecto, '')) as obtenido,
         8 as esperado,
         'Sin flujo con default 1, lo ya cargado no sabe que se resuelve en una etapa; sin las horas o el sueldo, la accion guiada falla al escribir' as por_que
  union all
  select 2, 'rrhh_ausencias: hora_desde y hora_hasta, time y nulables',
         (select count(*)::int
            from pg_attribute a
           where a.attrelid = to_regclass('public.rrhh_ausencias') and a.attname in ('hora_desde', 'hora_hasta')
             and not a.attisdropped and not a.attnotnull
             and format_type(a.atttypid, a.atttypmod) = 'time without time zone'),
         2, 'Sin ellas, una diligencia aprobada no puede materializar su ausencia por horas'
  union all
  select 3, 'rrhh_solicitudes: los siete checks dicen EXACTAMENTE lo esperado (definicion completa)',
         (select count(*)::int
            from (values
              ('rrhh_solicitudes_tipo_check', $e$CHECK ((tipo = ANY (ARRAY['vacaciones'::text, 'permiso_con_sueldo'::text, 'permiso_sin_sueldo'::text, 'home_office'::text, 'diligencia_personal'::text, 'salida_trabajo'::text])))$e$),
              ('rrhh_solicitudes_estado_check', $e$CHECK ((estado = ANY (ARRAY['borrador'::text, 'pendiente'::text, 'pendiente_rrhh'::text, 'aprobada'::text, 'rechazada'::text, 'cancelada'::text, 'registrada'::text])))$e$),
              ('rrhh_solicitudes_flujo_check', $e$CHECK ((flujo = ANY (ARRAY[1, 2])))$e$),
              ('rrhh_solicitudes_sueldo_propuesto_check', $e$CHECK ((sueldo_propuesto = ANY (ARRAY['con_sueldo'::text, 'sin_sueldo'::text])))$e$),
              ('rrhh_solicitudes_sueldo_confirmado_check', $e$CHECK ((sueldo_confirmado = ANY (ARRAY['con_sueldo'::text, 'sin_sueldo'::text])))$e$),
              ('rrhh_solicitudes_por_horas', $e$CHECK ((((tipo = ANY (ARRAY['diligencia_personal'::text, 'salida_trabajo'::text])) AND (hora_desde IS NOT NULL) AND (hora_hasta IS NOT NULL) AND (hora_hasta > hora_desde) AND (hasta = desde)) OR ((tipo <> ALL (ARRAY['diligencia_personal'::text, 'salida_trabajo'::text])) AND (hora_desde IS NULL) AND (hora_hasta IS NULL))))$e$),
              ('rrhh_solicitudes_destino', $e$CHECK (((destino IS NULL) OR (tipo = 'salida_trabajo'::text)))$e$)
            ) as esperados (nombre, definicion)
            join pg_constraint c on c.conname = esperados.nombre
             and c.conrelid = to_regclass('public.rrhh_solicitudes') and c.contype = 'c' and c.convalidated
           where regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g') = esperados.definicion),
         7, 'Son la ultima barrera si el codigo se equivoca: horas en unas vacaciones, un sueldo inventado o un estado desconocido'
  union all
  select 4, 'rrhh_ausencias: el check de tipo y el de horas dicen EXACTAMENTE lo esperado',
         (select count(*)::int
            from (values
              ('rrhh_ausencias_tipo_check', $e$CHECK ((tipo = ANY (ARRAY['vacaciones'::text, 'permiso_con_sueldo'::text, 'permiso_sin_sueldo'::text, 'home_office'::text, 'incapacidad'::text, 'falta_injustificada'::text, 'diligencia_personal'::text, 'salida_trabajo'::text])))$e$),
              ('rrhh_ausencias_por_horas', $e$CHECK ((((tipo = ANY (ARRAY['diligencia_personal'::text, 'salida_trabajo'::text])) AND (hora_desde IS NOT NULL) AND (hora_hasta IS NOT NULL) AND (hora_hasta > hora_desde)) OR ((tipo <> ALL (ARRAY['diligencia_personal'::text, 'salida_trabajo'::text])) AND (hora_desde IS NULL) AND (hora_hasta IS NULL))))$e$)
            ) as esperados (nombre, definicion)
            join pg_constraint c on c.conname = esperados.nombre
             and c.conrelid = to_regclass('public.rrhh_ausencias') and c.contype = 'c' and c.convalidated
           where regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g') = esperados.definicion),
         2, 'Sin los tipos nuevos, aprobar una diligencia falla al escribir su ausencia'
  union all
  select 5, 'rrhh_notificaciones: el check de tipo tiene los seis de siempre, caso_novedad (casos) y los dos nuevos (definicion completa)',
         (select count(*)::int
            from pg_constraint c
           where c.conname = 'rrhh_notificaciones_tipo_check'
             and c.conrelid = to_regclass('public.rrhh_notificaciones') and c.contype = 'c' and c.convalidated
             and regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g')
                 = $e$CHECK ((tipo = ANY (ARRAY['solicitud_nueva'::text, 'solicitud_resuelta'::text, 'incapacidad_nueva'::text, 'incapacidad_resuelta'::text, 'tramite_nuevo'::text, 'tramite_resuelto'::text, 'caso_novedad'::text, 'solicitud_paso_rrhh'::text, 'salida_registrada'::text])))$e$),
         1, 'Sin los tipos nuevos el aviso a RRHH no se guarda; sin los viejos, la campana de hoy deja de avisar'
  union all
  select 6, 'Ningun OTRO check (con otro nombre) restringe tipo o estado en solicitudes, ausencias o notificaciones',
         (select count(*)::int
            from pg_constraint c
           where c.contype = 'c'
             and c.conrelid in (to_regclass('public.rrhh_solicitudes'), to_regclass('public.rrhh_ausencias'),
                                to_regclass('public.rrhh_notificaciones'))
             and pg_get_constraintdef(c.oid) ~ '\m(tipo|estado) = ANY'
             and c.conname not in ('rrhh_solicitudes_tipo_check', 'rrhh_solicitudes_estado_check',
                                   'rrhh_ausencias_tipo_check', 'rrhh_notificaciones_tipo_check',
                                   'rrhh_solicitudes_por_horas', 'rrhh_ausencias_por_horas')),
         0, 'Un check viejo con otro nombre seguiria rechazando los tipos y estados nuevos aunque el nuestro este bien'
  union all
  select 7, 'Las tablas rrhh_eventos_calendario y google_calendarios existen',
         (select count(*)::int from information_schema.tables
           where table_schema = 'public' and table_name in ('rrhh_eventos_calendario', 'google_calendarios')),
         2, 'Sin ellas el calendario no puede encolar eventos ni saber el calendario compartido de la empresa'
  union all
  select 8, 'rrhh_eventos_calendario: las once columnas con su tipo, NOT NULL y default exactos',
         (select count(*)::int
            from (values
              ('id', 'uuid', true, 'gen_random_uuid()'),
              ('solicitud_id', 'uuid', true, null),
              ('empresa_id', 'uuid', true, null),
              ('destino', 'text', true, null),
              ('google_event_id', 'text', false, null),
              ('calendar_id', 'text', false, null),
              ('estado', 'text', true, $e$'pendiente'::text$e$),
              ('intentos', 'integer', true, '0'),
              ('ultimo_error', 'text', false, null),
              ('creado_el', 'timestamp with time zone', true, 'now()'),
              ('actualizado_el', 'timestamp with time zone', true, 'now()')
            ) as esperadas (columna, tipo, no_nulo, por_defecto)
            join pg_attribute a on a.attrelid = to_regclass('public.rrhh_eventos_calendario')
             and a.attname = esperadas.columna and a.attnum > 0 and not a.attisdropped
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
           where format_type(a.atttypid, a.atttypmod) = esperadas.tipo
             and a.attnotnull = esperadas.no_nulo
             and coalesce(pg_get_expr(d.adbin, d.adrelid), '') = coalesce(esperadas.por_defecto, '')),
         11, 'Sin empresa obligatoria, un evento de AISA podria quedar en la cola de MPL'
  union all
  select 9, 'Los checks de rrhh_eventos_calendario (cuatro) y de google_calendarios (uno) dicen EXACTAMENTE lo esperado',
         (select count(*)::int
            from (values
              ('rrhh_eventos_calendario', 'rrhh_eventos_calendario_destino_check', $e$CHECK ((destino = ANY (ARRAY['personal'::text, 'compartido'::text])))$e$),
              ('rrhh_eventos_calendario', 'rrhh_eventos_calendario_estado_check', $e$CHECK ((estado = ANY (ARRAY['pendiente'::text, 'creado'::text, 'borrar'::text, 'borrado'::text, 'error'::text])))$e$),
              ('rrhh_eventos_calendario', 'rrhh_eventos_calendario_intentos_check', $e$CHECK ((intentos >= 0))$e$),
              ('rrhh_eventos_calendario', 'rrhh_eventos_calendario_ultimo_error_check', $e$CHECK ((char_length(ultimo_error) <= 500))$e$),
              ('google_calendarios', 'google_calendarios_calendar_id_check', $e$CHECK ((btrim(calendar_id) <> ''::text))$e$)
            ) as esperados (tabla, nombre, definicion)
            join pg_constraint c on c.conname = esperados.nombre
             and c.conrelid = to_regclass('public.' || esperados.tabla) and c.contype = 'c' and c.convalidated
           where regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g') = esperados.definicion),
         5, 'Un estado desconocido nunca lo reintenta ni lo borra nadie'
  union all
  select 10, 'Indices de la cola: un evento por (solicitud, destino), unico y completo, y el parcial del reintento; los dos validos',
         (select count(*)::int
            from (values
              ('rrhh_eventos_calendario_uno_por_destino', 'CREATE UNIQUE INDEX rrhh_eventos_calendario_uno_por_destino ON public.rrhh_eventos_calendario USING btree (solicitud_id, destino)'),
              ('rrhh_eventos_calendario_cola_idx', $e$CREATE INDEX rrhh_eventos_calendario_cola_idx ON public.rrhh_eventos_calendario USING btree (empresa_id, estado) WHERE (estado = ANY (ARRAY['pendiente'::text, 'borrar'::text, 'error'::text]))$e$)
            ) as esperados (nombre, definicion)
            join pg_index i on i.indexrelid = to_regclass('public.' || esperados.nombre)
           where i.indrelid = to_regclass('public.rrhh_eventos_calendario')
             and i.indisvalid and i.indisready
             and regexp_replace(pg_get_indexdef(i.indexrelid), '\s+', ' ', 'g') = esperados.definicion),
         2, 'Sin el unico, un reintento o dos aprobaciones a la vez crean el mismo evento dos veces'
  union all
  select 11, 'Las FK: el evento a su solicitud (en cascada) y a su empresa; el calendario a su empresa',
         (select count(*)::int
            from (values
              ('rrhh_eventos_calendario', 'FOREIGN KEY (solicitud_id) REFERENCES rrhh_solicitudes(id) ON DELETE CASCADE'),
              ('rrhh_eventos_calendario', 'FOREIGN KEY (empresa_id) REFERENCES rrhh_empresas(id)'),
              ('google_calendarios', 'FOREIGN KEY (empresa_id) REFERENCES rrhh_empresas(id)')
            ) as esperadas (tabla, definicion)
            join pg_constraint c on c.conrelid = to_regclass('public.' || esperadas.tabla) and c.contype = 'f'
           where regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g') = esperadas.definicion),
         3, 'Sin ellas, un evento podria apuntar a una solicitud o a una empresa que no existe'
  union all
  select 12, 'google_calendarios: las tres columnas exactas y la clave primaria es la empresa',
         (select count(*)::int
            from (values
              ('empresa_id', 'uuid', true, null),
              ('calendar_id', 'text', true, null),
              ('activo', 'boolean', true, 'true')
            ) as esperadas (columna, tipo, no_nulo, por_defecto)
            join pg_attribute a on a.attrelid = to_regclass('public.google_calendarios')
             and a.attname = esperadas.columna and a.attnum > 0 and not a.attisdropped
            left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
           where format_type(a.atttypid, a.atttypmod) = esperadas.tipo
             and a.attnotnull = esperadas.no_nulo
             and coalesce(pg_get_expr(d.adbin, d.adrelid), '') = coalesce(esperadas.por_defecto, ''))
         + (select count(*)::int from pg_constraint c
             where c.conrelid = to_regclass('public.google_calendarios') and c.contype = 'p'
               and pg_get_constraintdef(c.oid) = 'PRIMARY KEY (empresa_id)'),
         4, 'Un solo calendario compartido por empresa: dos filas de la misma empresa no sabrian cual usar'
  union all
  select 13, 'Las dos tablas nuevas tienen RLS activada y NINGUNA politica (pg_policies)',
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname in ('rrhh_eventos_calendario', 'google_calendarios')
             and c.relrowsecurity)
         - (select count(*)::int from pg_policies
             where schemaname = 'public' and tablename in ('rrhh_eventos_calendario', 'google_calendarios')),
         2, 'Sin RLS, o con una politica, la clave anon podria leerlas por la API'
  union all
  select 14, 'anon y authenticated no tienen NINGUN permiso sobre las dos tablas ni sobre sus columnas',
         (select count(*)::int
            from (values ('rrhh_eventos_calendario'), ('google_calendarios')) as t (tabla)
            cross join (values ('anon'), ('authenticated')) as r (rol)
            cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) as p (priv)
           where has_table_privilege(r.rol, to_regclass('public.' || t.tabla), p.priv))
         + (select count(*)::int
              from (values ('rrhh_eventos_calendario'), ('google_calendarios')) as t (tabla)
              cross join (values ('anon'), ('authenticated')) as r (rol)
              cross join (values ('select'), ('insert'), ('update'), ('references')) as p (priv)
             where has_any_column_privilege(r.rol, to_regclass('public.' || t.tabla), p.priv)),
         0, 'Dicen quien se ausenta y cuando, en todas las empresas: nadie fuera del servidor las lee'
  union all
  select 15, 'service_role tiene select, insert, update y delete sobre las dos, y NADA mas (ni truncate, trigger, references)',
         (select count(*)::int
            from (values ('rrhh_eventos_calendario'), ('google_calendarios')) as t (tabla)
            cross join (values ('select', true), ('insert', true), ('update', true), ('delete', true),
                               ('truncate', false), ('references', false), ('trigger', false)) as p (priv, debe)
           where has_table_privilege('service_role', to_regclass('public.' || t.tabla), p.priv) = p.debe),
         14, 'El servidor escribe lo que necesita y no puede vaciar las tablas'
  union all
  select 16, 'Justo despues de la migracion: ninguna solicitud ya cargada quedo fuera del flujo 1',
         -- Por to_jsonb y no por la columna: sin `flujo` este chequeo dice FALLA en vez de cortar el verificador.
         (select count(*)::int from rrhh_solicitudes s where (to_jsonb(s) ->> 'flujo') is distinct from '1'),
         0, 'Las pendientes de hoy se siguen resolviendo en una etapa, como cuando se pidieron'
  union all
  select 17, '17a rrhh_ausencias: el indice unico de 4 columnas NULLS NOT DISTINCT existe, completo y valido',
         (select count(*)::int
            from pg_index i
           where i.indexrelid = to_regclass('public.rrhh_ausencias_una_por_dia_y_hora')
             and i.indrelid = to_regclass('public.rrhh_ausencias')
             and i.indisunique and i.indnullsnotdistinct and i.indisvalid and i.indisready
             and regexp_replace(pg_get_indexdef(i.indexrelid), '\s+', ' ', 'g')
                 = 'CREATE UNIQUE INDEX rrhh_ausencias_una_por_dia_y_hora ON public.rrhh_ausencias USING btree (employee_id, fecha, tipo, hora_desde) NULLS NOT DISTINCT'),
         1, 'Los upserts desplegados usan on conflict de 4 columnas y sin este indice fallan con 42P10: tiene que decir OK ANTES de desplegar'
  union all
  select 18, '17b rrhh_ausencias: NINGUN indice unico (de constraint o suelto, con o sin predicado) sobre exactamente (employee_id, fecha, tipo)',
         (select count(*)::int from pg_index u
           where u.indrelid = to_regclass('public.rrhh_ausencias') and u.indisunique
             and (select array_agg(a.attname order by a.attname)
                    from pg_attribute a
                   where a.attrelid = u.indrelid and a.attnum = any(u.indkey))
                 = array['employee_id', 'fecha', 'tipo']::name[]
             and u.indnatts = 3),
         0, 'Con un unique de 3 columnas dos diligencias del mismo dia a distinta hora chocan. Lo quita 20261023000001, que corre con el despliegue del PR 2: hasta entonces este chequeo dice FALLA (obtenido 1) a proposito'
)
select orden, chequeo, obtenido, esperado,
       case when obtenido = esperado then 'OK' else 'FALLA' end as veredicto,
       por_que
  from chequeos
 order by orden;
