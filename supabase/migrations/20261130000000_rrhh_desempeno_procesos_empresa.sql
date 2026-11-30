-- ============================================================
-- Multiempresa — Incremento 3, PR 2B (empresa_id en desempeño y procesos)
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES del merge del PR 2B.
--
-- Molde: 20261121000001_rrhh_expediente_empresa.sql (el mismo incremento, PR 2A). Mismo orden,
-- mismo preflight, mismo default temporal, mismo paréntesis alrededor de los triggers.
--
-- Esta migración SOLO pone esquema: columna, backfill, NOT NULL, default temporal e índice.
-- Ninguna consulta de la app se toca acá. Es esperado que, apenas corra, las 33 consultas de estas
-- cinco tablas sigan sin `clienteConAmbito`: las migran C-B2 (20) y C-B3 (13), y mientras tanto sus
-- siete archivos tienen una exención TEMPORAL declarada en `lib/empresas/tablas.ts` con el campo
-- `hasta`, que dice qué tarea la quita.
--
-- ── Por qué este PR, y qué se ve hoy sin él ──
--
-- Son las dos pantallas que el hallazgo H1 dice que se ven navegando: /portales/rrhh/desempeno y
-- /portales/rrhh/procesos. Con alcance `todos` en una sola empresa muestran al grupo entero: las
-- evaluaciones de desempeño de gente de otra empresa, con su calificación y su plan de acción, y
-- las amonestaciones, con su motivo. No es un matiz de arquitectura, es lo que ve un analista de
-- RRHH de AISA al abrir la pantalla.
--
-- ── Las CINCO tablas ──
--
--   con persona:  rrhh_evaluaciones, rrhh_amonestaciones, rrhh_procesos  (employee_id -> employees)
--   derivadas:    rrhh_evaluacion_respuestas  (evaluacion_id -> rrhh_evaluaciones)
--                 rrhh_proceso_tareas         (proceso_id    -> rrhh_procesos)
--
-- Las dos derivadas reciben columna PROPIA en vez de filtrarse por el id ya filtrado de su padre.
-- Es la misma decisión que tomó el Incremento 2 con `license_assignments` y `ticket_comments`, y
-- está escrita en `lib/empresas/tablas.ts`: el grupo «derivadas» se disolvió porque cada camino
-- especial es un lugar más por donde un dato se escapa sin que el guardián lo note, y la única
-- fuga que llegó a `main` en este proyecto salió de una tabla sin `empresa_id` propia.
--
-- ── Las DOS tablas que NO entran, y conviene decir por qué ──
--
-- `rrhh_competencias` y `rrhh_plantilla_tareas` son CATÁLOGOS, no filas sobre una persona, y se
-- quedan globales en este PR. Pero no son un caso cerrado, y hay un precedente exacto en contra:
-- `rrhh_plantillas_contrato` también era un catálogo global y el PR 2A le dio `empresa_id`, porque
-- una plantilla de contrato lleva el membrete y la razón social de UNA empresa. Acá:
--
--   · `rrhh_competencias` tiene un único GLOBAL sobre el nombre de las generales
--     (`rrhh_competencias_general_unica`), que es exactamente la forma del
--     `rrhh_plantillas_contrato_nombre_uq` que el PR 2A tuvo que cambiar: con él, si MPL define la
--     competencia «Puntualidad», AISA no puede tener la suya. Y las que cuelgan de un puesto
--     (`puesto_id -> rrhh_puestos`) ya son de una empresa por transitividad, sin que nada lo diga.
--   · `rrhh_plantilla_tareas` es la checklist de onboarding, sembrada igual para todos.
--
-- Hoy lo que se ve de las dos son nombres de catálogo, no datos de una persona. Se deja escrito en
-- PENDIENTES.md con su consecuencia en vez de resolverlo de paso: agregar la columna después es
-- barato, quitarla después de un backfill en producción no lo es.
--
-- ── Qué triggers se apagan, y por qué son DOS y no cinco ──
--
-- `set_updated_at()` (20240101000000_init.sql:105-108) hace `new.updated_at = now()` SIN condición.
-- De estas cinco tablas, solo DOS lo llevan, y se apagan alrededor de su backfill:
--
--   rrhh_procesos_updated_at, rrhh_proceso_tareas_updated_at
--
-- Las otras tres no lo necesitan, y está MEDIDO contra un Postgres 16 con las 65 migraciones
-- anteriores corridas desde cero, no deducido de leer los archivos:
--
--   · `rrhh_amonestaciones` y `rrhh_evaluacion_respuestas` no tienen columna `updated_at`.
--   · `rrhh_evaluaciones` SÍ la tiene, y NO tiene trigger: la escribe la aplicación a mano
--     (`lib/rrhh/desempeno-actions.ts:219` y `:279`). Un `update` que solo toca `empresa_id` no la
--     mueve. Que la columna exista sin trigger es una asimetría preexistente con el resto del
--     módulo, y queda anotada en PENDIENTES.md; acá lo que importa es que el backfill no la pisa.
--
-- ── Qué índices únicos NO se tocan, y por qué ninguno ──
--
-- A diferencia del PR 2A, acá no hay ningún único global que haya que volver por empresa. Los
-- cuatro que existen ya son correctos, y meterles `empresa_id` los AFLOJARÍA:
--
--   · `rrhh_procesos_uno_abierto (employee_id, tipo) where estado in (abierto, bloqueado)`: es por
--     PERSONA, y una persona está en UNA empresa. Agregarle `empresa_id` permitiría dos procesos
--     abiertos de la misma persona en empresas distintas, que son dos semáforos contradictorios de
--     la misma cosa. Es el mismo razonamiento que dejó `rrhh_contratos_uno_vigente` sin tocar.
--   · `rrhh_evaluaciones (employee_id, periodo)`: igual, por persona.
--   · `rrhh_evaluacion_respuestas_uq (evaluacion_id, competencia_nombre, origen)`: por el padre.
--     OJO al leer el plan: dice «el unique (evaluacion_id, competencia_nombre)», que es como nació
--     en 20260824000001; `20260909000000_rrhh_autoevaluacion.sql` lo reemplazó por el de tres
--     columnas al abrir la autoevaluación. El de dos ya no existe.
--   · `rrhh_proceso_tareas (proceso_id, clave)`: por el padre.
--
-- ── La transacción ──
--
-- Todo el script va en una. Si el preflight aborta, la base queda EXACTAMENTE como estaba;
-- descubrirlo en el `set not null` la dejaría con las columnas agregadas y a medias. El DDL es
-- transaccional en Postgres, así que un rollback también devuelve los triggers a habilitados.
--
-- Orden (importa, hay dependencias):
--   1. empresa_id nullable en las cinco
--   2. Backfill de las tres con persona, desde employees
--   3. Backfill de rrhh_evaluacion_respuestas, desde su evaluación (DESPUÉS del paso 2)
--   4. Backfill de rrhh_proceso_tareas, desde su proceso (DESPUÉS del paso 2)
--   5. Preflight: nada puede quedar en null antes del NOT NULL
--   6. set not null en las cinco
--   7. Default TEMPORAL a la empresa principal en las cinco
--   8. Índices por empresa_id
--
-- El default del paso 7 lo quita 20261130000001_rrhh_desempeno_procesos_empresa_quitar_default.sql,
-- DESPUÉS del deploy. Verificador: verificar-20261130-rrhh-desempeno-procesos.sql.
--
-- NO VOLVER A CORRER esta migración después de la de quitar el default, SALVO para un rollback del
-- deploy. Aunque es idempotente, el paso 7 REINSTALA el default: el NOT NULL sigue vigente, pero un
-- insert sin empresa_id deja de fallar y escribe en la principal en silencio. Vale la misma
-- excepción que en el PR 1 y el PR 2A: ante un rollback se corre ESTA antes de revertir, para
-- reponer el default, y la de quitarlo se vuelve a correr cuando el código nuevo está de vuelta.
-- Ver ROLLBACK.md.
--
-- ── Por qué el nombre dice 20261130 y el plan decía 20261122 ──
--
-- Dos razones, y la segunda es la que obliga. (1) La fecha del archivo es la fecha en que se
-- escribió, y se escribió el 2026-11-30. (2) El plan maestro ya reserva `20261122000000` para otra
-- migración distinta, la de los parámetros de maternidad de la tarea G8: dos archivos con la misma
-- versión rompen la CLI de Supabase, que usa la versión como llave primaria de
-- `supabase_migrations.schema_migrations`. Lo dice la cabecera de `scripts/pruebas/db.mjs`.

