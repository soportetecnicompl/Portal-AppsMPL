-- ============================================================
-- RRHH Incremento 4 (B) — evaluaciones de desempeño y disciplina
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: 20260824000000 aplicada (extiende el CHECK de rrhh_documentos.tipo con
-- 'evaluacion' y 'amonestacion', que estas tablas referencian).
--
-- ── Las dos cosas que este archivo existe para que se puedan probar ──
-- Una evaluación de desempeño y una amonestación no valen por lo que dicen: valen por poder
-- demostrar que la persona las vio. En Honduras la constancia escrita es lo que sostiene un despido
-- con causa justificada, y una evaluación que nadie puede probar que se entregó no sirve como
-- antecedente. Así que:
--
--   * la evaluación se FIRMA dentro del portal, y la firma queda con fecha
--   * la amonestación escrita o con suspensión EXIGE el documento adjunto — lo pide un CHECK, no
--     una pantalla
--   * la amonestación guarda el DESCARGO, lo que dijo la persona. Sin él el expediente tiene una
--     sola versión de los hechos, y es la mitad que un juzgado va a pedir
--
-- ── El catálogo de competencias es DATO, no código ──
-- Cambia por puesto y por año, y RRHH va a querer agregar una sin esperar un despliegue. Es la
-- misma decisión que la plantilla de tareas del Incremento 3.
--
-- ── Lo que NO se guarda ──
-- La calificación global de una evaluación NO es una columna: se DERIVA del promedio ponderado de
-- las respuestas. Guardarla sería el mismo contador denormalizado del saldo de vacaciones, y acá el
-- error tiene una forma concreta: alguien corrige la nota de una competencia, la global no se
-- recalcula, y la evaluación firmada muestra un número que no sale de sus propias respuestas.


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_competencias — el catálogo
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_competencias (
  id     uuid primary key default gen_random_uuid(),
  nombre text not null,
  descripcion text not null default '',

  -- Qué se está midiendo. Sirve para agrupar en la pantalla y para que un reporte pueda separar
  -- resultados de conducta sin depender del nombre.
  categoria text not null default 'general'
    check (categoria in ('general', 'tecnica', 'conducta', 'liderazgo')),

  -- Nullable = aplica a todos los puestos. Con puesto = sólo a ese.
  puesto_id uuid references rrhh_puestos(id) on delete cascade,

  -- El peso por defecto de la competencia. El que MANDA es el de la fila de respuesta: una
  -- evaluación ya enviada no puede cambiar de ponderación porque alguien editó el catálogo después.
  peso numeric not null default 1 check (peso > 0),

  orden  integer not null default 100,
  activo boolean not null default true,
  created_at timestamptz not null default now(),

  -- El nombre identifica la competencia dentro de su puesto. Con `puesto_id` nulo el unique no
  -- aplica en Postgres (null nunca es igual a null), así que el índice de abajo cubre ese caso.
  unique (nombre, puesto_id)
);

-- Las generales: un solo nombre para las que aplican a todos los puestos.
create unique index if not exists rrhh_competencias_general_unica
  on rrhh_competencias (nombre) where puesto_id is null;

create index if not exists rrhh_competencias_orden_idx
  on rrhh_competencias (orden, nombre) where activo;

alter table rrhh_competencias enable row level security;
grant all on rrhh_competencias to service_role;

-- Un punto de partida, no la lista de MPL. Se revisa con RRHH y se ajusta desde la tabla.
insert into rrhh_competencias (nombre, categoria, descripcion, peso, orden) values
  ('Cumplimiento de objetivos', 'general',   'Que lo acordado para el período se haya cumplido.', 2, 10),
  ('Calidad del trabajo',       'general',   'Que lo entregado no haya que rehacerlo.', 2, 20),
  ('Conocimiento tecnico',      'tecnica',   'Dominio de lo que el puesto exige saber.', 1, 30),
  ('Puntualidad y asistencia',  'conducta',  'Presencia en el horario acordado.', 1, 40),
  ('Trabajo en equipo',         'conducta',  'Colaboracion con el resto del area.', 1, 50),
  ('Servicio al cliente',       'general',   'Trato y respuesta a quien atiende.', 1, 60),
  ('Iniciativa',                'general',   'Proponer y resolver sin que se lo pidan.', 1, 70)
