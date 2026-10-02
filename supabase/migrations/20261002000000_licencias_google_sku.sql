-- Enlace entre una licencia del portal y su SKU de Google.
-- Ver docs/superpowers/specs/2026-10-02-google-acciones-y-licencias-design.md §7.3

alter table licenses add column if not exists google_sku_id text;

comment on column licenses.google_sku_id is
  'SKU de Google Workspace al que corresponde esta licencia. NULL para proveedores que no son Google, que son la mayoría. El producto no se guarda: hoy siempre es Google-Apps.';

-- Índice PARCIAL: un unique común trataría a todos los NULL como colisión en algunos motores, y
-- acá la mayoría de los renglones van a ser nulos. Sin esta restricción, dos licencias de la misma
-- empresa podrían apuntar al mismo SKU y el conteo de asignadas se duplicaría contra un total
-- declarado que no se duplica.
create unique index if not exists licenses_google_sku_por_empresa
    on licenses (empresa_id, google_sku_id)
 where google_sku_id is not null;
