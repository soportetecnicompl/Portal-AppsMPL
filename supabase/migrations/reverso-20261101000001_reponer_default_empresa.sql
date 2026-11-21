-- ============================================================================
-- REVERSO de 20261101000001_rrhh_ausencias_empresa_quitar_default.sql
-- ============================================================================
--
-- Esto NO es una migración: es el parche que se pega en el SQL Editor cuando hay que volver atrás
-- un deploy de producción. Por eso el nombre empieza con `reverso-` y no con un número: la CLI
-- aplica solo los archivos `NNNN_nombre.sql`, así que este queda fuera de toda corrida normal.
--
-- ── Cuándo se pega ──
--
-- Cuando se revirtió el deploy de Vercel a un commit ANTERIOR a f054108 (2026-11-02). Ese código
-- no escribe `empresa_id`, y la columna es NOT NULL sin default: toda alta de vacaciones,
-- ausencia, incapacidad, período, comentario y aviso falla con
--   null value in column "empresa_id" violates not-null constraint
--
-- No es una degradación: es el módulo de ausencias de RRHH entero, caído, en silencio hasta que
-- alguien intenta crear algo.
--
-- ── Qué hace ──
--
-- Repone el DEFAULT temporal que 20261101000001 quitó, apuntando a la empresa principal, para que
-- el código viejo pueda volver a escribir. El NOT NULL se queda: el default lo satisface.
--
-- ── Qué NO arregla ──
--
-- Las filas que se escriban mientras el default esté puesto quedan atribuidas a la empresa
-- principal, aunque la persona sea de otra. Eso es exactamente la puerta que el NOT NULL vino a
-- cerrar, y es el precio de seguir operando mientras se arregla el deploy. Al volver adelante hay
-- que correr otra vez 20261101000001 Y revisar a mano lo que se creó en esa ventana:
--
--   select a.id, a.employee_id, a.empresa_id, e.empresa_id as empresa_de_la_persona
--     from rrhh_ausencias a join employees e on e.id = a.employee_id
--    where a.empresa_id is distinct from e.empresa_id;
--
-- (y lo mismo para las otras cinco tablas).
--
-- Es idempotente: se puede correr dos veces sin daño.
-- ============================================================================

begin;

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
    'rrhh_ausencias', 'rrhh_solicitudes', 'rrhh_incapacidades',
    'rrhh_periodos_vacaciones', 'rrhh_comentarios', 'rrhh_avisos_enviados'
  ]
  loop
    execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal);
  end loop;

  raise notice 'Default repuesto en las seis tablas de ausencias, apuntando a %', v_principal;
end $$;

commit;

-- Comprobación: las seis tienen que decir que sí.
select table_name, (column_default is not null) as tiene_default
  from information_schema.columns
 where table_schema = 'public' and column_name = 'empresa_id'
   and table_name in ('rrhh_ausencias', 'rrhh_solicitudes', 'rrhh_incapacidades',
                      'rrhh_periodos_vacaciones', 'rrhh_comentarios', 'rrhh_avisos_enviados')
 order by table_name;
