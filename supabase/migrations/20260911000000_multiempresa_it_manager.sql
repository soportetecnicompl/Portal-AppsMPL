-- ============================================================
-- Multiempresa — Incremento 2, Task 3 (El esquema de IT Manager)
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- Diseño: docs/superpowers/specs/2026-09-10-multiempresa-design.md (§4 y §9.1)
-- Molde:  20260910000000_multiempresa_cimientos.sql (bloques 3, 3b y 8)
--
-- Esta migración SOLO pone esquema: columna, backfill, NOT NULL, FK, índice y la vista. Ninguna
-- consulta de la app se toca acá — eso es de las Tasks 4, 5 y 6 del plan del Incremento 2. Es
-- esperado (y correcto) que, apenas esta migración corre, el guardián de
-- lib/empresas/tablas.test.ts empiece a marcar infracciones sobre lib/it-manager: consultan las
-- seis tablas nuevas sin `aplicarAmbito` todavía.
--
-- El `drop column licenses.company` NO va acá: vive en su propia migración
-- (20260911000001_multiempresa_drop_licenses_company.sql), para correr DESPUÉS de que la Task 4
-- despliegue el código que deja de escribirla. Ver el comentario de esa migración para el por qué.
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
--   4b. Default TEMPORAL a la empresa principal en las seis (y el chequeo de que existe)
--   5. set not null en las seis
--   6. Indice por empresa_id en las seis
--   7. Recrear la vista license_assignment_counts con empresa_id
--   8. Verificaciones
--
-- El paso 4b es lo que hace que esta migracion se pueda correr ANTES del merge sin romper nada.
-- Ver su comentario: el default lo quita 20260911000001, despues del deploy.
--
-- El drop de licenses.company (paso 8 del plan original) se movio a su propia migracion,
-- 20260911000001_multiempresa_drop_licenses_company.sql: ver el comentario ahi.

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
-- 4b. Default TEMPORAL a la empresa principal en las seis
-- ──────────────────────────────────────────────────────────────
-- ── El problema que resuelve ──
--
-- Esta migración corre ANTES del merge (ver el orden de despliegue en PENDIENTES.md y en la
-- plantilla de verificación). O sea: cuando el paso 5 pone `empresa_id` en NOT NULL, el código
-- que está sirviendo tráfico es todavía el VIEJO, y el viejo no escribe esa columna en NINGUNA de
-- las seis tablas:
--   - lib/it-manager/actions.ts        → inserts en assets, licenses, license_assignments
--   - lib/it-manager/ticket-actions.ts → inserts en tickets (IT Manager y el alta pública de
--                                        /portales/soporte) y en ticket_comments
--   - lib/rrhh/procesos-actions.ts     → el insert de tickets de `materializarTickets`
-- y CADA `logActivity`/`logTicket` de esos caminos inserta en activity_log igual de pelado.
--
-- Desde que corre el `set not null` hasta que el deploy nuevo es el único sirviendo, todas esas
-- altas fallarían con `null value in column "empresa_id" violates not-null constraint`, y cada
-- renglón de bitácora de esa ventana se perdería en silencio (la bitácora es best-effort: no
-- tumba la mutación, pero tampoco se escribe).
--
-- Es exactamente la misma figura que hizo separar el `drop column licenses.company` a su propia
-- migración post-merge (20260911000001): una ventana en la que el esquema y el código desplegado
-- no coinciden. Acá NO se puede resolver moviendo el `set not null` después del merge —sin él, el
-- código nuevo tampoco tiene garantía— así que se resuelve al revés: dándole a la columna un
-- DEFAULT mientras dure la ventana.
--
-- ── Por qué la empresa principal, y por qué es seguro ──
--
-- Es adonde el backfill del paso 4 manda TODO igual, por el motivo escrito arriba (las otras dos
-- empresas no tienen ni un empleado, así que no tienen equipos, licencias, tickets ni bitácora).
-- O sea: durante la ventana, el código viejo escribe exactamente donde el backfill ya puso todo
-- lo demás. No hay fila que quede en la empresa equivocada, porque hoy no hay otra empresa con
-- datos de IT Manager.
--
-- El default se QUITA en 20260911000001_multiempresa_drop_licenses_company.sql (la post-merge),
-- con `alter column empresa_id drop default` en las seis. A partir de ahí, un insert sin
-- `empresa_id` vuelve a fallar, que es la garantía que este incremento existe para dar: la
-- empresa la decide `clienteConAmbito`, nunca un default de la base.
--
-- Bonus: también cubre la ventana entre ESTA migración y 20260911000002 (los RPC de
-- onboarding/offboarding), si alguien las corriera con un minuto de diferencia en vez de juntas.
--
-- ── El `raise exception` ──
--
-- Si no hay ninguna empresa con `es_principal`, el backfill del paso 4 escribió NULL en silencio
-- (un `update ... set empresa_id = (select ... limit 1)` con subconsulta vacía da NULL, no error)
-- y el `set not null` de abajo iba a fallar con un mensaje genérico de Postgres a mitad de un
-- script SIN transacción: las seis columnas ya agregadas, ninguna en NOT NULL, y nadie sabiendo
-- por qué. Este chequeo lo dice en una línea y para acá.
do $$
declare
  v_principal uuid;
  v_tabla     text;
begin
  select id into v_principal
    from rrhh_empresas
   where es_principal
   order by nombre
   limit 1;

  if v_principal is null then
    raise exception
      'No hay ninguna empresa con es_principal en rrhh_empresas: el backfill de empresa_id dejo las seis tablas en NULL y el set not null de abajo iba a fallar sin decir por que. Carga la empresa principal y volve a correr esta migracion (es idempotente).';
  end if;

  foreach v_tabla in array array[
    'assets', 'licenses', 'tickets', 'activity_log', 'license_assignments', 'ticket_comments'
  ]
  loop
    execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal);
  end loop;
end $$;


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
-- 8. Verificaciones — correr y leer, no asumir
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
-- `licenses.company` NO se verifica acá: todavía existe a propósito hasta que corra
-- 20260911000001_multiempresa_drop_licenses_company.sql (después del despliegue de la Task 4).