begin;

-- ──────────────────────────────────────────────────────────────
-- 1. empresa_id en las cinco, nullable todavía
-- ──────────────────────────────────────────────────────────────
-- `on delete restrict` desde que nace la columna: borrar una empresa que tiene evaluaciones falla
-- diciendo la verdad, en vez de intentar escribir null en una columna que un paso más abajo es
-- NOT NULL.
alter table rrhh_evaluaciones
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_evaluacion_respuestas
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_amonestaciones
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_procesos
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_proceso_tareas
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;


-- ──────────────────────────────────────────────────────────────
-- 2. Backfill de las tres con persona: la empresa del empleado
-- ──────────────────────────────────────────────────────────────
-- `and t.empresa_id is null` hace que una segunda corrida no pise lo ya puesto. Una fila cuyo
-- employee_id no exista en employees, o cuyo empleado no tenga empresa, no entra al `from` y queda
-- en null: la agarra el preflight.

-- rrhh_evaluaciones tiene `updated_at` pero NO tiene trigger (ver la cabecera): no hay nada que
-- apagar, y este update no mueve la columna.
update rrhh_evaluaciones t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

-- rrhh_amonestaciones no tiene columna `updated_at`: nada que preservar.
update rrhh_amonestaciones t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

-- rrhh_procesos SÍ lleva `rrhh_procesos_updated_at` (ver la cabecera).
alter table rrhh_procesos disable trigger rrhh_procesos_updated_at;

