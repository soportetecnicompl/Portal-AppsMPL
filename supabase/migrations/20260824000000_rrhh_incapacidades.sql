-- ============================================================
-- RRHH Incremento 4 (A) — incapacidades y parámetros legales
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: las diez migraciones de los Incrementos 0 a 3 aplicadas.
--
-- ── Una incapacidad EXTIENDE la ausencia, no la duplica ──
-- Los días siguen viviendo en `rrhh_ausencias` con `tipo = 'incapacidad'`, que es el contrato con
-- la planilla desde el Incremento 2. Lo que esta tabla agrega es el CASO: el tipo, la boleta, el
-- médico, el centro. Dos tablas contando los mismos días es la forma más rápida de que la planilla
-- y el expediente discrepen — y discrepen en dinero.
--
-- ── El reparto patrono / IHSS es un PARÁMETRO, y hoy NO está cargado ──
-- Cuántos días paga el patrono antes de que entre el subsidio del IHSS no se puede afirmar con
-- certeza sin confirmarlo con el contador. Así que aquí se siembra la ESTRUCTURA con `valor` nulo,
-- y el motor devuelve "sin parámetro" en vez de un número. Un reparto mal calculado es dinero mal
-- pagado a una persona, y sale plausible: preferimos no tener el número y decirlo, que tenerlo mal
-- y callarlo.
--
-- ── Lo que esta tabla NO guarda ──
-- Ni `dias_empleador` ni `dias_ihss` ni `dias_habiles`. Se DERIVAN: los primeros del parámetro
-- vigente a la fecha de inicio, el último del motor de días hábiles con los feriados del año. Es
-- la misma decisión del saldo de vacaciones, y aquí tiene un motivo concreto y presente: los
-- feriados MÓVILES de 2026 y 2027 todavía no están cargados (ver PENDIENTES.md §2-ter). Cualquier
-- conteo de días hábiles que se guardara hoy quedaría mal el día que se carguen, y quedaría mal en
-- silencio. Lo que SÍ se guarda es `dias_boleta`: el número que escribió el médico, que es un
-- hecho del documento y no un cálculo, y que existe justamente para poder contrastarlo.


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_parametros_legales — versionada por vigencia
-- ──────────────────────────────────────────────────────────────
-- El spec la ubica en el Incremento 5 (ISR, IHSS, RAP, INFOP). Se adelanta porque este incremento
-- la necesita, y adelantarla es más barato que hardcodear un número y después perseguirlo por el
-- código.
--
-- Versionada y no una fila por clave: recalcular una incapacidad de marzo con el parámetro de
-- agosto daría un número distinto al que se pagó. Un período histórico tiene que poder recalcularse
-- con los parámetros de SU época.
create table if not exists rrhh_parametros_legales (
  id    uuid primary key default gen_random_uuid(),
  clave text not null,

  -- NULLABLE a propósito. Una clave sembrada con valor nulo es lo que hace que la pantalla avise
  -- en vez de calcular. No es un dato faltante por descuido: es el estado "falta confirmarlo".
  valor numeric,

  -- En qué está expresado el valor. No es decorativa: el motor la lee para saber CONTRA QUÉ conteo
  -- aplicar el número, y una unidad que no reconozca la rechaza en vez de suponer días calendario.
  -- 'porcentaje' y 'lempiras' quedan admitidas para lo que viene en el Incremento 5.
  unidad text not null
    check (unidad in ('dias_calendario', 'dias_habiles', 'porcentaje', 'lempiras')),

  vigente_desde date not null,
  -- Nulo = vigente. Es el estado normal de la fila que rige hoy.
  vigente_hasta date,

  -- De dónde sale el número: el decreto, el artículo, el acuerdo. Quien mire un reparto tiene que
  -- poder ver de qué norma salió sin salir de la pantalla.
  fuente text not null default '',
  nota   text not null default '',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (clave, vigente_desde),

  constraint rrhh_parametros_vigencia_coherente
    check (vigente_hasta is null or vigente_hasta >= vigente_desde)
);