on conflict do nothing;


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_evaluaciones — la cabecera
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_evaluaciones (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,

  -- El período evaluado, como texto: '2026-S1', '2026', '2026-Q3'. Texto y no un rango de fechas
  -- porque lo que importa es que dos evaluaciones del mismo período se reconozcan como la misma —
  -- y eso lo hace el unique de abajo, no una comparación de fechas.
  periodo text not null,

  evaluador_email text not null default '',

  -- borrador → la está escribiendo el evaluador, nadie más la ve
  -- enviada  → el colaborador ya la puede ver y firmar
  -- firmada  → la vio. Es el estado que hace que sirva como antecedente
  estado text not null default 'borrador'
    check (estado in ('borrador', 'enviada', 'firmada')),

  plan_accion text not null default '',
  comentario_evaluador text not null default '',

  -- Lo que escribió el colaborador al firmar. No es decorativo: es su versión, y una evaluación con
  -- una sola versión de los hechos es la mitad del expediente.
  comentario_colaborador text not null default '',

  enviada_el timestamptz,
  firmada_el timestamptz,

  -- El PDF de la evaluación, si se archiva una copia firmada en papel.
  documento_id uuid references rrhh_documentos(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Una evaluación por persona y período. Es lo que hace que reintentar no duplique.
  unique (employee_id, periodo),

  -- Los tres estados con su fecha. Una evaluación 'firmada' sin `firmada_el` no puede demostrar
  -- cuándo se firmó, que es lo único que la vuelve útil como antecedente.
  constraint rrhh_evaluaciones_enviada_con_fecha
    check (estado = 'borrador' or enviada_el is not null),
  constraint rrhh_evaluaciones_firmada_con_fecha
    check (estado <> 'firmada' or firmada_el is not null)
);

create index if not exists rrhh_evaluaciones_employee_idx
  on rrhh_evaluaciones (employee_id, periodo desc);
-- Para la bandeja del colaborador: lo que tiene pendiente de firmar.
create index if not exists rrhh_evaluaciones_pendientes_idx
  on rrhh_evaluaciones (employee_id) where estado = 'enviada';

alter table rrhh_evaluaciones enable row level security;
grant all on rrhh_evaluaciones to service_role;


-- ──────────────────────────────────────────────────────────────
-- 3. rrhh_evaluacion_respuestas — una fila por competencia
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_evaluacion_respuestas (
  id            uuid primary key default gen_random_uuid(),
  evaluacion_id uuid not null references rrhh_evaluaciones(id) on delete cascade,

  -- `set null` y no `cascade`: si alguien borra una competencia del catálogo, las evaluaciones ya
  -- hechas NO pueden perder sus respuestas. Por eso el nombre se copia en la fila.
  competencia_id uuid references rrhh_competencias(id) on delete set null,

  -- El nombre y el peso COPIADOS al momento de evaluar, no leídos del catálogo al mostrar. Es la
  -- misma decisión que la copia de la plantilla de tareas en el Incremento 3: una evaluación
  -- firmada tiene que seguir diciendo lo mismo dentro de tres años, aunque el catálogo cambie.
  competencia_nombre text not null,
  peso numeric not null default 1 check (peso > 0),

  -- La escala: 1 a 5. Está en el CHECK y no en el código para que ninguna pantalla pueda escribir
  -- un 7 y dejar un promedio que nadie puede interpretar.
  calificacion integer not null check (calificacion between 1 and 5),
  comentario text not null default '',

  created_at timestamptz not null default now(),

  -- Una respuesta por competencia en cada evaluación.
  unique (evaluacion_id, competencia_nombre)
);

create index if not exists rrhh_evaluacion_respuestas_idx
  on rrhh_evaluacion_respuestas (evaluacion_id);

alter table rrhh_evaluacion_respuestas enable row level security;
grant all on rrhh_evaluacion_respuestas to service_role;


-- ──────────────────────────────────────────────────────────────
-- 4. rrhh_amonestaciones — la disciplina, con su constancia
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_amonestaciones (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,

  tipo text not null check (tipo in ('verbal', 'escrita', 'suspension')),
  fecha date not null,

  motivo text not null,

  -- Lo que dijo la persona. Nullable en la práctica (cadena vacía) porque puede no haber contestado
  -- todavía, pero la pantalla lo pide: sin el descargo el expediente tiene una sola versión.
  descargo text not null default '',
  descargo_el timestamptz,

  dias_suspension integer not null default 0 check (dias_suspension >= 0),

  -- `restrict` y NO `set null`, y esto se descubrió probándolo: con `set null`, borrar el documento
  -- intenta poner la columna en null, el CHECK de abajo lo rechaza, y el resultado es que el
  -- documento no se puede borrar NUNCA con un error de constraint que nadie entiende.
  --
  -- `restrict` dice lo mismo a propósito y de frente: la constancia de una amonestación escrita no
  -- es un documento que se borre, es la evidencia. `eliminarDocumento` traduce el error a una frase.
  documento_id uuid references rrhh_documentos(id) on delete restrict,

  registrado_por_email text not null default '',
  notas text not null default '',
  created_at timestamptz not null default now(),

  -- Una suspensión sin días no es una suspensión, y una verbal o escrita con días es un error de
  -- captura que después se lee como días de suspensión que nadie cumplió.
  constraint rrhh_amonestaciones_dias_coherentes check (
    (tipo = 'suspension' and dias_suspension > 0) or
    (tipo <> 'suspension' and dias_suspension = 0)
  ),

  -- LA restricción de este archivo. Una amonestación escrita o una suspensión sin constancia
  -- adjunta no sostiene nada: en Honduras es el documento el que sostiene un despido con causa
  -- justificada. La verbal no lleva documento por definición.
  constraint rrhh_amonestaciones_escrita_con_constancia
    check (tipo = 'verbal' or documento_id is not null),

  constraint rrhh_amonestaciones_motivo_no_vacio check (btrim(motivo) <> '')
);

-- Converge el esquema si esta migración se corrió antes de la corrección de arriba: sin esto, una
-- base creada con `set null` y otra creada de cero se comportarían distinto ante el mismo borrado.
do $$
begin
  if exists (
    select 1 from pg_constraint c
    where c.conrelid = 'rrhh_amonestaciones'::regclass
      and c.contype = 'f'
      and c.conname = 'rrhh_amonestaciones_documento_id_fkey'
      and c.confdeltype <> 'r'
  ) then
    alter table rrhh_amonestaciones drop constraint rrhh_amonestaciones_documento_id_fkey;
    alter table rrhh_amonestaciones add constraint rrhh_amonestaciones_documento_id_fkey
      foreign key (documento_id) references rrhh_documentos(id) on delete restrict;
  end if;
end $$;

create index if not exists rrhh_amonestaciones_employee_idx
  on rrhh_amonestaciones (employee_id, fecha desc);

alter table rrhh_amonestaciones enable row level security;
grant all on rrhh_amonestaciones to service_role;


-- ──────────────────────────────────────────────────────────────
-- 5. Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) Las siete competencias sembradas (es una PROPUESTA, hay que revisarla con RRHH):
--
--   select nombre, categoria, peso, orden from rrhh_competencias order by orden;
--
-- 2) Que la constancia sea obligatoria de verdad. Esto debe FALLAR:
--
--   insert into rrhh_amonestaciones (employee_id, tipo, fecha, motivo)
--   values ((select id from employees limit 1), 'escrita', current_date, 'prueba');
--
-- 3) Que la constancia no se pueda borrar mientras la amonestación la use (debe FALLAR con un
--    error de clave foránea, que la aplicación traduce a una frase):
--
--   delete from rrhh_documentos where id = (select documento_id from rrhh_amonestaciones limit 1);
--
-- 4) Que una suspensión sin días falle, y una verbal con días también:
--
--   insert into rrhh_amonestaciones (employee_id, tipo, fecha, motivo, dias_suspension)
--   values ((select id from employees limit 1), 'suspension', current_date, 'prueba', 0);
