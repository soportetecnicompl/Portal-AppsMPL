-- ============================================================
-- RRHH — días de vacaciones por compensación (horas extra o días extra trabajados)
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES de desplegar el código: el saldo
-- lee esta tabla y sin ella ninguna pantalla puede calcularlo. Reverso: reverso-20261229-rrhh-creditos-vacaciones.sql.
--
-- Una fila = días que se le suman a una persona, con la fecha que se compensa y el motivo.
--   pendiente  la pidió la jefatura (para su equipo o para sí): todavía NO suma
--   aprobada   la agregó o la aprobó Recursos Humanos: es la única que cuenta en el saldo
--   rechazada  no suma; lleva el motivo
--   anulada    sumó y dejó de sumar; lleva el motivo
--
-- ── No se edita ni se borra ──
-- Es el respaldo de un número que decide días libres. Un registro equivocado se ANULA y se hace otro:
-- así siempre se puede responder por qué el saldo era el que era. Lo garantiza el trigger de abajo y
-- que service_role no tiene DELETE (el `on delete cascade` de la persona corre como dueño de la tabla).

begin;

create table if not exists rrhh_creditos_vacaciones (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id),
  employee_id uuid not null references employees(id) on delete cascade,

  -- El día trabajado que se compensa. Desde esa fecha cuenta en el saldo.
  fecha date not null,
  -- Informativo: cuántas horas extra fueron. El sistema NO convierte horas en días.
  horas numeric(6,2),
  -- Lo que se pidió y lo que cuenta. Son iguales salvo que RRHH haya ajustado al aprobar.
  dias_solicitados numeric(4,1) not null,
  dias             numeric(4,1) not null,
  motivo text not null,

  estado text not null default 'pendiente',

  solicitado_por_email text not null,
  resuelto_por_email   text not null default '',
  resuelto_el          timestamptz,
  resolucion           text not null default '',
  anulado_por_email    text not null default '',
  anulado_el           timestamptz,
  motivo_anulacion     text not null default '',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table rrhh_creditos_vacaciones drop constraint if exists rrhh_creditos_estado_check;
alter table rrhh_creditos_vacaciones add constraint rrhh_creditos_estado_check
  check (estado in ('pendiente', 'aprobada', 'rechazada', 'anulada'));

-- De medio en medio día, y con un tope que ataja un tecleo (no es una regla de negocio).
alter table rrhh_creditos_vacaciones drop constraint if exists rrhh_creditos_dias_check;
alter table rrhh_creditos_vacaciones add constraint rrhh_creditos_dias_check check (
  dias > 0 and dias <= 30 and dias * 2 = trunc(dias * 2)
  and dias_solicitados > 0 and dias_solicitados <= 30 and dias_solicitados * 2 = trunc(dias_solicitados * 2)
);

alter table rrhh_creditos_vacaciones drop constraint if exists rrhh_creditos_horas_check;
alter table rrhh_creditos_vacaciones add constraint rrhh_creditos_horas_check
  check (horas is null or (horas > 0 and horas <= 744));

alter table rrhh_creditos_vacaciones drop constraint if exists rrhh_creditos_motivo_check;
alter table rrhh_creditos_vacaciones add constraint rrhh_creditos_motivo_check
  check (btrim(motivo) <> '' and char_length(motivo) <= 500);

-- Cada estado con su rastro: nadie rechaza ni anula sin decir por qué, ni aprueba sin firmar.
alter table rrhh_creditos_vacaciones drop constraint if exists rrhh_creditos_rastro_check;
alter table rrhh_creditos_vacaciones add constraint rrhh_creditos_rastro_check check (
  (estado = 'pendiente' or (resuelto_por_email <> '' and resuelto_el is not null))
  and (estado <> 'rechazada' or btrim(resolucion) <> '')
  and (estado <> 'anulada' or (anulado_por_email <> '' and anulado_el is not null and btrim(motivo_anulacion) <> ''))
);

-- Un mismo día no se compensa dos veces: la jefatura lo pide y RRHH además lo agrega.
drop index if exists rrhh_creditos_un_vivo_por_dia;
create unique index rrhh_creditos_un_vivo_por_dia
  on rrhh_creditos_vacaciones (employee_id, fecha) where estado in ('pendiente', 'aprobada');
create index if not exists rrhh_creditos_empresa_idx
  on rrhh_creditos_vacaciones (empresa_id, estado, created_at desc);

create or replace function rrhh_creditos_solo_avanza()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.empresa_id is distinct from old.empresa_id
     or new.employee_id is distinct from old.employee_id
     or new.fecha is distinct from old.fecha
     or new.horas is distinct from old.horas
     or new.dias_solicitados is distinct from old.dias_solicitados
     or new.motivo is distinct from old.motivo
     or new.solicitado_por_email is distinct from old.solicitado_por_email
     or new.created_at is distinct from old.created_at then
    raise exception 'rrhh_creditos_vacaciones: lo registrado no se edita; se anula y se registra otro';
  end if;
  if not ((old.estado = 'pendiente' and new.estado in ('aprobada', 'rechazada'))
          or (old.estado = 'aprobada' and new.estado = 'anulada')) then
    raise exception 'rrhh_creditos_vacaciones: no se puede pasar de % a %', old.estado, new.estado;
  end if;
  -- Los días solo se ajustan al aprobar.
  if new.dias is distinct from old.dias and new.estado <> 'aprobada' then
    raise exception 'rrhh_creditos_vacaciones: los días solo se ajustan al aprobar';
  end if;
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function rrhh_creditos_solo_avanza() from public, anon, authenticated;

drop trigger if exists rrhh_creditos_solo_avanza on rrhh_creditos_vacaciones;
create trigger rrhh_creditos_solo_avanza before update on rrhh_creditos_vacaciones
  for each row execute function rrhh_creditos_solo_avanza();

alter table rrhh_creditos_vacaciones enable row level security;
revoke all on rrhh_creditos_vacaciones from anon, authenticated;
grant select, insert, update on rrhh_creditos_vacaciones to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke delete, truncate, trigger, references on rrhh_creditos_vacaciones from service_role;

-- Tres avisos nuevos en la campana: a RRHH (hay una solicitud), a quien la pidió y a la persona.
-- `alerta_vacaciones` es de 20261229000002: va acá también para que volver a correr esta no la quite.
alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check (
  tipo in ('solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta',
           'tramite_nuevo', 'tramite_resuelto', 'caso_novedad', 'solicitud_paso_rrhh', 'salida_registrada',
           'credito_nuevo', 'credito_resuelto', 'credito_propio', 'alerta_vacaciones')
);

commit;
