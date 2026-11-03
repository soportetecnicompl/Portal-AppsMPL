-- ============================================================
-- Multiempresa — Incremento 3, Task 1 (empresa_id en las tablas de ausencias de RRHH)
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- Molde: 20260911000000_multiempresa_it_manager.sql (el mismo incremento, para IT Manager).
--
-- Esta migración SOLO pone esquema: columna, backfill, NOT NULL, default temporal e índice. Ninguna
-- consulta de la app se toca acá. Es esperado que, apenas corra, el guardián de
-- lib/empresas/tablas.test.ts marque infracciones sobre lib/rrhh: consultan estas seis tablas sin
-- `aplicarAmbito` todavía.
--
-- Las seis tablas:
--   con persona:  rrhh_ausencias, rrhh_solicitudes, rrhh_incapacidades,
--                 rrhh_periodos_vacaciones, rrhh_avisos_enviados   (employee_id -> employees)
--   sin persona:  rrhh_comentarios   (cuelga de una solicitud, una incapacidad o un trámite)
--
-- A diferencia de IT Manager, acá el backfill NO va todo a la empresa principal: estas tablas
-- tienen una persona, y la persona tiene empresa. La empresa de la fila es la del empleado. Eso es
-- más preciso, pero abre un camino que puede fallar (empleado sin empresa, fila que apunta a un
-- empleado que ya no existe), y por eso el paso 4 es un preflight.
--
-- Todo el script va en una transacción: si el preflight aborta, la base queda EXACTAMENTE como
-- estaba. Descubrirlo en el `set not null` la dejaría con las columnas agregadas y a medias.
--
-- Orden (importa, hay dependencias):
--   1. empresa_id nullable en las seis
--   2. Backfill de las cinco con persona, desde employees
--   3. Backfill de rrhh_comentarios, desde su padre
--   4. Preflight: nada puede quedar en null antes del NOT NULL
--   5. set not null en las seis
--   6. Default TEMPORAL a la empresa principal en las seis
--   7. Índice por empresa_id en las seis
--
-- El default del paso 6 lo quita 20261101000001_rrhh_ausencias_empresa_quitar_default.sql,
-- DESPUÉS del deploy. Verificador: verificar-20261101-rrhh-ausencias.sql.
--
-- NO VOLVER A CORRER esta migración después de la de quitar el default, SALVO para un rollback del
-- deploy. Aunque es idempotente, el paso 6 REINSTALA el default: el NOT NULL sigue vigente (el default
-- llena la columna), pero un insert sin empresa_id deja de fallar y escribe en la principal en
-- silencio. Si se corrió por error, o para repetir el paso 1 con el código nuevo sirviendo, correr de
-- nuevo la de quitar el default justo después.
--
-- La excepción es el rollback: pasado el paso de quitar el default, revertir el deploy deja al código
-- VIEJO (que no escribe empresa_id) sin poder dar de alta nada. Ahí se corre ESTA migración ANTES de
-- revertir, para reponer el default, y la de quitar el default se vuelve a correr recién cuando el
-- código nuevo está de vuelta (y tras el verificador). Toma ACCESS EXCLUSIVE sobre las seis tablas
-- unos segundos, también en ese caso. Ver PENDIENTES.md, «El orden de despliegue».

begin;

-- ──────────────────────────────────────────────────────────────
-- 1. empresa_id en las seis, nullable todavía
-- ──────────────────────────────────────────────────────────────
-- `on delete restrict` desde que nace la columna (columnas NUEVAS, pueden declararse ya con la
-- restricción correcta): borrar una empresa que tiene ausencias falla diciendo la verdad, en vez
-- de intentar escribir null en una columna que un paso más abajo es NOT NULL.
alter table rrhh_ausencias
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_solicitudes
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_incapacidades
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_periodos_vacaciones
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_comentarios
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_avisos_enviados
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;


-- ──────────────────────────────────────────────────────────────
-- 2. Backfill de las cinco con persona: la empresa del empleado
-- ──────────────────────────────────────────────────────────────
-- `and t.empresa_id is null` hace que una segunda corrida no pise lo ya puesto. Una fila cuyo
-- employee_id no existe en employees, o cuyo empleado no tiene empresa, no entra al `from`/queda
-- en null: la agarra el preflight.
update rrhh_ausencias t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

