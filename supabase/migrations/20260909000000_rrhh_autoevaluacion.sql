-- ──────────────────────────────────────────────────────────────────────────────
-- Autoevaluación: la versión del colaborador, al lado de la de su jefatura
-- ──────────────────────────────────────────────────────────────────────────────
--
-- Hoy una evaluación tiene una sola versión de los hechos: la del evaluador. El colaborador
-- escribe un comentario al firmar y nada más — o sea que opina DESPUÉS de ver la nota, sobre algo
-- que ya no puede cambiar.
--
-- Esto agrega la columna que faltaba: la persona califica las mismas competencias, con la misma
-- escala, ANTES de que la evaluación se envíe. Y las dos columnas se leen juntas.
--
-- ── Las dos preguntas van a POLÍTICAS, no al código ──
-- Si la autoevaluación se pide, y si la jefatura la ve mientras escribe la suya o sólo después,
-- son decisiones de MPL con argumentos reales de los dos lados. Verla antes convierte la
-- evaluación en una conversación; no verla evita que la nota de la persona ancle la del jefe.
-- Elegir por MPL sería esconder esa decisión en un archivo.
--
-- Idempotente: se puede volver a correr.


-- ──────────────────────────────────────────────────────────────
-- 1. De quién es cada respuesta
-- ──────────────────────────────────────────────────────────────
-- Las respuestas de los dos viven en la MISMA tabla: son las mismas competencias, el mismo peso y
-- la misma escala. Una tabla aparte para la autoevaluación duplicaría el CHECK de la escala y la
-- copia del nombre de la competencia, y esas dos cosas son justo las que no pueden divergir para
-- que las columnas se puedan comparar renglón contra renglón.
alter table rrhh_evaluacion_respuestas
  add column if not exists origen text not null default 'evaluador'
    check (origen in ('evaluador', 'colaborador'));

comment on column rrhh_evaluacion_respuestas.origen is
  'Quién dio esta calificación. Las filas que existían antes de la autoevaluación son todas del '
  'evaluador, y por eso ese es el default.';

-- El unique pasa a incluir el origen: cada uno responde una vez por competencia, no uno de los dos.
-- Sin esto, la autoevaluación pisaría la respuesta del evaluador con el mismo upsert.
alter table rrhh_evaluacion_respuestas
  drop constraint if exists rrhh_evaluacion_respuestas_evaluacion_id_competencia_nombre_key;

create unique index if not exists rrhh_evaluacion_respuestas_uq
  on rrhh_evaluacion_respuestas (evaluacion_id, competencia_nombre, origen);


-- ──────────────────────────────────────────────────────────────
-- 2. Cuándo se cerró la autoevaluación
-- ──────────────────────────────────────────────────────────────
-- Nulo = la persona todavía la puede escribir. Con fecha = la envió y ya no la cambia.
--
-- Que se CIERRE es lo que la vuelve una opinión y no un ajuste posterior: sin esto, alguien podría
-- ver la nota de su jefe y reescribir la suya para que coincida — o para que no. La misma razón por
-- la que una evaluación enviada no se edita.
alter table rrhh_evaluaciones
  add column if not exists autoevaluacion_enviada_el timestamptz;

comment on column rrhh_evaluaciones.autoevaluacion_enviada_el is
  'Cuándo el colaborador cerró su autoevaluación. Nulo mientras la puede escribir. Al enviarla '
  'deja de poder cambiarla, para que sea su versión y no un ajuste después de ver la del jefe.';

-- Para la bandeja del colaborador: qué evaluaciones esperan su autoevaluación.
create index if not exists rrhh_evaluaciones_autoevaluacion_pendiente_idx
  on rrhh_evaluaciones (employee_id)
  where estado = 'borrador' and autoevaluacion_enviada_el is null;


-- ──────────────────────────────────────────────────────────────
-- 3. Las dos políticas
-- ──────────────────────────────────────────────────────────────
-- `unidad = 'ninguna'` es el caso que esa columna ya preveía: una política que es un sí/no y no un
-- número. 0 = no, 1 = sí.
--
-- Los valores sembrados son un DEFAULT operativo y no un acuerdo: se pide la autoevaluación, y la
-- jefatura NO la ve hasta enviar la suya. Se elige así porque es la opción que no se puede
-- deshacer al revés — si la nota de la persona ancla la del jefe, eso ya pasó y no hay forma de
-- saber cuánto influyó. Las dos se cambian desde Catálogos en un clic.
insert into rrhh_politicas (clave, valor, unidad, etiqueta, descripcion) values
  ('desempeno.autoevaluacion', 1, 'ninguna',
   'Pedir autoevaluación al colaborador',
   'Si la persona califica las mismas competencias que su jefatura, antes de que la evaluación se '
   'envíe. En cero, la evaluación funciona como hasta ahora: una sola columna.'),
  ('desempeno.autoevaluacion_visible_antes', 0, 'ninguna',
   'La jefatura ve la autoevaluación mientras escribe la suya',
   'En cero, la jefatura sabe que la persona ya se autoevaluó pero no ve las notas hasta enviar la '
   'suya: así su criterio no queda anclado por el de la persona. En uno, la ve mientras evalúa, '
   'que convierte la evaluación en una conversación desde el principio. Sólo aplica si se pide la '
   'autoevaluación.')
on conflict (clave) do nothing;


-- ──────────────────────────────────────────────────────────────
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) Las respuestas que ya existían quedaron como del evaluador:
--
--   select origen, count(*) from rrhh_evaluacion_respuestas group by origen;
--
-- 2) El unique nuevo permite las dos columnas y sigue impidiendo duplicar una:
--
--   select indexdef from pg_indexes where indexname = 'rrhh_evaluacion_respuestas_uq';
--
-- 3) Las dos políticas quedaron sembradas:
--
--   select clave, valor, unidad from rrhh_politicas where clave like 'desempeno.%';
