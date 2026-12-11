-- ──────────────────────────────────────────────────────────────────────────────
-- Evaluaciones 360, parte 1: banco de preguntas, ciclos y asignaciones
-- ──────────────────────────────────────────────────────────────────────────────
--
-- Spec: docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md
--
-- Hoy una evaluación (`rrhh_evaluaciones`) califica competencias fijas con una escala de 1 a 5 y
-- tiene dos voces: la del evaluador y la del colaborador. Una evaluación 360 pregunta otra cosa a
-- otra gente: autoevaluación, jefatura y equipo responden preguntas que MPL edita, algunas con
-- niveles descritos y otras con texto libre, y los resultados se leen por ciclo.
--
-- ── Por qué tablas nuevas y no ampliar las de desempeño ──
-- `rrhh_evaluaciones` es UNA evaluación de UNA persona con UN evaluador, y sus respuestas son
-- calificaciones de competencias (`rrhh_competencias`, un catálogo global). Un ciclo 360 tiene
-- muchas asignaciones por persona (ella misma, su jefe, varios del equipo), preguntas que
-- cambian de texto entre ciclos sin reescribir lo ya respondido y tipos de respuesta que la escala
-- 1 a 5 no cubre. Forzarlo en las cinco tablas de desempeño habría exigido relajar sus checks, y
-- esas pantallas ya están en producción. Son seis tablas aparte, y las de desempeño no se tocan.
--
-- ── Cómo se modela ──
--   rrhh_eval_secciones          agrupan preguntas («Liderazgo», «Trabajo en equipo»)
--   rrhh_eval_preguntas          la pregunta como idea estable: a quién aplica y en qué orden
--   rrhh_eval_pregunta_versiones el TEXTO de la pregunta, versionado: editarlo crea una versión
--   rrhh_eval_ciclos             una ronda de evaluación, con fechas y estado
--   rrhh_eval_ciclo_preguntas    la FOTO de las preguntas al abrir el ciclo (versión + sección)
--   rrhh_eval_asignaciones       quién evalúa a quién en un ciclo
--
-- Las versiones existen para que editar una pregunta no cambie lo que ya se respondió: el ciclo
-- apunta a una versión concreta, y lo que se lee después sigue siendo lo que se preguntó.
--
-- ── Seguridad ──
-- Las seis nacen con `empresa_id` NOT NULL: son de una empresa y no cruzan. Y cada una trae sus
-- tres sentencias (RLS encendida, revoke a anon/authenticated, grant a service_role): el portal
-- solo las toca con la llave de servicio, y lib/empresas/rls-tablas-nuevas.test.ts lo exige.
--
-- `empresa_id` NO lleva default: las escrituras de esta parte siempre lo mandan, y una fila sin
-- empresa tiene que fallar, no caer en una por casualidad.
--
-- Idempotente: se puede volver a correr. Depende de `rrhh_empresas`, `employees` y de la función
-- `rrhh_normalizar_nombre(text)` (20260821000001_rrhh_catalogos.sql).


-- ──────────────────────────────────────────────────────────────
-- 1. Secciones
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_eval_secciones (
  id         uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id) on delete restrict,
  nombre     text not null,
  orden      int  not null default 0,
  activo     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Una sección no se repite por empresa, sin importar mayúsculas ni acentos.
create unique index if not exists rrhh_eval_secciones_nombre_uq
  on rrhh_eval_secciones (empresa_id, rrhh_normalizar_nombre(nombre));

alter table rrhh_eval_secciones enable row level security;
revoke all on rrhh_eval_secciones from anon, authenticated;
grant all on rrhh_eval_secciones to service_role;


-- ──────────────────────────────────────────────────────────────
-- 2. Preguntas (la idea estable)
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_eval_preguntas (
  id           uuid primary key default gen_random_uuid(),
  empresa_id   uuid not null references rrhh_empresas(id) on delete restrict,
  seccion_id   uuid not null references rrhh_eval_secciones(id) on delete restrict,
  orden        int  not null default 0,
  activo       boolean not null default true,
  aplica_auto  boolean not null default true,
  aplica_lider boolean not null default true,
  aplica_equipo boolean not null default true,
  created_at   timestamptz not null default now()
);

-- Una pregunta que no aplica a nadie no se contestaría nunca.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_preguntas_aplica_alguien') then
    alter table rrhh_eval_preguntas
      add constraint rrhh_eval_preguntas_aplica_alguien
      check (aplica_auto or aplica_lider or aplica_equipo);
  end if;