-- ── rrhh_solicitudes y rrhh_periodos_vacaciones: se deshabilita su trigger de updated_at ──
--
-- Las dos tienen un trigger `before update` (rrhh_solicitudes_updated_at y rrhh_periodos_updated_at,
-- 20260822000003_rrhh_vacaciones.sql) que ejecuta set_updated_at() SIN condición: cualquier update,
-- aunque solo toque empresa_id, deja `updated_at = now()`. Sin este paréntesis, este backfill
-- dejaría TODAS las solicitudes y TODOS los períodos con fecha de hoy.
--
-- Eso tiene consecuencia real: barrerSolicitudesSinEventos (lib/rrhh/permisos-guiado/eventos-server.ts)
-- barre las solicitudes guiadas aprobadas o registradas con `updated_at` dentro de los últimos 14
-- días y les manda a crear su evento de Google Calendar. Con el `updated_at` pisado, solicitudes
-- viejas entrarían en esa ventana y generarían eventos o avisos que nadie pidió.
--
-- El backfill no es un cambio de negocio y no debe parecer una modificación reciente. Por eso, y
-- solo para estas dos tablas, el trigger se deshabilita y se rehabilita dentro de la misma
-- transacción (si algo aborta, el ROLLBACK lo deja habilitado: el DDL es transaccional).
--
-- Las otras cuatro NO lo necesitan, verificado en las migraciones: rrhh_incapacidades,
-- rrhh_comentarios y rrhh_avisos_enviados no tienen ningún trigger, y el único de rrhh_ausencias
-- (rrhh_ausencias_tramite_guard, 20261015000000_rrhh_tramites.sql) solo actúa si cambian tramite_id,
-- employee_id, fecha, tipo u origen: un update que solo toca empresa_id no entra en ninguna de sus
-- condiciones.
alter table rrhh_solicitudes disable trigger rrhh_solicitudes_updated_at;

update rrhh_solicitudes t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

alter table rrhh_solicitudes enable trigger rrhh_solicitudes_updated_at;

update rrhh_incapacidades t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

-- Mismo motivo que arriba (trigger rrhh_periodos_updated_at): el backfill no toca `updated_at`.
alter table rrhh_periodos_vacaciones disable trigger rrhh_periodos_updated_at;

update rrhh_periodos_vacaciones t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

alter table rrhh_periodos_vacaciones enable trigger rrhh_periodos_updated_at;

update rrhh_avisos_enviados t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;


-- ──────────────────────────────────────────────────────────────
-- 3. Backfill de rrhh_comentarios: la empresa de su padre
-- ──────────────────────────────────────────────────────────────
-- Un comentario no tiene persona: cuelga de una solicitud, de una incapacidad O de un trámite (el
-- CHECK rrhh_comentarios_un_solo_dueno garantiza que exactamente UNA de las tres está puesta; eran
-- dos hasta 20261015000000_rrhh_tramites.sql, que sumó `tramite_id` como tercer dueño). Se
-- backfillea desde el padre que venga con valor, así que son tres updates, uno por padre. Los dos
-- primeros van DESPUÉS del paso 2 porque su padre tiene que tener ya el empresa_id puesto; el de
-- trámites no depende de él: `rrhh_tramites.empresa_id` es NOT NULL desde que nace la tabla.
update rrhh_comentarios c
   set empresa_id = s.empresa_id
  from rrhh_solicitudes s
 where s.id = c.solicitud_id
   and c.empresa_id is null;

update rrhh_comentarios c
   set empresa_id = i.empresa_id
  from rrhh_incapacidades i
 where i.id = c.incapacidad_id
   and c.empresa_id is null;

update rrhh_comentarios c
   set empresa_id = t.empresa_id
  from rrhh_tramites t
 where t.id = c.tramite_id
   and c.empresa_id is null;


-- ──────────────────────────────────────────────────────────────
-- 4. Preflight antes del NOT NULL
-- ──────────────────────────────────────────────────────────────
-- Cuenta lo que quedó en null por tabla y, si hay algo, aborta con los conteos. Como todo el
-- script está en una transacción, abortar acá deja la base intacta. También comprueba que exista
-- la empresa principal: el default del paso 6 la necesita, y descubrir que falta DESPUÉS del
-- `set not null` sería dejar el script a medias.
--
-- Causas típicas de un null: un employee_id que ya no existe en employees (el cascade debería
-- impedirlo, pero la tabla vieja pudo nacer antes que la FK), o un empleado sin empresa_id.
do $$
declare
  v_principal uuid;
  v_n         bigint;
  v_tabla     text;
  v_reporte   text := '';
