-- ============================================================
-- Notificaciones de RRHH: la lista de la campana y el rastro de correos (C1, Parte 3)
-- ============================================================
-- Spec: docs/superpowers/specs/2026-10-16-movil-buscador-campana-design.md
--
-- Idempotente. Se corre A MANO en el SQL Editor de Supabase: el MCP no alcanza el proyecto del
-- portal. Después se corre verificar-20261018-notificaciones.sql (solo lectura) y todo tiene que
-- decir OK.
-- ORDEN DE DESPLIEGUE: esta migración corre ANTES de desplegar el PR 3 (pendientes, campana y
-- correo), que es el primero que lee y escribe esta tabla.
--
-- AVISO: desde 20261022000000_rrhh_casos.sql el CHECK de tipos incluye caso_novedad; re-correr esta
-- migración lo quita (si no hay filas de ese tipo) y su chequeo 5 da FALLA a propósito.
--
-- Crea: rrhh_notificaciones, el trigger que solo deja cambiar el estado de una fila y la función de
-- purga de las leídas. No toca nada existente.
--
-- RLS activada y grant solo a service_role, como el resto de RRHH: el control es el guard del
-- servidor, y la purga no se puede llamar con la clave anon ni con la de un usuario.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * Una fila por (destinatario, tipo, referencia): un reintento o dos resoluciones simultáneas de la
--    misma solicitud chocan con el índice único en vez de duplicar la notificación (y su correo).
--  * El destinatario se guarda normalizado (minúsculas, sin espacios), como portal_users: la bandeja
--    se busca por igualdad exacta y un correo con mayúsculas sería una fila que nadie ve.
--  * href es siempre una ruta interna de RRHH: el enlace del correo y de la campana no puede llevar a
--    otro sitio aunque el código se equivoque.
--  * El título NO lleva sueldo, diagnóstico ni motivo: es lo que se imprime en la campana y en el
--    asunto del correo. Va acotado a 200 caracteres.
--  * Una notificación no se reescribe: solo cambian leida_el, correo_estado y correo_error. Leída es
--    para siempre (marcar dos veces es idempotente y nunca "des-lee").
--  * Las leídas se purgan (la propuesta del spec: 90 días) con rrhh_notificaciones_purgar; las no
--    leídas no se borran nunca por esa vía. Menos de 30 días no se acepta: una purga con un número
--    equivocado no puede vaciar la campana de hoy.

begin;

-- ──────────────────────────────────────────────────────────────
-- 1. La tabla.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_notificaciones (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id),
  destinatario_email text not null,
  tipo text not null,
  referencia_id uuid not null,
  titulo text not null,
  href text not null,
  creada_el timestamptz not null default now(),
  leida_el timestamptz,
  correo_estado text not null default 'pendiente',
  correo_error text not null default ''
);

-- Los checks se recrean siempre: la definición vigente es la de este archivo, aunque la tabla ya
-- existiera con otra.
alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check (
  tipo in ('solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta',
           'tramite_nuevo', 'tramite_resuelto')
);

alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_destinatario_normalizado;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_destinatario_normalizado check (
  destinatario_email = lower(btrim(destinatario_email)) and destinatario_email <> ''
);

alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_href_interno;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_href_interno check (
  href like '/portales/rrhh/%'
);

alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_titulo_acotado;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_titulo_acotado check (
  char_length(titulo) between 1 and 200
);

alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_correo_estado_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_correo_estado_check check (
  correo_estado in ('pendiente', 'enviado', 'fallido', 'deshabilitado')
);

alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_correo_error_acotado;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_correo_error_acotado check (
  char_length(correo_error) <= 500
);

-- Un reintento o dos resoluciones simultáneas no duplican. Se recrea siempre (la tabla es chica): con
-- `if not exists`, un índice del mismo nombre pero sin UNIQUE, parcial o inválido sobreviviría a la
-- re-corrida.
drop index if exists rrhh_notificaciones_una_por_evento;
create unique index rrhh_notificaciones_una_por_evento
  on rrhh_notificaciones (destinatario_email, tipo, referencia_id);
-- La lista de la campana: las de una persona en una empresa, las más nuevas primero.
create index if not exists rrhh_notificaciones_bandeja_idx
  on rrhh_notificaciones (destinatario_email, empresa_id, creada_el desc);

alter table rrhh_notificaciones enable row level security;
revoke all on rrhh_notificaciones from anon, authenticated;
grant select, insert, update, delete on rrhh_notificaciones to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke truncate, trigger, references on rrhh_notificaciones from service_role;


-- ──────────────────────────────────────────────────────────────
-- 2. Una notificación no se reescribe: solo cambia su estado.
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_notificaciones_solo_estado()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.empresa_id is distinct from old.empresa_id
     or new.destinatario_email is distinct from old.destinatario_email
     or new.tipo is distinct from old.tipo
     or new.referencia_id is distinct from old.referencia_id
     or new.titulo is distinct from old.titulo
     or new.href is distinct from old.href
     or new.creada_el is distinct from old.creada_el then
    raise exception 'rrhh_notificaciones: solo cambian leida_el, correo_estado y correo_error';
  end if;
  -- Leída es para siempre: marcar dos veces conserva la primera fecha y nada la vuelve a no leída.
  if old.leida_el is not null then
    new.leida_el := old.leida_el;
  end if;
  return new;
end $$;

drop trigger if exists rrhh_notificaciones_solo_estado on rrhh_notificaciones;
create trigger rrhh_notificaciones_solo_estado before update on rrhh_notificaciones
  for each row execute function rrhh_notificaciones_solo_estado();


-- ──────────────────────────────────────────────────────────────
-- 3. Purga de las leídas viejas. Las no leídas no se tocan.
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_notificaciones_purgar(p_dias integer)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_borradas integer;
begin
  if p_dias is null or p_dias < 30 then
    raise exception 'rrhh_notificaciones_purgar: se conservan al menos 30 días';
  end if;
  delete from rrhh_notificaciones
   where leida_el is not null
     and leida_el < now() - make_interval(days => p_dias);
  get diagnostics v_borradas = row_count;
  return v_borradas;
end $$;

revoke all on function rrhh_notificaciones_purgar(integer) from public, anon, authenticated;
grant execute on function rrhh_notificaciones_purgar(integer) to service_role;

commit;
