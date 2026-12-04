-- ============================================================
-- RRHH — firma electrónica: tipo de documento `descargo_firmado`
-- ============================================================
-- Spec: docs/superpowers/specs/2026-12-04-firma-documentos-onboarding-design.md (§5.3)
--
-- Idempotente. Se corre a mano en el SQL Editor. Sin esto, el insert del PDF firmado en
-- rrhh_documentos (tipo 'descargo_firmado') lo rechaza el CHECK y el documento firmado no aparece
-- en el expediente.
--
-- Mismo nombre de constraint que le puso Postgres (`rrhh_documentos_tipo_check`), como en
-- 20260824000000, para que el esquema sea idéntico por instalación limpia o por este ALTER.
--
-- ESPEJO: `TIPOS_DOCUMENTO` en lib/rrhh/documentos.ts tiene que decir exactamente lo mismo (hay una
-- prueba estructural en lib/rrhh/documentos.test.ts).
begin;

alter table rrhh_documentos drop constraint if exists rrhh_documentos_tipo_check;
alter table rrhh_documentos add constraint rrhh_documentos_tipo_check
  check (tipo in (
    'contrato', 'identidad', 'rtn', 'antecedentes', 'titulo', 'certificado',
    'examen_medico', 'carnet_ihss', 'licencia_conducir', 'constancia',
    'boleta_incapacidad', 'amonestacion', 'evaluacion', 'descargo_firmado', 'otro'
  ));

commit;
