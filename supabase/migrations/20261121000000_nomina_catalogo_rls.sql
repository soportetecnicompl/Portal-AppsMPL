-- ============================================================
-- Migración correctiva: RLS, revoke y grant para las cuatro tablas del catálogo de nómina
-- ============================================================
--
-- ── Qué pasó ──
--
-- `20260918000000_nomina_catalogo_conceptos.sql` creó `rrhh_conceptos`, `rrhh_concepto_bases`,
-- `rrhh_concepto_tramos` y `rrhh_concepto_escalas` SIN las tres sentencias que todas las demás
-- tablas de este repositorio traen desde la auditoría del 2026-08-20:
--
--     alter table <t> enable row level security;
--     revoke all on <t> from anon, authenticated;
--     grant  ... on <t> to service_role;
--
-- Son las ÚNICAS cuatro tablas creadas después de esa auditoría que no las traen; se comprobó
-- tabla por tabla sobre las 62 migraciones. Y el defecto no fue un descuido al escribir SQL: el
-- plan del 2026-09-18 dictó un SQL incompleto en su Task 1 y nadie lo notó en el merge. Por eso
-- esta migración viene con un guardián estructural al lado (`lib/empresas/rls-tablas-nuevas.test.ts`):
-- la próxima tabla huérfana se tiene que ver el día que se escribe, no dieciocho meses después.
--
-- ── Por qué esto NO es una puerta abierta hoy ──
--
-- Conviene decirlo con precisión, porque exagerar un hallazgo hace que el siguiente no se crea.
-- La llave `anon` —la que viaja al navegador— NO llega hoy a estas cuatro tablas: el
-- `alter default privileges ... revoke` de `20260820000000_seguridad_revocar_anon.sql` (líneas
-- 44-46) cerró el camino para los objetos FUTUROS, y estas cuatro son futuras respecto de esa
-- migración. Además están vacías y ningún código las consulta todavía.
--
-- Lo que esto cierra es la defensa en profundidad, y el escenario concreto es este: el día que
-- alguien vuelva a otorgar privilegios por defecto, o que una restauración de respaldo reponga los
-- grants de `20240102000000_grants.sql` (que abre con `grant all on all tables in schema public to
-- anon, authenticated, service_role`), estas cuatro tablas nacen legibles con la clave que viaja
-- al navegador. Y son las que van a guardar las tasas, los tramos del ISR y las escalas de cada
-- empresa.
--
-- ── Por qué el grant es acotado y no `grant all` ──
--
-- El repositorio tiene el patrón en dos formas. La vieja (`20260927000000_google_workspace.sql`)
-- da `grant all`. La vigente desde Trámites (`20261023000000_rrhh_permisos_guiado.sql`, líneas
-- 172-176) da solo los cuatro verbos que el servidor usa y le QUITA a `service_role` los tres que
-- no: `truncate`, `trigger` y `references`. Se usa la vigente, que es la de las once tablas más
-- nuevas. Concretamente: si el Plan 2 nunca necesita TRUNCATE sobre el catálogo, dárselo es
-- conceder el borrado masivo del catálogo de conceptos de TODAS las empresas a una sola llamada
-- mal escrita.
--
-- ── Idempotente, y ruidosa si falta el cimiento ──
--
-- Las dieciséis sentencias se pueden correr las veces que haga falta. Lo que NO es silencioso es
-- el caso de que `20260918000000` no haya corrido: el bloque de abajo LANZA en vez de no hacer
-- nada. Un `if exists` mudo sería exactamente el fallo silencioso que este repositorio prohíbe —
-- la migración diría «listo» sin haber protegido nada.

do $$
begin
  if to_regclass('public.rrhh_conceptos') is null
     or to_regclass('public.rrhh_concepto_bases') is null
     or to_regclass('public.rrhh_concepto_tramos') is null
     or to_regclass('public.rrhh_concepto_escalas') is null
  then
    raise exception 'Faltan tablas del catálogo de nómina: corré primero 20260918000000_nomina_catalogo_conceptos.sql';
  end if;
end $$;


-- ── 1. rrhh_conceptos ──────────────────────────────────────────────────────────
alter table rrhh_conceptos enable row level security;
revoke all on rrhh_conceptos from anon, authenticated;
grant select, insert, update, delete on rrhh_conceptos to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke truncate, trigger, references on rrhh_conceptos from service_role;

-- ── 2. rrhh_concepto_bases ─────────────────────────────────────────────────────
alter table rrhh_concepto_bases enable row level security;
revoke all on rrhh_concepto_bases from anon, authenticated;
grant select, insert, update, delete on rrhh_concepto_bases to service_role;
revoke truncate, trigger, references on rrhh_concepto_bases from service_role;

-- ── 3. rrhh_concepto_tramos ────────────────────────────────────────────────────
alter table rrhh_concepto_tramos enable row level security;
revoke all on rrhh_concepto_tramos from anon, authenticated;
grant select, insert, update, delete on rrhh_concepto_tramos to service_role;
revoke truncate, trigger, references on rrhh_concepto_tramos from service_role;

-- ── 4. rrhh_concepto_escalas ───────────────────────────────────────────────────
alter table rrhh_concepto_escalas enable row level security;
revoke all on rrhh_concepto_escalas from anon, authenticated;
grant select, insert, update, delete on rrhh_concepto_escalas to service_role;
revoke truncate, trigger, references on rrhh_concepto_escalas from service_role;

-- Cero políticas de RLS, a propósito: igual que las otras 50 tablas del esquema. Con RLS encendida
-- y sin políticas, NADIE entra salvo quien se salta RLS, que es exactamente la service role key del
-- servidor. Las políticas no son el filtro de este portal — el ámbito y el alcance viven en
-- TypeScript (lib/empresas/cliente.ts) — y escribirlas acá daría la impresión contraria.
