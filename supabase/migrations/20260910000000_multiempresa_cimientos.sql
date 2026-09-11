-- ============================================================
-- Multiempresa — Incremento 1 (Cimientos)
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- Diseño: docs/superpowers/specs/2026-09-10-multiempresa-design.md
--
-- Esta migración es la ÚNICA oportunidad barata de poner empresa_id en NOT NULL: hoy solo opera
-- MPL Asesores, así que el backfill es una línea y queda completo por construcción. Con dos
-- empresas operando ya haría falta limpieza previa.
--
-- Orden (importa, hay dependencias):
--   1. codigo en rrhh_empresas
--   2. MPL Asesores garantizada, con su codigo, y con exactamente una empresa principal
--   3. employees.empresa_id: backfill y NOT NULL
--   3b. Los catalogos organizacionales (departamentos, puestos, centros de costo): lo mismo
--   4. employees.fecha_ingreso_grupo
--   5. user_empresa_access
--   6. portal_users.puede_ver_consolidado
--   7. Backfill de accesos: NADIE se queda afuera
--   8. Verificaciones

-- ──────────────────────────────────────────────────────────────
-- 1. codigo en rrhh_empresas
-- ──────────────────────────────────────────────────────────────
-- El codigo corto (MPL, AISA, ACC) es lo que entra en una tabla apretada, en una etiqueta y en un
-- CSV; la razon social no. Default '' y no NOT NULL con valor: las filas viejas se completan en el
-- paso 2 y desde la UI.
alter table rrhh_empresas
  add column if not exists codigo text not null default '';

-- Unico solo entre los NO vacios: mientras alguien no le ponga codigo a una empresa, dos vacios no
-- pueden chocar entre si.
create unique index if not exists rrhh_empresas_codigo_uq
  on rrhh_empresas (upper(btrim(codigo)))
  where btrim(codigo) <> '';


-- ──────────────────────────────────────────────────────────────
-- 2. MPL Asesores garantizada
-- ──────────────────────────────────────────────────────────────
-- Todo lo que existe hoy es de MPL Asesores. Si la fila no esta, el resto de la migracion no tiene
-- a donde apuntar el backfill, asi que se crea. `rrhh_empresas_nombre_norm_uq` (migracion
-- 20260821000001) hace que la segunda corrida no duplique.
insert into rrhh_empresas (nombre, razon_social, codigo, es_principal, activo)
select 'MPL Asesores', 'MPL Asesores', 'MPL', true, true
where not exists (
  select 1 from rrhh_empresas where rrhh_normalizar_nombre(nombre) = rrhh_normalizar_nombre('MPL Asesores')
);

-- Si ya existia sin codigo, se lo pone. No se toca el codigo si ya tiene uno.
update rrhh_empresas
   set codigo = 'MPL'
 where rrhh_normalizar_nombre(nombre) = rrhh_normalizar_nombre('MPL Asesores')
   and btrim(codigo) = '';

-- Garantia de que exista EXACTAMENTE una empresa principal, antes de que el backfill del paso 3
-- y del paso 7 dependan de ella. El `insert` de arriba solo corre si la fila 'MPL Asesores' no
-- existe todavia: si ya existia (la trajo la migracion de agosto) con `es_principal = false` y
-- ninguna otra fila quedo marcada como principal, el subquery `where es_principal order by
-- nombre limit 1` de los pasos siguientes devuelve NULL, y el `set not null` de abajo falla a
-- mitad de la migracion, en produccion, corrida a mano. Si YA hay una principal (sea MPL o
-- cualquier otra), esto no toca nada.
update rrhh_empresas
   set es_principal = true
 where rrhh_normalizar_nombre(nombre) = rrhh_normalizar_nombre('MPL Asesores')
   and not exists (select 1 from rrhh_empresas where es_principal = true);

-- Y que no pueda haber DOS. El `order by nombre limit 1` de los pasos 3, 3b y 7 elige una de las
-- dos en silencio, y los tres backfills dependen de que sea siempre la misma: con dos principales
-- el destino del backfill pasa a depender del orden alfabetico, que nadie eligio. Hasta hoy eso
-- era una verificacion a mano del bloque 8; el indice lo vuelve un hecho de la base.
--
-- El preflight va ANTES y con su propio mensaje porque `create unique index` sobre dos filas ya
-- duplicadas falla con un `could not create unique index ... Key (es_principal)=(t) is duplicated`
-- que no dice que hacer, y esta migracion se corre a mano en produccion. Mismo molde que el
-- preflight de catalogos del paso 3b.
do $$
declare
  cuantas int := (select count(*) from rrhh_empresas where es_principal);
