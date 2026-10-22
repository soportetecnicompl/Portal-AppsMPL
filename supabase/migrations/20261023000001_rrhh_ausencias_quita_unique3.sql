-- ============================================================
-- rrhh_ausencias: quita el unique viejo (employee_id, fecha, tipo)
-- ============================================================
-- Segundo paso de la unicidad de rrhh_ausencias (ver 20261023000000_rrhh_permisos_guiado.sql). Con el
-- unique de 3 columnas presente, dos diligencias de la misma persona el mismo día a distinta hora
-- chocan (23505) aunque el índice de 4 columnas las deje convivir. Este archivo lo quita; el índice
-- único rrhh_ausencias_una_por_dia_y_hora (employee_id, fecha, tipo, hora_desde) NULLS NOT DISTINCT
-- queda y sigue dejando UNA fila por persona, día y tipo en los tipos de día completo.
--
-- ORDEN DE DESPLIEGUE (no es opcional):
--   1. Correr 20261023000000_rrhh_permisos_guiado.sql y su verificador (ANTES de desplegar el PR 1).
--   2. Desplegar el PR 1: todos los upserts de rrhh_ausencias pasan a
--      onConflict 'employee_id,fecha,tipo,hora_desde'.
--   3. Recién entonces, DESPUÉS de desplegar ese código, correr ESTE archivo. Antes de eso el código
--      viejo hace on conflict (employee_id, fecha, tipo) y, sin este unique, falla con 42P10
--      ("there is no unique or exclusion constraint matching the ON CONFLICT specification"):
--      aprobar vacaciones, home office o incapacidades dejaría de funcionar.
--   4. Correr verificar-20261023-permisos.sql: el chequeo 17 tiene que decir OK (índice de 4
--      columnas presente y ningún unique de 3 columnas). Antes de este archivo dice FALLA a propósito.
-- Mientras no se corra, todo funciona salvo la segunda diligencia o salida del mismo día, que se
-- rechaza al aprobarla o registrarla.
--
-- Idempotente: se corre A MANO en el SQL Editor de Supabase, las veces que haga falta.

begin;

alter table rrhh_ausencias drop constraint if exists rrhh_ausencias_employee_id_fecha_tipo_key;

commit;
