-- ============================================================
-- Trámites: formularios de solicitud con aprobación de RRHH (C2)
-- ============================================================
-- Spec: docs/superpowers/specs/2026-10-15-tramites-design.md
--
-- Idempotente. Se corre A MANO en el SQL Editor de Supabase: el MCP no alcanza el proyecto del
-- portal. Después se corre verificar-20261015-tramites.sql (solo lectura) y todo tiene que decir OK.
-- ORDEN DE DESPLIEGUE: esta migración corre ANTES de desplegar el PR 2, que es el primero que lee
-- estas tablas.
--
-- Crea: rrhh_tramite_plantillas, rrhh_tramites, rrhh_tramite_numeracion y dos funciones (numerar con
-- bloqueo, activar una plantilla). Toca de lo existente, todo ADITIVO: rrhh_comentarios (el trámite
-- como tercer dueño), rrhh_documentos y rrhh_ausencias (de qué trámite salieron), y tres políticas
-- de permiso especial SIN valor: null = "no se ofrece"; los días los pone RRHH, no esta migración.
--
-- RLS activada y grant solo a service_role, como el resto de RRHH: el control es el guard del
-- servidor, y las funciones no se pueden llamar con la clave anon ni con la de un usuario.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * Un trámite resuelto (aprobada, rechazada o cancelada) no cambia en NINGUNA columna salvo
--    updated_at, y no se borra salvo que se borre a la persona; solicitante_email y created_at no
--    cambian nunca. Sus documentos y ausencias (los que llevan tramite_id) no cambian de archivo, tipo,
--    persona, fecha ni origen y no se borran mientras el trámite está resuelto (sí mientras está
--    pendiente), salvo en la cascada del borrado de la persona.
--  * Si la persona cambia de empresa, su trámite se queda en la empresa vieja (el trigger no deja
--    cambiar empresa_id): el trámite se cancela y se vuelve a pedir. Es a propósito.
--  * Numeración: un número consumido por una emisión que después falla nunca se reutiliza. Puede haber
--    huecos; repetidos, nunca. La propiedad "sin huecos si se deshace" solo vale dentro de UNA
--    transacción; la aplicación numera en su propia petición, así que no la tiene.
--  * rrhh_documentos.tramite_id y rrhh_ausencias.tramite_id solo se pueden poner hacia un trámite PENDIENTE
--    de la misma persona y empresa, y una vez puestos no cambian ni se borran: si no, una constancia con
--    sueldo volvería al listado del expediente.

begin;

-- ──────────────────────────────────────────────────────────────
-- 1. Plantillas de constancia. Inmutables: una versión nueva es una fila nueva, y el PDF ya emitido
--    conserva el texto con que se emitió (además queda copiado en el trámite).
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_tramite_plantillas (
  id               uuid primary key default gen_random_uuid(),
  modelo           text not null check (modelo in ('constancia_sin_sueldo', 'constancia_con_sueldo')),
  nombre           text not null check (char_length(btrim(nombre)) between 1 and 120),
  cuerpo           text not null check (char_length(btrim(cuerpo)) between 1 and 15000),
  activa           boolean not null default false,
  creada_por_email text not null default '',
  created_at       timestamptz not null default now()
);

create unique index if not exists rrhh_tramite_plantillas_una_activa
  on rrhh_tramite_plantillas (modelo) where activa;

alter table rrhh_tramite_plantillas enable row level security;
revoke all on rrhh_tramite_plantillas from anon, authenticated;
grant select, insert, update, delete on rrhh_tramite_plantillas to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke truncate, trigger, references on rrhh_tramite_plantillas from service_role;

create or replace function rrhh_tramite_plantillas_inmutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Solo `activa` se puede cambiar. El texto es lo que una constancia emitida dice que se usó.
  if new.cuerpo is distinct from old.cuerpo or new.modelo is distinct from old.modelo
     or new.nombre is distinct from old.nombre then
    raise exception 'Una plantilla no se edita: crea una versión nueva';
  end if;
  return new;
