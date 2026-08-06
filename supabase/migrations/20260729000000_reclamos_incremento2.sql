-- Reclamos — Incremento 2: fecha del gasto, adjuntos y historial de búsquedas.
-- Idempotente. Acceso solo por service role (RLS activado sin políticas).

-- 1. Fecha del gasto.
-- Nullable a propósito: los reclamos ya creados no la tienen y no se puede
-- inventar. La obligatoriedad se impone en el formulario (Zod), donde el
-- mensaje de error puede estar en español.
alter table reclamos add column if not exists fecha_gasto date;

create index if not exists idx_reclamos_fecha_gasto on reclamos(fecha_gasto);

-- 2. Adjuntos. Los archivos viven en el bucket; aquí solo los metadatos.
create table if not exists reclamo_adjuntos (
  id               uuid primary key default gen_random_uuid(),
  reclamo_id       uuid not null references reclamos(id) on delete cascade,
  storage_path     text not null unique,
  nombre_original  text not null,
  tipo_mime        text not null default '',
  tamano_bytes     bigint not null default 0,
  subido_por_email text not null default '',
  -- Por adjunto, para poder reintentar solo los que no llegaron a Drive
  sf_sync_estado   text not null default 'pendiente'
    check (sf_sync_estado in ('pendiente','sincronizado','error')),
  created_at       timestamptz not null default now()
);
create index if not exists idx_reclamo_adjuntos_reclamo on reclamo_adjuntos(reclamo_id);

-- 3. Historial de búsquedas por usuario.
-- El unique es lo que evita que se llene de repetidos: buscar diez veces al
-- mismo cliente deja una sola fila, con la fecha actualizada.
create table if not exists reclamo_busquedas (
  id             uuid primary key default gen_random_uuid(),
  usuario_email  text not null,
  identidad      text not null,
  nombre_titular text not null default '',
  polizas        int  not null default 0,
  created_at     timestamptz not null default now(),
  unique (usuario_email, identidad)
);
create index if not exists idx_reclamo_busquedas_usuario
  on reclamo_busquedas(usuario_email, created_at desc);

-- 4. RLS: activado sin políticas (solo service role accede, que ignora RLS)
alter table reclamo_adjuntos  enable row level security;
alter table reclamo_busquedas enable row level security;

grant all on reclamo_adjuntos, reclamo_busquedas to service_role;

-- 5. Bucket privado para los adjuntos. Son datos médicos: nada público.
insert into storage.buckets (id, name, public, file_size_limit)
values ('reclamos-adjuntos', 'reclamos-adjuntos', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;
