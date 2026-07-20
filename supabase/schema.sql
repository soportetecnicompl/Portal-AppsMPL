-- ============================================================
-- MPL IT Manager — Schema Supabase
-- Ejecutar en: Supabase Dashboard → SQL Editor → New Query
-- ============================================================

-- Empleados
create table if not exists employees (
  id          uuid primary key default gen_random_uuid(),
  first_name  text not null,
  last_name   text not null,
  email       text unique not null,
  sede        text default '',
  dept        text default '',
  status      text default 'active' check (status in ('active','inactive')),
  start_date  date,
  end_date    date,
  id_usuario  text default '',
  notes       text default '',
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- Equipos
create table if not exists assets (
  id               uuid primary key default gen_random_uuid(),
  type             text not null default 'laptop',
  brand            text not null,
  model            text default '',
  serie            text default '',
  purchase_date    date,
  purchase_price   numeric default 0,
  status           text default 'available' check (status in ('available','assigned','maintenance','retired')),
  assigned_to_id   uuid references employees(id) on delete set null,
  assigned_date    date,
  anydesk          text default '',
  it_tag           text default '',
  notes            text default '',
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);

-- Licencias
create table if not exists licenses (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  provider         text default '',
  plan             text default '',
  company          text default 'MPL Asesores',
  cost_per_unit    numeric default 0,
  billing_cycle    text default 'annual' check (billing_cycle in ('monthly','annual')),
  total_units      integer default 1,
  renewal_date     text default '',
  payment_method   text default '',
  notes            text default '',
  created_at       timestamptz default now(),
  updated_at       timestamptz default now()
);

-- Asignaciones de licencias
create table if not exists license_assignments (
  id            uuid primary key default gen_random_uuid(),
  license_id    uuid not null references licenses(id) on delete cascade,
  employee_id   uuid not null references employees(id) on delete cascade,
  assigned_date date default current_date,
  created_at    timestamptz default now(),
  unique(license_id, employee_id)
);

-- Registro de actividad
create table if not exists activity_log (
  id           uuid primary key default gen_random_uuid(),
  type         text not null,
  description  text not null,
  employee_id  uuid references employees(id) on delete set null,
  created_at   timestamptz default now()
);

-- ============================================================
-- Row Level Security (permisivo — auth manejada por Next.js)
-- ============================================================
alter table employees         enable row level security;
alter table assets            enable row level security;
alter table licenses          enable row level security;
alter table license_assignments enable row level security;
alter table activity_log      enable row level security;

create policy "allow_all" on employees           for all using (true) with check (true);
create policy "allow_all" on assets              for all using (true) with check (true);
create policy "allow_all" on licenses            for all using (true) with check (true);
create policy "allow_all" on license_assignments for all using (true) with check (true);
create policy "allow_all" on activity_log        for all using (true) with check (true);

-- ============================================================
-- Realtime
-- ============================================================
alter publication supabase_realtime add table employees;
alter publication supabase_realtime add table assets;
alter publication supabase_realtime add table licenses;
alter publication supabase_realtime add table license_assignments;
alter publication supabase_realtime add table activity_log;

-- ============================================================
-- Función updated_at automático
-- ============================================================
create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

create trigger employees_updated_at before update on employees
  for each row execute function set_updated_at();
create trigger assets_updated_at before update on assets
  for each row execute function set_updated_at();
create trigger licenses_updated_at before update on licenses
  for each row execute function set_updated_at();
