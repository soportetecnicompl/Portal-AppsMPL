-- Sello del correo de bienvenida.
--
-- Solo sirve para que la pantalla de usuarios distinga "nunca se le envió" de
-- "reenviar", y para saber cuándo salió. No es un permiso: no bloquea el acceso
-- ni el reenvío. Nullable a propósito — todos los usuarios que ya existen se
-- dieron de alta antes de que hubiera correo, y ponerles una fecha falsa haría
-- creer que ya se les avisó.
ALTER TABLE portal_users
  ADD COLUMN IF NOT EXISTS welcome_sent_at timestamptz;
