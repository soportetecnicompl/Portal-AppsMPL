-- ============================================================
-- rrhh_ausencias: quita el unique viejo (employee_id, fecha, tipo)
-- ============================================================
-- Segundo paso de la unicidad de rrhh_ausencias (ver 20261023000000_rrhh_permisos_guiado.sql). Con el
-- unique de 3 columnas presente, dos diligencias de la misma persona el mismo día a distinta hora
-- chocan (23505) aunque el índice de 4 columnas las deje convivir. Este archivo lo quita; el índice
-- único rrhh_ausencias_una_por_dia_y_hora (employee_id, fecha, tipo, hora_desde) NULLS NOT DISTINCT
-- queda y sigue dejando UNA fila por persona, día y tipo en los tipos de día completo.
--
-- ESTE ARCHIVO NO se corre con el PR 1. Corre con el despliegue del PR 2, que es el primero con
-- pantallas que crean diligencias y salidas por trabajo (sin ellas nadie pide la segunda del día).
--
-- ORDEN DE DESPLIEGUE (no es opcional):
--   1. Correr 20261023000000_rrhh_permisos_guiado.sql y su verificador: filas 1 a 17 (17a) OK, ANTES
--      de desplegar el PR 1.
--   2. Desplegar el PR 1: todos los upserts de rrhh_ausencias pasan a
--      onConflict 'employee_id,fecha,tipo,hora_desde'.
--   3. Con el despliegue del PR 2, DESPUÉS de desplegar ese código, correr ESTE archivo. Antes de eso
--      el código viejo hace on conflict (employee_id, fecha, tipo) y, sin este unique, falla con 42P10
--      ("there is no unique or exclusion constraint matching the ON CONFLICT specification"):
--      aprobar vacaciones, home office o incapacidades dejaría de funcionar.
--   4. Correr verificar-20261023-permisos.sql: las 18 filas OK (la 18, 17b: ningún unique de 3
--      columnas). Antes de este archivo la 18 dice FALLA a propósito.
-- Mientras no se corra, todo funciona salvo la segunda diligencia o salida del mismo día, que se
-- rechaza al aprobarla o registrarla.
--
-- SIN VUELTA ATRÁS DE CÓDIGO: una vez corrido, NO se hace rollback de código a una versión anterior
-- al PR 1 sin antes recrear el unique de 3 columnas (alter table rrhh_ausencias add constraint
-- rrhh_ausencias_employee_id_fecha_tipo_key unique (employee_id, fecha, tipo), después de quitar los
-- duplicados por hora): ese código hace on conflict de 3 columnas y fallaría con 42P10.
--
-- Idempotente: se corre A MANO en el SQL Editor de Supabase, las veces que haga falta.

begin;

alter table rrhh_ausencias drop constraint if exists rrhh_ausencias_employee_id_fecha_tipo_key;

commit;
