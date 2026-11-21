-- ============================================================
-- RRHH Incremento 0 (B) — catálogos y capa organizacional
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- NO se toca supabase/schema.sql: es byte-idéntico a 20240101000000_init.sql y quedó
-- abandonado hace 8 migraciones (no tiene tickets, portal_users, portal_roles ni reclamos).
-- La fuente de verdad son estas migraciones numeradas.
--
-- NADA DE COMPENSACIÓN entra aquí. Ni salario, ni banda salarial de puesto, ni RTN, ni IHSS,
-- ni cuenta bancaria. Motivo concreto: lib/it-manager/queries.ts hace select('*') sobre
-- employees en cinco lugares, así que todo lo que viva en esa fila lo ve cualquier técnico de
-- IT con acceso al módulo. La capa sensible va en tablas satélite, en el Incremento 1.
--
-- El TRIGGER de sincronización dept <-> departamento_id NO va en esta migración: va en
-- 20260821000003, junto con la conversión de los dos formularios de texto libre. Si llegara
-- antes, un técnico editando un empleado ya ligado vería su texto reescrito sin explicación.
--
-- Orden de las sentencias (importa: hay FKs cruzadas):
--   1. Normalizador de nombres        (lo usan 3 y 5)
--   2. rrhh_empresas                  (independiente)
--   3. rrhh_departamentos             (FK -> rrhh_empresas y employees)
--   4. rrhh_puestos                   (FK -> rrhh_departamentos)
--   5. Columnas en employees          (FK -> 2, 3, 4 y employees)
--   6. Backfill de datos              (depende de todo lo anterior)


-- ──────────────────────────────────────────────────────────────
-- 1. Normalizador de nombres
-- ──────────────────────────────────────────────────────────────
-- Misma regla que lib/rrhh/normalizar.ts: si una cambia, cambia la otra. Los valores reales de
-- employees.dept llevan tildes y eñes ('Producción', 'Daños') porque los escribió gente a mano
-- en un <input> de texto libre.
--
-- unaccent no se usa a propósito: es una extensión que puede no estar instalada en la nube y
-- haría fallar la migración completa. translate() cubre el juego de caracteres del español.
create or replace function rrhh_normalizar_nombre(valor text)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(
      btrim(
        regexp_replace(
          translate(
            lower(valor),
            'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
            'aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC'
          ),
          '\s+', ' ', 'g'
        )
      ),
      ''
    ),
    ''
  );
