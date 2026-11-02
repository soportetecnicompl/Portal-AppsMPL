-- ============================================================
-- Verificador de la migracion 20261101000000_rrhh_ausencias_empresa.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase.
-- Es de SOLO LECTURA: no modifica nada, se puede correr las veces que haga falta.
--
-- Devuelve UNA tabla con una fila por chequeo y una columna `resultado` (OK o FALLA).
-- Si alguna fila dice FALLA, NO mergear el codigo: el portal va a filtrar por una columna
-- que tendria que existir y estar poblada, y no lo esta.
--
-- Molde: verificar-20260911-it-manager.sql. Los nueve chequeos son duros; despues vienen las filas
-- informativas (conteo de filas por empresa y tabla), que no dicen OK ni FALLA.
--
-- El chequeo #8 (el default temporal) espera que ESTE puesto, no que este ausente: este
-- verificador se corre ANTES del merge, cuando el codigo viejo todavia sirve trafico y necesita
-- ese default para no romper toda alta. Lo quita 20261101000001, DESPUES del deploy; si alguien
-- corre este verificador despues de esa migracion, el #8 va a decir FALLA con 0 de 6 y eso es
-- lo correcto en ese momento, no un problema.

with chequeos as (

  -- ── Esquema: leido de la base, no de memoria ───────────────────────────
  select 1 as orden,
         'columna empresa_id existe en las seis' as chequeo,
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and column_name = 'empresa_id'
             and table_name in ('rrhh_ausencias','rrhh_solicitudes','rrhh_incapacidades',
                                 'rrhh_periodos_vacaciones','rrhh_comentarios',
                                 'rrhh_avisos_enviados')) as obtenido,
         6 as esperado,
         'Sin la columna el codigo nuevo no tiene por donde filtrar' as por_que

  union all
  select 2,
         'columnas empresa_id en NOT NULL',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and column_name = 'empresa_id'
             and is_nullable = 'NO'
             and table_name in ('rrhh_ausencias','rrhh_solicitudes','rrhh_incapacidades',
                                 'rrhh_periodos_vacaciones','rrhh_comentarios',
                                 'rrhh_avisos_enviados')),
         6,
         'Las seis. Es lo que impide que nazca manana una fila huerfana que nadie ve'

  -- ── Datos: nadie sin empresa, y la empresa correcta ────────────────────
  union all
  select 3,
         'filas sin empresa (suma de las seis)',
         (select count(*) from rrhh_ausencias           where empresa_id is null)
       + (select count(*) from rrhh_solicitudes         where empresa_id is null)
       + (select count(*) from rrhh_incapacidades       where empresa_id is null)
       + (select count(*) from rrhh_periodos_vacaciones where empresa_id is null)
       + (select count(*) from rrhh_comentarios         where empresa_id is null)
       + (select count(*) from rrhh_avisos_enviados     where empresa_id is null),
         0,
         'Una fila sin empresa no la alcanza ningun filtro: no la ve nadie'

  union all
  -- CADUCA: vale mientras nadie se haya trasladado de empresa. El Incremento 4 introduce el
  -- traslado y, desde la primera persona trasladada, su fila historica conserva la empresa donde
  -- ocurrio el hecho: es lo correcto por diseno (spec multiempresa §4 grupo 1, "se quedan donde
  -- ocurrieron"). Desde ahi este chequeo da FALLA sobre datos sanos. En ese momento hay que
  -- QUITARLO, no "arreglar" los datos.
  select 4,
         'filas cuya empresa difiere de la de su employee_id (las cinco con persona)',
         (select count(*) from rrhh_ausencias t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*) from rrhh_solicitudes t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*) from rrhh_incapacidades t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*) from rrhh_periodos_vacaciones t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*) from rrhh_avisos_enviados t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id),
         0,
         'El backfill puso la empresa del empleado; si difiere, alguien lo toco despues o el backfill fallo'

  union all
  -- CADUCA (igual que el #4): vale mientras nadie se haya trasladado de empresa. El Incremento 4
  -- introduce el traslado y, desde la primera persona trasladada, la fila historica (y sus
  -- comentarios) conserva la empresa donde ocurrio el hecho: es lo correcto por diseno
  -- (spec multiempresa §4 grupo 1, "se quedan donde ocurrieron"). Desde ahi este chequeo da FALLA
  -- sobre datos sanos. En ese momento hay que QUITARLO, no "arreglar" los datos.
  select 5,
         'comentarios cuya empresa difiere de la de su padre',
         (select count(*) from rrhh_comentarios c
            join rrhh_solicitudes s on s.id = c.solicitud_id
           where c.empresa_id is distinct from s.empresa_id)
       + (select count(*) from rrhh_comentarios c
            join rrhh_incapacidades i on i.id = c.incapacidad_id
           where c.empresa_id is distinct from i.empresa_id)
       + (select count(*) from rrhh_comentarios c
            join rrhh_tramites t on t.id = c.tramite_id
           where c.empresa_id is distinct from t.empresa_id),
         0,
         'Un comentario que vive en otra empresa que su hilo apareceria en una y no en la otra'

  union all
  select 6,
         'FK a rrhh_empresas con on delete restrict',
         (select count(*) from pg_constraint c
           join pg_class t on t.oid = c.conrelid
           where c.contype = 'f'
             and c.confrelid = (select oid from pg_class where relname = 'rrhh_empresas')
             and c.confdeltype = 'r'
             and t.relname in ('rrhh_ausencias','rrhh_solicitudes','rrhh_incapacidades',
                                'rrhh_periodos_vacaciones','rrhh_comentarios',
                                'rrhh_avisos_enviados')),
         6,
         'Un set null convive con NOT NULL hasta que alguien borra una empresa: ahi falla sin explicar'

  union all
  select 7,
         'indices <tabla>_empresa_idx existen',
         (select count(*) from pg_indexes
           where schemaname = 'public'
             and indexname in ('rrhh_ausencias_empresa_idx','rrhh_solicitudes_empresa_idx',
                                'rrhh_incapacidades_empresa_idx',
                                'rrhh_periodos_vacaciones_empresa_idx',
                                'rrhh_comentarios_empresa_idx',
                                'rrhh_avisos_enviados_empresa_idx')),
         6,
         'Todas las consultas del Incremento 3 filtran por esta columna'

  union all
  select 8,
         'default temporal de empresa_id puesto en las seis',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and column_name = 'empresa_id'
             and column_default is not null
             and table_name in ('rrhh_ausencias','rrhh_solicitudes','rrhh_incapacidades',
                                 'rrhh_periodos_vacaciones','rrhh_comentarios',
                                 'rrhh_avisos_enviados')),
         6,
         'Sin el, el codigo VIEJO que sigue sirviendo trafico hasta el merge falla en toda alta. Lo quita 20261101000001 DESPUES del deploy'

  union all
  -- La migracion deshabilita estos dos triggers alrededor del backfill y los rehabilita al final.
  -- Dentro de una corrida entera el DDL es transaccional y no puede quedar ninguno apagado; pero
  -- pegada en el SQL Editor se puede ejecutar una seleccion parcial, y entonces el sintoma es mudo:
  -- `updated_at` deja de mantenerse y las solicitudes guiadas dejan de generar su evento de Calendar.
  -- 'O' = habilitado (origin); 'D' = deshabilitado.
  select 9,
         'triggers de updated_at habilitados (solicitudes y periodos)',
         (select count(*) from pg_trigger tg
            join pg_class t on t.oid = tg.tgrelid
           where not tg.tgisinternal
             and tg.tgenabled = 'O'
             and ((t.relname = 'rrhh_solicitudes'         and tg.tgname = 'rrhh_solicitudes_updated_at')
               or (t.relname = 'rrhh_periodos_vacaciones' and tg.tgname = 'rrhh_periodos_updated_at'))),
         2,
         'Si la migracion quedo a medias con un trigger apagado, updated_at deja de mantenerse y no hay ningun error que avise. Se rehabilitan con alter table ... enable trigger'

  -- ── Informativo: cuantas filas tiene cada empresa en cada tabla ────────
  -- `esperado` en null: no hay un numero correcto, es para leer y reconocer.
  union all
  select 100 + row_number() over (order by x.tabla, em.nombre)::int,
         x.tabla || ' / ' || em.nombre,
         x.n,
         null::int,
         'Conteo de filas de la tabla en esa empresa'
    from (
      select 'rrhh_ausencias' as tabla, empresa_id, count(*) as n from rrhh_ausencias group by empresa_id
      union all select 'rrhh_solicitudes',         empresa_id, count(*) from rrhh_solicitudes         group by empresa_id
      union all select 'rrhh_incapacidades',       empresa_id, count(*) from rrhh_incapacidades       group by empresa_id
      union all select 'rrhh_periodos_vacaciones', empresa_id, count(*) from rrhh_periodos_vacaciones group by empresa_id
      union all select 'rrhh_comentarios',         empresa_id, count(*) from rrhh_comentarios         group by empresa_id
      union all select 'rrhh_avisos_enviados',     empresa_id, count(*) from rrhh_avisos_enviados     group by empresa_id
    ) x
    join rrhh_empresas em on em.id = x.empresa_id

)
select
  orden,
  case
    when esperado is null    then 'informativo'
    when obtenido = esperado then 'OK'
    else 'FALLA'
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
