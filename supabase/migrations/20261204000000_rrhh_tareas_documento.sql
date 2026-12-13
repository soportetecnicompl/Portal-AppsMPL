-- ============================================================
-- RRHH — tareas de onboarding/offboarding que piden un documento (subida o firma) + correo personal
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- Hasta hoy una tarea de proceso era 'derivada' (se consulta), 'ticket' (se materializa en un ticket)
-- o 'declarativa' (se marca a mano). Faltaban las que se cumplen con un DOCUMENTO:
--
--   · 'subida' — la tarea se cumple cuando alguien sube un documento de cierto tipo al expediente.
--   · 'firma'  — la tarea se cumple cuando la persona firma un documento.
--
-- Igual que las 'derivada', estas dos NO se marcan a mano: se comprueban contra el documento, que
-- es justamente la razón de ser de la clase (una casilla marcada de memoria es el modo de fallo que
-- las clases vienen a evitar; ver 20260823000000_rrhh_procesos.sql).
--
-- Qué hace:
--   1. employees.correo_personal: a dónde se le manda a la persona lo que debe firmar antes de
--      tener correo corporativo. Nullable: nadie lo tiene cargado todavía.
--   2. tipo_documento en la plantilla y en la tarea: qué tipo de documento pide la tarea. '' = no
--      pide ninguno (mismo criterio que `ticket_type`). NO lleva CHECK contra la lista de tipos:
--      esa lista vive en el CHECK de rrhh_documentos.tipo y un test estructural la refleja; copiarla
--      acá sería tener dos listas que mantener.
--   3. El CHECK de `clase` se ensancha en las dos tablas. Eran inline y sin nombre, así que Postgres
--      los llamó rrhh_plantilla_tareas_clase_check y rrhh_proceso_tareas_clase_check; se sueltan por
--      esos nombres y se vuelven a crear con los mismos.
--   4. Dos CHECK de coherencia: una tarea 'subida'/'firma' no se marca a mano, y una plantilla
--      'subida' tiene que decir qué tipo de documento pide.
--   5. rrhh_documentos.proceso_tarea_id: el vínculo del documento con la tarea que cumple. `on delete
--      set null`: borrar una tarea no debe borrar un documento del expediente.
--
-- Los CHECK nuevos no rompen filas existentes: todas tienen clase vieja, completada coherente y
-- tipo_documento = '' (el default).

-- ── 1. Correo personal ─────────────────────────────────────────────────────
alter table employees
  add column if not exists correo_personal text;

-- ── 2. Tipo de documento que pide la tarea ─────────────────────────────────
alter table rrhh_plantilla_tareas
  add column if not exists tipo_documento text not null default '';

alter table rrhh_proceso_tareas
  add column if not exists tipo_documento text not null default '';

-- ── 3. `clase` admite 'subida' y 'firma' ───────────────────────────────────
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_tareas_clase_check;
alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_tareas_clase_check
  check (clase in ('derivada', 'ticket', 'declarativa', 'subida', 'firma'));

alter table rrhh_proceso_tareas
  drop constraint if exists rrhh_proceso_tareas_clase_check;
alter table rrhh_proceso_tareas
  add constraint rrhh_proceso_tareas_clase_check
  check (clase in ('derivada', 'ticket', 'declarativa', 'subida', 'firma'));

-- ── 4. Coherencia de la clase con lo que implica ───────────────────────────
-- Las de subida y firma no se marcan a mano: las cumple el documento.
alter table rrhh_proceso_tareas
  drop constraint if exists rrhh_tarea_documento_no_se_marca;
alter table rrhh_proceso_tareas
  add constraint rrhh_tarea_documento_no_se_marca
  check (clase not in ('subida', 'firma') or completada = false);

-- Una plantilla 'subida' sin tipo de documento no sabría qué pedir.
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_subida_exige_tipo;
alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_subida_exige_tipo
  check (clase <> 'subida' or tipo_documento <> '');

-- ── 5. El documento recuerda qué tarea cumple ──────────────────────────────
alter table rrhh_documentos
  add column if not exists proceso_tarea_id uuid references rrhh_proceso_tareas(id) on delete set null;

create index if not exists rrhh_documentos_proceso_tarea_idx
  on rrhh_documentos (proceso_tarea_id);
