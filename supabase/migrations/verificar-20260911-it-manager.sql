-- ============================================================
-- Verificador de la migracion 20260911000000_multiempresa_it_manager.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase.
-- Es de SOLO LECTURA: no modifica nada, se puede correr las veces que haga falta.
--
-- Devuelve UNA tabla con una fila por chequeo y una columna `veredicto`.
-- Si alguna fila dice FALLA, NO mergear el codigo: el portal filtra por columnas
-- que tendrian que existir y estar pobladas, y no lo estan.
--
-- Molde: verificar-20260910-multiempresa.sql. No hay filas informativas en esta
-- tarea: los diez chequeos son duros.
--
-- El chequeo #10 (el default temporal) espera que ESTE puesto, no que este ausente: este
-- verificador se corre ANTES del merge, cuando el codigo viejo todavia sirve trafico y necesita
-- ese default para no romper toda alta. Lo quita 20260911000001, DESPUES del deploy; si alguien
-- corre este verificador despues de esa migracion, el #10 va a decir FALLA con 0 de 6 y eso es
-- lo correcto en ese momento, no un problema.
--
-- El chequeo de `licenses.company` (antes el #10) NO esta aca: esa columna sigue existiendo a
-- proposito hasta que el codigo de la Task 4 (que deja de escribirla) este desplegado, asi que
-- exigir su ausencia ACA marcaria FALLA en una migracion que hizo exactamente lo que tenia que
-- hacer. Su verificacion vive al pie de la migracion que la elimina
-- (20260911000001_multiempresa_drop_licenses_company.sql), como consulta comentada para correr
-- despues de ese paso; no hay un archivo `verificar-` aparte para esa migracion de una linea.

with chequeos as (

  -- ── Datos: nadie puede quedar sin empresa, en ninguna de las seis ─────
  select 1 as orden,
         'assets sin empresa' as chequeo,
         (select count(*) from assets where empresa_id is null) as obtenido,
         0 as esperado,
         'Un equipo sin empresa no lo alcanza ningun filtro: no lo ve nadie' as por_que

  union all
  select 2,
         'licenses sin empresa',
         (select count(*) from licenses where empresa_id is null),
         0,
         'Idem assets'

  union all
  select 3,
         'tickets sin empresa',
         (select count(*) from tickets where empresa_id is null),
         0,
         'Idem assets'

  union all
  select 4,
         'activity_log sin empresa',
         (select count(*) from activity_log where empresa_id is null),
         0,
         'Idem assets'

  union all
  select 5,
         'license_assignments sin empresa',
         (select count(*) from license_assignments where empresa_id is null),
         0,
         'Derivada de licenses: columna propia, no heredada por JOIN'

  union all
  select 6,
         'ticket_comments sin empresa',
         (select count(*) from ticket_comments where empresa_id is null),
         0,
         'Derivada de tickets: columna propia, no heredada por JOIN'

  -- ── Esquema: leido de la base, no de memoria ───────────────────────────
  union all
  select 7,
         'columnas empresa_id en NOT NULL',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and column_name = 'empresa_id'
             and is_nullable = 'NO'
             and table_name in ('assets','licenses','tickets','activity_log',
                                 'license_assignments','ticket_comments')),
         6,
         'Las seis. Es lo que impide que nazca manana una fila huerfana que nadie ve'

  union all
  select 8,
         'FK a rrhh_empresas con on delete restrict',
         (select count(*) from pg_constraint c
           join pg_class t on t.oid = c.conrelid
           where c.contype = 'f'
             and c.confrelid = (select oid from pg_class where relname = 'rrhh_empresas')
             and c.confdeltype = 'r'
             and t.relname in ('assets','licenses','tickets','activity_log',
                                'license_assignments','ticket_comments')),
         6,
         'Un set null convive con NOT NULL hasta que alguien borra una empresa: ahi falla sin explicar'

  union all
  select 9,
         'la vista license_assignment_counts trae empresa_id',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and table_name = 'license_assignment_counts'
             and column_name = 'empresa_id'),
         1,
         'Antes agregaba sobre todas las empresas y ningun filtro de tabla la alcanzaba (§4, grupo 6)'

  union all
  select 10,
         'default temporal de empresa_id puesto en las seis',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and column_name = 'empresa_id'
             and column_default is not null
             and table_name in ('assets','licenses','tickets','activity_log',
                                 'license_assignments','ticket_comments')),
         6,
         'Sin el, el codigo VIEJO que sigue sirviendo trafico hasta el merge falla en toda alta. Lo quita 20260911000001 DESPUES del deploy'

)
select
  orden,
  case
    when esperado is null        then 'informativo'
    when obtenido = esperado     then 'OK'
    else '>>> FALLA <<<'
  end as veredicto,
  chequeo,
  obtenido,
  esperado,
  por_que
from chequeos
order by
  case
    when esperado is null    then 3   -- los informativos al final (ninguno hoy)
    when obtenido = esperado then 2
    else 1                            -- las fallas primero
  end,
  orden;
