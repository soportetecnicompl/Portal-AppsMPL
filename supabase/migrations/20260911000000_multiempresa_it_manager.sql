-- ============================================================
-- Multiempresa — Incremento 2, Task 3 (El esquema de IT Manager)
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- Diseño: docs/superpowers/specs/2026-09-10-multiempresa-design.md (§4 y §9.1)
-- Molde:  20260910000000_multiempresa_cimientos.sql (bloques 3, 3b y 8)
--
-- Esta migración SOLO pone esquema: columna, backfill, NOT NULL, FK, índice, la vista y el
-- drop de licenses.company. Ninguna consulta de la app se toca acá — eso es de las Tasks 4, 5
-- y 6 del plan del Incremento 2. Es esperado (y correcto) que, apenas esta migración corre, el
-- guardián de lib/empresas/tablas.test.ts empiece a marcar infracciones sobre lib/it-manager:
-- consultan las seis tablas nuevas sin `aplicarAmbito` todavía.
--
-- Estado real de rrhh_empresas hoy (verificado en produccion, mssdtyludtbjdijexunr): tres filas
-- —MPL Asesores (principal, codigo MPL, 15 empleados), Empresa 2 y Empresa 3, activas, CON
-- codigo, SIN un solo empleado—. Por eso el backfill de las seis tablas va TODO a la empresa
-- principal: deducir la empresa de assets/licenses/tickets/activity_log a partir del empleado
-- relacionado no cambiaria NINGUN resultado hoy (las otras dos empresas no tienen equipos,
-- licencias, tickets ni bitacora, porque no tienen empleados) y agregaria un camino de backfill
-- que puede fallar (empleado sin empresa, activo sin empleado asignado, etc.) para un beneficio
-- nulo. Decision tomada con el usuario.
--
-- Orden (importa, hay dependencias):
--   1. empresa_id en las cuatro tablas de hecho (assets, licenses, tickets, activity_log)
--   2. empresa_id en las dos derivadas (license_assignments, ticket_comments)
--   3. Preflight de choques (verificado: no hace falta, ver el comentario)
--   4. Backfill: las seis, todo a la empresa principal
--   5. set not null en las seis
--   6. Indice por empresa_id en las seis
--   7. Recrear la vista license_assignment_counts con empresa_id
--   8. Eliminar licenses.company
--   9. Verificaciones

-- ──────────────────────────────────────────────────────────────
-- 1. empresa_id en las cuatro tablas de hecho
-- ──────────────────────────────────────────────────────────────
-- `on delete restrict` desde que nace la columna: a diferencia de `employees.empresa_id`
-- (20260821000001), que nacio `on delete set null` y hubo que reemplazar en el paso 3 de la
-- migracion anterior, estas cuatro columnas son NUEVAS y pueden declararse ya con la
-- restriccion correcta. Restrict falla diciendo la verdad —que la empresa tiene equipos,
-- licencias, tickets o bitacora— en vez de que Postgres intente escribir null en una columna
-- que un paso mas abajo se vuelve NOT NULL.
alter table assets
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table licenses
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table tickets
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table activity_log
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;


-- ──────────────────────────────────────────────────────────────
-- 2. empresa_id en las dos derivadas
-- ──────────────────────────────────────────────────────────────
-- El diseño (§4 y §9.1) decidió darles columna propia en vez de filtrarlas por el padre
-- (license_id -> licenses, ticket_id -> tickets): una sola regla para las seis, y un dato que
-- no puede desincronizarse de un JOIN que alguien se olvide de hacer.
alter table license_assignments
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table ticket_comments
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;


-- ──────────────────────────────────────────────────────────────
-- 3. Preflight de choques — verificado, NO hace falta
-- ──────────────────────────────────────────────────────────────
-- La migración anterior necesitó un preflight en rrhh_departamentos/rrhh_puestos porque tenían
-- un índice único POR EMPRESA (empresa_id, nombre_norm) sobre una columna empresa_id que ya
-- existía nullable: dos filas con el mismo nombre convivían con empresa_id en null (dos NULL no
-- chocan en un índice único) y colisionaban recién al backfillearlas todas a la misma empresa.
--
-- Acá esa figura no se puede dar: empresa_id es una columna QUE ESTA MIGRACION AGREGA, así que
-- no hay ningún índice único hoy que la incluya. Y revisando los índices únicos existentes de
-- las seis tablas (init.sql y las migraciones de tickets):
--   - assets, licenses, tickets, activity_log, ticket_comments: ningún índice único además de
--     la primary key.
--   - license_assignments: `unique(license_id, employee_id)` (20240101000000_init.sql) — dos
--     columnas NOT NULL desde que la tabla nace, sin relación con empresa_id. El backfill no
--     iguala license_id ni employee_id (no los toca), así que no puede crear un duplicado que
--     no existiera ya.
-- Ninguna de las seis necesita preflight.


-- ──────────────────────────────────────────────────────────────
-- 4. Backfill: las seis, todo a la empresa principal
-- ──────────────────────────────────────────────────────────────
update assets
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

update licenses
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

update tickets
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

update activity_log
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

update license_assignments
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

update ticket_comments
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;


