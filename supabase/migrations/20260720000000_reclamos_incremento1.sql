-- Reclamos — Incremento 1: catálogo de tipos, reclamos, bitácora.
-- Idempotente. Acceso solo por service role (RLS activado sin políticas).

-- 1. Catálogo de tipos de reclamo
create table if not exists reclamo_tipos (
  id             text primary key,
  nombre         text not null,
  descripcion    text not null default '',
  sf_record_type text,                       -- se llena en el relevamiento del incremento 2
  emoji          text not null default '📄',
  color          text not null default 'gray',
  orden          int  not null default 0,
  activo         boolean not null default true
);

insert into reclamo_tipos (id, nombre, descripcion, emoji, color, orden) values
  ('gastos_medicos',    'Gastos Médicos',                    'Personas',                 '🏥', 'teal',   1),
  ('gm_accidente',      'Gastos Médicos x Accidente',        'Subdivisión de Personas',  '🚑', 'cyan',   2),
  ('automovil',         'Automóvil',                         'Seguro de automóvil',      '🚗', 'blue',   3),
  ('property_casualty', 'Property & Casualty',               'Daños',                    '🔥', 'orange', 4),
  ('vida',              'Vida / Muerte x Cualquier Causa',   '',                         '🕊️', 'purple', 5),
  ('precertificaciones','Precertificaciones',                'Promotoría',               '📝', 'indigo', 6),
  ('sac',               'SAC',                               'Servicio al Cliente',      '🎧', 'rose',   7)
on conflict (id) do nothing;

-- 2. Reclamos
create table if not exists reclamos (
  id                  uuid primary key default gen_random_uuid(),
  numero              text unique,
  tipo_id             text not null references reclamo_tipos(id),
  estado              text not null default 'nuevo'
    check (estado in ('nuevo','documentacion_incompleta','en_proceso','enviado_aseguradora','aprobado','rechazado','pagado_cerrado')),
  poliza_numero       text not null default '',
  aseguradora         text not null default '',
  asegurado_nombre    text not null default '',
  asegurado_identidad text not null default '',
  afectado_nombre     text not null default '',
  datos_tipo          jsonb not null default '{}'::jsonb,
  sf_reclamo_id       text,
  sf_sync_estado      text not null default 'pendiente'
    check (sf_sync_estado in ('pendiente','sincronizado','error')),
  sf_sync_error       text,
  agente_email        text,
  creado_por_email    text not null default '',
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists idx_reclamos_tipo   on reclamos(tipo_id);
create index if not exists idx_reclamos_estado on reclamos(estado);

-- 3. Bitácora
create table if not exists reclamo_notas (
  id              uuid primary key default gen_random_uuid(),
  reclamo_id      uuid not null references reclamos(id) on delete cascade,
  autor_email     text not null default '',
  tipo            text not null default 'nota' check (tipo in ('nota','cambio_estado','sistema')),
  contenido       text not null default '',
  estado_anterior text,
  estado_nuevo    text,
  created_at      timestamptz not null default now()
);
create index if not exists idx_reclamo_notas_reclamo on reclamo_notas(reclamo_id);

-- 4. Numeración REC-YYYY-00001 (por año). Volumen bajo: se asume baja concurrencia.
create or replace function reclamos_set_numero() returns trigger as $$
declare
  y text := to_char(now(), 'YYYY');
  n int;
begin
  if new.numero is null then
    select coalesce(max((split_part(numero, '-', 3))::int), 0) + 1
      into n
      from reclamos
      where numero like 'REC-' || y || '-%';
    new.numero := 'REC-' || y || '-' || lpad(n::text, 5, '0');
  end if;
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_reclamos_numero on reclamos;
create trigger trg_reclamos_numero before insert on reclamos
  for each row execute function reclamos_set_numero();

-- 5. updated_at automático (reusa set_updated_at() de la migración init)
drop trigger if exists trg_reclamos_updated_at on reclamos;
create trigger trg_reclamos_updated_at before update on reclamos
  for each row execute function set_updated_at();

-- 6. RLS: activado sin políticas (solo service role accede, que ignora RLS)
alter table reclamo_tipos enable row level security;
alter table reclamos      enable row level security;
alter table reclamo_notas enable row level security;

grant all on reclamo_tipos, reclamos, reclamo_notas to service_role;
