-- ══════════════════════════════════════════════════════════════════════════════
-- Comentarios sobre solicitudes e incapacidades
-- ══════════════════════════════════════════════════════════════════════════════
--
-- ── El problema ──
-- Una solicitud tenía UN campo de texto de quien la resolvía (`resolucion`) y una incapacidad
-- tenía `notas` y `motivo_anulacion`. Los tres son de una sola voz y de un solo momento: no hay
-- forma de preguntar "¿podés mover esas fechas al lunes?" y que la respuesta quede junto a la
-- pregunta. La conversación terminaba en WhatsApp y la decisión quedaba sin su porqué.
--
-- ── Por qué DOS columnas y no una pareja (entidad, entidad_id) ──
-- El patrón polimórfico —una columna con el nombre de la tabla y otra con el id— es más corto y no
-- se puede verificar: Postgres no sabe a qué tabla apunta `entidad_id`, así que no hay clave
-- foránea, y un comentario puede quedar apuntando a una fila borrada sin que nada se queje.
--
-- Con dos columnas nullables hay DOS claves foráneas reales, con su `on delete cascade`, y un
-- CHECK que obliga a que exactamente una esté puesta. Cuesta una columna por tipo de conversación
-- y a cambio la base garantiza que todo comentario cuelga de algo que existe.
--
-- Idempotente: se puede correr dos veces.

create table if not exists rrhh_comentarios (
  id uuid primary key default gen_random_uuid(),

  -- Exactamente una de las dos. Ver el CHECK de abajo.
  solicitud_id   uuid references rrhh_solicitudes(id)   on delete cascade,
  incapacidad_id uuid references rrhh_incapacidades(id) on delete cascade,

  -- El correo y no un user_id: `portal_users` y `employees` son tablas distintas sin FK entre
  -- ellas, y el módulo entero ya usa el correo como llave (ver lib/rrhh/alcance.ts). Un id de una
  -- de las dos dejaría fuera a quien está en la otra.
  autor_email text not null,

  texto text not null,

  created_at timestamptz not null default now(),

  -- Ni cero dueños (un comentario huérfano) ni dos (un comentario que dice dos cosas a la vez).
  constraint rrhh_comentarios_un_solo_dueno check (
    (solicitud_id is not null)::int + (incapacidad_id is not null)::int = 1
  ),

  -- Un comentario vacío es ruido en el hilo: ocupa lugar y no dice nada. Se rechaza en la base
  -- además de en la acción, porque la acción se puede olvidar y la base no.
  constraint rrhh_comentarios_texto_no_vacio check (btrim(texto) <> '')
);

-- Los dos hilos se leen enteros y en orden. Índices parciales: un comentario tiene una sola de las
-- dos columnas, así que la mitad de la tabla no le sirve a cada índice.
create index if not exists rrhh_comentarios_solicitud_idx
  on rrhh_comentarios (solicitud_id, created_at) where solicitud_id is not null;
create index if not exists rrhh_comentarios_incapacidad_idx
  on rrhh_comentarios (incapacidad_id, created_at) where incapacidad_id is not null;

alter table rrhh_comentarios enable row level security;
grant all on rrhh_comentarios to service_role;


-- ══════════════════════════════════════════════════════════════════════════════
-- El rastro de las modificaciones
-- ══════════════════════════════════════════════════════════════════════════════
--
-- Editar una solicitud APROBADA o una incapacidad REGISTRADA mueve días que la planilla ya cuenta.
-- Eso no puede pasar sin dejar quién lo hizo y por qué: sin este rastro, un rango cambiado se ve
-- exactamente igual que uno bien capturado desde el principio.
--
-- No se guarda el valor anterior. Sería un historial de versiones, que es otra cosa y bastante más
-- tabla; lo que hace falta acá es que la modificación sea VISIBLE y tenga autor y motivo. Si más
-- adelante hace falta el "antes", el lugar es una tabla de auditoría, no más columnas en éstas.

alter table rrhh_solicitudes add column if not exists modificado_por_email text not null default '';
alter table rrhh_solicitudes add column if not exists modificado_en timestamptz;
alter table rrhh_solicitudes add column if not exists motivo_modificacion text not null default '';

alter table rrhh_incapacidades add column if not exists modificado_por_email text not null default '';
alter table rrhh_incapacidades add column if not exists modificado_en timestamptz;
alter table rrhh_incapacidades add column if not exists motivo_modificacion text not null default '';

-- Si hay motivo, hay autor y fecha. Los tres campos son un solo hecho, y dos de tres es un dato a
-- medias que después nadie puede interpretar.
alter table rrhh_solicitudes drop constraint if exists rrhh_solicitudes_modificacion_completa;
alter table rrhh_solicitudes add constraint rrhh_solicitudes_modificacion_completa check (
  (btrim(motivo_modificacion) = '' and btrim(modificado_por_email) = '' and modificado_en is null)
  or (btrim(motivo_modificacion) <> '' and btrim(modificado_por_email) <> '' and modificado_en is not null)
);

alter table rrhh_incapacidades drop constraint if exists rrhh_incapacidades_modificacion_completa;
alter table rrhh_incapacidades add constraint rrhh_incapacidades_modificacion_completa check (
  (btrim(motivo_modificacion) = '' and btrim(modificado_por_email) = '' and modificado_en is null)
  or (btrim(motivo_modificacion) <> '' and btrim(modificado_por_email) <> '' and modificado_en is not null)
);

-- ──────────────────────────────────────────────────────────────
-- Comprobación
-- ──────────────────────────────────────────────────────────────
-- Estas tres deben dar 0 filas después de correrla:
--   select id from rrhh_comentarios where solicitud_id is null and incapacidad_id is null;
--   select id from rrhh_comentarios where solicitud_id is not null and incapacidad_id is not null;
--   select id from rrhh_solicitudes
--    where btrim(motivo_modificacion) <> '' and modificado_en is null;
