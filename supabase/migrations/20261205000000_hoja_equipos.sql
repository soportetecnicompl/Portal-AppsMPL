-- ============================================================
-- Hoja de responsabilidad de equipos — condición, plantilla de texto y vínculo solicitud↔equipos
-- ============================================================
-- Spec: docs/superpowers/specs/2026-12-04-descargos-equipo-design.md (§5.1, §5.3, §5.5 y §6)
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES del deploy del código que lee
-- `assets.condicion`. Después se corre verificar-20261205-hoja-equipos.sql (todo tiene que decir OK).
-- PRECONDICIÓN: 20261204000001_rrhh_firma.sql aplicada (rrhh_solicitudes_firma).
--
-- Qué crea:
--   · assets.condicion              — estado físico del equipo (nueva, buena, usada, reacondicionada).
--                                     Nullable: los equipos existentes quedan en null («Sin especificar»);
--                                     no se inventa un valor.
--   · rrhh_plantillas_documento     — texto versionado de documentos generados por el portal. GLOBAL (sin
--                                     empresa_id), como rrhh_plantilla_tareas: una sola plantilla para todas
--                                     las empresas. Una versión nueva = insertar fila y desactivar la
--                                     anterior; nunca se hace UPDATE del `texto` de una versión usada.
--   · rrhh_solicitud_equipos        — qué equipos cubre cada solicitud de firma, con la foto de sus datos
--                                     (`datos jsonb`) tomada al pedir la firma.
--   · Siembra de la versión 1 de `hoja_responsabilidad_equipos` (texto de la empresa, spec §6).
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * Esta migración no envía correos ni dispara nada: solo crea estructura y siembra un texto.
--  * rrhh_solicitud_equipos.solicitud_id y asset_id son `on delete restrict`: ni una solicitud con
--    equipos ni un equipo que figura en una hoja se borran en cascada (la hoja firmada es evidencia).
--  * rrhh_solicitud_equipos entra al registro multiempresa (lib/empresas/tablas.ts) con empresa_id NOT NULL.
--  * El texto usa **…** para negrita y cinco marcadores: {{fecha}}, {{persona_nombre}}, {{empresa_nombre}},
--    {{departamento_cobro}} y {{equipos}}; párrafos separados por línea en blanco. {{encargado_nombre}}
--    también es un marcador válido, pero NO aparece en el texto: lo resuelve el generador del PDF para el
--    bloque de firmas. El título y las líneas de firma no van en el texto: el título es la columna
--    `titulo` y las firmas las maqueta el generador del PDF.

begin;

-- ── 1. Condición del equipo ────────────────────────────────────────────────
alter table assets
  add column if not exists condicion text;

alter table assets
  drop constraint if exists assets_condicion_check;
alter table assets
  add constraint assets_condicion_check
  check (condicion is null or condicion in ('nueva', 'buena', 'usada', 'reacondicionada'));

-- ── 2. Plantillas de texto de documentos ───────────────────────────────────
create table if not exists rrhh_plantillas_documento (
  id         uuid primary key default gen_random_uuid(),
  codigo     text not null check (btrim(codigo) <> ''),
  version    integer not null check (version >= 1),
  titulo     text not null check (btrim(titulo) <> ''),
  texto      text not null check (btrim(texto) <> ''),
  activa     boolean not null default true,
  created_at timestamptz not null default now(),

  constraint rrhh_plantillas_documento_version_uq unique (codigo, version)
);

-- Una sola versión activa por código.
create unique index if not exists rrhh_plantillas_documento_una_activa_uq
  on rrhh_plantillas_documento (codigo) where activa;

alter table rrhh_plantillas_documento enable row level security;
revoke all on rrhh_plantillas_documento from anon, authenticated;
grant all on rrhh_plantillas_documento to service_role;

-- ── 3. Equipos cubiertos por cada solicitud de firma ───────────────────────
create table if not exists rrhh_solicitud_equipos (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references rrhh_empresas(id),
  solicitud_id uuid not null references rrhh_solicitudes_firma(id) on delete restrict,
  asset_id     uuid not null references assets(id) on delete restrict,
  -- Foto de marca, modelo, serie, accesorios, condición, etiqueta y fecha de asignación al pedir la firma.
  datos        jsonb not null,

  constraint rrhh_solicitud_equipos_uq unique (solicitud_id, asset_id)
);

create index if not exists rrhh_solicitud_equipos_asset_idx
  on rrhh_solicitud_equipos (asset_id);
create index if not exists rrhh_solicitud_equipos_empresa_idx
  on rrhh_solicitud_equipos (empresa_id);

alter table rrhh_solicitud_equipos enable row level security;
revoke all on rrhh_solicitud_equipos from anon, authenticated;
grant all on rrhh_solicitud_equipos to service_role;

-- ── 4. Siembra: versión 1 de la hoja de responsabilidad ────────────────────
insert into rrhh_plantillas_documento (codigo, version, titulo, texto, activa)
values (
  'hoja_responsabilidad_equipos',
  1,
  'Hoja de Responsabilidad para la Entrega de Equipos de IT',
  $texto$Fecha: {{fecha}}

Yo, {{persona_nombre}}, empleado de **{{empresa_nombre}}**, reconozco que he recibido los siguientes equipos de IT en préstamo para uso exclusivo en actividades relacionadas con las responsabilidades laborales asignadas:

{{equipos}}

Entiendo y acepto que estos equipos son propiedad exclusiva de **{{empresa_nombre}}** y solo deben utilizarse para fines laborales autorizados. Además, reconozco que cualquier daño causado a estos equipos debido a un mal uso, negligencia o accidente mientras estén bajo mi custodia será mi responsabilidad.

En caso de que ocurra algún daño a los equipos mencionados anteriormente, entiendo que {{empresa_nombre}} se reserva el derecho de cobrar los costos asociados con la reparación o reemplazo de dichos equipos. Los costos de reparación o reemplazo serán determinados por **{{departamento_cobro}}** y se deducirán de mi salario o se cargarán a mi cuenta, según lo acordado por ambas partes.

Firmo este documento como prueba de que he recibido y comprendido mis responsabilidades con respecto al uso y cuidado de los equipos de IT de la empresa.$texto$,
  true
)
on conflict (codigo, version) do nothing;

commit;
