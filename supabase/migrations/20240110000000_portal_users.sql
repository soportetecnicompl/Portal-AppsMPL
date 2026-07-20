-- Usuarios del portal (staff con acceso al sistema)
CREATE TABLE portal_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text UNIQUE NOT NULL,
  full_name     text NOT NULL DEFAULT '',
  is_super_admin boolean NOT NULL DEFAULT false,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- Acceso de cada usuario a portales específicos
CREATE TABLE user_portal_access (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES portal_users(id) ON DELETE CASCADE,
  portal_id  text NOT NULL,
  role       text NOT NULL DEFAULT 'viewer',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, portal_id)
);

ALTER TABLE portal_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_portal_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allow_all" ON portal_users FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "allow_all" ON user_portal_access FOR ALL USING (true) WITH CHECK (true);

GRANT ALL ON portal_users, user_portal_access TO anon, authenticated, service_role;

CREATE TRIGGER portal_users_updated_at BEFORE UPDATE ON portal_users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Super admin inicial
INSERT INTO portal_users (email, full_name, is_super_admin, active)
VALUES ('soportetecnico@mpl.hn', 'Soporte Técnico MPL', true, true)
ON CONFLICT (email) DO UPDATE SET is_super_admin = true;
