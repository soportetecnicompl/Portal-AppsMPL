-- ============================================================
-- RRHH Incremento 0 (C) — los cinco roles del portal rrhh
-- ============================================================
-- Idempotente, con el patrón `insert ... select ... where not exists` de la Fase 0.
--
-- PRECONDICIÓN: la migración 20260821000000 (permisos) tiene que estar aplicada, y el código
-- de la pantalla de roles desplegado. Si se siembran los roles antes de que existan los
-- toggles, nacen con can_payroll = false sin forma de corregirlos desde la aplicación — que es
-- exactamente el bug de can_approve, repetido.
--
-- ── Por qué los created_at van EXPLÍCITOS y crecientes ──
-- getAllPortalRoles() ordena por (portal_id, created_at) y components/portal-admin/
-- users-view.tsx:132 asigna `roles.at(-1)` como rol por defecto al prender el toggle de acceso
-- de un usuario. Los seeds anteriores usan un INSERT multi-fila, donde now() es constante
-- dentro de la transacción: con created_at empatado el orden es INDETERMINADO en Postgres y
-- "el último rol" puede variar entre consultas.
--
-- Aquí 'colaborador' tiene el created_at MAYOR, así que un click otorga siempre el MÍNIMO
-- privilegio. Si quedara 'admin_rrhh' de última, un click daría acceso a la planilla y a los
-- salarios de toda la empresa.
--
-- ── Por qué las descripciones dicen si el rol ve compensación ──
-- app/portales/admin/usuarios/page.tsx:8-15 descarta TODAS las banderas de permiso y le deja
-- al super admin únicamente este texto como señal de lo que está otorgando.
--
-- ── Colores ──
-- Se respeta la convención de los seeds existentes: red = admin en los 4 portales,
-- blue = rol operativo, purple = aprobador (igual que el 'aprobador' de Órdenes de Trabajo,
-- porque la jefatura aprueba), gray = mínimo privilegio. amber estaba libre.
insert into portal_roles (
  portal_id, key, label, description, color,
  can_create, can_edit, can_delete, can_ticket,
  can_approve, can_payroll, can_see_compensation,
  created_at
)
select * from (values
  ('rrhh', 'admin_rrhh', 'Administrador RRHH',
   'Acceso total al modulo. Corre la planilla y ve la compensacion de toda la empresa.',
   'red',    true,  true,  true,  true,  true,  true,  true,
   '2026-08-21 00:00:01+00'::timestamptz),

  ('rrhh', 'analista_rrhh', 'Analista de RRHH',
   'Administra expedientes, vacaciones y ausencias de toda la empresa. Ve la compensacion pero no corre la planilla ni elimina registros.',
   'blue',   true,  true,  false, true,  false, false, true,
   '2026-08-21 00:00:02+00'::timestamptz),

  ('rrhh', 'auditor', 'Auditor',
   'Solo lectura sobre toda la empresa, incluida la compensacion. No modifica nada.',
   'amber',  false, false, false, false, false, false, true,
   '2026-08-21 00:00:03+00'::timestamptz),

  -- can_create = true: la jefatura registra la solicitud de alguien de su equipo que no tiene
  -- cuenta. Sin can_edit ni can_delete, y sin ver compensacion: es la fila que justifica que
  -- can_approve y can_see_compensation sean permisos separados.
  ('rrhh', 'jefatura', 'Jefatura',
   'Ve y aprueba solicitudes de su equipo, y puede registrarlas por ellos. NO ve la compensacion de nadie.',
   'purple', true,  false, false, false, true,  false, false,
   '2026-08-21 00:00:04+00'::timestamptz),

  -- can_see_compensation = true combinado con el alcance 'propio' significa exactamente "ve la
  -- suya y solo la suya". El permiso dice que columnas se leen; el alcance, de quien.
  -- Va de ULTIMO a proposito: es el rol que otorga un click en el toggle de acceso.
  ('rrhh', 'colaborador', 'Colaborador',
   'Consulta su propio expediente, su saldo de vacaciones y sus comprobantes de pago. Nada de otras personas.',
   'gray',   false, false, false, false, false, false, true,
   '2026-08-21 00:00:05+00'::timestamptz)
) as v(portal_id, key, label, description, color,
       can_create, can_edit, can_delete, can_ticket,
       can_approve, can_payroll, can_see_compensation, created_at)
where not exists (
  select 1 from portal_roles pr where pr.portal_id = v.portal_id and pr.key = v.key
);


-- ── Verificación: correr esto y confirmar el orden ──
--   select key, can_payroll, can_see_compensation, created_at
--   from portal_roles where portal_id = 'rrhh' order by created_at;
-- Esperado: 5 filas, 'colaborador' ÚLTIMA, created_at distintos y crecientes.
