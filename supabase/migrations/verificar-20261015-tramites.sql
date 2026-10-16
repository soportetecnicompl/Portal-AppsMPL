-- ============================================================
-- Verificador de 20261015000000_rrhh_tramites.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. SOLO LECTURA.
-- Devuelve una fila por chequeo; si alguna dice FALLA, la migracion no quedo como se esperaba.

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
  select 4, 'Los checks de "nunca aprobado sin documento ni sin ausencia" existen',
         (select count(*)::int from pg_constraint
           where conrelid = 'public.rrhh_tramites'::regclass and contype = 'c'
             and conname in ('rrhh_tramites_constancia_con_documento', 'rrhh_tramites_permiso_con_ausencia',
                             'rrhh_tramites_documento', 'rrhh_tramites_ausencia',
                             'rrhh_tramites_resolucion_completa', 'rrhh_tramites_rechazo_con_motivo',
                             'rrhh_tramites_datos_acotados', 'rrhh_tramites_numero_formato')),
         8, 'Son la ultima barrera si el codigo se equivoca'
  union all
  select 5, 'El numero es unico por empresa',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_tramites_numero_unico'
             and indexdef like '%UNIQUE%' and indexdef like '%(empresa_id, numero)%'),
         1, 'Dos constancias con el mismo numero serian una falsificacion facil'
  union all
  select 6, 'El trigger de reglas esta activo antes de insert y update',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_tramites'::regclass and not tgisinternal
             and tgname = 'rrhh_tramites_reglas' and tgenabled = 'O'),
         1, 'Impide reabrir un tramite resuelto y crear uno en otra empresa'
  union all
  select 7, 'Una sola plantilla activa por modelo (indice unico parcial)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_tramite_plantillas_una_activa'
             and indexdef like '%UNIQUE%' and indexdef like '%WHERE activa%'),
         1, 'Con dos activas, la emision elegiria una al azar'
  union all
  select 8, 'Las plantillas no se editan (trigger)',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_tramite_plantillas'::regclass and not tgisinternal
             and tgname = 'rrhh_tramite_plantillas_inmutable' and tgenabled = 'O'),
         1, 'El texto de una constancia emitida no puede cambiar debajo de ella'
  union all
  select 9, 'Las dos funciones existen con search_path fijo',
         (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('rrhh_tramite_siguiente_numero', 'rrhh_tramite_plantilla_activar')
             and p.proconfig::text like '%search_path=public%'),
         2, 'Sin ellas no se numera ni se activa una plantilla'
  union all
  select 10, 'anon y authenticated no pueden ejecutar las funciones',
         (select count(*)::int from information_schema.role_routine_grants
           where routine_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')
             and routine_name in ('rrhh_tramite_siguiente_numero', 'rrhh_tramite_plantilla_activar')),
         0, 'Cualquiera podria gastar numeros o cambiar la plantilla activa'
  union all
  select 11, 'rrhh_comentarios: el check de un solo dueno incluye tramite_id',
         (select count(*)::int from pg_constraint
           where conrelid = 'public.rrhh_comentarios'::regclass and conname = 'rrhh_comentarios_un_solo_dueno'
             and pg_get_constraintdef(oid) like '%tramite_id%'),
         1, 'Sin el, un comentario podria colgar de un tramite y de una solicitud a la vez'
  union all
  select 12, 'Ningun comentario existente quedo con cero o dos duenos',
         (select count(*)::int from rrhh_comentarios
           where (solicitud_id is not null)::int + (incapacidad_id is not null)::int + (tramite_id is not null)::int <> 1),
         0, 'La migracion es aditiva: las filas viejas siguen validas'
  union all
  select 13, 'rrhh_documentos y rrhh_ausencias tienen tramite_id',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'tramite_id'
             and table_name in ('rrhh_documentos', 'rrhh_ausencias', 'rrhh_comentarios')),
         3, 'Es lo que separa los documentos del tramite de la ficha'
  union all
  select 14, 'Las tres politicas de permiso especial existen',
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
