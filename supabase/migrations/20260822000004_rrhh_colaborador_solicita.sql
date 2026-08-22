-- ============================================================
-- RRHH Incremento 2 — el colaborador puede solicitar
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- ── Por qué va en una migración nueva y no se edita el seed ──
-- 20260821000002_rrhh_roles.sql YA está aplicada en la nube. Editarla no cambiaría nada allá y
-- haría que el archivo mienta sobre el estado de cualquier entorno donde ya corrió. Un archivo de
-- migración aplicado es un registro de lo que pasó, no un documento vivo.
--
-- ── La decisión ──
-- El colaborador puede solicitar sus propias vacaciones y permisos, Y RRHH puede registrarlos por
-- él. Las dos vías, no una: hay gente que va a usar el portal y gente que va a pedirlo de palabra.
--
-- can_create no gatea ninguna otra escritura del módulo — todas las acciones existentes de
-- catálogos, expediente, documentos y detalle exigen can_edit, que el colaborador no tiene. Así
-- que este cambio habilita exactamente una cosa: crear solicitudes.
--
-- Lo que NO habilita, y conviene decirlo: aprobar. Eso es can_approve, y la máquina de estados
-- añade una regla que ningún permiso puede saltarse — nadie aprueba su propia solicitud, ni
-- siquiera un administrador. Eso es control interno, no un permiso.
update portal_roles
set can_create = true
where portal_id = 'rrhh' and key = 'colaborador' and can_create = false;

-- La descripción también cambia: es el único texto que el super admin lee al otorgar el acceso.
update portal_roles
set description = 'Consulta su propio expediente, su saldo de vacaciones y sus comprobantes de pago, y solicita sus vacaciones y permisos. Nada de otras personas.'
where portal_id = 'rrhh' and key = 'colaborador';


-- ── Verificación ──
--   select key, can_create, can_approve from portal_roles
--   where portal_id = 'rrhh' order by created_at;
-- Esperado: colaborador con can_create = true y can_approve = false.
