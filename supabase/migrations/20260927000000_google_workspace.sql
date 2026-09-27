-- Google Workspace en IT Manager, Incremento 1.
-- Ver docs/superpowers/specs/2026-09-26-google-workspace-it-manager-design.md §4.2

create table if not exists google_tenants (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null unique references rrhh_empresas(id),
  dominio         text not null,
  admin_subject   text not null,
  ou_por_defecto  text not null default '/',
  activo          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table google_tenants is
  'Mapeo empresa -> tenant de Google Workspace. Una empresa sin fila acá simplemente no tiene la integración: no es un error.';
comment on column google_tenants.admin_subject is
  'Correo del admin que la service account se hace pasar en ese tenant. No es una credencial, pero sí el nivel de privilegio con el que actúa el portal.';

-- Cuentas que existen en Google y NO corresponden a un empleado a propósito:
-- buzones compartidos, cuentas de servicio, alias. Marcarlas las saca del panel.
create table if not exists google_cuentas_esperadas (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id),
  correo      text not null,
  motivo      text not null default '',
  actor_email text not null default '',
  created_at  timestamptz not null default now(),
  unique (empresa_id, correo)
);

create index if not exists idx_google_cuentas_esperadas_empresa
  on google_cuentas_esperadas (empresa_id);
