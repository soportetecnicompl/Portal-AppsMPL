-- ============================================================================
-- REVERSO de 20260911000001_multiempresa_drop_licenses_company.sql
-- ============================================================================
--
-- La trampa gemela de la de ausencias, y PEOR, porque tiene dos filos. Existe desde el 2026-09-11
-- y hasta el 2026-11-21 nadie la había escrito: `ROLLBACK.md` describía solo la mitad del peligro.
--
-- Esto NO es una migración: la CLI aplica solo los archivos `NNNN_nombre.sql`, así que un nombre
-- que empieza con `reverso-` queda fuera de toda corrida normal. Se pega a mano, y solo para
-- volver atrás un deploy.
--
-- ── Cuándo se pega ──
--
-- Cuando se revirtió el deploy de Vercel a un commit ANTERIOR al del Incremento 2 de multiempresa.
--
-- ── Los dos filos ──
--
-- 1. `empresa_id` quedó NOT NULL y sin default en las seis tablas de IT Manager. El código viejo
--    no la escribe, así que falla toda alta de equipo, licencia, asignación, ticket y comentario,
--    más cada renglón de bitácora:
--      null value in column "empresa_id" violates not-null constraint
--
-- 2. `licenses.company` se BORRÓ. El código anterior a ese deploy la escribe (`licenciaCampos` en
--    lib/it-manager/schemas.ts), así que además falla con
--      column "company" of relation "licenses" does not exist
--    Un reverso que solo repusiera los defaults NO arregla esto. Por eso la columna va acá.
--
-- ── Qué NO recupera ──
--
-- Los valores que `company` tenía antes del drop. Esa columna se borró y sus datos se fueron con
-- ella. Al reponerla, las filas existentes toman el default `'MPL Asesores'`, que es lo que la
-- columna tenía desde 20240101000000_init.sql. Para un rollback de emergencia alcanza —el código
-- viejo vuelve a poder escribir— pero si alguna licencia tenía otra razón social, se perdió.
--
-- Igual que el otro reverso: las filas creadas con el default puesto quedan atribuidas a la
-- empresa principal aunque no le correspondan, y hay que revisarlas al volver adelante.
--
-- Es idempotente: se puede correr dos veces sin daño.
-- ============================================================================

begin;

-- Filo 2: la columna que el código viejo escribe.
alter table licenses add column if not exists company text default 'MPL Asesores';

-- Filo 1: el default temporal en las seis tablas.
do $$
declare
  v_principal uuid;
  v_tabla     text;
begin
  select id into v_principal
    from rrhh_empresas
   where es_principal
   order by nombre
   limit 1;

  if v_principal is null then
    raise exception 'No hay ninguna empresa con es_principal: no se puede reponer el default de empresa_id.';
  end if;

  foreach v_tabla in array array[
    'assets', 'licenses', 'tickets', 'activity_log', 'license_assignments', 'ticket_comments'
  ]
  loop
    execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal);
  end loop;

  raise notice 'Default repuesto en las seis tablas de IT Manager, apuntando a %', v_principal;
end $$;

commit;

-- Comprobación: las seis con default, y la columna de vuelta.
select table_name, (column_default is not null) as tiene_default
  from information_schema.columns
 where table_schema = 'public' and column_name = 'empresa_id'
   and table_name in ('assets', 'licenses', 'tickets', 'activity_log',
                      'license_assignments', 'ticket_comments')
 order by table_name;

select count(*) as licenses_company_repuesta
  from information_schema.columns
 where table_schema = 'public' and table_name = 'licenses' and column_name = 'company';
