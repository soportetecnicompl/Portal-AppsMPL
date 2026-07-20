-- Fase 0 / Fase 1 — Migración para Reclamos, Pólizas, Órdenes de Trabajo y Portal Cliente
-- Ejecutar en el SQL Editor de Supabase del proyecto de Portal-AppsMPL.
-- Idempotente: usa "if not exists" / "on conflict do nothing" para poder correrla más de una vez sin error.

-- ──────────────────────────────────────────────────────────────
-- 1. Extender portal_roles con can_approve (para Órdenes de Trabajo)
-- ──────────────────────────────────────────────────────────────
alter table portal_roles
  add column if not exists can_approve boolean not null default false;

-- ──────────────────────────────────────────────────────────────
-- 2. Seed de roles para los 3 portales nuevos del Hub interno
-- ──────────────────────────────────────────────────────────────
-- Se usa "insert ... select ... where not exists" en vez de "on conflict" porque no se puede
-- confirmar desde aquí el nombre exacto de la constraint única de portal_roles. Este patrón
-- es seguro sin importar cómo esté definida esa constraint, y sigue siendo repetible.
insert into portal_roles (portal_id, key, label, description, color, can_create, can_edit, can_delete, can_ticket, can_approve)
select * from (values
  ('reclamos', 'admin',  'Administrador', 'Acceso total, puede eliminar registros',            'red',   true,  true,  true,  false, false),
  ('reclamos', 'agente', 'Agente',        'Crea y edita reclamos, no elimina',                   'blue',  true,  true,  false, false, false),
  ('reclamos', 'viewer', 'Solo lectura',  'Solo puede consultar información',                    'gray',  false, false, false, false, false),

  ('polizas',  'admin',  'Administrador', 'Acceso total, puede eliminar registros',              'red',   true,  true,  true,  false, false),
  ('polizas',  'agente', 'Agente',        'Ve y edita pólizas de sus clientes, no elimina',       'green', true,  true,  false, false, false),
  ('polizas',  'viewer', 'Solo lectura',  'Solo puede consultar información',                    'gray',  false, false, false, false, false),

  ('ordenes-trabajo', 'admin',       'Administrador',        'Acceso total',                                                    'red',    true, true,  true,  false, true),
  ('ordenes-trabajo', 'aprobador',   'Aprobador/Supervisor', 'Aprueba la conversión de la OT a Endoso, Renovación o Póliza',     'purple', true, true,  false, false, true),
  ('ordenes-trabajo', 'gestor',      'Gestor/Tramitador',    'Trabaja la cola, solicita documentos, avanza el estado',           'blue',   true, true,  false, false, false),
  ('ordenes-trabajo', 'solicitante', 'Solicitante',          'Crea la OT y ve solo las suyas',                                   'gray',   true, false, false, false, false)
) as v(portal_id, key, label, description, color, can_create, can_edit, can_delete, can_ticket, can_approve)
where not exists (
  select 1 from portal_roles pr where pr.portal_id = v.portal_id and pr.key = v.key
);

-- ──────────────────────────────────────────────────────────────
-- 3. Catálogo de tipos de endoso (usado dentro de Órdenes de Trabajo)
-- ──────────────────────────────────────────────────────────────
create table if not exists tipo_endoso (
  id                     uuid primary key default gen_random_uuid(),
  nombre                 text not null unique,
  requiere_aprobacion    boolean not null default true,
  rol_minimo_aprobacion  text not null default 'gestor' check (rol_minimo_aprobacion in ('gestor', 'aprobador', 'admin')),
  activo                 boolean not null default true,
  created_at             timestamptz not null default now()
);

insert into tipo_endoso (nombre, requiere_aprobacion, rol_minimo_aprobacion) values
  ('Actualización de datos personales', false, 'gestor'),
  ('Inclusión de dependiente',          true,  'gestor'),
  ('Exclusión de dependiente',          true,  'aprobador'),
  ('Cambio de cobertura',               true,  'aprobador'),
  ('Cambio de beneficiario',            true,  'aprobador'),
  ('Cancelación de póliza',             true,  'admin')
on conflict (nombre) do nothing;

-- ──────────────────────────────────────────────────────────────
-- 4. Usuarios del Portal Cliente (identidad separada del Hub interno)
-- ──────────────────────────────────────────────────────────────
create table if not exists usuarios (
  id                uuid primary key references auth.users(id) on delete cascade,
  email             text not null unique,
  nombre_completo   text not null,
  identidad         text unique,
  telefono          text,
  sf_account_id     text,
  estado            text not null default 'pendiente' check (estado in ('pendiente', 'verificado', 'bloqueado')),
  rol               text not null default 'titular' check (rol in ('titular', 'dependiente', 'gestor_corporativo')),
  canal_preferido   text not null default 'email' check (canal_preferido in ('email', 'whatsapp', 'ambos')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  last_login        timestamptz
);

alter table usuarios enable row level security;

-- CREATE POLICY no soporta "if not exists" en Postgres, por eso se hace drop+create para que sea repetible
drop policy if exists "usuarios_ven_su_perfil" on usuarios;
create policy "usuarios_ven_su_perfil" on usuarios
  for select using (auth.uid() = id);

drop policy if exists "usuarios_editan_su_perfil" on usuarios;
create policy "usuarios_editan_su_perfil" on usuarios
  for update using (auth.uid() = id)
  with check (
    auth.uid() = id
    and rol    = (select rol    from usuarios where id = auth.uid())
    and estado = (select estado from usuarios where id = auth.uid())
  );

-- ──────────────────────────────────────────────────────────────
-- 5. Adjuntos temporales (comprobantes / documentos antes de subir a Salesforce o Drive)
-- ──────────────────────────────────────────────────────────────
create table if not exists adjuntos_temporales (
  id            uuid primary key default gen_random_uuid(),
  modulo        text not null check (modulo in ('reclamo', 'orden_trabajo')),
  registro_ref  text,  -- Id de Salesforce una vez creado el registro final
  archivo_url   text not null,
  estado        text not null default 'pendiente' check (estado in ('pendiente', 'subido', 'fallido')),
  created_at    timestamptz not null default now()
);

-- ──────────────────────────────────────────────────────────────
-- 6. Auditoría (todas las acciones sensibles del portal)
-- ──────────────────────────────────────────────────────────────
create table if not exists audit_log (
  id            uuid primary key default gen_random_uuid(),
  usuario_email text not null,
  modulo        text not null check (modulo in ('reclamos', 'polizas', 'endosos', 'ordenes_trabajo', 'cobros')),
  accion        text not null,
  registro_ref  text,
  metadata      jsonb,
  created_at    timestamptz not null default now()
);
