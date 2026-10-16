-- ============================================================
-- Verificador de 20261015000000_rrhh_tramites.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. SOLO LECTURA.
-- Devuelve una fila por chequeo; si alguna dice FALLA, la migracion no quedo como se esperaba.
--
-- tgtype: 1 = por fila, 2 = BEFORE, 4 = INSERT, 8 = DELETE, 16 = UPDATE.
--   23 = BEFORE por fila en insert y update; 19 = BEFORE por fila solo en update;
--   11 = BEFORE por fila solo en delete.

with chequeos as (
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
  select 3, 'anon y authenticated no tienen ningun permiso sobre ellas',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and grantee in ('anon', 'authenticated')
             and table_name in ('rrhh_tramites', 'rrhh_tramite_plantillas', 'rrhh_tramite_numeracion')),
         0, 'El sueldo queda en el texto de la constancia: nadie fuera del servidor puede leerlo'
  union all
  select 4, 'service_role tiene select, insert, update y delete sobre las tres',
         (select count(*)::int from information_schema.role_table_grants
           where table_schema = 'public' and grantee = 'service_role'
             and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
             and table_name in ('rrhh_tramites', 'rrhh_tramite_plantillas', 'rrhh_tramite_numeracion')),
         12, 'Sin esos permisos el servidor no puede escribir'
  union all
  select 5, 'Los ocho checks de rrhh_tramites existen Y dicen lo esperado (por definicion, no solo por nombre)',
         (select count(*)::int
            from (values
              ('rrhh_tramites_constancia_con_documento', 'documento_id IS NOT NULL'),
              ('rrhh_tramites_permiso_con_ausencia', 'ausencia_id IS NOT NULL'),
              ('rrhh_tramites_documento', 'constancia_sin_sueldo'),
              ('rrhh_tramites_ausencia', 'permiso_especial'),
              ('rrhh_tramites_resolucion_completa', 'resuelto_el IS NOT NULL'),
              ('rrhh_tramites_rechazo_con_motivo', 'rechazada'),
              ('rrhh_tramites_datos_acotados', '65536'),
              ('rrhh_tramites_numero_formato', '[0-9]{4}-[0-9]{4,}')
            ) as esperados (nombre, fragmento)
            join pg_constraint c on c.conname = esperados.nombre
             and c.conrelid = 'public.rrhh_tramites'::regclass and c.contype = 'c'
           where pg_get_constraintdef(c.oid) like '%' || esperados.fragmento || '%'),
         8, 'Son la ultima barrera si el codigo se equivoca'
  union all
  select 6, 'El numero es unico por empresa',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_tramites_numero_unico'
             and indexdef like '%UNIQUE%' and indexdef like '%(empresa_id, numero)%'),
         1, 'Dos constancias con el mismo numero serian una falsificacion facil'
  union all
  select 7, 'rrhh_tramites_reglas: BEFORE, por fila, insert y update, activo',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_tramites'::regclass and not tgisinternal
             and tgname = 'rrhh_tramites_reglas' and tgenabled = 'O' and tgtype = 23),
         1, 'Impide reabrir o editar un tramite resuelto y crear uno en otra empresa'
  union all
  select 8, 'rrhh_tramites_no_borrar: BEFORE, por fila, delete, activo',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_tramites'::regclass and not tgisinternal
             and tgname = 'rrhh_tramites_no_borrar' and tgenabled = 'O' and tgtype = 11),
         1, 'Un tramite se cancela, no se borra (salvo al borrar a la persona)'
  union all
  select 9, 'Una sola plantilla activa por modelo (indice unico parcial)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_tramite_plantillas_una_activa'
             and indexdef like '%UNIQUE%' and indexdef like '%WHERE activa%'),
         1, 'Con dos activas, la emision elegiria una al azar'
  union all
  select 10, 'Las plantillas no se editan: BEFORE, por fila, update, activo',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_tramite_plantillas'::regclass and not tgisinternal
             and tgname = 'rrhh_tramite_plantillas_inmutable' and tgenabled = 'O' and tgtype = 19),
         1, 'El texto de una constancia emitida no puede cambiar debajo de ella'
  union all
  select 11, 'Los guards de tramite_id en documentos y ausencias: BEFORE, por fila, insert y update, activos',
         (select count(*)::int from pg_trigger
           where not tgisinternal and tgenabled = 'O' and tgtype = 23
             and ((tgrelid = 'public.rrhh_documentos'::regclass and tgname = 'rrhh_documentos_tramite_guard')
               or (tgrelid = 'public.rrhh_ausencias'::regclass and tgname = 'rrhh_ausencias_tramite_guard'))),
         2, 'Sin ellos un documento de tramite podria apuntar a otra persona o volver al listado del expediente'
  union all
  select 12, 'Las siete funciones existen con search_path fijo y sin security definer',
         (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('rrhh_tramite_siguiente_numero', 'rrhh_tramite_plantilla_activar',
                               'rrhh_tramite_plantillas_inmutable', 'rrhh_tramites_reglas',
                               'rrhh_tramites_no_borrar', 'rrhh_documentos_tramite_guard',
                               'rrhh_ausencias_tramite_guard')
             and p.proconfig::text like '%search_path=public%'
             and not p.prosecdef),
         7, 'Una funcion security definer correria con permisos del dueno'
  union all
  select 13, 'anon y authenticated no pueden ejecutar numerar ni activar plantilla',
         (select count(*)::int from information_schema.role_routine_grants
           where routine_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')
             and routine_name in ('rrhh_tramite_siguiente_numero', 'rrhh_tramite_plantilla_activar')),
         0, 'Cualquiera podria gastar numeros o cambiar la plantilla activa'
  union all
  select 14, 'rrhh_comentarios: el check de un solo dueno incluye solicitud, incapacidad y tramite',
         (select count(*)::int from pg_constraint
           where conrelid = 'public.rrhh_comentarios'::regclass and conname = 'rrhh_comentarios_un_solo_dueno'
             and pg_get_constraintdef(oid) like '%solicitud_id%'
             and pg_get_constraintdef(oid) like '%incapacidad_id%'
             and pg_get_constraintdef(oid) like '%tramite_id%'),
         1, 'Sin el, un comentario podria colgar de un tramite y de una solicitud a la vez'
  union all
  select 15, 'Ningun comentario existente quedo con cero o dos duenos',
         (select count(*)::int from rrhh_comentarios
           where (solicitud_id is not null)::int + (incapacidad_id is not null)::int + (tramite_id is not null)::int <> 1),
         0, 'La migracion es aditiva: las filas viejas siguen validas'
  union all
  select 16, 'rrhh_documentos, rrhh_ausencias y rrhh_comentarios tienen tramite_id',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'tramite_id'
             and table_name in ('rrhh_documentos', 'rrhh_ausencias', 'rrhh_comentarios')),
         3, 'Es lo que separa los documentos del tramite de la ficha'
  union all
  select 17, 'Las tres politicas de permiso especial existen',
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