begin
  if cuantas > 1 then
    raise exception 'rrhh_empresas tiene % empresas marcadas como principal y solo puede haber una: '
      'el backfill de los pasos 3, 3b y 7 elegiria entre ellas por orden alfabetico. Dejá una sola '
      '(update rrhh_empresas set es_principal = false where id = ''<la que no va>'') y volve a '
      'correr la migracion.', cuantas;
  end if;
end $$;

-- Parcial `where es_principal`: solo indexa las filas en true, asi que las no-principales (que son
-- todas menos una) no compiten entre si. Un unique sobre la columna entera prohibiria dos empresas
-- NO principales, que es justo lo contrario de lo que hace falta.
create unique index if not exists rrhh_empresas_una_principal_uq
  on rrhh_empresas (es_principal)
  where es_principal;


-- ──────────────────────────────────────────────────────────────
-- 3. employees.empresa_id: backfill y NOT NULL
-- ──────────────────────────────────────────────────────────────
-- La columna la agrego 20260821000001 como nullable con `on delete set null`. Pasa a obligatoria:
-- una fila sin empresa es una fila que ningun filtro alcanza y que por lo tanto nadie ve nunca.
update employees e
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where e.empresa_id is null;

alter table employees
  alter column empresa_id set not null;

-- `set null` es incompatible con NOT NULL: al borrar una empresa, Postgres intentaria escribir null
-- y fallaria con un error que no explica nada. `restrict` falla antes, diciendo la verdad — que la
-- empresa tiene empleados. Igual la UI no ofrece borrar empresas, solo desactivarlas.
alter table employees
  drop constraint if exists employees_empresa_id_fkey;
alter table employees
  add constraint employees_empresa_id_fkey
  foreign key (empresa_id) references rrhh_empresas(id) on delete restrict;


-- ──────────────────────────────────────────────────────────────
-- 3b. Los catalogos organizacionales: backfill y NOT NULL
-- ──────────────────────────────────────────────────────────────
-- Se numera 3b y no 4 para no correr los numeros de los pasos siguientes: el bloque 8 y el paso 7
-- estan citados por numero en los briefs de las tareas 1 y 11.
--
-- `rrhh_departamentos.empresa_id` y `rrhh_puestos.empresa_id` (20260821000001) y
-- `rrhh_centros_costo.empresa_id` (20260825000000) nacieron NULABLES, y hoy NADIE los rellena:
-- 20260821000001 backfilleo `employees` y los departamentos que el mismo creo, pero nada mas; los
-- centros de costo que salieron de 20260825000000 se insertaron SIN empresa (`insert into
-- rrhh_centros_costo (codigo, nombre)`), asi que esos son nulos con seguridad; y cualquier fila
-- creada desde la pantalla de catalogos cuando la lista de empresas venia vacia tambien quedo en
-- null, porque el formulario mandaba `principal?.id ?? null`.
--
-- Por que esto no es cosmetico: el filtro de ambito es `.eq('empresa_id', X)` o
-- `.in('empresa_id', [...])`, y en SQL ni `=` ni `in` alcanzan un NULL. En cuanto el filtro entra
-- en vigor, una fila de catalogo sin empresa DESAPARECE de la pantalla de catalogos y de los
-- desplegables del alta. En produccion eso es RRHH abriendo la pantalla y no encontrando sus
-- departamentos: no un dato raro, un catalogo vacio.
--
-- El mismo argumento del paso 3, aplicado a los catalogos: una fila sin empresa es una fila que
-- ningun filtro alcanza y que por lo tanto nadie ve nunca. Hoy hay una sola empresa cargada, asi
-- que el backfill queda completo por construccion; con dos empresas operando esta migracion ya no
-- seria posible sin limpieza previa.
--
-- Nota sobre `rrhh_centros_costo`: su comentario original decia "nulo = aplica a todo el grupo".
-- Esa semantica nunca funciono bajo multiempresa —un centro "de todo el grupo" con empresa_id null
-- es invisible para TODAS las empresas, no visible para todas—, asi que pasa a la principal. Un
-- centro compartido, si algun dia hace falta, se modela con una fila por empresa o con una columna
-- explicita, no con la ausencia de dato.
--
-- Va DESPUES del paso 3 porque depende de lo mismo: que exista exactamente una empresa principal.

-- Preflight de los dos catalogos con unique POR EMPRESA. En un indice unico dos NULL no chocan
-- entre si, asi que dos filas que hoy conviven (una en null y otra ya en la principal, o dos en
-- null) colisionan RECIEN al backfillear. Sin esto la migracion moriria a mitad, a mano, en
-- produccion, con un `duplicate key value violates unique constraint` que no dice que hacer.
do $$
declare
  principal uuid := (select id from rrhh_empresas where es_principal order by nombre limit 1);
  choques   text;
