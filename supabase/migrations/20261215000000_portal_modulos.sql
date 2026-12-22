-- ──────────────────────────────────────────────────────────────────────────────
-- Habilitar y deshabilitar módulos del portal (Administración → Módulos)
-- ──────────────────────────────────────────────────────────────────────────────
--
-- Una fila por módulo CON UNA DECISIÓN. Un módulo sin fila está habilitado: la tabla puede estar
-- vacía y el portal se comporta exactamente como hoy. Solo se escribe cuando alguien enciende o
-- apaga un módulo desde Administración.
--
--   portal_id        el id del módulo en lib/portales.ts ('reclamos', 'rrhh', …). Sin FK a propósito:
--                    el catálogo de módulos vive en código, no en una tabla.
--   habilitado       false = el módulo no abre para nadie (tarjeta apagada, ruta y acciones cerradas).
--   actualizado_por  correo de quien lo cambió, para saber quién fue.
--   actualizado_el   cuándo.
--
-- Deshabilitar NO toca los datos del módulo ni los accesos de las personas: al volver a habilitarlo
-- todo está como se dejó.
--
-- Privilegios: igual que el resto de las tablas del portal. RLS activo, sin políticas, revoke a
-- anon/authenticated y grant a service_role (el servidor lee y escribe con la llave de servicio).

create table if not exists portal_modulos (
  portal_id       text primary key,
  habilitado      boolean not null default true,
  actualizado_por text,
  actualizado_el  timestamptz not null default now()
);

alter table portal_modulos enable row level security;
revoke all on portal_modulos from anon, authenticated;
grant all on portal_modulos to service_role;