update rrhh_procesos t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

alter table rrhh_procesos enable trigger rrhh_procesos_updated_at;


-- ──────────────────────────────────────────────────────────────
-- 3. Backfill de rrhh_evaluacion_respuestas: la empresa de su evaluación
-- ──────────────────────────────────────────────────────────────
-- Va DESPUÉS del paso 2 y no da lo mismo: su padre acaba de recibir el empresa_id ahí. Leerlo
-- antes dejaría todas las filas en null y el preflight abortaría la migración entera.
--
-- Por la evaluación y no por la persona, aunque `rrhh_evaluaciones.employee_id` exista: la fila es
-- de la evaluación (`evaluacion_id` es `on delete cascade`), y atarla a la misma empresa que su
-- padre es lo que hace imposible que una respuesta quede en otra empresa que su evaluación. Ese
-- desfase es justamente lo que el chequeo 5 del verificador busca.
--
-- Sin `updated_at`: nada que preservar, ningún trigger que apagar.
update rrhh_evaluacion_respuestas r
   set empresa_id = ev.empresa_id
  from rrhh_evaluaciones ev
 where ev.id = r.evaluacion_id
   and r.empresa_id is null;


-- ──────────────────────────────────────────────────────────────
-- 4. Backfill de rrhh_proceso_tareas: la empresa de su proceso
-- ──────────────────────────────────────────────────────────────
-- Mismo razonamiento que el paso 3, y el mismo orden obligatorio. Lo mira el chequeo 6.
alter table rrhh_proceso_tareas disable trigger rrhh_proceso_tareas_updated_at;

update rrhh_proceso_tareas ta
   set empresa_id = p.empresa_id
  from rrhh_procesos p
 where p.id = ta.proceso_id
   and ta.empresa_id is null;

alter table rrhh_proceso_tareas enable trigger rrhh_proceso_tareas_updated_at;