begin
  select string_agg(nombre_norm, ', ') into choques from (
    select rrhh_normalizar_nombre(nombre) as nombre_norm
      from rrhh_departamentos
     where empresa_id is null or empresa_id = principal
     group by rrhh_normalizar_nombre(nombre)
    having count(*) > 1
  ) c;
  if choques is not null then
    raise exception 'rrhh_departamentos: al pasar los empresa_id nulos a la empresa principal '
      'chocarian estos nombres: %. Fusionalos o renombralos desde la pantalla de catalogos y '
      'volve a correr la migracion.', choques;
  end if;

  select string_agg(nombre_norm, ', ') into choques from (
    select rrhh_normalizar_nombre(nombre) as nombre_norm
      from rrhh_puestos
     where empresa_id is null or empresa_id = principal
     group by rrhh_normalizar_nombre(nombre)
    having count(*) > 1
  ) p;
  if choques is not null then
    raise exception 'rrhh_puestos: al pasar los empresa_id nulos a la empresa principal '
      'chocarian estos nombres: %. Fusionalos o renombralos desde la pantalla de catalogos y '
      'volve a correr la migracion.', choques;
  end if;
end $$;

update rrhh_departamentos
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

update rrhh_puestos
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

update rrhh_centros_costo
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

alter table rrhh_departamentos alter column empresa_id set not null;
alter table rrhh_puestos       alter column empresa_id set not null;
alter table rrhh_centros_costo alter column empresa_id set not null;

-- Las FK de estas tres columnas NO se tocan, y esa es la conclusion de haberlas revisado: las tres
-- ya son `on delete restrict` desde que se declararon (20260821000001 lineas 101 y 131,
-- 20260825000000 linea 63). La que hubo que reemplazar en el paso 3 fue la de `employees`, que
-- nacio `on delete set null` — incompatible con NOT NULL: al borrar la empresa Postgres intentaria
-- escribir null y fallaria con un error que no explica nada. Las tres de acá ya fallan antes y
-- diciendo la verdad. La verificacion del bloque 8 lo comprueba contra `pg_constraint`, para que
-- sea un hecho leido de la base y no una afirmacion de este comentario.
--
-- No hace falta un trigger de "empresa por defecto" como el de `employees`: a partir de esta ronda
-- las tres acciones de creacion (`crearDepartamento`, `crearPuesto`, `crearCentroCosto`) resuelven
-- la empresa con `empresaParaEscribir(ambito)` del lado del servidor, y el NOT NULL de arriba es la
-- red por si alguna vez se agrega una cuarta ruta de escritura que se olvide.


-- ──────────────────────────────────────────────────────────────
-- 4. employees.fecha_ingreso_grupo
-- ──────────────────────────────────────────────────────────────
-- Antiguedad en el GRUPO, distinta de la antiguedad en la empresa actual (que es start_date).
-- Nullable y sin backfill: hoy nadie se traslado, asi que null significa "igual a start_date" y
-- rellenarla seria inventar un dato. La usa el Incremento 4.
alter table employees
  add column if not exists fecha_ingreso_grupo date;


