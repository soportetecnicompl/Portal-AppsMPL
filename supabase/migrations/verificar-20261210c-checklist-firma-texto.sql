-- ============================================================
-- Verificador de 20261210200000_checklist_firma_texto.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. No deja nada escrito.
--
-- Tiene DOS partes y el editor muestra el resultado de la ULTIMA:
--   1. Un bloque do $$ que prueba el CHECK con filas de ejemplo. Cada intento va dentro de un
--      sub-bloque que SIEMPRE se deshace (si la fila entra, se lanza un error a proposito para
--      revertirla), asi que no queda ninguna fila. El resultado se guarda en una variable de sesion
--      (set_config), porque los NOTICE no se ven en el editor.
--   2. El select final: UNA tabla con una fila por chequeo. Las filas `informativo` NO bloquean: su
--      `esperado` viene en null.
--
-- Correrlo justo despues de la migracion. El chequeo 4 y el 5 (ninguna fila de tipo texto) dejan de
-- ser ciertos cuando RRHH empieza a crear tareas de texto en la checklist: despues de eso dicen
-- FALLA y es lo esperado; el chequeo 6 sigue valiendo siempre.

-- ── Parte 1: pruebas del CHECK con filas de ejemplo (todas se deshacen) ────
do $$
declare
  r      record;
  v_res  text;
  v_cons text;
  v_ok   int := 0;
  v_n    int := 0;
begin
  for r in
    select * from (values
      ('texto', 'libreX',      null::text,  'rechaza'),  -- el guion bajo NO es comodin
      ('texto', null::text,    null::text,  'rechaza'),  -- texto sin codigo
      ('pdf',   null::text,    null::text,  'rechaza'),  -- pdf sin nombre
      ('texto', 'libre_verif', null::text,  'acepta'),   -- texto con codigo libre_*
      ('pdf',   null::text,    'Doc verif', 'acepta')    -- pdf con nombre
    ) as t(tipo, codigo, nombre, esperado)
  loop
    v_n := v_n + 1;
    v_res := null;
    begin
      insert into rrhh_plantilla_tareas
        (tipo_proceso, carril, clase, clave, titulo,
         plantilla_firma_tipo, plantilla_firma_codigo, plantilla_firma_nombre)
      values
        ('onboarding', 'rrhh', 'firma', '__verif_firma_texto__', 'verificador',
         r.tipo, r.codigo, r.nombre);

      -- Si llego aqui, la fila ENTRO: se anota y se fuerza un error para deshacerla.
      v_res := 'acepta';
      raise exception 'deshacer la fila de prueba';
    exception
      when check_violation then
        get stacked diagnostics v_cons = constraint_name;
        v_res := case when v_cons = 'rrhh_plantilla_firma_exige_documento'
                      then 'rechaza'
                      else 'rechaza_otro_check:' || coalesce(v_cons, '?') end;
      when others then
        -- Con v_res = 'acepta' es el error a proposito. Si v_res sigue en null, fallo otra cosa.
        if v_res is null then
          v_res := 'error:' || sqlstate;
        end if;
    end;

    if v_res = r.esperado then
      v_ok := v_ok + 1;
    end if;
  end loop;

  perform set_config('verif.firma_texto_ok', v_ok::text, false);
  perform set_config('verif.firma_texto_n',  v_n::text,  false);
end
$$;

-- ── Parte 2: la tabla de chequeos ──────────────────────────────────────────
with chequeos as (

  select 1 as orden,
         'las 4 columnas existen con su tipo y default (tipo text NOT NULL default pdf, codigo text null)' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public'
             and table_name in ('rrhh_plantilla_tareas', 'rrhh_proceso_tareas')
             and data_type = 'text'
             and (
               (column_name = 'plantilla_firma_tipo'
                 and is_nullable = 'NO'
                 and column_default like '''pdf''%')
               or
               (column_name = 'plantilla_firma_codigo'
                 and is_nullable = 'YES'
                 and column_default is null)
             )) as obtenido,
         4 as esperado,
         'Sin las columnas, la checklist no tiene donde guardar si el documento es un PDF o un texto' as por_que

  union all
  select 2,
         'existen y estan validados los 3 CHECK: rrhh_plantilla_firma_tipo_ck, rrhh_proceso_firma_tipo_ck y rrhh_plantilla_firma_exige_documento',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and c.convalidated
             and ((t.relname = 'rrhh_plantilla_tareas' and c.conname in ('rrhh_plantilla_firma_tipo_ck', 'rrhh_plantilla_firma_exige_documento'))
               or (t.relname = 'rrhh_proceso_tareas'   and c.conname = 'rrhh_proceso_firma_tipo_ck'))),
         3,
         'Sin ellos se podria guardar un tipo inventado o una tarea de firma que no apunta a ningun documento'

  union all
  select 3,
         'ya no existe el CHECK rrhh_plantilla_firma_exige_nombre',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c' and t.relname = 'rrhh_plantilla_tareas'
             and c.conname = 'rrhh_plantilla_firma_exige_nombre'),
         0,
         'Con el CHECK viejo puesto, una tarea de firma de texto seria rechazada por no traer nombre'

  union all
  select 4,
         'rrhh_plantilla_tareas: ninguna fila con tipo distinto de pdf (valido solo justo tras la migracion)',
         (select count(*)::int from rrhh_plantilla_tareas where plantilla_firma_tipo <> 'pdf'),
         0,
         'Todas las tareas existentes eran de PDF y el default las deja en pdf'

  union all
  select 5,
         'rrhh_proceso_tareas: ninguna fila con tipo distinto de pdf (valido solo justo tras la migracion)',
         (select count(*)::int from rrhh_proceso_tareas where plantilla_firma_tipo <> 'pdf'),
         0,
         'Las tareas de proceso ya creadas tambien quedan como pdf'

  union all
  select 6,
         'ninguna tarea de tipo texto (en checklist o en proceso) sin un codigo que empiece por libre_',
         (select count(*)::int from rrhh_plantilla_tareas
           where plantilla_firma_tipo = 'texto'
             and (plantilla_firma_codigo is null or plantilla_firma_codigo not like 'libre\_%' escape '\'))
         +
         (select count(*)::int from rrhh_proceso_tareas
           where plantilla_firma_tipo = 'texto'
             and (plantilla_firma_codigo is null or plantilla_firma_codigo not like 'libre\_%' escape '\')),
         0,
         'Una tarea de texto sin codigo valido no sabria que plantilla de texto pedir'

  union all
  select 7,
         'el CHECK rechaza y acepta bien las filas de ejemplo (3 que debe rechazar, 2 que debe aceptar)',
         coalesce(nullif(current_setting('verif.firma_texto_ok', true), '')::int, -1),
         5,
         'Si da menos de 5, el CHECK deja pasar un caso malo o rechaza uno bueno. Las filas de prueba se deshacen siempre'

  union all
  select 8,
         'INFORMATIVO — tareas de firma de texto en la checklist y con que codigos',
         (select count(*)::int from rrhh_plantilla_tareas where clase = 'firma' and plantilla_firma_tipo = 'texto'),
         null::int,
         'Tareas de texto en obtenido. Codigos: ' ||
           coalesce((select string_agg(distinct plantilla_firma_codigo, ', ' order by plantilla_firma_codigo)
                       from rrhh_plantilla_tareas
                      where clase = 'firma' and plantilla_firma_tipo = 'texto'), '(ninguno)')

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
--     Resultado: ____ OK de 7, ____ FALLA.  Informativo 8: ______________________
