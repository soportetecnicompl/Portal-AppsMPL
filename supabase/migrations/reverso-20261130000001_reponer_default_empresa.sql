-- ============================================================================
-- REVERSO de 20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql
-- ============================================================================
--
-- Esto NO es una migración: es el parche que se pega en el SQL Editor cuando hay que volver atrás
-- un deploy de producción. Por eso el nombre empieza con `reverso-` y no con un número: la CLI
-- aplica solo los archivos `NNNN_nombre.sql`, así que este queda fuera de toda corrida normal.
-- Mismo molde que `reverso-20261101000001_reponer_default_empresa.sql`.
--
-- ── Cuándo se pega ──
--
-- Cuando 20261130000001 ya se corrió (las cinco tablas sin default) y después hubo que volver el
-- deploy de Vercel a un commit ANTERIOR a C-B2/C-B3. Ese código no escribe `empresa_id` en los
-- inserts de desempeño ni de procesos, y la columna es NOT NULL sin default: falla toda evaluación
-- nueva, toda respuesta (del evaluador y de la autoevaluación), toda amonestación, todo proceso de
-- alta o baja y toda tarea de checklist con
--   null value in column "empresa_id" violates not-null constraint
--
-- No es una degradación: son las dos pantallas de Desempeño y de Procesos, caídas en silencio hasta
-- que alguien intenta crear algo. Sin un deploy revertido NO se pega: con el código nuevo
-- sirviendo tráfico el default no hace falta, y dejarlo puesto reabre la puerta que el NOT NULL
-- vino a cerrar (una consulta que se olvide de la empresa escribiría en la principal en silencio).
--
-- ── Qué hace ──
--
-- Repone el DEFAULT temporal que 20261130000001 quitó, apuntando a la empresa principal, para que
-- el código viejo pueda volver a escribir. El NOT NULL se queda: el default lo satisface. Es lo
-- mismo que hace el paso 7 de 20261130000000, sin correr esa migración entera (que además rehace
-- el backfill y los índices).
--
-- ── Qué NO arregla ──
--
-- Las filas que se escriban mientras el default esté puesto quedan atribuidas a la empresa
-- principal, aunque la persona sea de otra. Es el precio de seguir operando mientras se arregla el
-- deploy. Al volver adelante hay que, EN ESTE ORDEN:
--   1. desplegar otra vez el código de C-B2/C-B3;
--   2. correr la consulta de revisión de abajo y corregir a mano lo que dé distinto de cero (y, al
--      corregir un padre, también sus hijas),
--      MIENTRAS NADIE SE HAYA TRASLADADO de empresa (desde el primer traslado esos cruces
--      caducan, igual que los chequeos 4, 5 y 6 de verificar-20261130-rrhh-desempeno-procesos.sql);
--   3. volver a correr 20261130000001 (con su freno `app.pr2b_desplegado`).
--
-- Es idempotente: se puede correr dos veces sin daño. `set default` sobre un default ya puesto
-- lo reemplaza por el mismo valor.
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

  -- Un `DEFAULT` no admite subconsultas, así que el valor se lee arriba y se escribe como literal.
  foreach v_tabla in array array[
    'rrhh_evaluaciones', 'rrhh_evaluacion_respuestas', 'rrhh_amonestaciones',
    'rrhh_procesos', 'rrhh_proceso_tareas'
  ]
  loop
    execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal);
  end loop;

  raise notice 'Default repuesto en las cinco tablas de desempeno y procesos, apuntando a %', v_principal;
end $$;

commit;

-- ── Comprobación: las cinco tienen que decir que sí ──
select table_name, (column_default is not null) as tiene_default
  from information_schema.columns
 where table_schema = 'public' and column_name = 'empresa_id'
   and table_name in ('rrhh_evaluaciones', 'rrhh_evaluacion_respuestas', 'rrhh_amonestaciones',
                      'rrhh_procesos', 'rrhh_proceso_tareas')
 order by table_name;

-- ============================================================================
-- Consulta de revisión (SOLO LECTURA): qué quedó atribuido a la empresa equivocada
-- ============================================================================
-- Para correr DESPUÉS de volver a desplegar el código nuevo y ANTES de volver a quitar el default.
-- Cada fila cuenta los registros cuya empresa no coincide con la de su persona. Las respuestas y las
-- tareas no tienen persona propia: se comparan con la de su evaluación o su proceso, y TAMBIÉN con la
-- de su padre.
--
-- ── Por qué las hijas se miran contra la persona y no solo contra el padre ──
-- Con el default puesto, una evaluación que el código viejo creó para alguien de otra empresa cae en la
-- principal, y las respuestas que se le cuelgan después caen igual en la principal. Comparadas SOLO
-- con su padre dan "coincide" y la revisión las daba por buenas, aunque la persona sea de otra empresa
-- (ensayado en una base local el 2026-12-03: de cinco tablas mal atribuidas, la consulta anterior
-- detectaba tres). Pasando por el padre hasta la persona, se ven las cinco.
--
-- Todo en cero = la ventana no mezcló empresas. Distinto de cero = corregir esas filas a mano antes de
-- continuar, y **al corregir un padre, corregir también sus hijas** (las respuestas de la evaluación,
-- las tareas del proceso). El detalle sale cambiando `count(*)` por `x.id, x.empresa_id`.
select 'rrhh_evaluaciones' as tabla, count(*) as filas_con_empresa_distinta
  from rrhh_evaluaciones x join employees e on e.id = x.employee_id
 where x.empresa_id is distinct from e.empresa_id
union all
select 'rrhh_amonestaciones', count(*)
  from rrhh_amonestaciones x join employees e on e.id = x.employee_id
 where x.empresa_id is distinct from e.empresa_id
union all
select 'rrhh_procesos', count(*)
  from rrhh_procesos x join employees e on e.id = x.employee_id
 where x.empresa_id is distinct from e.empresa_id
union all
select 'rrhh_evaluacion_respuestas', count(*)
  from rrhh_evaluacion_respuestas x
  join rrhh_evaluaciones p on p.id = x.evaluacion_id
  join employees e on e.id = p.employee_id
 where x.empresa_id is distinct from e.empresa_id
    or x.empresa_id is distinct from p.empresa_id
union all
select 'rrhh_proceso_tareas', count(*)
  from rrhh_proceso_tareas x
  join rrhh_procesos p on p.id = x.proceso_id
  join employees e on e.id = p.employee_id
 where x.empresa_id is distinct from e.empresa_id
    or x.empresa_id is distinct from p.empresa_id
order by 1;
