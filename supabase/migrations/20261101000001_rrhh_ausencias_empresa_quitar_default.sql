-- ============================================================
-- Multiempresa — Incremento 3, post-merge: quitar el default temporal de empresa_id
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, DESPUÉS de que el código del
-- Incremento 3 esté desplegado en producción — nunca antes ni junto con esa migración/ese deploy.
--
-- 20261101000000 (paso 6) le puso a las seis tablas un DEFAULT de `empresa_id` igual a la empresa
-- principal. Existió por una sola razón: esa migración corre ANTES del merge, así que entre su
-- `set not null` y el deploy del código nuevo, el que sirve tráfico es el código VIEJO —que no
-- escribe `empresa_id` en ninguna de las seis tablas— y toda alta de vacaciones, ausencias,
-- incapacidades, períodos, comentarios y avisos fallaría con `null value in column "empresa_id"
-- violates not-null constraint`. El default hace que esa ventana no exista.
--
-- Acá se quita, en el mismo momento exacto en que deja de hacer falta: el código nuevo ya es el
-- único sirviendo tráfico. A partir de este punto un insert sin `empresa_id` vuelve a fallar, que
-- es la garantía que el incremento existe para dar: la empresa la decide `clienteConAmbito` (que
-- la pone en cada insert), nunca un default de la base. Dejarlo puesto sería dejar abierta para
-- siempre la puerta que el NOT NULL vino a cerrar: una consulta nueva que se olvide de la empresa
-- no fallaría, escribiría en la principal en silencio.
--
-- Antes de correrla, hay un paso de control: correr verificar-20261101-rrhh-ausencias.sql OTRA VEZ,
-- DESPUÉS del deploy y ANTES de esta migración. Durante la ventana en que el código viejo sirvió
-- tráfico, el default pudo atribuir a la empresa principal filas de empleados de OTRA empresa. Los
-- chequeos #4 y #5 de ese verificador (FALLA) son el único control sobre eso. Si dan FALLA,
-- corregir esas filas antes de seguir — MIENTRAS NADIE SE HAYA TRASLADADO de empresa. Desde la primera
-- persona trasladada (Incremento 4) esos dos chequeos caducan y dan FALLA sobre datos sanos (la
-- historia se queda en la empresa donde ocurrió): ahí se QUITAN del verificador, no se tocan los
-- datos. Los comentarios «CADUCA» del verificador dicen lo mismo desde el otro lado.
--
-- `drop default` sobre una columna que no tiene default es un no-op silencioso en Postgres, así que
-- correrla DOS veces es seguro. Pero NO es segura sin haber corrido la primera: si la columna
-- empresa_id no existe (la migración 20261101000000 no corrió), el `alter table` aborta con
-- `column "empresa_id" of relation ... does not exist`, y por estar todo en una transacción no deja
-- nada a medias.

begin;

alter table rrhh_ausencias            alter column empresa_id drop default;
alter table rrhh_solicitudes          alter column empresa_id drop default;
alter table rrhh_incapacidades        alter column empresa_id drop default;
alter table rrhh_periodos_vacaciones  alter column empresa_id drop default;
alter table rrhh_comentarios          alter column empresa_id drop default;
alter table rrhh_avisos_enviados      alter column empresa_id drop default;

commit;

-- ──────────────────────────────────────────────────────────────
-- Verificación — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
--   select table_name, column_default from information_schema.columns
--    where table_schema = 'public' and column_name = 'empresa_id'
--      and table_name in ('rrhh_ausencias','rrhh_solicitudes','rrhh_incapacidades',
--                          'rrhh_periodos_vacaciones','rrhh_comentarios','rrhh_avisos_enviados')
--    order by 1;   -- las seis con column_default en null
--
-- Tras esta migración, el chequeo #8 de verificar-20261101-rrhh-ausencias.sql (el default
-- temporal) dice FALLA con 0 de 6, y es lo correcto en ese momento.