begin
  select id into v_principal
    from rrhh_empresas
   where es_principal
   order by nombre
   limit 1;

  if v_principal is null then
    raise exception
      'No hay ninguna empresa con es_principal en rrhh_empresas: el default temporal del paso 6 no tiene a donde apuntar. Carga la empresa principal y volve a correr esta migracion (es idempotente).';
  end if;

  foreach v_tabla in array array[
    'rrhh_ausencias', 'rrhh_solicitudes', 'rrhh_incapacidades',
    'rrhh_periodos_vacaciones', 'rrhh_comentarios', 'rrhh_avisos_enviados'
  ]
  loop
    execute format('select count(*) from %I where empresa_id is null', v_tabla) into v_n;
    if v_n > 0 then
      v_reporte := v_reporte || format(E'\n  %s: %s fila(s) sin empresa', v_tabla, v_n);
    end if;
  end loop;

  if v_reporte <> '' then
    raise exception
      E'No se puede poner empresa_id en NOT NULL: quedaron filas sin empresa tras el backfill.%\nRevisa que cada employee_id exista en employees y que ese empleado tenga empresa_id; los comentarios sin padre con empresa tambien cuentan. No se cambio nada (la transaccion se revierte).',
      v_reporte;
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 5. set not null en las seis
-- ──────────────────────────────────────────────────────────────
-- Una fila sin empresa es una fila que ningún filtro alcanza y que por lo tanto nadie ve nunca.
alter table rrhh_ausencias            alter column empresa_id set not null;
alter table rrhh_solicitudes          alter column empresa_id set not null;
alter table rrhh_incapacidades        alter column empresa_id set not null;
alter table rrhh_periodos_vacaciones  alter column empresa_id set not null;
alter table rrhh_comentarios          alter column empresa_id set not null;
alter table rrhh_avisos_enviados      alter column empresa_id set not null;


-- ──────────────────────────────────────────────────────────────
-- 6. Default TEMPORAL a la empresa principal en las seis
-- ──────────────────────────────────────────────────────────────
-- ── El problema que resuelve ──
--
-- Esta migración corre ANTES del merge. Cuando el paso 5 pone `empresa_id` en NOT NULL, el código
-- que sirve tráfico es todavía el VIEJO, y el viejo no manda `empresa_id` en NINGUNA de las seis
-- tablas. Desde ese momento hasta que el deploy nuevo es el único sirviendo, toda solicitud de
-- vacaciones, ausencia, incapacidad, período, comentario y aviso fallaría con `null value in
-- column "empresa_id" violates not-null constraint`. En el Incremento 2 la falta de este default
-- fue un hallazgo Critical de la revisión final.
--
-- ── Por qué la empresa principal ──
--
-- Es la empresa a la que el código viejo atribuiría todo igual: hasta que el código nuevo decida
-- la empresa con `clienteConAmbito`, no hay otra forma de saberla. Y hoy es correcta: las otras
-- empresas del grupo no tienen empleados, así que no pueden tener filas de estas tablas.
--
-- ── Por qué un DO y no `set default (select ...)` ──
--
-- Postgres NO admite una subconsulta en un DEFAULT ("cannot use subquery in DEFAULT expression"),
-- así que el default tiene que ser un literal. Se lee el id acá y se pega con `format('%L')`.
--
-- Lo quita 20261101000001_rrhh_ausencias_empresa_quitar_default.sql, DESPUÉS del deploy: a partir
-- de ahí un insert sin `empresa_id` vuelve a fallar, que es la garantía que este incremento existe
-- para dar. Dejarlo puesto sería dejar abierta para siempre la puerta que el NOT NULL vino a
-- cerrar: una consulta nueva que se olvide de la empresa no fallaría, escribiría en MPL en
-- silencio.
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

  -- El preflight ya lo comprobó; esto cubre que alguien reordene los pasos.
  if v_principal is null then
    raise exception 'No hay ninguna empresa con es_principal: no se puede poner el default temporal de empresa_id.';
  end if;

  foreach v_tabla in array array[
    'rrhh_ausencias', 'rrhh_solicitudes', 'rrhh_incapacidades',
    'rrhh_periodos_vacaciones', 'rrhh_comentarios', 'rrhh_avisos_enviados'
  ]
  loop
    execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal);
  end loop;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 7. Índice por empresa_id en las seis
-- ──────────────────────────────────────────────────────────────
-- Las consultas del Incremento 3 van a filtrar por esta columna.
create index if not exists rrhh_ausencias_empresa_idx           on rrhh_ausencias (empresa_id);
create index if not exists rrhh_solicitudes_empresa_idx         on rrhh_solicitudes (empresa_id);
create index if not exists rrhh_incapacidades_empresa_idx       on rrhh_incapacidades (empresa_id);
create index if not exists rrhh_periodos_vacaciones_empresa_idx on rrhh_periodos_vacaciones (empresa_id);
create index if not exists rrhh_comentarios_empresa_idx         on rrhh_comentarios (empresa_id);
create index if not exists rrhh_avisos_enviados_empresa_idx     on rrhh_avisos_enviados (empresa_id);

commit;

-- ──────────────────────────────────────────────────────────────
-- Verificaciones — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
-- Ver supabase/migrations/verificar-20261101-rrhh-ausencias.sql (la versión en tabla).
