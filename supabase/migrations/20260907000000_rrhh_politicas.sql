-- ──────────────────────────────────────────────────────────────────────────────
-- Políticas internas: lo que decide MPL, separado de lo que manda la ley
-- ──────────────────────────────────────────────────────────────────────────────
--
-- La primera es la anticipación mínima para pedir vacaciones. En la reunión del 3 de septiembre se
-- acordó "de 2 a 3 días" para evitar el "hoy para hoy", y hoy no existe ninguna validación: se
-- puede pedir hoy para hoy y el sistema lo acepta.
--
-- ── Por qué NO va en rrhh_parametros_legales ──
-- Esa tabla ya tiene la forma correcta (clave, valor, unidad, vigencia) y la tentación de reusarla
-- es fuerte. Pero guarda lo que sale de un decreto o un artículo: tiene una columna `fuente` que
-- espera "Código del Trabajo, art. 346" y está versionada por vigencia porque una incapacidad de
-- marzo hay que poder recalcularla con el parámetro de marzo.
--
-- La anticipación mínima no sale de ninguna norma: la decide la gerencia y la puede cambiar mañana.
-- Mezclarlas haría que `fuente` mienta en la mitad de las filas, y sobre todo haría imposible
-- responder la pregunta que alguien va a hacer: "¿qué de esto podemos cambiar nosotros?". Acá la
-- respuesta es "todo"; allá es "nada sin el contador".
--
-- ── Sin vigencia, y es una decisión ──
-- Una política se aplica AL PEDIR y no se vuelve a evaluar. Cambiarla de 2 a 5 días no invalida las
-- solicitudes que ya se aprobaron con la regla anterior, así que no hay nada que recalcular y por
-- lo tanto nada que versionar. Si algún día una política necesitara historia, esta tabla tendría
-- que cambiar de forma — y eso es preferible a arrastrar desde hoy una complejidad que no resuelve
-- ningún problema real.
--
-- Idempotente: se puede volver a correr.

create table if not exists rrhh_politicas (
  -- La clave ES la primary key: hay una sola fila vigente por política, por lo dicho arriba.
  clave text primary key,

  -- NULLABLE a propósito, igual que en rrhh_parametros_legales: una política sembrada en null es
  -- "no configurada", y el código NO la aplica. Es lo que permite instalar esto sin imponerle a
  -- nadie un número que no acordó.
  valor numeric,

  -- Contra qué conteo se mide el número. La reunión dejó abierto si los días eran hábiles o
  -- corridos; en vez de elegir por MPL, la elección es la columna. 'ninguna' queda para las
  -- políticas que sean un sí/no y no un número.
  unidad text not null default 'ninguna'
    check (unidad in ('dias_habiles', 'dias_calendario', 'ninguna')),

  -- Para la pantalla: qué es esto y qué pasa si se cambia. Vive en la base y no en el código
  -- porque quien administra la política es quien tiene que poder leer de qué se trata.
  etiqueta    text not null default '',
  descripcion text not null default '',

  actualizado_por_email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- RLS con CERO políticas: solo la service role key entra. Igual que el resto del módulo — la
-- migración de grants dejó `GRANT ALL ON TABLES TO anon` como default, así que sin esto la tabla
-- nacería legible con la clave anónima que viaja al navegador.
alter table rrhh_politicas enable row level security;
grant all on rrhh_politicas to service_role;

drop trigger if exists rrhh_politicas_updated_at on rrhh_politicas;
create trigger rrhh_politicas_updated_at before update on rrhh_politicas
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- La política sembrada
-- ──────────────────────────────────────────────────────────────
-- El `do nothing` es lo que hace que una segunda pasada no pise el valor que RRHH ya ajustó desde
-- la pantalla. Una migración idempotente que borra lo cargado no es idempotente, es destructiva.
--
-- El valor sembrado (2 días hábiles) es un DEFAULT operativo, no un acuerdo: la reunión dijo "de 2
-- a 3 días" sin decir de qué tipo, así que se toma el extremo MENOS restrictivo del rango con la
-- unidad más estricta, que aterriza cerca de donde caerían "2 a 3 días corridos". Se cambia desde
-- Catálogos en dos clics, sin tocar código ni volver a correr esto.
insert into rrhh_politicas (clave, valor, unidad, etiqueta, descripcion) values
  ('vacaciones.anticipacion_minima', 2, 'dias_habiles',
   'Anticipación mínima para pedir vacaciones',
   'Con cuánto tiempo hay que pedir las vacaciones antes del primer día. Sirve para que la '
   'jefatura pueda organizar la cobertura. Quien aprueba solicitudes puede autorizar una '
   'excepción cuando haya una urgencia real, escribiendo el motivo — sin esa salida, la primera '
   'urgencia legítima obliga a registrarla por fuera del sistema. En cero, no se exige nada.')
on conflict (clave) do nothing;


-- ──────────────────────────────────────────────────────────────
-- La excepción, en la solicitud donde se usó
-- ──────────────────────────────────────────────────────────────
-- Cuando alguien se salta el mínimo, el motivo va EN LA SOLICITUD y no en una bitácora aparte:
-- quien la aprueba tiene que verlo mientras decide, no después y en otra pantalla. Vacío significa
-- que la solicitud cumplió la anticipación normalmente.
alter table rrhh_solicitudes
  add column if not exists excepcion_anticipacion text not null default '';

comment on column rrhh_solicitudes.excepcion_anticipacion is
  'Motivo por el que se autorizó pedir con menos anticipación que la mínima. Vacío = la solicitud '
  'cumplió la política. Lo escribe quien tiene permiso de aprobar, al crear o editar la solicitud.';


-- ──────────────────────────────────────────────────────────────
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) La política quedó sembrada:
--
--   select clave, valor, unidad from rrhh_politicas;
--
--   Esperado: vacaciones.anticipacion_minima | 2 | dias_habiles
--
-- 2) La columna de la excepción existe y arranca vacía en todas las solicitudes:
--
--   select count(*) as total,
--          count(*) filter (where excepcion_anticipacion = '') as sin_excepcion
--     from rrhh_solicitudes;
--
-- 3) Para apagar la política sin borrarla (deja de exigirse anticipación):
--
--   update rrhh_politicas set valor = null where clave = 'vacaciones.anticipacion_minima';
