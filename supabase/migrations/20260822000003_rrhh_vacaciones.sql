-- ============================================================
-- RRHH Incremento 2 — vacaciones, solicitudes y ausencias
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: las siete migraciones de los Incrementos 0 y 1 aplicadas.
--
-- NADA de compensación entra acá. Las vacaciones pagadas y el descuento por permiso sin sueldo
-- son cálculo de PLANILLA (Incremento 5): esta migración registra el HECHO —cuántos días, de qué
-- tipo, cuándo— y no su valor en lempiras.
--
-- Y NO hay ninguna columna de saldo. El saldo se DERIVA en lib/rrhh/saldo.ts a partir de los
-- períodos y las ausencias. Un contador denormalizado es la forma más común de que un módulo de
-- vacaciones empiece a mentir: alguien corrige una ausencia a mano, el contador no se enteró, y
-- desde ahí los dos números discrepan sin que nadie sepa cuál es el bueno.


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_feriados — los feriados son DATOS, no un algoritmo
-- ──────────────────────────────────────────────────────────────
-- Los feriados de Honduras se dividen en fijos (1 de enero, 14 de abril, 1 de mayo,
-- 15 de septiembre, 25 de diciembre) y MÓVILES: la Semana Santa, que depende de la Pascua, y la
-- Semana Morazánica, que el Decreto 130-2014 creó consolidando el 3, 12 y 21 de octubre.
--
-- Los móviles NO se calculan en código, y es una decisión deliberada:
--   1. Un algoritmo de Pascua o una regla de la Semana Morazánica enterrados en un .ts serían
--      una constante disfrazada — exactamente lo que el spec prohíbe para los parámetros legales.
--   2. Un feriado mal calculado descuenta un día de vacaciones que no corresponde, y eso el
--      colaborador lo nota. Es mejor no tener el dato y avisarlo que tenerlo mal y callarlo.
--
-- lib/rrhh/habiles.ts:aniosIncompletos existe justamente para que la pantalla AVISE cuando a un año
-- le faltan feriados, en vez de contar días hábiles con datos incompletos. (Se llamaba
-- `aniosSinFeriados` y medía si el año tenía ALGÚN feriado; con los fijos sembrados de corrido eso
-- daba por bueno un año sin móviles. Ahora se mide por los móviles.)
create table if not exists rrhh_feriados (
  -- La fecha ES la clave: un feriado es una fecha, y así no se puede duplicar por descuido.
  fecha      date primary key,
  nombre     text not null,
  tipo       text not null default 'fijo' check (tipo in ('fijo', 'movil')),
  created_at timestamptz not null default now()
);

create index if not exists rrhh_feriados_anio_idx on rrhh_feriados ((extract(year from fecha)));

alter table rrhh_feriados enable row level security;
grant all on rrhh_feriados to service_role;

-- Seed de los FIJOS, 2026 a 2030. Los móviles quedan pendientes de cargar a mano.
insert into rrhh_feriados (fecha, nombre, tipo)
select (a || v.md)::date, v.nombre, 'fijo'
from generate_series(2026, 2030) as a
cross join (values
  ('-01-01', 'Año Nuevo'),
  ('-04-14', 'Día de las Américas'),
  ('-05-01', 'Día del Trabajo'),
  ('-09-15', 'Día de la Independencia'),
  ('-12-25', 'Navidad')
) as v(md, nombre)
on conflict (fecha) do nothing;


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_periodos_vacaciones — un período por año de servicio
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_periodos_vacaciones (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  numero      integer not null check (numero >= 1),
  desde       date not null,
  hasta       date not null,

  -- Lo que otorga el artículo 346 por ese año de servicio.
  dias_derecho numeric(5,2) not null default 0,

  -- Lo que la persona traía del Excel al momento de la carga inicial. SEPARADO de dias_derecho a
  -- propósito: sin esa separación, un error de importación se vuelve indistinguible de un error
  -- de cálculo, y nadie puede volver a revisarlo.
  dias_iniciales numeric(5,2) not null default 0,

  vence_el    date,
  cerrado     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  unique (employee_id, numero),
  constraint rrhh_periodos_fechas_coherentes check (hasta >= desde)
);

create index if not exists rrhh_periodos_employee_idx on rrhh_periodos_vacaciones (employee_id, numero);

alter table rrhh_periodos_vacaciones enable row level security;
grant all on rrhh_periodos_vacaciones to service_role;

