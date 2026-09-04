-- ──────────────────────────────────────────────────────────────────────────────
-- Autoservicio del expediente: quién lo tocó por última vez
-- ──────────────────────────────────────────────────────────────────────────────
--
-- Hasta acá, `rrhh_expediente` sólo lo escribía RRHH, así que "quién cambió esto" tenía una sola
-- respuesta posible y no hacía falta guardarla. Con el autoservicio deja de ser cierto: el
-- colaborador pasa a escribir su teléfono, su dirección y su contacto de emergencia.
--
-- Esta columna responde exactamente una pregunta: **quién guardó por última vez este expediente**.
-- No es una bitácora por campo y no hay que leerla como si lo fuera — para eso está
-- `rrhh_movimientos`, donde van los hechos del expediente laboral (un traslado, un aumento, un
-- cambio de jefatura). Un cambio de dirección no es un hecho laboral, y meterlo ahí llenaría la
-- trayectoria de renglones que tapan los que importan.
--
-- Se guarda el CORREO y no un id: es lo que el resto del módulo ya usa como identidad de quien
-- escribe (`registrado_por_email` en rrhh_movimientos, `registrado_por_email` en rrhh_ausencias),
-- y sobrevive a que la persona salga del padrón.
--
-- Idempotente: se puede volver a correr.

alter table rrhh_expediente
  add column if not exists actualizado_por_email text not null default '';

comment on column rrhh_expediente.actualizado_por_email is
  'Correo de quien guardó por última vez. Puede ser el propio colaborador: desde el autoservicio '
  'escribe su teléfono, su dirección y su contacto de emergencia. Los identificadores con los que '
  'se le paga (identidad, RTN, IHSS, RAP) y la fecha de nacimiento siguen siendo sólo de RRHH.';


-- ──────────────────────────────────────────────────────────────
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) La columna existe y no admite nulos:
--
--   select column_name, data_type, is_nullable, column_default
--     from information_schema.columns
--    where table_name = 'rrhh_expediente' and column_name = 'actualizado_por_email';
--
--   Esperado: text | NO | ''::text
--
-- 2) Los expedientes que ya existían quedan con cadena vacía, que se lee como "no se sabe":
--
--   select count(*) filter (where actualizado_por_email = '') as sin_registro,
--          count(*) as total
--     from rrhh_expediente;
