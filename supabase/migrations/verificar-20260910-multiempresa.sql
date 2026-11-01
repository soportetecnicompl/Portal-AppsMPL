-- ============================================================
-- Verificador de la migracion 20260910000000_multiempresa_cimientos.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase.
-- Es de SOLO LECTURA: no modifica nada, se puede correr las veces que haga falta.
--
-- Devuelve UNA tabla con una fila por chequeo y una columna `veredicto`.
-- Si alguna fila dice FALLA, NO mergear el codigo: el portal filtra por columnas
-- que tendrian que existir y estar pobladas, y no lo estan.
--
-- Las filas que dicen `informativo` NO bloquean nada: son numeros para leer y anotar.
-- Se reconocen porque su `esperado` viene en null — no hay un valor correcto para ellas.
--
-- Las consultas sueltas equivalentes estan comentadas en el bloque 8 de la migracion;
-- esto es lo mismo, junto y con el resultado ya interpretado.

with chequeos as (

  -- ── Datos: nadie puede quedar sin empresa ──────────────────────────────
  select 1 as orden,
         'employees sin empresa' as chequeo,
         (select count(*) from employees where empresa_id is null) as obtenido,
         0 as esperado,
         'Un empleado sin empresa no lo alcanza ningun filtro: no lo ve nadie' as por_que

  union all
  select 2,
         'departamentos sin empresa',
         (select count(*) from rrhh_departamentos where empresa_id is null),
         0,
         'Un departamento sin empresa desaparece de la pantalla de catalogos y del alta'

  union all
  select 3,
         'puestos sin empresa',
         (select count(*) from rrhh_puestos where empresa_id is null),
         0,
         'Idem departamentos'

  union all
  select 4,
         'centros de costo sin empresa',
         (select count(*) from rrhh_centros_costo where empresa_id is null),
         0,
         'Idem. Ojo: antes nulo significaba "todo el grupo", y bajo multiempresa eso es invisible para todas'

  -- ── El chequeo mas importante del despliegue ───────────────────────────
  union all
  select 5,
         'usuarios SIN NINGUNA empresa asignada',
         (select count(*) from portal_users u
           where not exists (select 1 from user_empresa_access a where a.user_id = u.id)),
         0,
         'ESTOS USUARIOS NO PUEDEN ENTRAR A RRHH NI A IT MANAGER. Es el modo de falla mas visible'

  -- ── Identidad de las empresas ──────────────────────────────────────────
  -- El chequeo DURO es la principal con codigo, no "ninguna empresa sin codigo".
  -- `rrhh_empresas` trae desde 20260821000001 dos filas de relleno ('Empresa 2', 'Empresa 3')
  -- sin codigo y sin empleados, y el indice unico del paso 1 de la migracion es PARCIAL
  -- (`where btrim(codigo) <> ''`) precisamente para permitirlas. Exigir cero era frenar el
  -- despliegue por dos filas que el propio diseño contempla.
  union all
  select 6,
         'la empresa principal tiene codigo corto',
         (select count(*) from rrhh_empresas where es_principal and btrim(codigo) <> ''),
         1,
         'Es la unica que lo necesita hoy: es el destino de los tres backfills y la que aparece en toda pantalla con datos'

  union all
  select 7,
         'empresas marcadas como principal',
         (select count(*) from rrhh_empresas where es_principal = true),
         1,
         'Tiene que haber exactamente una: es el destino del backfill y la referencia del grupo'

  -- ── Esquema: leido de la base, no de memoria ───────────────────────────
  union all
  select 8,
         'columnas empresa_id en NOT NULL',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and column_name = 'empresa_id'
             and is_nullable = 'NO'
             and table_name in ('employees','rrhh_departamentos','rrhh_puestos','rrhh_centros_costo')),
         4,
         'Las cuatro. Es lo que impide que nazca manana una fila huerfana que nadie ve'

  union all
  select 9,
         'FK a rrhh_empresas con on delete restrict',
         (select count(*) from pg_constraint c
           join pg_class t on t.oid = c.conrelid
           where c.contype = 'f'
             and c.confrelid = (select oid from pg_class where relname = 'rrhh_empresas')
             and c.confdeltype = 'r'
             and t.relname in ('employees','rrhh_departamentos','rrhh_puestos','rrhh_centros_costo')),
         4,
         'Un set null convive con NOT NULL hasta que alguien borra una empresa: ahi falla sin explicar'

  union all
  select 10,
         'tabla user_empresa_access creada',
         (select count(*) from information_schema.tables
           where table_schema = 'public' and table_name = 'user_empresa_access'),
         1,
         'Es donde vive quien ve que empresa'

  union all
  select 11,
         'columna portal_users.puede_ver_consolidado',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and table_name = 'portal_users' and column_name = 'puede_ver_consolidado'),
         1,
         'Habilita la opcion "Todas las empresas"'

  union all
  select 12,
         'columna employees.fecha_ingreso_grupo (nullable)',
         (select count(*) from information_schema.columns
           where table_schema = 'public'
             and table_name = 'employees' and column_name = 'fecha_ingreso_grupo'
             and is_nullable = 'YES'),
         1,
         'Antiguedad en el grupo. Nullable a proposito: hoy nadie se traslado y rellenarla seria inventar'

  union all
  select 13,
         'indice rrhh_empresas_una_principal_uq',
         (select count(*) from pg_indexes
           where schemaname = 'public' and indexname = 'rrhh_empresas_una_principal_uq'),
         1,
         'Hace que "una sola empresa principal" sea un hecho de la base y no algo que alguien tiene que verificar'

  -- ── INFORMATIVOS: se leen y se anotan, no bloquean nada ────────────────
  -- `esperado` en null es la marca de informativo: ningun valor lo hace fallar.
  union all
  select 14,
         'INFORMATIVO — empresas sin codigo corto (ademas de la principal)',
         (select count(*) from rrhh_empresas where btrim(codigo) = ''),
         null::int,
         'Las filas de relleno "Empresa 2" y "Empresa 3" de 20260821000001 nacen sin codigo. Se completan o se desactivan desde /portales/admin/empresas; el indice unico del codigo es parcial justamente para permitirlas'

  union all
  select 15,
         'INFORMATIVO — empresas activas',
         (select count(*) from rrhh_empresas where activo),
         null::int,
         'Cuantas empresas ve hoy un super admin en el selector. Con mas de una, el super admin arranca en modo consolidado'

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
    when esperado is null    then 3   -- los informativos al final
    when obtenido = esperado then 2
    else 1                            -- las fallas primero
  end,
  orden;
