-- Agrega referencias de entidad al activity_log para historial por item
ALTER TABLE activity_log
  ADD COLUMN asset_id   uuid REFERENCES assets(id)   ON DELETE SET NULL,
  ADD COLUMN license_id uuid REFERENCES licenses(id) ON DELETE SET NULL;

CREATE INDEX idx_activity_asset   ON activity_log(asset_id)   WHERE asset_id   IS NOT NULL;
CREATE INDEX idx_activity_license ON activity_log(license_id) WHERE license_id IS NOT NULL;
CREATE INDEX idx_activity_emp     ON activity_log(employee_id) WHERE employee_id IS NOT NULL;
