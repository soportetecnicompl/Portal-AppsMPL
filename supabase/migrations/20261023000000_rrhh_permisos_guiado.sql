-- ============================================================
-- Vacaciones y Permisos guiado: horas, sueldo, etapas y eventos de calendario
-- ============================================================
-- Spec: docs/superpowers/specs/2026-10-22-vacaciones-permisos-guiado-design.md (§5 y §10b)
--
-- Idempotente. Se corre A MANO en el SQL Editor de Supabase: el MCP no alcanza el proyecto del
-- portal. Después se corre verificar-20261023-permisos.sql (solo lectura) y todo tiene que decir OK.
-- ORDEN DE DESPLIEGUE: esta migración corre ANTES de desplegar el PR 1 de permisos guiados, que es
-- el primero que escribe estas columnas y tipos.
--
-- Toca de lo existente, todo ADITIVO:
--  * rrhh_solicitudes: dos tipos (diligencia_personal, salida_trabajo), dos estados (pendiente_rrhh,
--    registrada), las horas, el destino, el sueldo propuesto y el confirmado, quién aprobó como jefe
--    y cuándo, y `flujo`.
--  * rrhh_ausencias: los dos tipos por horas y sus horas.
--  * rrhh_notificaciones: el CHECK de tipo se recrea con los seis tipos de 20261018, caso_novedad
--    (de 20261022, casos de RRHH) y
--    solicitud_paso_rrhh y salida_registrada.
-- Crea: rrhh_eventos_calendario (la cola de eventos de Google Calendar) y google_calendarios (el
-- calendario compartido de cada empresa). RLS activada sin políticas y grant solo a service_role,
-- como el resto de RRHH: el control es el guard del servidor.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * `flujo` arranca en 1 para TODO lo ya cargado, incluidas las `pendiente` de hoy: siguen
--    resolviéndose en una sola etapa, como cuando se pidieron. Las solicitudes guiadas nacen con
--    flujo = 2 porque las escribe así el código, no por un default. Ningún update toca lo cargado.
--  * Las horas se exigen en los dos tipos por horas y se prohíben en el resto; en esos tipos la
--    solicitud es de un solo día (hasta = desde) y no cruza la medianoche (hora_hasta > hora_desde).
--  * sueldo_propuesto y sueldo_confirmado nulos son válidos: nulo = todavía no se decidió.
--  * El máximo de horas de una diligencia (`diligencia.max_horas`, 4 por defecto) lo lee el código de
--    rrhh_politicas y NO se siembra: la unidad de esa tabla no tiene horas, y sin fila vale 4.
--  * ORDEN OBLIGATORIO CON LA MIGRACIÓN DE CASOS (PR #108): 20261022 (casos) se corre PRIMERO y
--    20261023 (este archivo) se corre DESPUÉS. Las dos recrean el CHECK de tipo de rrhh_notificaciones;
--    este incluye los nueve tipos (los seis de 20261018, caso_novedad y los dos nuevos). Si casos se
--    corriera después, su CHECK de siete tipos borraría solicitud_paso_rrhh y salida_registrada hasta
--    volver a correr este archivo (es idempotente).
--  * rrhh_ausencias: se AGREGA un índice único (employee_id, fecha, tipo, hora_desde) NULLS NOT
--    DISTINCT y se CONSERVA el unique viejo de 3 columnas (que todavía impide dos diligencias el
--    mismo día). Orden en dos pasos para no romper nada entre el SQL y el despliegue:
--      1. esta migración agrega el índice de 4 columnas (con el de 3 presente es redundante);
--      2. la PR 1 cambia los upserts a `on conflict (employee_id, fecha, tipo, hora_desde)`;
--      3. 20261023000001_rrhh_ausencias_quita_unique3.sql quita `rrhh_ausencias_employee_id_fecha_tipo_key`
--         con el despliegue del PR 2 (DESPUÉS del código que ya usa las 4 columnas; no con el PR 1).
--    El solapamiento de horas de la misma persona y día NO lo impide la base (haría falta
--    btree_gist): lo rechaza la acción (Tasks 4 y 5).
--  * rrhh_eventos_calendario.solicitud_id va en cascada: solo se borra una solicitud cuando se borra
--    a la persona entera, y para entonces sus eventos de Google se limpian a mano.

begin;

-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_solicitudes: columnas nuevas.
-- ──────────────────────────────────────────────────────────────
alter table rrhh_solicitudes add column if not exists hora_desde time;
alter table rrhh_solicitudes add column if not exists hora_hasta time;
alter table rrhh_solicitudes add column if not exists destino text;
alter table rrhh_solicitudes add column if not exists sueldo_propuesto text;
alter table rrhh_solicitudes add column if not exists sueldo_confirmado text;
alter table rrhh_solicitudes add column if not exists jefe_aprobo_email text;
alter table rrhh_solicitudes add column if not exists jefe_resolvio_el timestamptz;

-- Al agregarse, todas las filas existentes toman el default: flujo = 1. Si la columna ya existía con
-- otro default o sin NOT NULL, la re-corrida lo repara.
alter table rrhh_solicitudes add column if not exists flujo smallint not null default 1;
alter table rrhh_solicitudes alter column flujo set default 1;
alter table rrhh_solicitudes alter column flujo set not null;


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_solicitudes: checks. Se recrean siempre: la definición vigente es la de este archivo.
-- ──────────────────────────────────────────────────────────────
alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_tipo_check;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_tipo_check check (
  tipo in ('vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office',
           'diligencia_personal', 'salida_trabajo')
);

alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_estado_check;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_estado_check check (
  estado in ('borrador', 'pendiente', 'pendiente_rrhh', 'aprobada', 'rechazada', 'cancelada', 'registrada')
);

alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_flujo_check;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_flujo_check check ( flujo in (1, 2) );

alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_sueldo_propuesto_check;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_sueldo_propuesto_check check (
  sueldo_propuesto in ('con_sueldo', 'sin_sueldo')
);

alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_sueldo_confirmado_check;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_sueldo_confirmado_check check (
  sueldo_confirmado in ('con_sueldo', 'sin_sueldo')
);

alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_por_horas;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_por_horas check (
  (tipo in ('diligencia_personal', 'salida_trabajo')
    and hora_desde is not null and hora_hasta is not null and hora_hasta > hora_desde and hasta = desde)
  or (tipo not in ('diligencia_personal', 'salida_trabajo') and hora_desde is null and hora_hasta is null)
);

alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_destino;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_destino check ( destino is null or tipo = 'salida_trabajo' );


-- ──────────────────────────────────────────────────────────────
-- 3. rrhh_ausencias: los dos tipos por horas y sus horas. Sigue siendo una fila por día.
-- ──────────────────────────────────────────────────────────────
alter table rrhh_ausencias add column if not exists hora_desde time;
alter table rrhh_ausencias add column if not exists hora_hasta time;

alter table rrhh_ausencias drop constraint if exists rrhh_ausencias_tipo_check;
alter table rrhh_ausencias add constraint rrhh_ausencias_tipo_check check (
  tipo in ('vacaciones', 'permiso_con_sueldo', 'permiso_sin_sueldo', 'home_office',
           'incapacidad', 'falta_injustificada', 'diligencia_personal', 'salida_trabajo')
);

-- La unicidad que deja dos diligencias el mismo día a distinta hora. NULLS NOT DISTINCT: en los
-- tipos de día completo (hora_desde nula) sigue siendo una fila por persona, día y tipo. Se recrea
-- siempre: con `if not exists`, un índice del mismo nombre sin UNIQUE sobreviviría a la re-corrida.
-- El unique viejo (employee_id, fecha, tipo) SE CONSERVA a propósito: el código desplegado hace
-- `on conflict (employee_id, fecha, tipo)` y sin ese índice exacto falla con 42P10. La PR 1 pasa los
-- upserts a 4 columnas; 20261023000001 lo quita con el despliegue del PR 2.
drop index if exists rrhh_ausencias_una_por_dia_y_hora;
create unique index rrhh_ausencias_una_por_dia_y_hora
  on rrhh_ausencias (employee_id, fecha, tipo, hora_desde) nulls not distinct;

alter table rrhh_ausencias drop constraint if exists rrhh_ausencias_por_horas;
alter table rrhh_ausencias add constraint rrhh_ausencias_por_horas check (
  (tipo in ('diligencia_personal', 'salida_trabajo')
    and hora_desde is not null and hora_hasta is not null and hora_hasta > hora_desde)
  or (tipo not in ('diligencia_personal', 'salida_trabajo') and hora_desde is null and hora_hasta is null)
);


-- ──────────────────────────────────────────────────────────────
-- 4. rrhh_notificaciones: los dos tipos nuevos, sin perder ninguno de 20261018 ni caso_novedad (20261022).
-- ──────────────────────────────────────────────────────────────
alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check (
  tipo in ('solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta',
           'tramite_nuevo', 'tramite_resuelto', 'caso_novedad', 'solicitud_paso_rrhh', 'salida_registrada')
);


-- ──────────────────────────────────────────────────────────────
-- 5. La cola de eventos de Google Calendar: un evento por solicitud y destino.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_eventos_calendario (
  id              uuid primary key default gen_random_uuid(),
  solicitud_id    uuid not null references rrhh_solicitudes(id) on delete cascade,
  empresa_id      uuid not null references rrhh_empresas(id),
  destino         text not null check (destino in ('personal', 'compartido')),
  google_event_id text,
  calendar_id     text,
  estado          text not null default 'pendiente'
    check (estado in ('pendiente', 'creado', 'borrar', 'borrado', 'error')),
  intentos        integer not null default 0 check (intentos >= 0),
  ultimo_error    text check (char_length(ultimo_error) <= 500),
  creado_el       timestamptz not null default now(),
  actualizado_el  timestamptz not null default now(),

  -- Un reintento o dos aprobaciones simultáneas no crean dos eventos en el mismo calendario.
  constraint rrhh_eventos_calendario_uno_por_destino unique (solicitud_id, destino)
);

-- Lo que el reintento diario tiene que mirar.
create index if not exists rrhh_eventos_calendario_cola_idx
  on rrhh_eventos_calendario (empresa_id, estado) where estado in ('pendiente', 'borrar', 'error');

alter table rrhh_eventos_calendario enable row level security;
revoke all on rrhh_eventos_calendario from anon, authenticated;
grant select, insert, update, delete on rrhh_eventos_calendario to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke truncate, trigger, references on rrhh_eventos_calendario from service_role;


-- ──────────────────────────────────────────────────────────────
-- 6. El calendario compartido "Ausencias" de cada empresa. Lo crea y lo comparte a mano el
--    administrador de Google; acá solo se guarda su id.
-- ──────────────────────────────────────────────────────────────
create table if not exists google_calendarios (
  empresa_id  uuid primary key references rrhh_empresas(id),
  calendar_id text not null check (btrim(calendar_id) <> ''),
  activo      boolean not null default true
);

alter table google_calendarios enable row level security;
revoke all on google_calendarios from anon, authenticated;
grant select, insert, update, delete on google_calendarios to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke truncate, trigger, references on google_calendarios from service_role;

commit;
