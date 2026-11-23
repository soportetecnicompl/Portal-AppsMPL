-- ============================================================
-- Multiempresa — Incremento 3, PR 2A (empresa_id en las tablas del expediente)
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES del merge del PR 2A.
--
-- Molde: 20261101000000_rrhh_ausencias_empresa.sql (el mismo incremento, PR 1). Mismo orden,
-- mismo preflight, mismo default temporal, mismo paréntesis alrededor de los triggers.
--
-- Esta migración SOLO pone esquema: columna, backfill, NOT NULL, default temporal e índice.
-- Ninguna consulta de la app se toca acá. Es esperado que, apenas corra, el guardián de
-- lib/empresas/tablas.test.ts marque infracciones sobre lib/rrhh: las 43 consultas de estas cinco
-- tablas todavía no llevan `clienteConAmbito`.
--
-- ── Las CINCO tablas, y por qué no son seis ──
--
--   con persona:  rrhh_contratos, rrhh_documentos, rrhh_movimientos   (employee_id -> employees)
--   derivada:     rrhh_contratos_documento                            (contrato_id -> rrhh_contratos)
--   sin persona:  rrhh_plantillas_contrato                            (va a la empresa principal)
--
-- `rrhh_historial_laboral` QUEDA FUERA, y es una decisión que conviene no deshacer sin leer esto.
-- El plan la incluía y dejaba abierta la pregunta de si el historial laboral «viaja con la
-- persona». Viaja: es el empleo que la persona tuvo ANTES de entrar al grupo, no una relación con
-- ninguna empresa de él. Sus tres hermanas de expediente —rrhh_expediente, rrhh_dependientes y
-- rrhh_educacion, de la misma migración 20260822000002— tampoco son tablas de empresa, y nadie
-- propuso que lo fueran. Darle columna propia a una sola de las cuatro deja a las otras tres con
-- su guarda compartida (`exigir`, detalle-actions.ts) comprobando solo `alcanzaA`, o sea una
-- asimetría sin dueño.
--
-- Agregar la columna después es barato; quitarla después de un backfill en producción no lo es.
-- Si MPL decide lo contrario, entra en una migración propia.
--
-- ── Qué triggers se apagan, y cuáles NO hace falta apagar ──
--
-- `set_updated_at()` (20240101000000_init.sql:105-108) hace `new.updated_at = now()` SIN
-- condición: cualquier update, aunque solo toque `empresa_id`, deja la fila con fecha de hoy. Tres
-- de estas cinco tablas llevan ese trigger, y se apagan alrededor de su backfill:
--
--   rrhh_contratos_updated_at, rrhh_contratos_documento_updated_at, rrhh_plantillas_contrato_updated_at
--
-- No es cosmético. `getPlantillaActiva` (lib/rrhh/contratos-documento-server.ts) elige la plantilla
-- ordenando por `updated_at desc`, y Catálogos muestra esa fecha como «última actualización»: sin
-- este paréntesis, el backfill le pondría la fecha de hoy a TODA plantilla, contrato y documento de
-- contrato, en producción, sin respaldo y sin vuelta atrás. La bitácora pasaría a mentir.
--
-- Las otras dos no lo necesitan, y está comprobado en sus migraciones: `rrhh_movimientos` y
-- `rrhh_documentos` ni siquiera tienen columna `updated_at` (solo `created_at`).
--
-- Los tres triggers que SÍ quedan activos son inocuos para un update que solo toca `empresa_id`, y
-- vale la pena dejar escrito por qué para que nadie los apague «por las dudas»:
--
--   · rrhh_documentos_tramite_guard: sus tres ramas exigen que cambie `tramite_id`,
--     `storage_path`, `tipo`, `employee_id`, `nombre_original` o `tamano_bytes`. Ninguna cambia,
--     así que las tres condiciones dan falso y la fila pasa.
--   · rrhh_documentos_tramite_no_borrar: es `before delete`. Acá no se borra nada.
--   · rrhh_contratos_documento_inmutable: solo lanza si `old.estado = 'firmado'` Y cambia alguno
--     de `cuerpo`, `hash`, `firmado_el`, `firmado_por_email` o `estado`. Ninguno cambia.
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
--   3. Backfill de rrhh_contratos_documento, desde su contrato (DESPUÉS del paso 2)
--   4. Backfill de rrhh_plantillas_contrato, a la empresa principal
--   5. Preflight: nada puede quedar en null antes del NOT NULL
--   6. set not null en las cinco
--   7. Default TEMPORAL a la empresa principal en las cinco
--   8. Índices por empresa_id, y el único de plantillas pasa a ser POR EMPRESA
--
-- El default del paso 7 lo quita 20261121000002_rrhh_expediente_empresa_quitar_default.sql,
-- DESPUÉS del deploy. Verificador: verificar-20261121-rrhh-expediente.sql.
--
-- NO VOLVER A CORRER esta migración después de la de quitar el default, SALVO para un rollback del
-- deploy. Aunque es idempotente, el paso 7 REINSTALA el default: el NOT NULL sigue vigente, pero un
-- insert sin empresa_id deja de fallar y escribe en la principal en silencio. Vale la misma
-- excepción que en el PR 1: ante un rollback se corre ESTA antes de revertir, para reponer el
-- default, y la de quitarlo se vuelve a correr cuando el código nuevo está de vuelta. Ver
-- ROLLBACK.md.