-- ──────────────────────────────────────────────────────────────
-- 5. set not null en las seis
-- ──────────────────────────────────────────────────────────────
-- Mismo argumento del incremento anterior: una fila sin empresa es una fila que ningún filtro
-- alcanza y que por lo tanto nadie ve nunca.
alter table assets               alter column empresa_id set not null;
alter table licenses             alter column empresa_id set not null;
alter table tickets              alter column empresa_id set not null;
alter table activity_log         alter column empresa_id set not null;
alter table license_assignments  alter column empresa_id set not null;
alter table ticket_comments      alter column empresa_id set not null;


-- ──────────────────────────────────────────────────────────────
-- 6. Índice por empresa_id en las seis
-- ──────────────────────────────────────────────────────────────
-- Todas las consultas de las Tasks 4 y 5 van a filtrar por esta columna.
create index if not exists idx_assets_empresa              on assets(empresa_id);
create index if not exists idx_licenses_empresa            on licenses(empresa_id);
create index if not exists idx_tickets_empresa             on tickets(empresa_id);
create index if not exists idx_activity_log_empresa         on activity_log(empresa_id);
create index if not exists idx_license_assignments_empresa on license_assignments(empresa_id);
create index if not exists idx_ticket_comments_empresa      on ticket_comments(empresa_id);


-- ──────────────────────────────────────────────────────────────
-- 7. Recrear la vista license_assignment_counts con empresa_id
-- ──────────────────────────────────────────────────────────────
-- Hoy (20260821010000_it_manager_nucleo.sql) agrega sobre TODAS las empresas y ningún filtro de
-- tabla la alcanza (§4, grupo 6 del diseño): es el agujero menos visible del cambio, y por eso
-- entra en TABLAS_CON_EMPRESA en esta misma tarea, no en la Task 6 como decía el plan original.
--
-- `drop` + `create` (en vez de `create or replace`) porque `create or replace view` no permite
-- insertar una columna en el medio de las que ya existen, solo agregarla al final — y acá
-- conviene `empresa_id` junto a `license_id`, no después de `assigned_count`. El `drop` se
-- lleva las ACL, así que el `revoke`/`grant` de abajo se repite explícitamente después, tal
-- como los tiene hoy la migración de origen.
drop view if exists license_assignment_counts;

create view license_assignment_counts as
  select license_id, empresa_id, count(*)::int as assigned_count
  from license_assignments
  group by license_id, empresa_id;

revoke all on license_assignment_counts from public, anon, authenticated;
grant select on license_assignment_counts to service_role;


-- ──────────────────────────────────────────────────────────────
-- 8. Eliminar licenses.company
-- ──────────────────────────────────────────────────────────────
-- Quedó sin leer desde el Incremento 1, reemplazada por empresa_id. Nadie la consulta hoy en
-- lib/it-manager (ni queries.ts ni actions.ts la seleccionan), pero SÍ la sigue ESCRIBIENDO
-- lib/it-manager/schemas.ts (licenciaCampos.company, con default 'MPL Asesores') en el alta y
-- la edición de licencias — eso es una consulta, y migrarla es la Task 4. Hasta que la Task 4
-- quite `company` de ese esquema, crear o editar una licencia desde el portal va a fallar contra
-- esta base con "column company of relation licenses does not exist". Es una ventana de
-- ruptura conocida y aceptada entre esta tarea y la Task 4, igual que las infracciones del
-- guardián: no se tapa acá, se corrige donde corresponde.
alter table licenses drop column if exists company;


-- ──────────────────────────────────────────────────────────────
-- 9. Verificaciones — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
-- Ver supabase/migrations/verificar-20260911-it-manager.sql para la version en tabla.
-- Las consultas sueltas equivalentes:
--
--   select 'assets' as tabla, count(*) as sin_empresa from assets where empresa_id is null
--   union all select 'licenses',            count(*) from licenses            where empresa_id is null
--   union all select 'tickets',             count(*) from tickets             where empresa_id is null
--   union all select 'activity_log',        count(*) from activity_log        where empresa_id is null
--   union all select 'license_assignments', count(*) from license_assignments where empresa_id is null
--   union all select 'ticket_comments',     count(*) from ticket_comments     where empresa_id is null;
--     -- las seis en 0 (lo garantiza NOT NULL)
--
--   select table_name, is_nullable from information_schema.columns
--    where table_schema = 'public' and column_name = 'empresa_id'
--      and table_name in ('assets','licenses','tickets','activity_log',
--                          'license_assignments','ticket_comments')
--    order by 1;   -- las seis NO
--
--   select conrelid::regclass as tabla, conname, confdeltype
--     from pg_constraint
--    where contype = 'f' and confrelid = 'rrhh_empresas'::regclass
--      and conrelid in ('assets'::regclass, 'licenses'::regclass, 'tickets'::regclass,
--                        'activity_log'::regclass, 'license_assignments'::regclass,
--                        'ticket_comments'::regclass)
--    order by 1;   -- las seis con confdeltype = 'r'
--
--   select column_name from information_schema.columns
--    where table_schema = 'public' and table_name = 'license_assignment_counts';
--     -- license_id, empresa_id, assigned_count
--
--   select count(*) from information_schema.columns
--    where table_schema = 'public' and table_name = 'licenses' and column_name = 'company';
--     -- 0 (la columna ya no existe)
