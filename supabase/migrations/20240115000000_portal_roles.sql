CREATE TABLE portal_roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id   text NOT NULL,
  key         text NOT NULL,
  label       text NOT NULL,
  description text NOT NULL DEFAULT '',
  color       text NOT NULL DEFAULT 'gray',
  can_create  boolean NOT NULL DEFAULT false,
  can_edit    boolean NOT NULL DEFAULT false,
  can_delete  boolean NOT NULL DEFAULT false,
  can_ticket  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE(portal_id, key)
);

ALTER TABLE portal_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all" ON portal_roles FOR ALL USING (true) WITH CHECK (true);
GRANT ALL ON portal_roles TO anon, authenticated, service_role;

CREATE TRIGGER portal_roles_updated_at BEFORE UPDATE ON portal_roles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Roles por defecto para IT Manager
INSERT INTO portal_roles (portal_id, key, label, description, color, can_create, can_edit, can_delete, can_ticket) VALUES
  ('it-manager', 'admin',   'Administrador', 'Acceso total, puede eliminar cualquier registro',           'red',   true,  true,  true,  true),
  ('it-manager', 'tecnico', 'Técnico IT',    'Gestiona tickets, equipos y licencias. Sin eliminar.',      'blue',  true,  true,  false, true),
  ('it-manager', 'viewer',  'Solo lectura',  'Solo puede consultar información, sin realizar cambios.',   'gray',  false, false, false, false);