-- A lo sumo UNA vigencia abierta por clave. No cubre todo el solapamiento posible —para eso haría
-- falta una restricción de exclusión y con ella la extensión btree_gist, que en un Supabase
-- administrado es una dependencia nueva y no una línea más— pero sí cubre el error que de verdad
-- se comete: cargar el parámetro nuevo sin cerrar el anterior, y quedarse con dos filas vigentes
-- al mismo tiempo. Con dos, el motor tendría que elegir, y elegir mal es pagar mal.
create unique index if not exists rrhh_parametros_una_vigencia_abierta
  on rrhh_parametros_legales (clave) where vigente_hasta is null;

create index if not exists rrhh_parametros_clave_idx
  on rrhh_parametros_legales (clave, vigente_desde desc);

alter table rrhh_parametros_legales enable row level security;
grant all on rrhh_parametros_legales to service_role;

-- Se siembran las CLAVES, no los valores.
--
-- El `do nothing` no es un detalle: es lo que impide que una tercera pasada de esta migración
-- pise un valor que el contador ya cargó. Una migración idempotente que borra datos cargados no
-- es idempotente, es destructiva.
--
-- Para cargarlos: Catálogos → Parámetros legales, en el portal. Esa pantalla obliga a citar la
-- norma y a decir si un cambio es una CORRECCIÓN (el número estaba mal y nunca rigió) o una
-- VIGENCIA NUEVA (la norma cambió) — una distinción que un `update` a mano se salta en silencio y
-- que decide si una incapacidad vieja se sigue repartiendo bien.
--
-- El equivalente crudo, sólo si hiciera falta desde el SQL Editor:
--   update rrhh_parametros_legales
--      set valor = <dias>, fuente = '<decreto o artículo>', nota = '', updated_at = now()
--    where clave = 'incapacidad.enfermedad.dias_patrono' and vigente_hasta is null;
insert into rrhh_parametros_legales (clave, valor, unidad, vigente_desde, fuente, nota) values
  ('incapacidad.enfermedad.dias_patrono', null, 'dias_calendario', date '2026-01-01', '',
   'PENDIENTE: confirmar con el contador cuantos dias calendario paga el patrono antes del subsidio del IHSS por enfermedad. Mientras valor sea nulo la pantalla registra la incapacidad y avisa, sin calcular el reparto.'),
  ('incapacidad.maternidad.dias_patrono', null, 'dias_calendario', date '2026-01-01', '',
   'PENDIENTE: confirmar con el contador. La maternidad tiene su propio plazo y no es el mismo que el de enfermedad.'),
  ('incapacidad.riesgo_profesional.dias_patrono', null, 'dias_calendario', date '2026-01-01', '',
   'PENDIENTE: confirmar con el contador. El riesgo profesional lo cubre el IHSS con reglas propias.')
on conflict (clave, vigente_desde) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_incapacidades — el caso; los días están en rrhh_ausencias
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_incapacidades (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,

  tipo text not null check (tipo in ('enfermedad', 'maternidad', 'riesgo_profesional')),

  desde date not null,
  hasta date not null,

  -- Los días que escribió el médico en la boleta. Nullable porque no toda boleta los dice.
  -- No es el conteo del sistema ni pretende serlo: está para poder contrastar uno con otro y
  -- que una discrepancia se vea, en vez de que el sistema imponga su número en silencio.
  dias_boleta integer check (dias_boleta is null or dias_boleta > 0),

  diagnostico   text not null default '',
  medico        text not null default '',
  centro_medico text not null default '',

  -- La boleta escaneada, en el expediente. `set null` y no `cascade`: si alguien borra el archivo,
  -- la incapacidad sigue habiendo existido.
  boleta_documento_id uuid references rrhh_documentos(id) on delete set null,

  -- No se borra: se anula. Una incapacidad registrada por error y después borrada deja los días
  -- sin explicación en la planilla del mes que ya se pagó.
  estado text not null default 'registrada' check (estado in ('registrada', 'anulada')),

  registrado_por_email text not null default '',
  notas                text not null default '',

  anulado_por_email text not null default '',
  anulado_en        timestamptz,
  motivo_anulacion  text not null default '',

  created_at timestamptz not null default now(),

  constraint rrhh_incapacidades_rango_coherente check (hasta >= desde),

  -- Anular sin decir por qué deja un registro que nadie puede auditar después. Es el mismo
  -- criterio que el motivo del rechazo de una solicitud.
  constraint rrhh_incapacidades_anulacion_justificada
    check (estado <> 'anulada' or btrim(motivo_anulacion) <> '')
);

