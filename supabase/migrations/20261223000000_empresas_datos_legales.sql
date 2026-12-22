-- ============================================================
-- Empresas del grupo: datos legales y de contacto
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES de desplegar el código.
-- Verificador: verificar-20261223-empresas-datos-legales.sql.
--
-- Las empresas que ya existen quedan con los campos vacíos: es lo que la pantalla muestra como
-- «Pendiente de llenar».

begin;

alter table rrhh_empresas
  add column if not exists direccion text not null default '',
  add column if not exists ciudad text not null default '',
  add column if not exists telefono text not null default '',
  add column if not exists correo text not null default '',
  add column if not exists representante_nombre text not null default '',
  add column if not exists representante_identidad text not null default '',
  add column if not exists representante_cargo text not null default '';

commit;
