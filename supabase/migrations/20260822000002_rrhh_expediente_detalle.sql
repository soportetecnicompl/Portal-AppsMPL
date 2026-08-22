-- ============================================================
-- RRHH Incremento 1 (C) — dependientes, educación e historial laboral
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: 20260822000000 y 20260822000001 aplicadas.
--
-- Ninguna de estas tres tablas contiene COMPENSACIÓN. Son datos personales, y los protege el
-- ALCANCE: un colaborador ve los suyos, una jefatura los de su equipo, RRHH todos. Por eso no
-- entran en las listas de columnas del cortafuegos.


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_dependientes
-- ──────────────────────────────────────────────────────────────
-- El demo de Legadmi mostró que se usan para dos cosas distintas: el IHSS y los seguros
-- colectivos. `es_beneficiario` distingue a quien cobra de quien solo depende — un hijo puede
-- ser dependiente sin ser el beneficiario designado, y al contrario.
create table if not exists rrhh_dependientes (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  nombre      text not null,
  parentesco  text not null default 'otro'
    check (parentesco in ('conyuge', 'hijo', 'padre', 'madre', 'hermano', 'otro')),
  fecha_nacimiento date,
  identidad        text,
  es_beneficiario  boolean not null default false,
  -- Porcentaje del beneficio, para cuando hay varios beneficiarios designados.
  porcentaje       numeric(5,2) check (porcentaje is null or (porcentaje > 0 and porcentaje <= 100)),
  activo      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists rrhh_dependientes_employee_idx on rrhh_dependientes (employee_id);

alter table rrhh_dependientes enable row level security;
grant all on rrhh_dependientes to service_role;

drop trigger if exists rrhh_dependientes_updated_at on rrhh_dependientes;
create trigger rrhh_dependientes_updated_at before update on rrhh_dependientes
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_educacion
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_educacion (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  nivel       text not null default 'otro'
    check (nivel in ('primaria', 'secundaria', 'tecnico', 'universitario', 'postgrado', 'diplomado', 'otro')),
  titulo      text not null default '',
  institucion text not null default '',
  anio        integer check (anio is null or (anio between 1950 and 2100)),
  -- El título escaneado, si se subió. `set null` y no `cascade`: borrar el archivo no debe
  -- borrar el hecho de que la persona tiene el título.
  documento_id uuid references rrhh_documentos(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists rrhh_educacion_employee_idx on rrhh_educacion (employee_id);

alter table rrhh_educacion enable row level security;
grant all on rrhh_educacion to service_role;

drop trigger if exists rrhh_educacion_updated_at on rrhh_educacion;
create trigger rrhh_educacion_updated_at before update on rrhh_educacion
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 3. rrhh_historial_laboral
-- ──────────────────────────────────────────────────────────────
-- Empleos ANTERIORES a MPL. La trayectoria dentro de MPL no va aquí: sale de
-- rrhh_movimientos, que es la fuente de verdad de los cambios internos.
create table if not exists rrhh_historial_laboral (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  empresa     text not null,
  puesto      text not null default '',
  desde       date,
  hasta       date,
  motivo_salida text not null default '',
  -- Deliberadamente SIN salario. El sueldo en otra empresa no le sirve a MPL para nada y
  -- guardarlo solo agrandaría la superficie de datos sensibles.
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint rrhh_historial_fechas_coherentes
    check (hasta is null or desde is null or hasta >= desde)
);

create index if not exists rrhh_historial_employee_idx on rrhh_historial_laboral (employee_id);

alter table rrhh_historial_laboral enable row level security;
grant all on rrhh_historial_laboral to service_role;

drop trigger if exists rrhh_historial_laboral_updated_at on rrhh_historial_laboral;
create trigger rrhh_historial_laboral_updated_at before update on rrhh_historial_laboral
  for each row execute function set_updated_at();
