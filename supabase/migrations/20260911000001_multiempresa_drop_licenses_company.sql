-- ============================================================
-- Multiempresa — Incremento 2, Task 4 (drop de licenses.company)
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
--   1. Migración 20260911000000 (Task 3): agrega empresa_id a las seis tablas, backfill, NOT
--      NULL, FK, índices, vista — YA CORRIÓ, y licenses.company sigue existiendo a propósito.
--   2. Deploy del código de la Task 4: assets/licenses/license_assignments/activity_log migran
--      al cliente con ámbito, y `licenses.company` deja de escribirse (ni en el esquema zod, ni
--      en el tipo `License`, ni en la interfaz — se muestra el nombre de la empresa).
--   3. ESTA migración: recién acá se elimina la columna, porque ya no hay código desplegado que
--      la necesite.
--
-- `drop column if exists` la hace segura de re-correr, y segura incluso si alguien la corriera
-- por error antes del paso 2: no rompe nada que ya no dependa de la columna, y si algo SÍ
-- dependiera todavía, el error sería inmediato y en el paso equivocado del pipeline, no una fila
-- silenciosamente mal escrita.

begin;

alter table licenses drop column if exists company;

commit;

-- ──────────────────────────────────────────────────────────────
-- Verificación — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
--   select count(*) from information_schema.columns
--    where table_schema = 'public' and table_name = 'licenses' and column_name = 'company';
--     -- 0 (la columna ya no existe)