drop trigger if exists rrhh_periodos_updated_at on rrhh_periodos_vacaciones;
create trigger rrhh_periodos_updated_at before update on rrhh_periodos_vacaciones
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 3. rrhh_solicitudes — UNA tabla para todo lo que se aprueba
-- ──────────────────────────────────────────────────────────────
-- Una tabla y no una por tipo. El motivo es de uso, no de normalización: es UNA SOLA BANDEJA de
-- aprobación para la jefatura, un solo motor de estados y un solo lugar donde auditar quién
-- aprobó qué. Misma lección que lib/reclamos/estados.ts.
create table if not exists rrhh_solicitudes (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,

  tipo text not null
    check (tipo in ('vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office')),
  estado text not null default 'pendiente'
    check (estado in ('borrador', 'pendiente', 'aprobada', 'rechazada', 'cancelada')),

  desde date not null,
  hasta date not null,

  -- Se guarda CALCULADO y no se recalcula al leer: los feriados de un año pueden cargarse
  -- después, y una solicitud ya aprobada no puede cambiar de días retroactivamente. Es el mismo
  -- principio del snapshot de la planilla del Incremento 5.
  dias_habiles numeric(5,2) not null default 0,

  motivo             text not null default '',
  solicitante_email  text not null default '',
  aprobador_email    text not null default '',
  resolucion         text not null default '',
  resuelto_el        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint rrhh_solicitudes_fechas_coherentes check (hasta >= desde)
);

create index if not exists rrhh_solicitudes_employee_idx on rrhh_solicitudes (employee_id, desde desc);
-- El índice de la bandeja: solo lo pendiente, que es lo que se consulta en cada carga.
create index if not exists rrhh_solicitudes_pendientes_idx
  on rrhh_solicitudes (created_at) where estado = 'pendiente';

alter table rrhh_solicitudes enable row level security;
grant all on rrhh_solicitudes to service_role;

drop trigger if exists rrhh_solicitudes_updated_at on rrhh_solicitudes;
create trigger rrhh_solicitudes_updated_at before update on rrhh_solicitudes
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 4. rrhh_ausencias — el contrato con la planilla del Incremento 5
-- ──────────────────────────────────────────────────────────────
-- UNA FILA POR DÍA, no un rango. Es la decisión de diseño que más importa de esta migración.
--
-- La planilla del Incremento 5 necesita preguntar "cuántos días de permiso sin sueldo cayeron en
-- esta quincena", y una quincena puede cortar un rango por la mitad. Con rangos, esa consulta
-- exige aritmética de intersección en cada corrida y en cada tipo de ausencia. Con una fila por
-- día, es un `count` con un `between`.
--
-- El costo es volumen, y es aceptable: 60 personas con 20 días de vacaciones al año son 1.200
-- filas anuales.
create table if not exists rrhh_ausencias (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  fecha       date not null,
  tipo        text not null
    check (tipo in ('vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office',
                    'incapacidad', 'falta_injustificada')),

  -- De dónde salió: de una solicitud aprobada o de un registro directo de RRHH (una incapacidad,
  -- una falta). Las dos son ausencias reales y la planilla las trata igual.
  origen text not null default 'solicitud' check (origen in ('solicitud', 'directa')),

  solicitud_id uuid references rrhh_solicitudes(id) on delete set null,
  -- A qué período de vacaciones se imputa. Nullable: los permisos no consumen período, y el
  -- motor de saldo sabe repartir FIFO lo que llegue sin imputar.
  periodo_id   uuid references rrhh_periodos_vacaciones(id) on delete set null,

  registrado_por_email text not null default '',
  notas       text not null default '',
  created_at  timestamptz not null default now(),

  -- La misma persona no puede tener dos veces el mismo tipo de ausencia el mismo día. Es lo que
  -- hace idempotente la materialización al aprobar: reintentar no duplica.
  unique (employee_id, fecha, tipo)
);

-- El índice que va a usar la planilla: por persona y rango de fechas.
create index if not exists rrhh_ausencias_employee_fecha_idx on rrhh_ausencias (employee_id, fecha);
create index if not exists rrhh_ausencias_solicitud_idx
  on rrhh_ausencias (solicitud_id) where solicitud_id is not null;
-- Para el calendario de ausencias, que consulta por rango sin filtrar por persona.
create index if not exists rrhh_ausencias_fecha_idx on rrhh_ausencias (fecha);

alter table rrhh_ausencias enable row level security;
grant all on rrhh_ausencias to service_role;


-- ──────────────────────────────────────────────────────────────
-- 5. Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) Qué años tienen feriados cargados y cuántos. Los fijos son 5 por año; si un año dice 5,
--    le faltan los MÓVILES (Semana Santa y Semana Morazánica):
--
--   select extract(year from fecha)::int as anio, count(*) as feriados,
--          count(*) filter (where tipo = 'movil') as moviles
--   from rrhh_feriados group by 1 order by 1;
--
-- 2) Ninguna columna de saldo en ninguna tabla nueva (debe dar 0 filas):
--
--   select table_name, column_name from information_schema.columns
--   where table_name like 'rrhh_%'
--     and (column_name like '%saldo%' or column_name like '%disponible%');
