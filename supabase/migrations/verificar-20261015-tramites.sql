-- ============================================================
-- Verificador de 20261015000000_rrhh_tramites.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. SOLO LECTURA.
-- Devuelve una fila por chequeo; si alguna dice FALLA, la migracion no quedo como se esperaba.
--
-- No basta con que las cosas existan con el nombre correcto: un trigger con su nombre pero una funcion
-- vacia, o un check con su nombre pero debilitado, pasarian un chequeo por nombre. Por eso se compara
-- la DEFINICION completa de los checks, a que funcion apunta cada trigger (tgfoid) y que el cuerpo de
-- cada funcion contenga el fragmento de su regla. Los permisos se preguntan con has_*_privilege (lo que
-- Postgres decide de verdad), no con information_schema.
--
-- tgtype: 1 = por fila, 2 = BEFORE, 4 = INSERT, 8 = DELETE, 16 = UPDATE.
--   23 = BEFORE por fila en insert y update; 19 = BEFORE por fila solo en update;
--   11 = BEFORE por fila solo en delete.
-- Las definiciones esperadas son el texto de pg_get_constraintdef en Postgres 15 con los espacios
-- normalizados; si una version futura lo imprime distinto, el chequeo 5 dira FALLA con el texto sano:
-- compararlo a ojo antes de alarmarse.