create index if not exists rrhh_incapacidades_employee_idx
  on rrhh_incapacidades (employee_id, desde desc);
-- Para el tablero: las vigentes de todo el padrón por fecha, sin filtrar por persona.
create index if not exists rrhh_incapacidades_desde_idx
  on rrhh_incapacidades (desde) where estado = 'registrada';

alter table rrhh_incapacidades enable row level security;
grant all on rrhh_incapacidades to service_role;


-- ──────────────────────────────────────────────────────────────
-- 3. El vínculo entre la incapacidad y sus días
-- ──────────────────────────────────────────────────────────────
-- Sin esta columna, anular una incapacidad tendría que borrar los días por rango de fechas, y
-- borraría también los que pertenecen a otra. Con ella, se borra lo que esta incapacidad puso.
--
-- `cascade` y no `set null`: un día con `tipo = 'incapacidad'` cuya incapacidad ya no existe es
-- un día que nadie puede explicar.
--
-- Las filas que ya existen quedan en null, y está bien: son las que registró
-- `registrarAusenciaDirecta` antes de que hubiera un caso al que colgarlas.
alter table rrhh_ausencias
  add column if not exists incapacidad_id uuid references rrhh_incapacidades(id) on delete cascade;

create index if not exists rrhh_ausencias_incapacidad_idx
  on rrhh_ausencias (incapacidad_id) where incapacidad_id is not null;


-- ──────────────────────────────────────────────────────────────
-- 4. rrhh_documentos.tipo — tres tipos nuevos
-- ──────────────────────────────────────────────────────────────
-- Hoy admite once tipos y ninguno sirve para una boleta de incapacidad, una amonestación ni una
-- evaluación de desempeño. Sin esto, la boleta se guardaría como 'otro' y el tablero de
-- vencimientos no podría distinguirla de un recibo.
--
-- Se vuelve a poner CON EL MISMO NOMBRE que le puso Postgres en la migración del Incremento 1
-- (`rrhh_documentos_tipo_check`), a propósito: así el esquema queda idéntico se llegue por
-- instalación limpia o por este ALTER. Un nombre nuevo dejaría dos esquemas que se comportan igual
-- pero no son el mismo, y la diferencia aparecería años después en un diff que nadie entiende.
--
-- ESPEJO: `TIPOS_DOCUMENTO` en lib/rrhh/documentos.ts tiene que decir exactamente lo mismo.
-- Hay una prueba estructural que lo comprueba (lib/rrhh/documentos.test.ts).
alter table rrhh_documentos drop constraint if exists rrhh_documentos_tipo_check;
alter table rrhh_documentos add constraint rrhh_documentos_tipo_check
  check (tipo in (
    'contrato', 'identidad', 'rtn', 'antecedentes', 'titulo', 'certificado',
    'examen_medico', 'carnet_ihss', 'licencia_conducir', 'constancia',
    'boleta_incapacidad', 'amonestacion', 'evaluacion', 'otro'
  ));


-- ──────────────────────────────────────────────────────────────
-- 5. Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) Los tres parámetros sembrados, y si ya tienen valor. Los tres deben aparecer; `valor` en
--    null es lo esperado hasta que el contador lo confirme:
--
--   select clave, valor, unidad, vigente_desde, vigente_hasta, fuente
--   from rrhh_parametros_legales order by clave;
--
-- 2) Que el CHECK de documentos ya admita los tres tipos nuevos (debe devolver 14 valores):
--
--   select pg_get_constraintdef(oid) from pg_constraint
--   where conrelid = 'rrhh_documentos'::regclass and conname = 'rrhh_documentos_tipo_check';
--
-- 3) Que la columna del vínculo esté y sea nullable:
--
--   select column_name, data_type, is_nullable from information_schema.columns
--   where table_name = 'rrhh_ausencias' and column_name = 'incapacidad_id';