-- ──────────────────────────────────────────────────────────────
-- 5. user_empresa_access
-- ──────────────────────────────────────────────────────────────
-- El acceso a empresas es del USUARIO, no del portal: el mismo conjunto aplica en RRHH, en IT
-- Manager y en lo que venga. Por eso no hay portal_id acá.
create table if not exists user_empresa_access (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references portal_users(id)  on delete cascade,
  empresa_id uuid not null references rrhh_empresas(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (user_id, empresa_id)
);

create index if not exists user_empresa_access_user_idx
  on user_empresa_access (user_id);

-- RLS con CERO politicas: solo la service role key entra. Sin esto la tabla nace legible con la
-- clave anonima que viaja al navegador, por el GRANT ALL ... TO anon de 20240102000000_grants.sql.
alter table user_empresa_access enable row level security;

revoke all on user_empresa_access from anon, authenticated;
grant all on user_empresa_access to service_role;


-- ──────────────────────────────────────────────────────────────
-- 6. portal_users.puede_ver_consolidado
-- ──────────────────────────────────────────────────────────────
-- Habilita la opcion "Todas las empresas". Default false: el consolidado se concede, no se hereda.
alter table portal_users
  add column if not exists puede_ver_consolidado boolean not null default false;


-- ──────────────────────────────────────────────────────────────
-- 7. Backfill de accesos — NADIE se queda afuera
-- ──────────────────────────────────────────────────────────────
-- EL PASO MAS IMPORTANTE DE LA MIGRACION. El diseño dice que un usuario sin ninguna empresa
-- asignada NO ENTRA a RRHH ni a IT Manager. Sin este backfill, el despliegue deja afuera a todo el
-- mundo de golpe.
--
-- El super admin no necesita filas (ve todas las empresas activas), pero se le insertan igual: es
-- inofensivo, y asi la pantalla de administracion muestra lo mismo que ve el guard.
insert into user_empresa_access (user_id, empresa_id)
select u.id, (select id from rrhh_empresas where es_principal order by nombre limit 1)
  from portal_users u
 where not exists (select 1 from user_empresa_access a where a.user_id = u.id)
on conflict (user_id, empresa_id) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 8. Verificaciones — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
-- Las verificaciones DURAS deben dar 0 filas / el numero esperado. Si alguna no, NO mergear el
-- codigo. Las marcadas INFORMATIVAS se leen y se anotan: un numero distinto al sugerido no
-- bloquea nada.
--
--   select count(*) from employees where empresa_id is null;              -- 0 (lo garantiza NOT NULL)
--   select count(*) from portal_users u
--     where not exists (select 1 from user_empresa_access a where a.user_id = u.id);  -- 0
--
--   -- DURA: la empresa PRINCIPAL tiene codigo. Es la unica que lo necesita en este incremento —
--   -- es el destino de los tres backfills y la que aparece en toda pantalla que hoy tiene datos.
--   select count(*) from rrhh_empresas where es_principal and btrim(codigo) <> '';  -- 1
--
--   -- INFORMATIVA: cuantas empresas siguen sin codigo. NO es un fallo. `rrhh_empresas` trae
--   -- desde 20260821000001 dos filas de relleno ('Empresa 2', 'Empresa 3') sin codigo y sin
--   -- empleados, y el indice unico del paso 1 es PARCIAL (`where btrim(codigo) <> ''`)
--   -- justamente para permitirlas. Se les pone nombre, RTN y codigo desde
--   -- /portales/admin/empresas, o se desactivan; ninguna de las dos cosas la decide una
--   -- migracion. Anotar el numero y seguir.
--   select id, nombre, activo from rrhh_empresas where btrim(codigo) = '' order by nombre;
--
--   select count(*) from rrhh_empresas where es_principal = true;         -- 1 (exactamente una principal,
--                                                                         --    ahora garantizado por
--                                                                         --    rrhh_empresas_una_principal_uq)
--   select column_name, is_nullable from information_schema.columns
--    where table_name = 'employees' and column_name in ('empresa_id','fecha_ingreso_grupo');
--     -- empresa_id NO, fecha_ingreso_grupo YES
--
--   -- Los tres catalogos del paso 3b. Un solo NULL acá es un departamento, un puesto o un centro
--   -- de costo que la pantalla de catalogos ya no muestra.
--   select 'departamentos' as tabla, count(*) as sin_empresa from rrhh_departamentos where empresa_id is null
--   union all select 'puestos',       count(*) from rrhh_puestos       where empresa_id is null
--   union all select 'centros_costo', count(*) from rrhh_centros_costo where empresa_id is null;
--     -- las tres en 0 (lo garantiza NOT NULL)
--
--   -- Las cuatro columnas empresa_id en NOT NULL, leido de la base y no de memoria.
--   select table_name, is_nullable from information_schema.columns
--    where column_name = 'empresa_id'
--      and table_name in ('employees','rrhh_departamentos','rrhh_puestos','rrhh_centros_costo')
--    order by 1;   -- las cuatro NO
--
--   -- Y las cuatro FK a rrhh_empresas en `restrict` ('r'). Un 'n' (set null) convive con NOT NULL
--   -- hasta el dia que alguien borra una empresa: ahi Postgres intenta escribir null y falla con un
--   -- error que no explica nada. Es exactamente lo que el paso 3 vino a arreglar en `employees`.
--   select conrelid::regclass as tabla, conname, confdeltype
--     from pg_constraint
--    where contype = 'f' and confrelid = 'rrhh_empresas'::regclass
--      and conrelid in ('employees'::regclass, 'rrhh_departamentos'::regclass,
--                       'rrhh_puestos'::regclass, 'rrhh_centros_costo'::regclass)
--    order by 1;   -- las cuatro con confdeltype = 'r'
--
--   -- El indice que hace que "una sola principal" sea un hecho de la base y no una verificacion
--   -- que alguien tiene que acordarse de correr.
--   select count(*) from pg_indexes
--    where schemaname = 'public' and indexname = 'rrhh_empresas_una_principal_uq';   -- 1