end $$;

drop trigger if exists rrhh_tramite_plantillas_inmutable on rrhh_tramite_plantillas;
create trigger rrhh_tramite_plantillas_inmutable before update on rrhh_tramite_plantillas
  for each row execute function rrhh_tramite_plantillas_inmutable();


-- ──────────────────────────────────────────────────────────────
-- 2. Los trámites.
-- ──────────────────────────────────────────────────────────────
-- documento_id y ausencia_id no llevan `on delete`: NO ACTION se comprueba al final de la sentencia,
-- así que borrar a una persona (cascade a sus trámites, documentos y ausencias) funciona, y borrar
-- suelto el documento o la ausencia de un trámite aprobado falla.
create table if not exists rrhh_tramites (
  id                 uuid primary key default gen_random_uuid(),
  empresa_id         uuid not null references rrhh_empresas(id),
  employee_id        uuid not null references employees(id) on delete cascade,
  tipo               text not null
    check (tipo in ('constancia_sin_sueldo', 'constancia_con_sueldo', 'libre', 'permiso_especial')),
  estado             text not null default 'pendiente'
    check (estado in ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  asunto             text not null check (char_length(btrim(asunto)) between 1 and 150),
  descripcion        text not null default '' check (char_length(descripcion) <= 4000),
  datos              jsonb not null default '{}'::jsonb,
  solicitante_email  text not null check (btrim(solicitante_email) <> ''),
  resuelto_por_email text not null default '',
  resolucion         text not null default '' check (char_length(resolucion) <= 1000),
  resuelto_el        timestamptz,
  documento_id       uuid references rrhh_documentos(id),
  ausencia_id        uuid references rrhh_ausencias(id),
  numero             text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  -- `datos` es un objeto acotado: el destinatario, el texto resuelto de la constancia, el permiso.
  constraint rrhh_tramites_datos_acotados check (
    jsonb_typeof(datos) = 'object' and octet_length(datos::text) <= 65536
  ),
  -- Pendiente: sin resolución. Resuelto (cualquiera de los tres finales): con quién y cuándo.
  constraint rrhh_tramites_resolucion_completa check (
    (estado = 'pendiente' and resuelto_el is null and resuelto_por_email = '')
    or (estado <> 'pendiente' and resuelto_el is not null and btrim(resuelto_por_email) <> '')
  ),
  constraint rrhh_tramites_rechazo_con_motivo check (estado <> 'rechazada' or btrim(resolucion) <> ''),
  -- Documento y número solo en constancias aprobadas...
  constraint rrhh_tramites_documento check (
    (documento_id is null and numero is null)
    or (tipo in ('constancia_sin_sueldo', 'constancia_con_sueldo') and estado = 'aprobada')
  ),
  -- ...y una constancia aprobada tiene los dos: nunca aprobada sin documento.
  constraint rrhh_tramites_constancia_con_documento check (
    estado <> 'aprobada' or tipo not in ('constancia_sin_sueldo', 'constancia_con_sueldo')
    or (documento_id is not null and numero is not null)
  ),
  -- La ausencia (el primer día; todos los días llevan rrhh_ausencias.tramite_id) solo en permisos
  -- aprobados, y un permiso aprobado la tiene: nunca aprobado sin ausencia.
  constraint rrhh_tramites_ausencia check (
    ausencia_id is null or (tipo = 'permiso_especial' and estado = 'aprobada')
  ),
  constraint rrhh_tramites_permiso_con_ausencia check (
    estado <> 'aprobada' or tipo <> 'permiso_especial' or ausencia_id is not null
  ),
  constraint rrhh_tramites_numero_formato check (numero is null or numero ~ '^[0-9]{4}-[0-9]{4,}$')
);

create unique index if not exists rrhh_tramites_numero_unico
  on rrhh_tramites (empresa_id, numero) where numero is not null;
create index if not exists rrhh_tramites_bandeja_idx on rrhh_tramites (empresa_id, estado, created_at desc);
create index if not exists rrhh_tramites_persona_idx on rrhh_tramites (employee_id, created_at desc);

alter table rrhh_tramites enable row level security;
revoke all on rrhh_tramites from anon, authenticated;
grant select, insert, update, delete on rrhh_tramites to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke truncate, trigger, references on rrhh_tramites from service_role;

drop trigger if exists rrhh_tramites_updated_at on rrhh_tramites;
create trigger rrhh_tramites_updated_at before update on rrhh_tramites
  for each row execute function set_updated_at();

create or replace function rrhh_tramites_reglas()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.estado <> 'pendiente' then
      raise exception 'Un trámite nace pendiente';
    end if;
    -- La empresa la decide la persona, no quien escribe: una fila en otra empresa no la vería nadie.
    if new.empresa_id is distinct from (select e.empresa_id from employees e where e.id = new.employee_id) then
      raise exception 'El trámite tiene que ser de la empresa de la persona';
    end if;
    return new;
  end if;
  -- Quién pidió y cuándo se pidió no se reescriben nunca, ni siquiera pendiente ni en el update que resuelve.
  if new.solicitante_email is distinct from old.solicitante_email
     or new.created_at is distinct from old.created_at then
    raise exception 'El solicitante y la fecha de creación de un trámite no cambian';
  end if;
  -- Los tres finales son finales. El servidor ya lo pide en el WHERE; esto protege también al SQL Editor.
  if old.estado <> 'pendiente' then
    if new.estado is distinct from old.estado then
      raise exception 'Un trámite resuelto no cambia de estado';
    end if;
    -- Ni el número, ni el documento, ni el texto resuelto, ni quién resolvió: nada, salvo updated_at
    -- (que lo toca el trigger de updated_at, que corre después de este).
    if (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      raise exception 'Un trámite resuelto no se modifica';
    end if;
    return new;
  end if;
  if new.employee_id is distinct from old.employee_id or new.tipo is distinct from old.tipo
     or new.empresa_id is distinct from old.empresa_id then
    raise exception 'La persona, el tipo y la empresa de un trámite no cambian';
  end if;
  -- El documento y la ausencia que se enlazan al aprobar son los que se crearon PARA este trámite
  -- (llevan su id) y de esta persona: una FK sola dejaría apuntar al documento de otra persona.
  if new.documento_id is not null and not exists (
       select 1 from rrhh_documentos d
        where d.id = new.documento_id
          and d.employee_id = new.employee_id and d.tramite_id = new.id and d.tipo = 'constancia') then
    raise exception 'El documento del trámite tiene que ser de la persona y del trámite';
  end if;
  if new.ausencia_id is not null and not exists (
       select 1 from rrhh_ausencias a
        where a.id = new.ausencia_id
          and a.employee_id = new.employee_id and a.tramite_id = new.id
          and a.tipo = 'permiso_con_sueldo' and a.origen = 'directa') then
    raise exception 'La ausencia del trámite tiene que ser de la persona y del trámite';
  end if;
  return new;
end $$;

drop trigger if exists rrhh_tramites_reglas on rrhh_tramites;
create trigger rrhh_tramites_reglas before insert or update on rrhh_tramites
  for each row execute function rrhh_tramites_reglas();

-- Un trámite no se borra: se cancela. La única excepción es el borrado en cascada de la persona
-- (para entonces el empleado ya no existe y la consulta no lo ve).
create or replace function rrhh_tramites_no_borrar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if exists (select 1 from employees e where e.id = old.employee_id) then
    raise exception 'Un trámite no se borra: se cancela';
  end if;
  return old;
end $$;

drop trigger if exists rrhh_tramites_no_borrar on rrhh_tramites;
create trigger rrhh_tramites_no_borrar before delete on rrhh_tramites
  for each row execute function rrhh_tramites_no_borrar();


-- ──────────────────────────────────────────────────────────────
-- 3. La numeración: un correlativo por empresa y año.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_tramite_numeracion (
  empresa_id uuid not null references rrhh_empresas(id),
  anio       integer not null check (anio between 2000 and 2999),
  ultimo     integer not null check (ultimo >= 1),
  constraint rrhh_tramite_numeracion_pk primary key (empresa_id, anio)
);

alter table rrhh_tramite_numeracion enable row level security;
revoke all on rrhh_tramite_numeracion from anon, authenticated;
grant select, insert, update, delete on rrhh_tramite_numeracion to service_role;
-- Los permisos por defecto de Supabase dan TODO a service_role: se quitan los que el servidor no usa.
revoke truncate, trigger, references on rrhh_tramite_numeracion from service_role;

create or replace function rrhh_tramite_siguiente_numero(p_empresa_id uuid)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_anio   integer := extract(year from (now() at time zone 'America/Tegucigalpa'))::integer;
  v_numero integer;
begin
  if p_empresa_id is null then
    raise exception 'Falta la empresa para numerar';
  end if;
  -- El upsert bloquea la fila (empresa, año): una segunda llamada simultánea espera a que la primera
  -- termine y lee su valor ya incrementado. Dos aprobaciones a la vez nunca repiten número.
  insert into rrhh_tramite_numeracion as n (empresa_id, anio, ultimo)
  values (p_empresa_id, v_anio, 1)
  on conflict (empresa_id, anio) do update set ultimo = n.ultimo + 1
  returning n.ultimo into v_numero;
  -- lpad RECORTA si el número ya tiene más cifras: solo se rellena por debajo de 10000.
  return v_anio::text || '-' ||
    case when v_numero < 10000 then lpad(v_numero::text, 4, '0') else v_numero::text end;
end $$;

revoke all on function rrhh_tramite_siguiente_numero(uuid) from public, anon, authenticated;
grant execute on function rrhh_tramite_siguiente_numero(uuid) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 4. Activar una plantilla: apagar la activa del modelo y encender esta, en una transacción.
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_tramite_plantilla_activar(p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_modelo text;
begin
  select modelo into v_modelo from rrhh_tramite_plantillas where id = p_id;
  if not found then
    raise exception 'La plantilla no existe';
  end if;
  -- Bloquea todas las del modelo: dos activaciones simultáneas se ordenan en vez de chocar con el
  -- índice de "una sola activa".
  perform 1 from rrhh_tramite_plantillas where modelo = v_modelo for update;
  update rrhh_tramite_plantillas set activa = false where modelo = v_modelo and activa and id <> p_id;
  update rrhh_tramite_plantillas set activa = true where id = p_id;
end $$;

revoke all on function rrhh_tramite_plantilla_activar(uuid) from public, anon, authenticated;
grant execute on function rrhh_tramite_plantilla_activar(uuid) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 5. rrhh_comentarios: el trámite como tercer dueño posible. Las filas que ya existen tienen
--    exactamente uno de los dos anteriores y siguen cumpliendo el check nuevo.
-- ──────────────────────────────────────────────────────────────
alter table rrhh_comentarios
  add column if not exists tramite_id uuid references rrhh_tramites(id) on delete cascade;

alter table rrhh_comentarios drop constraint if exists rrhh_comentarios_un_solo_dueno;
alter table rrhh_comentarios add constraint rrhh_comentarios_un_solo_dueno check (
  (solicitud_id is not null)::int + (incapacidad_id is not null)::int + (tramite_id is not null)::int = 1
);

create index if not exists rrhh_comentarios_tramite_idx
  on rrhh_comentarios (tramite_id, created_at) where tramite_id is not null;


-- ──────────────────────────────────────────────────────────────
-- 6. rrhh_documentos y rrhh_ausencias: de qué trámite salieron. Un documento con tramite_id no se
--    lista en la ficha ni se baja desde el expediente: solo desde Trámites (hallazgo 3 del plan).
-- ──────────────────────────────────────────────────────────────
alter table rrhh_documentos
  add column if not exists tramite_id uuid references rrhh_tramites(id);
create index if not exists rrhh_documentos_tramite_idx
  on rrhh_documentos (tramite_id) where tramite_id is not null;

alter table rrhh_ausencias
  add column if not exists tramite_id uuid references rrhh_tramites(id);
create index if not exists rrhh_ausencias_tramite_idx
  on rrhh_ausencias (tramite_id) where tramite_id is not null;

-- tramite_id solo hacia un trámite PENDIENTE de la misma persona y empresa, y una vez puesto, para
-- siempre. El flujo de la aplicación crea el trámite pendiente, luego el documento / la ausencia con su
-- id, y recién entonces aprueba. Con el trámite ya resuelto, la fila enlazada no cambia de archivo,
-- tipo, persona, fecha ni origen y no se borra; con el trámite pendiente sí se puede editar y borrar.
-- Las filas con tramite_id null se editan y se borran como siempre.
create or replace function rrhh_documentos_tramite_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.tramite_id is not null and new.tramite_id is distinct from old.tramite_id then
    raise exception 'El trámite de un documento no cambia';
  end if;
  -- Lo emitido de un trámite resuelto (el PDF, su tipo, su dueño) no se cambia: un update al storage_path
  -- sería cambiar la constancia por otra.
  if tg_op = 'UPDATE' and old.tramite_id is not null
     and (new.storage_path is distinct from old.storage_path or new.tipo is distinct from old.tipo
          or new.employee_id is distinct from old.employee_id
          or new.nombre_original is distinct from old.nombre_original
          or new.tamano_bytes is distinct from old.tamano_bytes)
     and exists (select 1 from rrhh_tramites t where t.id = old.tramite_id and t.estado <> 'pendiente') then
    raise exception 'El documento de un trámite resuelto no se modifica';
  end if;
  -- Solo cuando el enlace nace o la persona cambia: editar otra columna de una fila ya enlazada no
  -- depende de que el trámite siga en la empresa actual de la persona.
  if new.tramite_id is not null
     and (tg_op = 'INSERT' or new.tramite_id is distinct from old.tramite_id
          or new.employee_id is distinct from old.employee_id)
     and not exists (
       select 1 from rrhh_tramites t join employees e on e.id = new.employee_id
        where t.id = new.tramite_id and t.estado = 'pendiente'
          and t.employee_id = new.employee_id and t.empresa_id = e.empresa_id) then
    raise exception 'El trámite tiene que estar pendiente y ser de la misma persona y empresa';
  end if;
  return new;
end $$;

drop trigger if exists rrhh_documentos_tramite_guard on rrhh_documentos;
create trigger rrhh_documentos_tramite_guard before insert or update on rrhh_documentos
  for each row execute function rrhh_documentos_tramite_guard();

create or replace function rrhh_ausencias_tramite_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.tramite_id is not null and new.tramite_id is distinct from old.tramite_id then
    raise exception 'El trámite de una ausencia no cambia';
  end if;
  if tg_op = 'UPDATE' and old.tramite_id is not null
     and (new.employee_id is distinct from old.employee_id or new.fecha is distinct from old.fecha
          or new.tipo is distinct from old.tipo or new.origen is distinct from old.origen)
     and exists (select 1 from rrhh_tramites t where t.id = old.tramite_id and t.estado <> 'pendiente') then
    raise exception 'La ausencia de un trámite resuelto no se modifica';
  end if;
  -- Solo cuando el enlace nace o la persona cambia: editar otra columna de una fila ya enlazada no
  -- depende de que el trámite siga en la empresa actual de la persona.
  if new.tramite_id is not null
     and (tg_op = 'INSERT' or new.tramite_id is distinct from old.tramite_id
          or new.employee_id is distinct from old.employee_id)
     and not exists (
       select 1 from rrhh_tramites t join employees e on e.id = new.employee_id
        where t.id = new.tramite_id and t.estado = 'pendiente'
          and t.employee_id = new.employee_id and t.empresa_id = e.empresa_id) then
    raise exception 'El trámite tiene que estar pendiente y ser de la misma persona y empresa';
  end if;
  return new;
end $$;

drop trigger if exists rrhh_ausencias_tramite_guard on rrhh_ausencias;
create trigger rrhh_ausencias_tramite_guard before insert or update on rrhh_ausencias
  for each row execute function rrhh_ausencias_tramite_guard();

create or replace function rrhh_documentos_tramite_no_borrar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Borrar las filas de un trámite PENDIENTE se puede (se cancela y se limpia). Las de uno resuelto no,
  -- salvo que se esté borrando a la persona: entonces el empleado ya no existe para esta consulta.
  if old.tramite_id is not null
     and exists (select 1 from employees e where e.id = old.employee_id)
     and exists (select 1 from rrhh_tramites t where t.id = old.tramite_id and t.estado <> 'pendiente') then
    raise exception 'El documento de un trámite resuelto no se borra';
  end if;
  return old;
end $$;

drop trigger if exists rrhh_documentos_tramite_no_borrar on rrhh_documentos;
create trigger rrhh_documentos_tramite_no_borrar before delete on rrhh_documentos
  for each row execute function rrhh_documentos_tramite_no_borrar();

create or replace function rrhh_ausencias_tramite_no_borrar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Borrar las filas de un trámite PENDIENTE se puede (se cancela y se limpia). Las de uno resuelto no,
  -- salvo que se esté borrando a la persona: entonces el empleado ya no existe para esta consulta.
  if old.tramite_id is not null
     and exists (select 1 from employees e where e.id = old.employee_id)
     and exists (select 1 from rrhh_tramites t where t.id = old.tramite_id and t.estado <> 'pendiente') then
    raise exception 'La ausencia de un trámite resuelto no se borra';
  end if;
  return old;
end $$;

drop trigger if exists rrhh_ausencias_tramite_no_borrar on rrhh_ausencias;
create trigger rrhh_ausencias_tramite_no_borrar before delete on rrhh_ausencias
  for each row execute function rrhh_ausencias_tramite_no_borrar();


-- ──────────────────────────────────────────────────────────────
-- 7. Permisos especiales: tres políticas SIN valor. No son valores de ley: null = el tipo no se
--    ofrece. RRHH pone los días en Catálogos > Políticas. Una política ya cargada no se pisa.
-- ──────────────────────────────────────────────────────────────
insert into rrhh_politicas (clave, valor, unidad, etiqueta, descripcion) values
  ('permiso_especial.matrimonio.dias', null, 'dias_habiles',
   'Permiso especial por matrimonio',
   'Cuántos días da MPL cuando la persona se casa. Vacío: el permiso no se ofrece en Mis trámites. '
   'El portal no supone ningún número: pon el que fije la política o la ley vigente.'),
  ('permiso_especial.duelo.dias', null, 'dias_habiles',
   'Permiso especial por duelo',
   'Cuántos días da MPL por la muerte de un familiar. Vacío: el permiso no se ofrece en Mis trámites. '
   'El portal no supone ningún número: pon el que fije la política o la ley vigente.'),
  ('permiso_especial.nacimiento.dias', null, 'dias_habiles',
   'Permiso especial por nacimiento de un hijo',
   'Cuántos días da MPL por el nacimiento de un hijo. Vacío: el permiso no se ofrece en Mis trámites. '
   'El portal no supone ningún número: pon el que fije la política o la ley vigente.')
on conflict (clave) do nothing;

commit;