end $$;

create index if not exists rrhh_eval_preguntas_seccion_idx
  on rrhh_eval_preguntas (seccion_id);
create index if not exists rrhh_eval_preguntas_empresa_idx
  on rrhh_eval_preguntas (empresa_id);

alter table rrhh_eval_preguntas enable row level security;
revoke all on rrhh_eval_preguntas from anon, authenticated;
grant all on rrhh_eval_preguntas to service_role;


-- ──────────────────────────────────────────────────────────────
-- 3. Versiones de pregunta (el texto, versionado)
-- ──────────────────────────────────────────────────────────────
-- `texto` es lo que lee quien evalúa de sí mismo; `texto_otro`, lo que lee quien evalúa a otra
-- persona (jefatura y equipo). Vacío = se usa `texto`.
--
-- `niveles` es la lista de niveles descritos cuando `tipo = 'niveles'` (de 2 a 6); en los otros dos
-- tipos tiene que ser `[]`, para que no haya niveles huérfanos que nadie ve.
create table if not exists rrhh_eval_pregunta_versiones (
  id                uuid primary key default gen_random_uuid(),
  empresa_id        uuid not null references rrhh_empresas(id) on delete restrict,
  pregunta_id       uuid not null references rrhh_eval_preguntas(id) on delete cascade,
  version           int  not null,
  texto             text not null,
  texto_otro        text not null default '',
  tipo              text not null,
  niveles           jsonb not null default '[]'::jsonb,
  obligatoria       boolean not null default true,
  permite_sin_info  boolean not null default false,
  created_at        timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_pregunta_versiones_tipo_valido') then
    alter table rrhh_eval_pregunta_versiones
      add constraint rrhh_eval_pregunta_versiones_tipo_valido
      check (tipo in ('niveles', 'escala5', 'texto'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_pregunta_versiones_niveles_coherentes') then
    -- Con `niveles`, entre 2 y 6 niveles; con cualquier otro tipo, ninguno.
    alter table rrhh_eval_pregunta_versiones
      add constraint rrhh_eval_pregunta_versiones_niveles_coherentes
      check (
        jsonb_typeof(niveles) = 'array'
        and (
          (tipo = 'niveles' and jsonb_array_length(niveles) between 2 and 6)
          or (tipo <> 'niveles' and niveles = '[]'::jsonb)
        )
      );
  end if;
end $$;

create unique index if not exists rrhh_eval_pregunta_versiones_uq
  on rrhh_eval_pregunta_versiones (pregunta_id, version);
create index if not exists rrhh_eval_pregunta_versiones_empresa_idx
  on rrhh_eval_pregunta_versiones (empresa_id);

alter table rrhh_eval_pregunta_versiones enable row level security;
revoke all on rrhh_eval_pregunta_versiones from anon, authenticated;
grant all on rrhh_eval_pregunta_versiones to service_role;


-- ──────────────────────────────────────────────────────────────
-- 4. Ciclos
-- ──────────────────────────────────────────────────────────────
-- Un ciclo nace en borrador, se abre y se cierra. Solo puede haber UNO abierto por empresa: el
-- índice único parcial lo garantiza en la base, no en el código.
create table if not exists rrhh_eval_ciclos (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id) on delete restrict,
  nombre      text not null,
  inicio      date not null,
  cierre      date not null,
  estado      text not null default 'borrador',
  abierto_el  timestamptz,
  cerrado_el  timestamptz,
  creado_por  text,
  created_at  timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_ciclos_estado_valido') then
    alter table rrhh_eval_ciclos
      add constraint rrhh_eval_ciclos_estado_valido
      check (estado in ('borrador', 'abierto', 'cerrado'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_ciclos_fechas_coherentes') then
    alter table rrhh_eval_ciclos
      add constraint rrhh_eval_ciclos_fechas_coherentes
      check (cierre >= inicio);
  end if;
end $$;

create unique index if not exists rrhh_eval_ciclos_un_abierto_uq
  on rrhh_eval_ciclos (empresa_id) where estado = 'abierto';
create index if not exists rrhh_eval_ciclos_empresa_idx
  on rrhh_eval_ciclos (empresa_id);

alter table rrhh_eval_ciclos enable row level security;
revoke all on rrhh_eval_ciclos from anon, authenticated;
grant all on rrhh_eval_ciclos to service_role;


-- ──────────────────────────────────────────────────────────────
-- 5. Preguntas del ciclo (la foto al abrirlo)
-- ──────────────────────────────────────────────────────────────
-- Al abrir el ciclo se copia, por cada pregunta vigente, la versión que se va a preguntar y el
-- nombre y orden de su sección. Así renombrar una sección o editar una pregunta después NO cambia
-- un ciclo en curso ni uno cerrado. `version_id` es `restrict`: una versión usada por un ciclo no
-- se borra.
create table if not exists rrhh_eval_ciclo_preguntas (
  id             uuid primary key default gen_random_uuid(),
  empresa_id     uuid not null references rrhh_empresas(id) on delete restrict,
  ciclo_id       uuid not null references rrhh_eval_ciclos(id) on delete cascade,
  version_id     uuid not null references rrhh_eval_pregunta_versiones(id) on delete restrict,
  seccion_nombre text not null,
  seccion_orden  int  not null default 0,
  orden          int  not null default 0,
  aplica_auto    boolean not null,
  aplica_lider   boolean not null,
  aplica_equipo  boolean not null,
  created_at     timestamptz not null default now()
);

create unique index if not exists rrhh_eval_ciclo_preguntas_uq
  on rrhh_eval_ciclo_preguntas (ciclo_id, version_id);
create index if not exists rrhh_eval_ciclo_preguntas_empresa_idx
  on rrhh_eval_ciclo_preguntas (empresa_id);
-- La llave foránea de `version_id` se usa al borrar versiones.
create index if not exists rrhh_eval_ciclo_preguntas_version_idx
  on rrhh_eval_ciclo_preguntas (version_id);

alter table rrhh_eval_ciclo_preguntas enable row level security;
revoke all on rrhh_eval_ciclo_preguntas from anon, authenticated;
grant all on rrhh_eval_ciclo_preguntas to service_role;


-- ──────────────────────────────────────────────────────────────
-- 6. Asignaciones: quién evalúa a quién
-- ──────────────────────────────────────────────────────────────
-- `tipo = 'auto'` si y solo si evaluador y evaluado son la misma persona. Una autoevaluación
-- con otro evaluador, o una evaluación de jefatura o de equipo a uno mismo, no tiene sentido y el
-- check lo impide.
create table if not exists rrhh_eval_asignaciones (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references rrhh_empresas(id) on delete restrict,
  ciclo_id      uuid not null references rrhh_eval_ciclos(id) on delete cascade,
  tipo          text not null,
  evaluador_id  uuid not null references employees(id) on delete cascade,
  evaluado_id   uuid not null references employees(id) on delete cascade,
  estado        text not null default 'pendiente',
  enviada_el    timestamptz,
  created_at    timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_asignaciones_tipo_valido') then
    alter table rrhh_eval_asignaciones
      add constraint rrhh_eval_asignaciones_tipo_valido
      check (tipo in ('auto', 'lider', 'equipo'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_asignaciones_estado_valido') then
    alter table rrhh_eval_asignaciones
      add constraint rrhh_eval_asignaciones_estado_valido
      check (estado in ('pendiente', 'en_curso', 'enviada'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_asignaciones_auto_coherente') then
    alter table rrhh_eval_asignaciones
      add constraint rrhh_eval_asignaciones_auto_coherente
      check ((tipo = 'auto') = (evaluador_id = evaluado_id));
  end if;
end $$;

create unique index if not exists rrhh_eval_asignaciones_uq
  on rrhh_eval_asignaciones (ciclo_id, tipo, evaluador_id, evaluado_id);
create index if not exists rrhh_eval_asignaciones_empresa_idx
  on rrhh_eval_asignaciones (empresa_id);
-- La bandeja de quien evalúa: qué le toca contestar.
create index if not exists rrhh_eval_asignaciones_evaluador_idx
  on rrhh_eval_asignaciones (evaluador_id);
create index if not exists rrhh_eval_asignaciones_evaluado_idx
  on rrhh_eval_asignaciones (evaluado_id);

alter table rrhh_eval_asignaciones enable row level security;
revoke all on rrhh_eval_asignaciones from anon, authenticated;
grant all on rrhh_eval_asignaciones to service_role;


-- ──────────────────────────────────────────────────────────────
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- Pegar supabase/migrations/verificar-20261211-evaluaciones360-banco-ciclos.sql en el SQL Editor:
-- es de solo lectura y contesta tabla por tabla (existe, RLS, privilegios) y por constraint.