begin;

-- ──────────────────────────────────────────────────────────────
-- 1. empresa_id en las cinco, nullable todavía
-- ──────────────────────────────────────────────────────────────
-- `on delete restrict` desde que nace la columna: borrar una empresa que tiene contratos falla
-- diciendo la verdad, en vez de intentar escribir null en una columna que un paso más abajo es
-- NOT NULL.
alter table rrhh_contratos
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_documentos
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_movimientos
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_contratos_documento
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;

alter table rrhh_plantillas_contrato
  add column if not exists empresa_id uuid references rrhh_empresas(id) on delete restrict;


-- ──────────────────────────────────────────────────────────────
-- 2. Backfill de las tres con persona: la empresa del empleado
-- ──────────────────────────────────────────────────────────────
-- `and t.empresa_id is null` hace que una segunda corrida no pise lo ya puesto. Una fila cuyo
-- employee_id no exista en employees, o cuyo empleado no tenga empresa, no entra al `from` y queda
-- en null: la agarra el preflight.

-- rrhh_contratos lleva `rrhh_contratos_updated_at` (ver la cabecera).
alter table rrhh_contratos disable trigger rrhh_contratos_updated_at;

update rrhh_contratos t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

alter table rrhh_contratos enable trigger rrhh_contratos_updated_at;

-- rrhh_documentos no tiene columna `updated_at`: nada que preservar.
update rrhh_documentos t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;

-- rrhh_movimientos tampoco.
update rrhh_movimientos t
   set empresa_id = e.empresa_id
  from employees e
 where e.id = t.employee_id
   and t.empresa_id is null;


-- ──────────────────────────────────────────────────────────────
-- 3. Backfill de rrhh_contratos_documento: la empresa de su contrato
-- ──────────────────────────────────────────────────────────────
-- Va DESPUÉS del paso 2 y no da lo mismo: su padre acaba de recibir el empresa_id ahí. Leerlo
-- antes dejaría todas las filas en null y el preflight abortaría la migración entera.
--
-- Por el contrato y no por la persona, aunque `rrhh_contratos.employee_id` exista: la fila es del
-- contrato (`contrato_id` es UNIQUE y `on delete cascade`), y atarla a la misma empresa que su
-- padre es lo que hace imposible que un documento quede en otra empresa que su contrato. Ese
-- desfase es justamente lo que el chequeo 5 del verificador busca (el 4 es el de las tres tablas
-- con persona).
alter table rrhh_contratos_documento disable trigger rrhh_contratos_documento_updated_at;

