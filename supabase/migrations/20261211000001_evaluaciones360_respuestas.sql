-- ──────────────────────────────────────────────────────────────────────────────
-- Evaluaciones 360, parte 2: respuestas
-- ──────────────────────────────────────────────────────────────────────────────
--
-- Spec: docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md
--
-- Una fila por pregunta respondida dentro de una asignación: `asignacion_id` dice quién evalúa a
-- quién en qué ciclo, `ciclo_pregunta_id` apunta a la copia de la pregunta que se hizo en ese ciclo
-- (no a la pregunta viva del banco), y lo respondido va en uno de tres campos:
--   valor       el nivel o la nota (nulo en las preguntas de texto y cuando hay `sin_info`)
--   sin_info    «no cuento con información suficiente»: cuenta como respondida y no lleva valor
--   comentario  el texto libre (es la respuesta de las preguntas tipo `texto`)
--
-- El rango real de `valor` (1..N niveles, 1..5 en escala5) depende de la versión de la pregunta y
-- lo valida el servidor; la base solo sostiene lo que vale para todas: de 1 a 6, que es el tope de
-- niveles de rrhh_eval_pregunta_versiones.
--
-- ── Por qué RESTRICT en las dos llaves foráneas ──
-- Deliberado: una asignación (o la persona que la contesta) con respuestas NO se borra. Con
-- `cascade`, borrar una asignación o un colaborador arrastraría en silencio lo que alguien
-- respondió, y en las evaluaciones al líder eso es justo lo que no se puede reponer. Con
-- `restrict` el borrado falla y alguien tiene que decidirlo a propósito. Lo mismo para
-- `ciclo_pregunta_id`: una pregunta del ciclo con respuestas no se borra.
--
-- ── Llave foránea COMPUESTA (asignacion_id, empresa_id), defensa en profundidad ──
-- El portal guarda respuestas con un upsert `DO UPDATE` (lib/empresas/cliente.ts,
-- `upsertarDeDerivacion`) cuya clave de conflicto es (asignacion_id, ciclo_pregunta_id) y NO lleva
-- la empresa: ese verbo no tiene un WHERE de ámbito sobre filas existentes y confía en que quien lo
-- llama ya comprobó la asignación padre. Para que un descuido de código no pueda re-estampar o
-- sobrescribir una respuesta de otra empresa, la base lo impide: `rrhh_eval_asignaciones` gana un
-- único (id, empresa_id) y la respuesta apunta a ese par, así que una respuesta de una empresa
-- distinta a la de su asignación no puede existir. Sigue siendo `on delete restrict`.
--
-- ── Seguridad ──
-- `empresa_id` NOT NULL y SIN default: una fila sin empresa tiene que fallar, no caer en una por
-- casualidad. RLS encendida, revoke a anon/authenticated y grant a service_role: el portal solo la
-- toca con la llave de servicio, y lib/empresas/rls-tablas-nuevas.test.ts lo exige.
--
-- Idempotente: se puede volver a correr. Corre DESPUÉS de 20261211000000_evaluaciones360_banco_ciclos.sql
-- (necesita rrhh_eval_asignaciones y rrhh_eval_ciclo_preguntas).

create table if not exists rrhh_eval_respuestas (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references rrhh_empresas(id) on delete restrict,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  asignacion_id     uuid not null,
  ciclo_pregunta_id uuid not null references rrhh_eval_ciclo_preguntas(id) on delete restrict,
  valor             integer,
  sin_info          boolean not null default false,
  comentario        text not null default ''
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_asignaciones_id_empresa_unica') then
    alter table rrhh_eval_asignaciones
      add constraint rrhh_eval_asignaciones_id_empresa_unica
      unique (id, empresa_id);
  end if;
  -- Una versión anterior de esta migración creó una FK simple en línea (nombre por defecto
  -- <tabla>_<columna>_fkey): se quita para que quede UNA sola llave, la compuesta.
  alter table rrhh_eval_respuestas drop constraint if exists rrhh_eval_respuestas_asignacion_id_fkey;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_respuestas_asignacion_empresa_fk') then
    alter table rrhh_eval_respuestas
      add constraint rrhh_eval_respuestas_asignacion_empresa_fk
      foreign key (asignacion_id, empresa_id)
      references rrhh_eval_asignaciones (id, empresa_id) on delete restrict;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_respuestas_unica') then
    alter table rrhh_eval_respuestas
      add constraint rrhh_eval_respuestas_unica
      unique (asignacion_id, ciclo_pregunta_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_respuestas_valor_rango') then
    alter table rrhh_eval_respuestas
      add constraint rrhh_eval_respuestas_valor_rango
      check (valor is null or valor between 1 and 6);
  end if;
  -- Sin información y un valor a la vez se contradicen.
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_respuestas_sin_info_sin_valor') then
    alter table rrhh_eval_respuestas
      add constraint rrhh_eval_respuestas_sin_info_sin_valor
      check (not (sin_info and valor is not null));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_respuestas_comentario_largo') then
    alter table rrhh_eval_respuestas
      add constraint rrhh_eval_respuestas_comentario_largo
      check (char_length(comentario) <= 2000);
  end if;
end $$;

create index if not exists rrhh_eval_respuestas_empresa_idx
  on rrhh_eval_respuestas (empresa_id);
create index if not exists rrhh_eval_respuestas_asignacion_idx
  on rrhh_eval_respuestas (asignacion_id);
-- La llave foránea de `ciclo_pregunta_id` se usa al borrar preguntas del ciclo.
create index if not exists rrhh_eval_respuestas_ciclo_pregunta_idx
  on rrhh_eval_respuestas (ciclo_pregunta_id);

alter table rrhh_eval_respuestas enable row level security;
revoke all on rrhh_eval_respuestas from anon, authenticated;
grant all on rrhh_eval_respuestas to service_role;


-- ──────────────────────────────────────────────────────────────
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- Pegar supabase/migrations/verificar-20261211b-evaluaciones360-respuestas.sql en el SQL Editor:
-- es de solo lectura y compara la definición real de cada constraint.
