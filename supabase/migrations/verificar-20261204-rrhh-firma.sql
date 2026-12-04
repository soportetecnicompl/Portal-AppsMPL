-- ============================================================
-- Verificador de 20261204000001_rrhh_firma.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. No deja nada escrito.
--
-- Devuelve UNA tabla con una fila por chequeo. El resultado que se ve es el del ULTIMO select y el
-- SQL Editor no muestra los NOTICE, por eso todo sale en una sola consulta.
--
-- Las filas `informativo` NO bloquean: su `esperado` viene en null.
--
-- ── La sonda de los triggers ──
-- Para comprobar que rrhh_firmas rechaza UPDATE, DELETE y TRUNCATE hay que intentarlos. La funcion
-- temporal pg_temp.sonda_rrhh_firma():
--   1. inserta una plantilla, una solicitud y una firma DESECHABLES (con un empleado real, solo para
--      satisfacer las llaves foraneas),
--   2. intenta el UPDATE, el DELETE y el TRUNCATE, cada uno en su propio sub-bloque, y cuenta como
--      «bloqueado» SOLO si el error es el del trigger (mensaje «rrhh_firmas es inmutable»); un error
--      de otra cosa no cuenta,
--   3. termina con una excepcion a proposito, que deshace TODO lo insertado.
-- Nada persiste: ni la fila de prueba ni el efecto de un TRUNCATE si el trigger faltara. La funcion
-- vive en el esquema temporal de la sesion y desaparece al cerrarla.
--
-- Si no hay ningun empleado, la sonda no puede insertar y los chequeos 8 a 10 salen en FALLA con
-- obtenido 0 (no se pudo probar): se vuelve a correr cuando exista uno.

create or replace function pg_temp.sonda_rrhh_firma()
returns table (upd_bloqueado int, del_bloqueado int, trunc_bloqueado int, pudo_probar int)
language plpgsql
as $$
declare
  v_emp   uuid;
  v_empr  uuid;
  v_pl    uuid;
  v_sol   uuid;
  v_fir   uuid;
  v_hash  text := repeat('a', 64);
  v_upd   int := 0;
  v_del   int := 0;
  v_trunc int := 0;
  v_pudo  int := 0;
begin
  select e.id, e.empresa_id into v_emp, v_empr from employees e limit 1;
  if v_emp is null then
    return query select 0, 0, 0, 0;
    return;
  end if;

  begin
    insert into rrhh_plantillas_firma (empresa_id, nombre, storage_path, sha256)
    values (v_empr, '__sonda__', '__sonda__/' || gen_random_uuid(), v_hash)
    returning id into v_pl;

    insert into rrhh_solicitudes_firma (empresa_id, employee_id, plantilla_nombre,
                                        plantilla_storage_path, plantilla_sha256, plantilla_version,
                                        token_hash, caduca_el)
    values (v_empr, v_emp, '__sonda__', '__sonda__', v_hash, 1,
            encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), now() + interval '1 day')
    returning id into v_sol;

    insert into rrhh_firmas (empresa_id, solicitud_id, metodo, nombre_firmante, sha256_original,
                             sha256_firmado, ip, pdf_firmado_path)
    values (v_empr, v_sol, 'escrita', '__sonda__', v_hash, v_hash, '0.0.0.0',
            '__sonda__/' || gen_random_uuid())
    returning id into v_fir;
    v_pudo := 1;

    begin
      update rrhh_firmas set nombre_firmante = '__modificado__' where id = v_fir;
    exception when raise_exception then
      if sqlerrm like 'rrhh_firmas es inmutable%' then v_upd := 1; end if;
    end;

    begin
      delete from rrhh_firmas where id = v_fir;
    exception when raise_exception then
      if sqlerrm like 'rrhh_firmas es inmutable%' then v_del := 1; end if;
    end;

    begin
      truncate rrhh_firmas;
    exception when raise_exception then
      if sqlerrm like 'rrhh_firmas es inmutable%' then v_trunc := 1; end if;
    end;

    -- Deshace todo lo insertado arriba.
    raise exception 'sonda_rrhh_firma_rollback';
  exception when raise_exception then
    if sqlerrm <> 'sonda_rrhh_firma_rollback' then
      raise;   -- un error inesperado (no el rollback a proposito) se muestra tal cual
    end if;
  end;

  return query select v_upd, v_del, v_trunc, v_pudo;
end;
$$;

-- La sonda corre en su PROPIA sentencia: el TRUNCATE que hace por dentro falla con «objeto en uso»
-- si otra parte de la misma consulta esta leyendo rrhh_firmas. El resultado queda en una tabla
-- temporal de la sesion (no se puede usar ON COMMIT DROP: el SQL Editor corre en autocommit y se
-- borraria antes del select final); el `drop` previo hace re-corrible el script.
drop table if exists pg_temp._sonda_rrhh_firma;
create temp table _sonda_rrhh_firma as select * from pg_temp.sonda_rrhh_firma();

