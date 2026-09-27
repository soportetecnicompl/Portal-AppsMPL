-- ============================================================
-- Multiempresa — Incremento 2, post-merge:
--   drop de licenses.company + drop del default temporal de empresa_id
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, DESPUÉS de que el código de la
-- Task 4 esté desplegado en producción — nunca antes ni junto con esa migración/ese deploy.
--
-- ── Por qué esta migración va SEPARADA de 20260911000000_multiempresa_it_manager.sql ──
--
-- Ese plan original tenía el `drop column licenses.company` como paso 8 de la migración de la
-- Task 3, junto con el resto del esquema de las seis tablas. El problema: `licenses.company`
-- sigue ESCRITA por `lib/it-manager/schemas.ts` (`licenciaCampos.company`, con default
-- 'MPL Asesores') hasta que el código de la Task 4 —que quita `company` del esquema, del tipo
-- `License` y de la interfaz, mostrando el nombre de la empresa en su lugar— esté DESPLEGADO.
--
-- Si el drop corriera en el mismo paso que el resto del esquema (como en la migración de la
-- Task 3), existiría una ventana entre que esa migración corre y que el código de la Task 4 se
-- despliega en la que crear o editar una licencia desde el portal fallaría contra la base con
-- "column company of relation licenses does not exist" — el mismo tipo de ventana de ruptura
-- que ya dejó marcada la Task 3 en su propio reporte, pero evitable de raíz: separando el drop en
-- su propia migración, se puede correr DESPUÉS del deploy en vez de tener que coordinar dos
-- pasos exactamente a la vez.
--
-- Orden real de despliegue:
--   1. Migración 20260911000000 (Task 3): agrega empresa_id a las seis tablas, backfill, DEFAULT
--      TEMPORAL a la empresa principal, NOT NULL, FK, índices, vista — YA CORRIÓ, y
--      licenses.company sigue existiendo a propósito.
--   1b. Migración 20260911000002: los RPC de onboarding/offboarding, junto con la 1.
--   2. Deploy del código de la Task 4: assets/licenses/license_assignments/activity_log migran
--      al cliente con ámbito, y `licenses.company` deja de escribirse (ni en el esquema zod, ni
--      en el tipo `License`, ni en la interfaz — se muestra el nombre de la empresa).
--   3. ESTA migración: recién acá se elimina la columna, porque ya no hay código desplegado que
--      la necesite — y se quita el default temporal de `empresa_id`, por el mismo motivo al
--      revés (ver el bloque de abajo).
--
-- `drop column if exists` la hace segura de re-correr, y segura incluso si alguien la corriera
-- por error antes del paso 2: no rompe nada que ya no dependa de la columna, y si algo SÍ
-- dependiera todavía, el error sería inmediato y en el paso equivocado del pipeline, no una fila
-- silenciosamente mal escrita.

-- ── La segunda mitad de esta migración: quitar el default temporal de empresa_id ──
--
-- 20260911000000 (paso 4b) le puso a las seis tablas un DEFAULT de `empresa_id` igual a la
-- empresa principal. El motivo está escrito ahí en detalle, y es simétrico al del drop de
-- `company`: esa migración corre ANTES del merge, así que entre su `set not null` y el deploy del
-- código nuevo, el que sirve tráfico es el código VIEJO —que no escribe `empresa_id` en ninguna
-- de las seis tablas— y toda alta de IT Manager (equipos, licencias, asignaciones, tickets,
-- comentarios) más cada renglón de bitácora fallaría con `null value in column "empresa_id"
-- violates not-null constraint`. El default hace que esa ventana no exista.
--
-- Acá se quita, y por eso vive en ESTA migración y no en otra: es el mismo momento exacto —el
-- código nuevo ya es el único sirviendo tráfico— y el mismo argumento. A partir de este punto un
-- insert sin `empresa_id` vuelve a fallar, que es la garantía que el incremento existe para dar:
-- la empresa la decide `clienteConAmbito` (que la pone en cada insert), nunca un default de la
-- base. Dejarlo puesto sería dejar abierta para siempre la puerta que el NOT NULL vino a cerrar:
-- una consulta nueva que se olvide de la empresa no fallaría, escribiría en MPL en silencio.
--
-- `drop default` sobre una columna sin default es un no-op silencioso en Postgres, así que esto
-- es idempotente y también es seguro si alguien corriera esta migración sin haber corrido el
-- paso 4b.

begin;

alter table licenses drop column if exists company;

alter table assets               alter column empresa_id drop default;
alter table licenses             alter column empresa_id drop default;
alter table tickets              alter column empresa_id drop default;
alter table activity_log         alter column empresa_id drop default;
alter table license_assignments  alter column empresa_id drop default;
alter table ticket_comments      alter column empresa_id drop default;

commit;

-- ──────────────────────────────────────────────────────────────
-- Verificación — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
--   select count(*) from information_schema.columns
--    where table_schema = 'public' and table_name = 'licenses' and column_name = 'company';
--     -- 0 (la columna ya no existe)
--
--   select count(*) from information_schema.columns
--    where table_schema = 'public' and column_name = 'empresa_id'
--      and column_default is not null
--      and table_name in ('assets','licenses','tickets','activity_log',
--                          'license_assignments','ticket_comments');
--     -- 0 (ninguna de las seis conserva el default temporal)
--
-- Y la prueba de comportamiento, la que de verdad importa (tiene que FALLAR):
--   insert into assets (brand) values ('Prueba sin empresa');
--     -- ERROR: null value in column "empresa_id" ... violates not-null constraint
