-- ============================================================
-- RRHH — firma electrónica de documentos (onboarding)
-- ============================================================
-- Spec: docs/superpowers/specs/2026-12-04-firma-documentos-onboarding-design.md (§5)
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase. Después se corre
-- verificar-20261204-rrhh-firma.sql (todo tiene que decir OK).
-- PRECONDICIÓN: 20261204000000_rrhh_tareas_documento.sql aplicada (la clase 'firma' de las tareas).
--
-- Qué crea:
--   · rrhh_plantillas_firma   — los documentos que RRHH sube para firmar (PDF + su SHA-256).
--   · rrhh_solicitudes_firma  — «firmá este documento»: UN enlace por solicitud, de un solo uso. De
--                               la plantilla guarda una COPIA (nombre, ruta, hash, versión), así que
--                               reemplazar la plantilla después no cambia lo que se pidió firmar.
--   · rrhh_firmas             — la evidencia. INMUTABLE: ni UPDATE, ni DELETE, ni TRUNCATE.
--   · rrhh_firma_intentos     — contador por IP para limitar los intentos sobre el enlace público.
--   · bucket privado rrhh-firmas (plantillas, imágenes de firma y PDF firmados).
--   · rrhh_plantilla_tareas / rrhh_proceso_tareas.plantilla_firma_id: qué documento pide la tarea.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * token_hash guarda SOLO el SHA-256 del token (64 hex en minúscula). El token en claro viaja en el
--    enlace del correo y no se almacena: una fuga de la tabla no entrega enlaces utilizables.
--  * Una solicitud 'pendiente' por persona y tarea. Cuando la solicitud no cuelga de una tarea
--    (proceso_tarea_id nulo), la clave es la RUTA de la plantilla copiada: el mismo documento no se
--    pide dos veces a la misma persona, pero una versión nueva (ruta nueva) sí puede pedirse.
--    OJO: una solicitud vencida por fecha sigue 'pendiente' hasta que el código la pase a 'vencida'
--    y mientras tanto bloquea una nueva; es el código quien debe marcarla antes de reenviar.
--  * rrhh_solicitudes_firma.employee_id es `on delete restrict`: una persona con una firma
--    registrada no se borra en cascada, porque eso arrastraría la evidencia (que además es
--    inmutable y haría fallar el borrado a mitad de camino). Se resuelve a propósito, no por accidente.
--  * rrhh_firmas: el UPDATE/DELETE se corta con un trigger por fila y el TRUNCATE con uno por
--    sentencia. A service_role además se le quitan los permisos que no usa (update, delete,
--    truncate, trigger, references): el trigger es la red de seguridad, el revoke la primera línea.
--  * rrhh_firma_intentos NO lleva empresa_id: se indexa por IP, no por tenant (limita el endpoint
--    público antes de saber de qué empresa es el enlace). Solo service_role.
--  * El CHECK `clase <> 'firma' or plantilla_firma_id is not null` va en la plantilla de tareas y
--    NO en la tarea de proceso: una tarea ya creada conserva su copia aunque se borre la plantilla
--    (`on delete set null`). Se agrega validado: las filas existentes lo cumplen porque la clase
--    'firma' se admitió en 20261204000000 y ninguna pantalla pudo crear una todavía.

begin;

-- ── 1. Plantillas de firma ─────────────────────────────────────────────────
create table if not exists rrhh_plantillas_firma (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references rrhh_empresas(id),
  nombre       text not null check (btrim(nombre) <> ''),
  -- Ruta dentro del bucket rrhh-firmas. Única: dos filas no apuntan al mismo objeto.
  storage_path text not null unique,
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  version      integer not null default 1 check (version >= 1),
  activa       boolean not null default true,
  created_at   timestamptz not null default now(),

  constraint rrhh_plantillas_firma_version_uq unique (empresa_id, nombre, version)
);

create index if not exists rrhh_plantillas_firma_empresa_idx
  on rrhh_plantillas_firma (empresa_id, activa);

alter table rrhh_plantillas_firma enable row level security;
revoke all on rrhh_plantillas_firma from anon, authenticated;
grant all on rrhh_plantillas_firma to service_role;

-- ── 2. Solicitudes de firma ────────────────────────────────────────────────
create table if not exists rrhh_solicitudes_firma (
  id                     uuid primary key default gen_random_uuid(),
  empresa_id             uuid not null references rrhh_empresas(id),
  employee_id            uuid not null references employees(id) on delete restrict,

  -- Copia de la plantilla al momento de pedir la firma.
  plantilla_nombre       text not null,
  plantilla_storage_path text not null,
  plantilla_sha256       text not null check (plantilla_sha256 ~ '^[0-9a-f]{64}$'),
  plantilla_version      integer not null check (plantilla_version >= 1),

  -- Solo el hash del token; ver DECISIONES DE DISEÑO.
  token_hash             text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  estado                 text not null default 'pendiente'
    check (estado in ('pendiente', 'firmada', 'vencida', 'anulada')),
  caduca_el              timestamptz not null,

  -- La tarea de proceso que esta firma cumple. `set null`: borrar una tarea no borra la solicitud.
  proceso_tarea_id       uuid references rrhh_proceso_tareas(id) on delete set null,
  creada_por_email       text not null default '',
  created_at             timestamptz not null default now()
);

