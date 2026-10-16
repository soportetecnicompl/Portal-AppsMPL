-- ============================================================
-- Verificador de 20261016000000_rrhh_tramites_documento_huerfano.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. SOLO LECTURA.
-- Devuelve una fila por chequeo; si alguna dice FALLA, la migracion no quedo como se esperaba.
-- tgtype 11 = BEFORE, por fila, DELETE.

with chequeos as (
  select 1 as orden,
         'El cuerpo de la funcion tiene la regla del huerfano (documento distinto del emitido)' as chequeo,
         (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_documentos_tramite_no_borrar'
             and position($f$t.documento_id is distinct from old.id$f$ in p.prosrc) > 0
             and position($f$t.tipo in ('constancia_sin_sueldo', 'constancia_con_sueldo')$f$ in p.prosrc) > 0
             and position($f$El documento de un trámite resuelto no se borra$f$ in p.prosrc) > 0) as obtenido,
         1 as esperado,
         'Sin la regla nueva, el documento de quien pierde la carrera queda huerfano' as por_que
  union all
  select 2, 'La funcion no es security definer',
         (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_documentos_tramite_no_borrar' and not p.prosecdef),
         1, 'Una funcion security definer correria con permisos del dueno'
  union all
  select 3, 'La funcion tiene el search_path fijo',
         (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = 'rrhh_documentos_tramite_no_borrar'
             and p.proconfig::text like '%search_path=public%'),
         1, 'Sin search_path fijo la funcion se puede enganar con un esquema propio'
  union all
  select 4, 'El trigger sigue unido a la funcion: BEFORE, por fila, delete, activo',
         (select count(*)::int from pg_trigger g join pg_proc p on p.oid = g.tgfoid
           where g.tgrelid = 'public.rrhh_documentos'::regclass and not g.tgisinternal
             and g.tgname = 'rrhh_documentos_tramite_no_borrar' and g.tgenabled = 'O' and g.tgtype = 11
             and p.proname = 'rrhh_documentos_tramite_no_borrar'),
         1, 'Sin el trigger, el documento emitido se podria borrar'
)
select orden, chequeo, obtenido, esperado,
       case when obtenido = esperado then 'OK' else 'FALLA' end as veredicto,
       por_que
  from chequeos
 order by orden;