-- ──────────────────────────────────────────────────────────────
-- 5. Preflight antes del NOT NULL
-- ──────────────────────────────────────────────────────────────
-- Cuenta lo que quedó en null por tabla y, si hay algo, aborta con los conteos. Como todo el
-- script está en una transacción, abortar acá deja la base intacta. También comprueba que exista
-- la empresa principal: el default del paso 7 la necesita.
--
-- Causas típicas de un null: un employee_id que ya no existe en employees, un empleado sin
-- empresa_id, una respuesta cuya evaluación no está, o una tarea cuyo proceso no está.
--
-- Vale decir que hoy NINGUNA de esas cuatro es alcanzable: las cuatro claves foráneas existen y
-- `employees.empresa_id` es NOT NULL desde el Incremento 1. Para probar que el preflight aborta de
-- verdad hubo que soltar una FK a mano. Esto no lo vuelve decorativo —es la red de abajo, y lo que
-- cubre es el día en que una FK falte, se desactive o alguien restaure datos sin ellas— pero sí
-- significa que si alguna vez dispara, el problema no es la migración.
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
      'No hay ninguna empresa con es_principal en rrhh_empresas: el default temporal no tiene a donde apuntar. Carga la empresa principal y volve a correr esta migracion (es idempotente).';
  end if;

  foreach v_tabla in array array[
    'rrhh_evaluaciones', 'rrhh_evaluacion_respuestas', 'rrhh_amonestaciones',
    'rrhh_procesos', 'rrhh_proceso_tareas'
  ]
  loop
    execute format('select count(*) from %I where empresa_id is null', v_tabla) into v_n;
    if v_n > 0 then
      v_reporte := v_reporte || format(E'\n  %s: %s fila(s) sin empresa', v_tabla, v_n);
    end if;
  end loop;

  if v_reporte <> '' then
    raise exception
      E'No se puede poner empresa_id en NOT NULL: quedaron filas sin empresa tras el backfill.%\nRevisa que cada employee_id exista en employees y que ese empleado tenga empresa_id, que cada respuesta tenga su evaluacion y que cada tarea tenga su proceso. No se cambio nada (la transaccion se revierte).',
      v_reporte;
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 6. set not null en las cinco
-- ──────────────────────────────────────────────────────────────
-- Una fila sin empresa es una fila que ningún filtro alcanza y que por lo tanto nadie ve nunca.
alter table rrhh_evaluaciones          alter column empresa_id set not null;
alter table rrhh_evaluacion_respuestas alter column empresa_id set not null;
alter table rrhh_amonestaciones        alter column empresa_id set not null;
alter table rrhh_procesos              alter column empresa_id set not null;
alter table rrhh_proceso_tareas        alter column empresa_id set not null;


-- ──────────────────────────────────────────────────────────────
-- 7. Default TEMPORAL a la empresa principal en las cinco
-- ──────────────────────────────────────────────────────────────
-- ── El problema que resuelve ──
--
-- Esta migración corre ANTES del merge. Cuando el paso 6 pone `empresa_id` en NOT NULL, el código
-- que sirve tráfico es todavía el VIEJO, y el viejo no manda `empresa_id` en ninguna de las cinco.
-- Desde ese momento hasta que el deploy nuevo es el único sirviendo, toda evaluación nueva, toda
-- respuesta de autoevaluación, toda amonestación, todo proceso de alta o baja y toda tarea de
-- checklist fallaría con `null value in column "empresa_id" violates not-null constraint`.
--
-- ── Por qué la empresa principal, y por qué un DO ──
--
-- Es la empresa a la que el código viejo atribuiría todo igual: hasta que el código nuevo decida
-- la empresa con `clienteConAmbito`, no hay otra forma de saberla. Y Postgres NO admite una
-- subconsulta en un DEFAULT («cannot use subquery in DEFAULT expression»), así que el valor se lee
-- acá y se pega con `format('%L')`.
--
-- Lo quita 20261130000001, y NO el día del merge de C-B1: su precondición es que C-B2 y C-B3 estén
-- desplegadas, porque son las que ponen `empresa_id` en las 33 consultas. Desde ese momento un
-- insert sin `empresa_id` vuelve a fallar, que es la garantía que este incremento existe para dar.
-- Mientras tanto, este default es lo ÚNICO que sostiene las altas de las cinco tablas.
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
    'rrhh_evaluaciones', 'rrhh_evaluacion_respuestas', 'rrhh_amonestaciones',
    'rrhh_procesos', 'rrhh_proceso_tareas'
  ]
  loop
    execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal);
  end loop;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 8. Índices por empresa_id
-- ──────────────────────────────────────────────────────────────
-- Las consultas de C-B2 y C-B3 van a filtrar por esta columna. Ningún único cambia: ver la
-- cabecera.
create index if not exists rrhh_evaluaciones_empresa_idx          on rrhh_evaluaciones (empresa_id);
create index if not exists rrhh_evaluacion_respuestas_empresa_idx on rrhh_evaluacion_respuestas (empresa_id);
create index if not exists rrhh_amonestaciones_empresa_idx        on rrhh_amonestaciones (empresa_id);
create index if not exists rrhh_procesos_empresa_idx              on rrhh_procesos (empresa_id);
create index if not exists rrhh_proceso_tareas_empresa_idx        on rrhh_proceso_tareas (empresa_id);

commit;