$$;


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_empresas
-- ──────────────────────────────────────────────────────────────
-- MPL son TRES empresas (demo de Legadmi, 2026-06-24): MPL Asesores con 39 en nómina más dos
-- con ~3 cada una, todas en Honduras. El spec original asumía una sola razón social.
--
-- Aquí solo la identidad de la empresa. El logo para los documentos y la numeración de planilla
-- son del Incremento 5, cuando existan documentos y planillas que numerar.
create table if not exists rrhh_empresas (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  razon_social text not null default '',
  rtn         text not null default '',
  es_principal boolean not null default false,
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists rrhh_empresas_nombre_norm_uq
  on rrhh_empresas (rrhh_normalizar_nombre(nombre));

-- RLS con CERO políticas: solo la service role key entra. No es paranoia — la migración
-- 20240102000000_grants.sql hizo `ALTER DEFAULT PRIVILEGES ... GRANT ALL ON TABLES TO anon`,
-- así que sin RLS estas tablas nacerían legibles con la clave anónima que ya viaja al navegador.
alter table rrhh_empresas enable row level security;

drop trigger if exists rrhh_empresas_updated_at on rrhh_empresas;
create trigger rrhh_empresas_updated_at before update on rrhh_empresas
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 3. rrhh_departamentos
-- ──────────────────────────────────────────────────────────────
-- `sede` es texto con CHECK sobre los 4 valores, espejo exacto del union Sede de
-- lib/it-manager/types.ts:1. No se abre un catálogo de sedes: está poblada al 100% en las 44
-- filas del padrón, es un vocabulario cerrado y estable, y no tiene el problema de dept.
create table if not exists rrhh_departamentos (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid references rrhh_empresas(id) on delete restrict,
  nombre       text not null,
  sede         text not null default '' check (sede in ('TGU', 'SPS', 'OS', 'CHL', '')),
  jefe_id      uuid references employees(id) on delete set null,
  centro_costo text not null default '',
  activo       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Unique POR EMPRESA, no global: dos empresas del grupo pueden tener cada una su
-- "Contabilidad" y son departamentos distintos.
create unique index if not exists rrhh_departamentos_empresa_nombre_uq
  on rrhh_departamentos (empresa_id, rrhh_normalizar_nombre(nombre));

alter table rrhh_departamentos enable row level security;

drop trigger if exists rrhh_departamentos_updated_at on rrhh_departamentos;
create trigger rrhh_departamentos_updated_at before update on rrhh_departamentos
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 4. rrhh_puestos
-- ──────────────────────────────────────────────────────────────
-- SIN banda salarial. El rango salarial de un puesto es dato de compensación y este incremento
-- no lo toca: entra en el Incremento 1, junto con el permiso que lo protege
-- (can_see_compensation) y las tablas satélite que lo aíslan de select('*').
create table if not exists rrhh_puestos (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid references rrhh_empresas(id) on delete restrict,
  departamento_id uuid references rrhh_departamentos(id) on delete set null,
  nombre          text not null,
  descripcion     text not null default '',
  activo          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index if not exists rrhh_puestos_empresa_nombre_uq
  on rrhh_puestos (empresa_id, rrhh_normalizar_nombre(nombre));

alter table rrhh_puestos enable row level security;

drop trigger if exists rrhh_puestos_updated_at on rrhh_puestos;
create trigger rrhh_puestos_updated_at before update on rrhh_puestos
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 5. Capa organizacional en employees
-- ──────────────────────────────────────────────────────────────
-- TODAS nulables o con default. No es descuido: createEmployee() inserta el objeto del
-- formulario tal cual (lib/it-manager/actions.ts), así que una columna `not null` sin default
-- rompería el alta de empleados desde IT Manager.
alter table employees
  add column if not exists empresa_id      uuid references rrhh_empresas(id)      on delete set null,
  add column if not exists departamento_id uuid references rrhh_departamentos(id) on delete set null,
  add column if not exists puesto_id       uuid references rrhh_puestos(id)       on delete set null,
  add column if not exists jefe_id         uuid references employees(id)          on delete set null,
  add column if not exists tipo_contrato   text not null default '',
  add column if not exists estado_laboral  text not null default 'activo';

-- Corta el auto-ciclo (alguien como su propio jefe). NO corta el ciclo de dos —A jefe de B,
-- B jefe de A—: de eso se encarga el Set de visitados de lib/rrhh/alcance.ts, porque un CHECK
-- no puede mirar otras filas.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'employees_jefe_no_es_si_mismo'
  ) then
    alter table employees
      add constraint employees_jefe_no_es_si_mismo
      check (jefe_id is null or jefe_id <> id);
  end if;
end $$;

-- Vocabulario de estado_laboral. status (active/inactive) se conserva intacto: lo usa toda la
-- UI de IT Manager y su <select> lo escribe directo (employees-view.tsx:648), así que NO se
-- deriva por trigger — dos escritores sobre la misma columna se pisarían.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'employees_estado_laboral_valido'
  ) then
    alter table employees
      add constraint employees_estado_laboral_valido
      check (estado_laboral in ('activo', 'periodo_prueba', 'suspendido', 'licencia', 'inactivo'));
  end if;
end $$;

-- jefe_id lo camina el alcance 'equipo' del guard en cada request de una jefatura.
create index if not exists employees_jefe_id_idx      on employees (jefe_id)         where jefe_id is not null;
create index if not exists employees_departamento_idx on employees (departamento_id) where departamento_id is not null;
create index if not exists employees_empresa_idx      on employees (empresa_id)      where empresa_id is not null;


-- ──────────────────────────────────────────────────────────────
-- 6. Backfill — paso de datos de UNA pasada, no un trigger permanente
-- ──────────────────────────────────────────────────────────────
-- Por qué de una pasada: en el padrón real 31 de 44 filas tienen dept vacío (70,5%), así que un
-- trigger que resolviera dept -> departamento_id dejaría el 70% en NULL y no resolvería nada.
-- Y 'Producción' convive con 'Producción TGA': una resolución por prefijo haría match cruzado.

-- 6.1 Las tres empresas. Los ~6 colaboradores de las otras dos los reasigna RRHH desde la
--     pantalla de catálogos: el sistema no tiene hoy el dato de quién pertenece a cuál.
insert into rrhh_empresas (nombre, razon_social, es_principal)
select * from (values
  ('MPL Asesores', 'MPL Asesores', true),
  ('Empresa 2',    '',             false),
  ('Empresa 3',    '',             false)
) as v(nombre, razon_social, es_principal)
where not exists (
  select 1 from rrhh_empresas e
  where rrhh_normalizar_nombre(e.nombre) = rrhh_normalizar_nombre(v.nombre)
);

-- 6.2 Todo el padrón existente a la empresa principal.
update employees
set empresa_id = (select id from rrhh_empresas where es_principal limit 1)
where empresa_id is null;

-- 6.3 Un departamento por cada valor distinto de dept, normalizado.
--     nullif(btrim(...), '') porque el default del formulario Y el de la columna son ambos ''
--     (no NULL): la mitad del padrón llega con cadena vacía y hay que tratarla como ausencia.
insert into rrhh_departamentos (empresa_id, nombre, sede)
select
  (select id from rrhh_empresas where es_principal limit 1),
  -- se conserva la primera forma de escribirlo tal cual la tecleó la gente; RRHH la corrige
  -- después desde la pantalla de catálogos
  min(btrim(e.dept)),
  ''
from employees e
where nullif(btrim(e.dept), '') is not null
group by rrhh_normalizar_nombre(e.dept)
on conflict do nothing;

-- 6.4 Ligar cada empleado a su departamento.
update employees e
set departamento_id = d.id
from rrhh_departamentos d
where e.departamento_id is null
  and nullif(btrim(e.dept), '') is not null
  and d.empresa_id = e.empresa_id
  and rrhh_normalizar_nombre(d.nombre) = rrhh_normalizar_nombre(e.dept);


-- ──────────────────────────────────────────────────────────────
-- 7. Empresa por defecto en las altas nuevas
-- ──────────────────────────────────────────────────────────────
-- El backfill de 6.2 arregla las 44 filas existentes, no las futuras. IT Manager sigue creando
-- empleados con createEmployee(), que inserta el objeto del formulario tal cual y no conoce
-- empresa_id: sin esto cada alta nueva quedaría en NULL y saldría de toda consulta por empresa
-- sin que nadie lo note.
--
-- Se asigna la principal, igual que el backfill, y RRHH reasigna desde la pantalla de
-- catálogos. Es la misma decisión: preferir un valor visible y corregible antes que un NULL
-- silencioso. Un DEFAULT de columna no sirve porque no admite subconsultas.
--
-- BEFORE INSERT y solo muta NEW: invisible para realtime, cero eventos extra, cero recursión.
create or replace function rrhh_empresa_por_defecto()
returns trigger language plpgsql as $$
begin
  if new.empresa_id is null then
    select id into new.empresa_id from rrhh_empresas where es_principal limit 1;
  end if;
  return new;
end;
$$;

-- El nombre empieza con 'a_' a propósito: ya existe employees_updated_at como BEFORE UPDATE y
-- Postgres ejecuta los triggers de un mismo evento en orden ALFABÉTICO por nombre. Este no
-- depende del otro, pero fijar el orden evita sorpresas cuando se sume el de dept.
drop trigger if exists a_rrhh_empresa_por_defecto on employees;
create trigger a_rrhh_empresa_por_defecto before insert on employees
  for each row execute function rrhh_empresa_por_defecto();


-- ──────────────────────────────────────────────────────────────
-- 8. Auditoría del backfill — correr esto y anotar el resultado
-- ──────────────────────────────────────────────────────────────
-- Esperado contra el padrón REAL de producción, que es de donde salieron estos números:
--   ligados 13, sin_ligar 31, total 44, sin_empresa 0
--   y 10 departamentos, con 'Producción' y 'Producción TGA' como filas SEPARADAS.
-- (Antes esta nota citaba supabase/seed.sql. Ese archivo ya no trae el padrón real: el 2026-11-20
--  se sintetizó conservando exactamente esta forma —44 filas, 13 con dept, las cuatro sedes, la
--  fila inactiva y las dos con nota— justamente para que siga sirviendo de línea base.)
-- Si en la nube los números difieren, ese es el inventario real que RRHH va a limpiar.
--
--   select count(*) filter (where departamento_id is not null) as ligados,
--          count(*) filter (where departamento_id is null)     as sin_ligar,
--          count(*) filter (where empresa_id is null)          as sin_empresa,
--          count(*)                                            as total
--   from employees;
--
--   select nombre from rrhh_departamentos order by nombre;