update rrhh_contratos_documento d
   set empresa_id = c.empresa_id
  from rrhh_contratos c
 where c.id = d.contrato_id
   and d.empresa_id is null;

alter table rrhh_contratos_documento enable trigger rrhh_contratos_documento_updated_at;


-- ──────────────────────────────────────────────────────────────
-- 4. Backfill de rrhh_plantillas_contrato: la empresa principal
-- ──────────────────────────────────────────────────────────────
-- Esta tabla no tiene persona ni padre: es el catálogo de plantillas de contrato. Hasta hoy era
-- global, y todas las que existen se cargaron para la empresa principal, que es la única con
-- empleados. Van ahí.
--
-- Lo que esto habilita, y es el punto de la tarea: a partir del merge cada empresa puede tener su
-- propia plantilla, con su propio membrete y su propio texto. El índice único del paso 8 es lo que
-- deja que dos empresas usen el MISMO nombre.
alter table rrhh_plantillas_contrato disable trigger rrhh_plantillas_contrato_updated_at;

update rrhh_plantillas_contrato
   set empresa_id = (select id from rrhh_empresas where es_principal order by nombre limit 1)
 where empresa_id is null;

alter table rrhh_plantillas_contrato enable trigger rrhh_plantillas_contrato_updated_at;


-- ──────────────────────────────────────────────────────────────
-- 5. Preflight antes del NOT NULL
-- ──────────────────────────────────────────────────────────────
-- Cuenta lo que quedó en null por tabla y, si hay algo, aborta con los conteos. Como todo el
-- script está en una transacción, abortar acá deja la base intacta. También comprueba que exista
-- la empresa principal: el paso 4 y el default del paso 7 la necesitan.
--
-- Causas típicas de un null: un employee_id que ya no existe en employees, un empleado sin
-- empresa_id, o un documento de contrato cuyo contrato no está.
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
      'No hay ninguna empresa con es_principal en rrhh_empresas: el backfill de plantillas y el default temporal no tienen a donde apuntar. Carga la empresa principal y volve a correr esta migracion (es idempotente).';
  end if;

  foreach v_tabla in array array[
    'rrhh_contratos', 'rrhh_documentos', 'rrhh_movimientos',
    'rrhh_contratos_documento', 'rrhh_plantillas_contrato'
  ]
  loop
    execute format('select count(*) from %I where empresa_id is null', v_tabla) into v_n;
    if v_n > 0 then
      v_reporte := v_reporte || format(E'\n  %s: %s fila(s) sin empresa', v_tabla, v_n);
    end if;
  end loop;

  if v_reporte <> '' then
    raise exception
      E'No se puede poner empresa_id en NOT NULL: quedaron filas sin empresa tras el backfill.%\nRevisa que cada employee_id exista en employees y que ese empleado tenga empresa_id, y que cada documento de contrato tenga su contrato. No se cambio nada (la transaccion se revierte).',
      v_reporte;
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 6. set not null en las cinco
-- ──────────────────────────────────────────────────────────────
-- Una fila sin empresa es una fila que ningún filtro alcanza y que por lo tanto nadie ve nunca.
alter table rrhh_contratos            alter column empresa_id set not null;
alter table rrhh_documentos           alter column empresa_id set not null;
alter table rrhh_movimientos          alter column empresa_id set not null;
alter table rrhh_contratos_documento  alter column empresa_id set not null;
alter table rrhh_plantillas_contrato  alter column empresa_id set not null;


