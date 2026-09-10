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
-- Las cinco deben dar 0 filas / el numero esperado. Si alguna no, NO mergear el codigo.
--
--   select count(*) from employees where empresa_id is null;              -- 0 (lo garantiza NOT NULL)
--   select count(*) from portal_users u
--     where not exists (select 1 from user_empresa_access a where a.user_id = u.id);  -- 0
--   select count(*) from rrhh_empresas where btrim(codigo) = '';          -- 0
--   select count(*) from rrhh_empresas where es_principal = true;         -- 1 (exactamente una principal)
--   select column_name, is_nullable from information_schema.columns
--    where table_name = 'employees' and column_name in ('empresa_id','fecha_ingreso_grupo');
--     -- empresa_id NO, fecha_ingreso_grupo YES