with sonda as (
  select * from pg_temp._sonda_rrhh_firma
),
chequeos as (

  -- ── Tablas ─────────────────────────────────────────────────────────────
  select 1 as orden,
         'tablas: las cuatro existen' as chequeo,
         (select count(*)::int from information_schema.tables
           where table_schema = 'public'
             and table_name in ('rrhh_plantillas_firma','rrhh_solicitudes_firma',
                                'rrhh_firmas','rrhh_firma_intentos')) as obtenido,
         4 as esperado,
         'Sin ellas no hay donde guardar plantillas, solicitudes ni la evidencia' as por_que

  union all
  select 2,
         'RLS activa en las cuatro',
         (select count(*)::int from pg_class c
            join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relrowsecurity
             and c.relname in ('rrhh_plantillas_firma','rrhh_solicitudes_firma',
                               'rrhh_firmas','rrhh_firma_intentos')),
         4,
         'Sin RLS, la llave publica del navegador podria leer las firmas'

  union all
  select 3,
         'anon y authenticated sin ningun privilegio sobre las cuatro',
         (select count(*)::int
            from unnest(array['rrhh_plantillas_firma','rrhh_solicitudes_firma',
                              'rrhh_firmas','rrhh_firma_intentos']) as t(tabla)
           cross join unnest(array['anon','authenticated']) as r(rol)
           where has_table_privilege(r.rol, 'public.' || t.tabla,
                   'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
         0,
         'El unico camino a estas tablas es el servidor con service_role'

  union all
  select 4,
         'empresa_id NOT NULL en las tres tablas multiempresa',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id'
             and is_nullable = 'NO'
             and table_name in ('rrhh_plantillas_firma','rrhh_solicitudes_firma','rrhh_firmas')),
         3,
         'Una fila sin empresa escaparia del aislamiento entre empresas'

  union all
  select 5,
         'rrhh_firma_intentos: clave primaria (ip, ventana)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'p' and t.relname = 'rrhh_firma_intentos'
             and pg_get_constraintdef(c.oid) = 'PRIMARY KEY (ip, ventana)'),
         1,
         'Es lo que hace atomico el contador por IP y ventana'

  -- ── Inmutabilidad de rrhh_firmas ───────────────────────────────────────
  union all
  select 6,
         'trigger de UPDATE y DELETE en rrhh_firmas (por fila)',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_firmas'::regclass and not tgisinternal
             and tgname = 'rrhh_firmas_no_modificar'
             and (tgtype & 1) = 1      -- por fila
             and (tgtype & 2) = 2      -- BEFORE
             and (tgtype & 8) = 8      -- DELETE
             and (tgtype & 16) = 16),  -- UPDATE
         1,
         'La evidencia no se corrige ni se borra'

  union all
  select 7,
         'trigger de TRUNCATE en rrhh_firmas (por sentencia)',
         (select count(*)::int from pg_trigger
           where tgrelid = 'public.rrhh_firmas'::regclass and not tgisinternal
             and tgname = 'rrhh_firmas_no_truncar'
             and (tgtype & 1) = 0      -- por sentencia
             and (tgtype & 2) = 2      -- BEFORE
             and (tgtype & 32) = 32),  -- TRUNCATE
         1,
         'Un TRUNCATE no pasa por los triggers por fila y borraria toda la evidencia'

  union all
  select 8,
         'PRUEBA: un UPDATE sobre rrhh_firmas falla (con rollback)',
         (select upd_bloqueado from sonda),
         1,
         'Lo prueba de verdad con una fila desechable que se deshace. 0 = no se bloqueo o no se pudo probar'

  union all
  select 9,
         'PRUEBA: un DELETE sobre rrhh_firmas falla (con rollback)',
         (select del_bloqueado from sonda),
         1,
         'Igual que el 8, para el borrado'

  union all
  select 10,
         'PRUEBA: un TRUNCATE sobre rrhh_firmas falla (con rollback)',
         (select trunc_bloqueado from sonda),
         1,
         'Igual que el 8, para el vaciado de la tabla'

  union all
  select 11,
         'service_role sin update, delete, truncate, trigger ni references sobre rrhh_firmas',
         (select case when has_table_privilege('service_role', 'public.rrhh_firmas',
                                               'UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES') then 1 else 0 end),
         0,
         'Primera linea de defensa; el trigger es la segunda'

  -- ── Unicidad y CHECK ───────────────────────────────────────────────────
  union all
  select 12,
         'rrhh_firmas.solicitud_id es unico (una firma por solicitud)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'u' and t.relname = 'rrhh_firmas'
             and pg_get_constraintdef(c.oid) = 'UNIQUE (solicitud_id)'),
         1,
         'Sin el, un enlace se podria firmar dos veces'

  union all
  select 13,
         'rrhh_solicitudes_firma.token_hash es unico',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'u' and t.relname = 'rrhh_solicitudes_firma'
             and pg_get_constraintdef(c.oid) = 'UNIQUE (token_hash)'),
         1,
         'El hash es la llave con que se busca la solicitud desde el enlace'

  union all
  select 14,
         'CHECK: token_hash son 64 hex',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_solicitudes_firma'
             and pg_get_constraintdef(c.oid) like '%token_hash%'
             and pg_get_constraintdef(c.oid) like '%{64}%'),
         1,
         'Garantiza que lo guardado es un SHA-256 y no un token en claro'

  union all
  select 15,
         'CHECK: estado de la solicitud (pendiente, firmada, vencida, anulada)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_solicitudes_firma'
             and pg_get_constraintdef(c.oid) like '%estado%'
             and pg_get_constraintdef(c.oid) like '%pendiente%'
             and pg_get_constraintdef(c.oid) like '%firmada%'
             and pg_get_constraintdef(c.oid) like '%vencida%'
             and pg_get_constraintdef(c.oid) like '%anulada%'),
         1,
         'Un estado fuera de los cuatro rompe el flujo'

  union all
  select 16,
         'CHECK: metodo de la firma (dibujada, escrita)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_firmas'
             and pg_get_constraintdef(c.oid) like '%metodo%'
             and pg_get_constraintdef(c.oid) like '%dibujada%'
             and pg_get_constraintdef(c.oid) like '%escrita%'),
         1,
         'Solo hay dos formas de firmar'

  union all
  select 17,
         'CHECK: una plantilla de tarea de firma exige plantilla_firma_id',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_plantilla_tareas'
             and c.conname = 'rrhh_plantilla_firma_exige_plantilla'
             and c.convalidated),
         1,
         'Sin el, una tarea de firma no sabria que documento pedir'

  -- ── Indices ────────────────────────────────────────────────────────────
  union all
  select 18,
         'indice unico parcial: una solicitud pendiente por persona y tarea',
         (select count(*)::int from pg_indexes
           where schemaname = 'public' and tablename = 'rrhh_solicitudes_firma'
             and indexname = 'rrhh_solicitudes_firma_una_pendiente_uq'
             and indexdef like 'CREATE UNIQUE INDEX%'
             and indexdef like '%pendiente%'),
         1,
         'Evita mandar dos veces el mismo documento a la misma persona'

  union all
  select 19,
         'indices por empresa/persona de las solicitudes',
         (select count(*)::int from pg_indexes
           where schemaname = 'public'
             and indexname in ('rrhh_solicitudes_firma_employee_idx',
                               'rrhh_solicitudes_firma_tarea_idx',
                               'rrhh_plantillas_firma_empresa_idx',
                               'rrhh_firmas_empresa_idx')),
         4,
         'Son por donde se busca desde el expediente y desde la tarea'

  -- ── Columnas en las tareas ─────────────────────────────────────────────
  union all
  select 20,
         'plantilla_firma_id existe en rrhh_plantilla_tareas y rrhh_proceso_tareas (nullable)',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'plantilla_firma_id'
             and is_nullable = 'YES' and data_type = 'uuid'
             and table_name in ('rrhh_plantilla_tareas','rrhh_proceso_tareas')),
         2,
         'Es lo que une la tarea con el documento que debe firmar la persona'

  -- ── Bucket ─────────────────────────────────────────────────────────────
  union all
  select 21,
         'bucket rrhh-firmas existe y es PRIVADO',
         (select count(*)::int from storage.buckets
           where id = 'rrhh-firmas' and public = false),
         1,
         'Contiene firmas manuscritas y documentos laborales firmados'

  union all
  select 22,
         'bucket rrhh-firmas: limite de 10 MB y solo pdf y png',
         (select count(*)::int from storage.buckets
           where id = 'rrhh-firmas' and file_size_limit = 10485760
             and allowed_mime_types @> array['application/pdf','image/png']
             and cardinality(allowed_mime_types) = 2),
         1,
         'Nada mas que PDF y la imagen PNG de la firma dibujada'

  -- ── Informativos ───────────────────────────────────────────────────────
  union all
  select 23,
         'INFORMATIVO — filas: plantillas / solicitudes / firmas',
         (select count(*)::int from rrhh_plantillas_firma),
         null::int,
         'Plantillas en obtenido; ' ||
           (select count(*) from rrhh_solicitudes_firma) || ' solicitudes y ' ||
           (select count(*) from rrhh_firmas) || ' firmas. Recien migrada, las tres en 0'

  union all
  select 24,
         'INFORMATIVO — la sonda pudo insertar (hay al menos un empleado)',
         (select pudo_probar from sonda),
         null::int,
         '1 = la sonda corrio con una fila desechable; 0 = no habia empleados y los chequeos 8-10 no probaron nada'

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
--     Resultado: ____ OK de 22, ____ FALLA.  Informativos 23-24: ______________________