create index if not exists rrhh_solicitudes_firma_employee_idx
  on rrhh_solicitudes_firma (empresa_id, employee_id);

create index if not exists rrhh_solicitudes_firma_tarea_idx
  on rrhh_solicitudes_firma (proceso_tarea_id) where proceso_tarea_id is not null;

-- Una pendiente por persona y tarea (o por persona y documento si no hay tarea).
create unique index if not exists rrhh_solicitudes_firma_una_pendiente_uq
  on rrhh_solicitudes_firma (
    employee_id,
    coalesce(proceso_tarea_id::text, 'plantilla:' || plantilla_storage_path)
  )
  where estado = 'pendiente';

alter table rrhh_solicitudes_firma enable row level security;
revoke all on rrhh_solicitudes_firma from anon, authenticated;
grant all on rrhh_solicitudes_firma to service_role;

-- ── 3. Firmas (evidencia inmutable) ────────────────────────────────────────
create table if not exists rrhh_firmas (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references rrhh_empresas(id),
  -- Una solicitud se firma una sola vez.
  solicitud_id      uuid not null unique references rrhh_solicitudes_firma(id) on delete restrict,
  metodo            text not null check (metodo in ('dibujada', 'escrita')),
  nombre_firmante   text not null check (btrim(nombre_firmante) <> ''),
  imagen_firma_path text,
  sha256_original   text not null check (sha256_original ~ '^[0-9a-f]{64}$'),
  sha256_firmado    text not null check (sha256_firmado ~ '^[0-9a-f]{64}$'),
  ip                text not null,
  user_agent        text not null default '',
  firmado_el        timestamptz not null default now(),
  pdf_firmado_path  text not null unique,

  -- La firma dibujada es una imagen: sin ella no hay qué mostrar.
  constraint rrhh_firmas_dibujada_con_imagen
    check (metodo <> 'dibujada' or imagen_firma_path is not null)
);

create index if not exists rrhh_firmas_empresa_idx on rrhh_firmas (empresa_id);

-- Triggers de inmutabilidad: la evidencia no se corrige ni se borra, se anula la solicitud y se
-- pide otra firma.
create or replace function rrhh_firmas_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'rrhh_firmas es inmutable: no se permite % sobre la evidencia de firma', tg_op;
end;
$$;

drop trigger if exists rrhh_firmas_no_modificar on rrhh_firmas;
create trigger rrhh_firmas_no_modificar
  before update or delete on rrhh_firmas
  for each row execute function rrhh_firmas_inmutable();

drop trigger if exists rrhh_firmas_no_truncar on rrhh_firmas;
create trigger rrhh_firmas_no_truncar
  before truncate on rrhh_firmas
  for each statement execute function rrhh_firmas_inmutable();

alter table rrhh_firmas enable row level security;
revoke all on rrhh_firmas from anon, authenticated;
grant select, insert on rrhh_firmas to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que no se usan.
revoke update, delete, truncate, trigger, references on rrhh_firmas from service_role;

-- ── 4. Límite de intentos por IP ───────────────────────────────────────────
create table if not exists rrhh_firma_intentos (
  ip      text not null,
  ventana timestamptz not null,
  cuenta  integer not null default 0 check (cuenta >= 0),
  primary key (ip, ventana)
);

alter table rrhh_firma_intentos enable row level security;
revoke all on rrhh_firma_intentos from anon, authenticated;
grant all on rrhh_firma_intentos to service_role;

-- ── 5. Qué documento pide la tarea ─────────────────────────────────────────
alter table rrhh_plantilla_tareas
  add column if not exists plantilla_firma_id uuid references rrhh_plantillas_firma(id);

alter table rrhh_proceso_tareas
  add column if not exists plantilla_firma_id uuid references rrhh_plantillas_firma(id) on delete set null;

alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_firma_exige_plantilla;
alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_firma_exige_plantilla
  check (clase <> 'firma' or plantilla_firma_id is not null);

-- ── 6. Bucket privado ──────────────────────────────────────────────────────
-- Privado: contiene firmas manuscritas y documentos laborales firmados. 10 MB por archivo; solo PDF
-- (plantillas y PDF firmados) y PNG (imagen de la firma dibujada). El `on conflict` re-impone todo
-- si alguien lo cambió a mano en el panel.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rrhh-firmas', 'rrhh-firmas', false, 10485760, array['application/pdf', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['application/pdf', 'image/png'];

commit;