with tablas as (
  select unnest(array['public.rrhh_tramites', 'public.rrhh_tramite_plantillas', 'public.rrhh_tramite_numeracion']) as t
),
chequeos as (
  select 1 as orden,
         'Las tres tablas nuevas existen' as chequeo,
         (select count(*)::int from information_schema.tables
           where table_schema = 'public'
             and table_name in ('rrhh_tramites', 'rrhh_tramite_plantillas', 'rrhh_tramite_numeracion')) as obtenido,
         3 as esperado,
         'Sin ellas Mis tramites y la bandeja fallan al abrirse' as por_que
  union all
  select 2, 'Las tres tienen RLS activada',
         (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relrowsecurity
             and c.relname in ('rrhh_tramites', 'rrhh_tramite_plantillas', 'rrhh_tramite_numeracion')),
         3, 'Sin RLS, la clave anon podria leerlas por la API'
  union all
  select 3, 'anon y authenticated no tienen NINGUN permiso sobre las tres tablas (has_table_privilege)',
         (select count(*)::int
            from tablas
            cross join (values ('anon'), ('authenticated')) as r (rol)
            cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate'), ('references'), ('trigger')) as p (priv)
           where has_table_privilege(r.rol, tablas.t, p.priv)),
         0, 'El sueldo queda en el texto de la constancia: nadie fuera del servidor puede leerlo'
  union all
  select 4, 'service_role tiene select, insert, update y delete sobre las tres, y NADA mas (ni truncate, trigger, references)',
         (select count(*)::int
            from tablas
            cross join (values ('select', true), ('insert', true), ('update', true), ('delete', true),
                               ('truncate', false), ('references', false), ('trigger', false)) as p (priv, debe)
           where has_table_privilege('service_role', tablas.t, p.priv) = p.debe),
         21, 'El servidor escribe lo que necesita y no puede vaciar las tablas'
  union all
  select 5, 'Los diez checks clave de rrhh_tramites dicen EXACTAMENTE lo esperado (definicion completa)',
         (select count(*)::int
            from (values
              ('rrhh_tramites_constancia_con_documento', $e$CHECK (((estado <> 'aprobada'::text) OR (tipo <> ALL (ARRAY['constancia_sin_sueldo'::text, 'constancia_con_sueldo'::text])) OR ((documento_id IS NOT NULL) AND (numero IS NOT NULL))))$e$),
              ('rrhh_tramites_permiso_con_ausencia', $e$CHECK (((estado <> 'aprobada'::text) OR (tipo <> 'permiso_especial'::text) OR (ausencia_id IS NOT NULL)))$e$),
              ('rrhh_tramites_documento', $e$CHECK ((((documento_id IS NULL) AND (numero IS NULL)) OR ((tipo = ANY (ARRAY['constancia_sin_sueldo'::text, 'constancia_con_sueldo'::text])) AND (estado = 'aprobada'::text))))$e$),
              ('rrhh_tramites_ausencia', $e$CHECK (((ausencia_id IS NULL) OR ((tipo = 'permiso_especial'::text) AND (estado = 'aprobada'::text))))$e$),
              ('rrhh_tramites_resolucion_completa', $e$CHECK ((((estado = 'pendiente'::text) AND (resuelto_el IS NULL) AND (resuelto_por_email = ''::text)) OR ((estado <> 'pendiente'::text) AND (resuelto_el IS NOT NULL) AND (btrim(resuelto_por_email) <> ''::text))))$e$),
              ('rrhh_tramites_rechazo_con_motivo', $e$CHECK (((estado <> 'rechazada'::text) OR (btrim(resolucion) <> ''::text)))$e$),
              ('rrhh_tramites_datos_acotados', $e$CHECK (((jsonb_typeof(datos) = 'object'::text) AND (octet_length((datos)::text) <= 65536)))$e$),
              ('rrhh_tramites_numero_formato', $e$CHECK (((numero IS NULL) OR (numero ~ '^[0-9]{4}-[0-9]{4,}$'::text)))$e$),
              ('rrhh_tramites_estado_check', $e$CHECK ((estado = ANY (ARRAY['pendiente'::text, 'aprobada'::text, 'rechazada'::text, 'cancelada'::text])))$e$),
              ('rrhh_tramites_tipo_check', $e$CHECK ((tipo = ANY (ARRAY['constancia_sin_sueldo'::text, 'constancia_con_sueldo'::text, 'libre'::text, 'permiso_especial'::text])))$e$)
            ) as esperados (nombre, definicion)
            join pg_constraint c on c.conname = esperados.nombre
             and c.conrelid = 'public.rrhh_tramites'::regclass and c.contype = 'c'
           where regexp_replace(pg_get_constraintdef(c.oid), '\s+', ' ', 'g') = esperados.definicion),
         10, 'Son la ultima barrera si el codigo se equivoca: un check debilitado con el mismo nombre no puede pasar'
  union all
  select 6, 'El numero es unico por empresa',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_tramites_numero_unico'
             and indexdef like '%UNIQUE%' and indexdef like '%(empresa_id, numero)%'),
         1, 'Dos constancias con el mismo numero serian una falsificacion facil'
  union all
  select 7, 'Una sola plantilla activa por modelo (indice unico parcial)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_tramite_plantillas_una_activa'
             and indexdef like '%UNIQUE%' and indexdef like '%WHERE activa%'),
         1, 'Con dos activas, la emision elegiria una al azar'
  union all
  select 8, 'Los ocho triggers: tabla, nombre, FUNCION a la que apuntan, tipo (tgtype) y activos',
         (select count(*)::int
            from (values
              ('public.rrhh_tramites', 'rrhh_tramites_reglas', 'rrhh_tramites_reglas', 23),
              ('public.rrhh_tramites', 'rrhh_tramites_no_borrar', 'rrhh_tramites_no_borrar', 11),
              ('public.rrhh_tramites', 'rrhh_tramites_updated_at', 'set_updated_at', 19),
              ('public.rrhh_tramite_plantillas', 'rrhh_tramite_plantillas_inmutable', 'rrhh_tramite_plantillas_inmutable', 19),
              ('public.rrhh_documentos', 'rrhh_documentos_tramite_guard', 'rrhh_documentos_tramite_guard', 23),
              ('public.rrhh_documentos', 'rrhh_documentos_tramite_no_borrar', 'rrhh_documentos_tramite_no_borrar', 11),
              ('public.rrhh_ausencias', 'rrhh_ausencias_tramite_guard', 'rrhh_ausencias_tramite_guard', 23),
              ('public.rrhh_ausencias', 'rrhh_ausencias_tramite_no_borrar', 'rrhh_ausencias_tramite_no_borrar', 11)
            ) as esperados (tabla, trigger, funcion, tipo)
            join pg_trigger g on g.tgrelid = esperados.tabla::regclass and g.tgname = esperados.trigger
             and not g.tgisinternal and g.tgenabled = 'O' and g.tgtype = esperados.tipo
            join pg_proc p on p.oid = g.tgfoid and p.proname = esperados.funcion),
         8, 'Un trigger con su nombre pero apuntando a otra funcion no protege nada'
  union all
  select 9, 'Las nueve funciones de reglas existen con search_path fijo y sin security definer',
         (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('rrhh_tramite_siguiente_numero', 'rrhh_tramite_plantilla_activar',
                               'rrhh_tramite_plantillas_inmutable', 'rrhh_tramites_reglas',
                               'rrhh_tramites_no_borrar', 'rrhh_documentos_tramite_guard',
                               'rrhh_ausencias_tramite_guard', 'rrhh_documentos_tramite_no_borrar',
                               'rrhh_ausencias_tramite_no_borrar')
             and p.proconfig::text like '%search_path=public%'
             and not p.prosecdef),
         9, 'Una funcion security definer correria con permisos del dueno'
  union all
  -- (El fragmento de rrhh_ausencias_tramite_no_borrar es el mensaje, no la condicion: la migracion
  -- 20261017 cambia la condicion y este verificador tiene que seguir en OK despues de ella.)
  select 10, 'El cuerpo de cada funcion contiene el fragmento de su regla (quince fragmentos)',
         (select count(*)::int
            from (values
              ('rrhh_tramite_siguiente_numero', $f$on conflict (empresa_id, anio) do update set ultimo = n.ultimo + 1$f$),
              ('rrhh_tramite_siguiente_numero', $f$America/Tegucigalpa$f$),
              ('rrhh_tramite_plantilla_activar', $f$for update$f$),
              ('rrhh_tramite_plantillas_inmutable', $f$Una plantilla no se edita$f$),
              ('rrhh_tramites_reglas', $f$(to_jsonb(new) - 'updated_at')$f$),
              ('rrhh_tramites_reglas', $f$Un trámite nace pendiente$f$),
              ('rrhh_tramites_reglas', $f$d.tipo = 'constancia'$f$),
              ('rrhh_tramites_reglas', $f$new.solicitante_email is distinct from old.solicitante_email$f$),
              ('rrhh_tramites_no_borrar', $f$Un trámite no se borra$f$),
              ('rrhh_documentos_tramite_guard', $f$t.estado = 'pendiente'$f$),
              ('rrhh_documentos_tramite_guard', $f$new.storage_path is distinct from old.storage_path$f$),
              ('rrhh_ausencias_tramite_guard', $f$t.estado = 'pendiente'$f$),
              ('rrhh_ausencias_tramite_guard', $f$new.fecha is distinct from old.fecha$f$),
              ('rrhh_documentos_tramite_no_borrar', $f$t.estado <> 'pendiente'$f$),
              ('rrhh_ausencias_tramite_no_borrar', $f$La ausencia de un trámite resuelto no se borra$f$)
            ) as esperados (funcion, fragmento)
            join pg_proc p on p.proname = esperados.funcion
            join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
           where position(esperados.fragmento in p.prosrc) > 0),
         15, 'Una funcion vaciada (return new) conserva su nombre y su trigger pero ya no protege nada'
  union all
  select 11, 'anon y authenticated no pueden ejecutar numerar ni activar plantilla, ni PUBLIC (has_function_privilege y ACL)',
         (select count(*)::int
            from (values ('public.rrhh_tramite_siguiente_numero(uuid)'), ('public.rrhh_tramite_plantilla_activar(uuid)')) as f (firma)
            cross join (values ('anon'), ('authenticated')) as r (rol)
           where has_function_privilege(r.rol, f.firma, 'execute'))
         + (select count(*)::int from pg_proc p,
              lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             where p.oid in ('public.rrhh_tramite_siguiente_numero(uuid)'::regprocedure,
                             'public.rrhh_tramite_plantilla_activar(uuid)'::regprocedure)
               and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
         0, 'Cualquiera podria gastar numeros o cambiar la plantilla activa'
  union all
  select 12, 'service_role si puede ejecutar numerar y activar plantilla',
         (select count(*)::int
            from (values ('public.rrhh_tramite_siguiente_numero(uuid)'), ('public.rrhh_tramite_plantilla_activar(uuid)')) as f (firma)
           where has_function_privilege('service_role', f.firma, 'execute')),
         2, 'Sin ellos el servidor no puede aprobar una constancia'
  union all
  select 13, 'rrhh_comentarios: el check de un solo dueno incluye solicitud, incapacidad y tramite',
         (select count(*)::int from pg_constraint
           where conrelid = 'public.rrhh_comentarios'::regclass and conname = 'rrhh_comentarios_un_solo_dueno'
             and pg_get_constraintdef(oid) like '%solicitud_id%'
             and pg_get_constraintdef(oid) like '%incapacidad_id%'
             and pg_get_constraintdef(oid) like '%tramite_id%'),
         1, 'Sin el, un comentario podria colgar de un tramite y de una solicitud a la vez'
  union all
  select 14, 'Ningun comentario existente quedo con cero o dos duenos',
         (select count(*)::int from rrhh_comentarios
           where (solicitud_id is not null)::int + (incapacidad_id is not null)::int + (tramite_id is not null)::int <> 1),
         0, 'La migracion es aditiva: las filas viejas siguen validas'
  union all
  select 15, 'rrhh_documentos, rrhh_ausencias y rrhh_comentarios tienen tramite_id',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'tramite_id'
             and table_name in ('rrhh_documentos', 'rrhh_ausencias', 'rrhh_comentarios')),
         3, 'Es lo que separa los documentos del tramite de la ficha'
  union all
  select 16, 'Las tres politicas de permiso especial existen',
         (select count(*)::int from rrhh_politicas
           where clave in ('permiso_especial.matrimonio.dias', 'permiso_especial.duelo.dias',
                           'permiso_especial.nacimiento.dias')),
         3, 'Sin la fila, RRHH no puede cargar los dias desde Catalogos'
)
select orden, chequeo, obtenido, esperado,
       case when obtenido = esperado then 'OK' else 'FALLA' end as veredicto,
       por_que
  from chequeos
 order by orden;
