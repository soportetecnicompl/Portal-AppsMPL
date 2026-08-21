-- ============================================================
-- RRHH Incremento 0 (A) — permisos nuevos en portal_roles
-- ============================================================
-- Idempotente: se puede correr más de una vez sin error.
-- Se corre a mano en el SQL Editor de Supabase (no hay CI que aplique migraciones).
--
-- can_approve se re-agrega A PROPÓSITO. La migración 20260707_fase0 ya la agregó, pero
-- PENDIENTES.md dice que esa migración está aplicada solo en el stack local y que falta
-- confirmar que corrió en la Supabase de la nube. `add column if not exists` es gratis y
-- elimina la dependencia entre las dos migraciones.
alter table portal_roles
  add column if not exists can_approve boolean not null default false;

-- "Puede editar" y "puede ver sueldos" son cosas distintas: por eso son DOS columnas y no una.
--
-- can_see_compensation habilita ver la compensación DE OTROS. Ver la propia no depende de este
-- permiso sino del alcance: es can_see_compensation = true con alcance 'propio', que es lo que
-- tiene el rol colaborador.
--
-- can_payroll habilita correr la planilla, que incluye generar el archivo bancario. Va aparte
-- porque el TXT de dispersión lleva el monto por trabajador sí o sí.
alter table portal_roles
  add column if not exists can_payroll          boolean not null default false,
  add column if not exists can_see_compensation boolean not null default false;