-- ──────────────────────────────────────────────────────────────
-- 7. Default TEMPORAL a la empresa principal en las cinco
-- ──────────────────────────────────────────────────────────────
-- ── El problema que resuelve ──
--
-- Esta migración corre ANTES del merge. Cuando el paso 6 pone `empresa_id` en NOT NULL, el código
-- que sirve tráfico es todavía el VIEJO, y el viejo no manda `empresa_id` en ninguna de las cinco.
-- Desde ese momento hasta que el deploy nuevo es el único sirviendo, toda alta de contrato, de
-- documento del expediente, de movimiento, de documento de contrato y de plantilla fallaría con
-- `null value in column "empresa_id" violates not-null constraint`. En el Incremento 2 la falta de
-- este default fue un hallazgo Critical de la revisión final.
--
-- ── Por qué la empresa principal, y por qué un DO ──
--
-- Es la empresa a la que el código viejo atribuiría todo igual: hasta que el código nuevo decida
-- la empresa con `clienteConAmbito`, no hay otra forma de saberla. Y Postgres NO admite una
-- subconsulta en un DEFAULT («cannot use subquery in DEFAULT expression»), así que el valor se lee
-- acá y se pega con `format('%L')`.
--
-- Lo quita 20261121000002, DESPUÉS del deploy: a partir de ahí un insert sin `empresa_id` vuelve a
-- fallar, que es la garantía que este incremento existe para dar. Dejarlo puesto sería dejar
-- abierta para siempre la puerta que el NOT NULL vino a cerrar: una consulta nueva que se olvide
-- de la empresa no fallaría, escribiría en la principal en silencio.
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
    'rrhh_contratos', 'rrhh_documentos', 'rrhh_movimientos',
    'rrhh_contratos_documento', 'rrhh_plantillas_contrato'
  ]
  loop
    execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal);
  end loop;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 8. Índices por empresa_id, y el único de plantillas pasa a ser POR EMPRESA
-- ──────────────────────────────────────────────────────────────
-- Las consultas del PR 2A van a filtrar por esta columna.
create index if not exists rrhh_contratos_empresa_idx           on rrhh_contratos (empresa_id);
create index if not exists rrhh_documentos_empresa_idx          on rrhh_documentos (empresa_id);
create index if not exists rrhh_movimientos_empresa_idx         on rrhh_movimientos (empresa_id);
create index if not exists rrhh_contratos_documento_empresa_idx on rrhh_contratos_documento (empresa_id);
create index if not exists rrhh_plantillas_contrato_empresa_idx on rrhh_plantillas_contrato (empresa_id);

-- ── El único de plantillas: de global a por empresa ──
--
-- `rrhh_plantillas_contrato_nombre_uq` (20260908000000:42) es único sobre
-- `rrhh_normalizar_nombre(nombre)` en TODA la tabla. Con la columna puesta, eso significaría que
-- si MPL Asesores tiene una plantilla «Contrato permanente», AISA no puede tener la suya con el
-- mismo nombre — que es justo lo que esta migración viene a habilitar.
--
-- El cambio no puede fallar por datos: el índice viejo ya garantizaba unicidad GLOBAL, así que la
-- unicidad por empresa se cumple de sobra. `rrhh_normalizar_nombre` es `immutable`
-- (20260821000001:37), que es lo que la deja usarse en una expresión de índice.
--
-- NO se toca `rrhh_contratos_uno_vigente`, y conviene decir por qué para que nadie lo «arregle»:
-- es único por `employee_id` con `where vigente`, y una persona está en UNA sola empresa. Meterle
-- `empresa_id` no agregaría ninguna garantía y sí permitiría dos contratos vigentes de la misma
-- persona en empresas distintas, que es exactamente lo que no debe pasar.
drop index if exists rrhh_plantillas_contrato_nombre_uq;

create unique index if not exists rrhh_plantillas_contrato_empresa_nombre_uq
  on rrhh_plantillas_contrato (empresa_id, rrhh_normalizar_nombre(nombre));

commit;

-- ──────────────────────────────────────────────────────────────
-- Verificaciones — correr y leer, no asumir
-- ──────────────────────────────────────────────────────────────
-- Ver supabase/migrations/verificar-20261121-rrhh-expediente.sql.
