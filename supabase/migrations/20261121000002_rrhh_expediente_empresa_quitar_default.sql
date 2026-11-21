-- ============================================================
-- Multiempresa — Incremento 3, PR 2A post-merge: quitar el default temporal de empresa_id
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, DESPUÉS de que el código del PR 2A
-- esté desplegado en producción — nunca antes ni junto con esa migración/ese deploy.
--
-- 20261121000001 (paso 7) le puso a las cinco tablas del expediente un DEFAULT de `empresa_id`
-- igual a la empresa principal. Existió por una sola razón: esa migración corre ANTES del merge,
-- así que entre su `set not null` y el deploy del código nuevo, el que sirve tráfico es el código
-- VIEJO —que no escribe `empresa_id` en ninguna de las cinco— y toda alta de contrato, de
-- documento del expediente, de movimiento, de documento de contrato y de plantilla fallaría con
-- `null value in column "empresa_id" violates not-null constraint`. El default hace que esa
-- ventana no exista.
--
-- Acá se quita, en el mismo momento exacto en que deja de hacer falta: el código nuevo ya es el
-- único sirviendo tráfico. A partir de este punto un insert sin `empresa_id` vuelve a fallar, que
-- es la garantía que el PR existe para dar: la empresa la decide `clienteConAmbito` (que la pone
-- en cada insert), nunca un default de la base. Dejarlo puesto sería dejar abierta para siempre la
-- puerta que el NOT NULL vino a cerrar: una consulta nueva que se olvide de la empresa no
-- fallaría, escribiría en la principal en silencio.
--
-- ── El paso de control, que no es opcional ──
--
-- Antes de correrla: correr verificar-20261121-rrhh-expediente.sql OTRA VEZ, DESPUÉS del deploy y
-- ANTES de esta migración. Durante la ventana en que el código viejo sirvió tráfico, el default
-- pudo atribuir a la empresa principal filas de empleados de OTRA empresa. Los chequeos 3 y 4 de
-- ese verificador —la fila contra la empresa de su persona, y el documento contra la de su
-- contrato— son el único control sobre eso. Si dan FALLA, corregir esas filas antes de seguir,
-- MIENTRAS NADIE SE HAYA TRASLADADO de empresa. Desde la primera persona trasladada (Incremento 4)
-- esos dos chequeos caducan y darían FALLA sobre datos sanos, porque la historia se queda en la
-- empresa donde ocurrió: ahí se QUITAN del verificador, no se tocan los datos.
--
-- Y el chequeo 8 del verificador se da vuelta a propósito: antes de esta migración espera que el
-- default ESTÉ (OK), y después de correrla pasa a decir FALLA. Es lo correcto: su «FALLA» de
-- aquí en adelante es la prueba de que este archivo se corrió.
--
-- `drop default` sobre una columna que no tiene default es un no-op silencioso en Postgres, así
-- que correrla DOS veces es seguro. Pero NO es segura sin haber corrido la primera: si la columna
-- `empresa_id` no existe (20261121000001 no corrió), el `alter table` aborta con `column
-- "empresa_id" of relation ... does not exist`, y por estar todo en una transacción no deja nada
-- a medias.

begin;

alter table rrhh_contratos            alter column empresa_id drop default;
alter table rrhh_documentos           alter column empresa_id drop default;
alter table rrhh_movimientos          alter column empresa_id drop default;
alter table rrhh_contratos_documento  alter column empresa_id drop default;
alter table rrhh_plantillas_contrato  alter column empresa_id drop default;

commit;
