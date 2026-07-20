CREATE SEQUENCE ticket_number_seq START 1000;

CREATE TABLE tickets (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  number      integer     NOT NULL DEFAULT nextval('ticket_number_seq'::regclass),
  title       text        NOT NULL DEFAULT '',
  description text        NOT NULL DEFAULT '',
  type        text        NOT NULL DEFAULT 'soporte'
    CHECK (type IN ('soporte','acceso','equipo','incidente')),
  status      text        NOT NULL DEFAULT 'abierto'
    CHECK (status IN ('abierto','en_progreso','pendiente','resuelto','cancelado','escalado')),
  priority    text        NOT NULL DEFAULT 'media'
    CHECK (priority IN ('baja','media','alta','critica')),
  employee_id uuid        REFERENCES employees(id) ON DELETE SET NULL,
  asset_id    uuid        REFERENCES assets(id)    ON DELETE SET NULL,
  license_id  uuid        REFERENCES licenses(id)  ON DELETE SET NULL,
  assigned_to text        NOT NULL DEFAULT '',
  created_by  text        NOT NULL DEFAULT '',
  notes       text        NOT NULL DEFAULT '',
  resolved_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ticket_comments (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id  uuid        NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author     text        NOT NULL DEFAULT '',
  message    text        NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_tickets_status   ON tickets(status);
CREATE INDEX idx_tickets_emp      ON tickets(employee_id) WHERE employee_id IS NOT NULL;
CREATE INDEX idx_tickets_asset    ON tickets(asset_id)    WHERE asset_id    IS NOT NULL;
CREATE INDEX idx_tickets_license  ON tickets(license_id)  WHERE license_id  IS NOT NULL;
CREATE INDEX idx_ticket_comments  ON ticket_comments(ticket_id);

GRANT ALL ON tickets, ticket_comments TO anon, authenticated, service_role;
GRANT ALL ON SEQUENCE ticket_number_seq TO anon, authenticated, service_role;
