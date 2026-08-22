-- Id del registro Case en Salesforce (para el link directo de Lightning).
-- El case_number ("Reclamo 2026-...") ya vivía en sf_reclamo_id, pero el link
-- necesita el Id del registro (500...). Idempotente; ya aplicada en la nube
-- el 2026-08-21 vía SQL Editor.
alter table reclamos add column if not exists sf_case_id text;
