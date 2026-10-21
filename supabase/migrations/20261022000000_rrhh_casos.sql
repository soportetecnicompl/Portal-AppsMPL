-- ============================================================
-- Casos de RRHH: quejas y denuncias confidenciales (C3)
-- ============================================================
-- Spec: docs/superpowers/specs/2026-10-21-casos-rrhh-design.md
-- Plan: docs/superpowers/plans/2026-10-21-casos-rrhh.md (Rulings 1 a 4 y 20)
--
-- Idempotente. Se corre A MANO en el SQL Editor de Supabase: el MCP no alcanza el proyecto del
-- portal. Después se corre verificar-20261022-casos.sql (solo lectura) y todo tiene que decir OK.
-- ORDEN DE DESPLIEGUE: esta migración corre ANTES de desplegar el PR 1 de Casos, que ya escribe el
-- tipo de aviso caso_novedad y lee y escribe estas tablas desde sus acciones.
-- Requiere 20261018000000_rrhh_notificaciones.sql: recrea su CHECK de tipos con uno más. Desde aquí
-- el chequeo 5 de verificar-20261018-notificaciones.sql dice FALLA en el CHECK de tipos, a propósito:
-- la definición vigente es la de este archivo y la comprueba el chequeo 13 del verificador nuevo.
--
-- Crea: nueve tablas (rrhh_casos y sus hijas involucrados, designados, mensajes, documentos y
-- accesos; los receptores por empresa y su registro de cambios; el contador de intentos fallidos
-- del seguimiento por código), dos triggers de forma y ocho funciones (cuatro que escriben y cuatro de
-- lectura). No toca nada existente salvo el CHECK de tipos de rrhh_notificaciones.
--
-- RLS activada, ninguna política y permisos solo para service_role, como el resto de RRHH: el control
-- de quién ve cada caso es el guard propio de casos en el servidor (lib/rrhh/casos/guard-casos.ts).
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * Ruling 1 — Solo días, sin hora, en las cinco tablas que tocan a quien reporta (rrhh_casos,
--    involucrados, designados, mensajes, documentos), también en los reportes con nombre: si solo los
--    anónimos no tuvieran hora, la ausencia de hora delataría cuál es anónimo. El día es el de
--    Honduras. La cronología se ordena por n (1, 2, 3... por caso), que asigna rrhh_casos_mensaje con
--    el caso bloqueado. Solo rrhh_caso_accesos y rrhh_caso_receptores_cambios llevan timestamptz:
--    registran acciones de RRHH y del super admin, nunca de quien reporta.
--    Los días por defecto se fijan con alter column ... set default después del create table: así una
--    re-corrida también los repara, y el cuerpo de cada tabla no nombra ninguna función de reloj.
--  * Ids gen_random_uuid() en todas las tablas: nada serial, identity ni secuencia, para que el orden
--    de los ids no diga en qué orden entraron los reportes.
--  * Un reporte anónimo guarda reportado_por_employee_id NULL y solo codigo_hash (sha256 hex del
--    código de seguimiento); uno con nombre, al revés. El CHECK rrhh_casos_nombre_o_codigo no deja
--    los dos ni ninguno.
--  * Ruling 2 — Ninguna FK a employees: las columnas employee_id son uuid sueltas. Un 23503 al borrar
--    a alguien en IT Manager delataría que esa persona reportó o está involucrada en un caso. Entre
--    tablas del caso sí hay FK a rrhh_casos(id), sin cascada.
--  * Ruling 3 — Nada se borra: service_role no tiene DELETE en ninguna tabla del caso, salvo
--    rrhh_caso_receptores (la lista vigente; cada cambio queda en rrhh_caso_receptores_cambios) y
--    rrhh_caso_intentos (un contador del día). Quitar a un designado es poner quitado_dia y
--    quitado_por_email, una sola vez. Un caso cerrado se archiva, no se borra.
--  * Ruling 4 — Avisos: tipo nuevo caso_novedad en el CHECK de rrhh_notificaciones. Lo que origina
--    quien reporta (un caso nuevo, una respuesta) marca aviso_pendiente y se avisa en la corrida
--    diaria (rrhh_casos_tomar_avisos), para que la hora del aviso no delate la del reporte.
--  * El objeto de Storage de un adjunto es casos/<uuid>, sin nombre ni extensión (CHECK
--    rrhh_caso_documentos_path).
--  * El contador de intentos no referencia ningún caso: la clave es un HMAC del correo y el día, y
--    solo se cuentan los fallidos. Las filas de días anteriores se borran en la misma función.
--  * Lecturas por función, no por GET (hallazgo I2): un GET de PostgREST lleva sus filtros en la URL
--    y la URL queda en los registros de la API de Supabase, al lado de las lecturas de la sesión
--    (portal_users?email=eq.<correo>, employees?id=eq.<ficha>). Un codigo_hash=eq.<hash>, un
--    caso_id=eq.<caso> o un storage_path=in.(casos/<uuid>) ahí ligaría a quien reporta con su caso.
--    Por eso el caso de un código (rrhh_casos_por_codigo), los mensajes que ve quien reporta
--    (rrhh_caso_mensajes_para_reportante) y los paths ya registrados (rrhh_caso_documentos_registrados)
--    se leen con rpc, que es un POST: el cuerpo, con esos valores, no se registra.
--    Lo mismo la validación de los involucrados al reportar (rrhh_fichas_de_empresa): un
--    employees?id=in.(<involucrados>) desde la sesión de quien reporta diría a quién denunció. Esa
--    función lee employees y no nombra ninguna tabla de casos, por eso no lleva el prefijo rrhh_caso
--    (el chequeo 16 del verificador solo deja nombrar rrhh_caso a las funciones del caso); el
--    verificador la cuenta, la compara y revisa sus permisos por su nombre.
--
-- LÍMITES CONOCIDOS (Ruling 20; el anonimato protege de la aplicación, no de todo):
--  * Quien tenga acceso directo a la base (SQL Editor, service role key) lee todo, como en Pulse.
--  * storage.objects.created_at guarda la hora exacta de la subida de cada adjunto.
--  * Los registros de Vercel y de Supabase (IP, hora, ruta de cada petición) quedan fuera del
--    alcance de esta migración y de la aplicación.
--  * Límite de I2: pasar esas lecturas a POST solo evitó que valores que identifican un caso viajen
--    en la URL de la API de datos. Siguen en los registros la hora y la IP de cada petición (también
--    la ruta, que nombra la función: dice qué se hizo, no sobre qué caso), la firma de la subida y
--    el PUT de cada adjunto a Storage (su URL lleva casos/<uuid>), y en Storage mismo
--    storage.objects.created_at y metadata.lastModified dan la hora exacta de la subida.
--  * Con SQL directo, xmin, ctid y el orden físico de las filas revelan en qué orden se insertaron
--    (y, cruzados con otras tablas, cerca de qué otra escritura). Por eso el código ordena SIEMPRE
--    de forma explícita (por creado_dia, por n) y nunca depende del orden en que la base devuelve
--    las filas ni lo muestra.

begin;

-- ──────────────────────────────────────────────────────────────
-- 1. El caso.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_casos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id),
  tipo text not null,
  estado text not null default 'nuevo',
  descripcion text not null,
  fecha_hechos date,
  reportado_por_employee_id uuid,
  codigo_hash text,
  creado_dia date not null,
  actualizado_dia date not null,
  resolucion text,
  resuelto_dia date,
  aviso_pendiente boolean not null default false
);

alter table rrhh_casos alter column creado_dia set default (now() at time zone 'America/Tegucigalpa')::date;
alter table rrhh_casos alter column actualizado_dia set default (now() at time zone 'America/Tegucigalpa')::date;

-- Los checks se recrean siempre: la definición vigente es la de este archivo, aunque la tabla ya
-- existiera con otra.
alter table rrhh_casos drop constraint if exists rrhh_casos_tipo_check;
alter table rrhh_casos add constraint rrhh_casos_tipo_check check (tipo in ('queja', 'conflicto', 'acoso', 'otro'));

alter table rrhh_casos drop constraint if exists rrhh_casos_estado_check;
alter table rrhh_casos add constraint rrhh_casos_estado_check check (estado in ('nuevo', 'en_atencion', 'resuelto', 'archivado'));

alter table rrhh_casos drop constraint if exists rrhh_casos_nombre_o_codigo;
alter table rrhh_casos add constraint rrhh_casos_nombre_o_codigo check ((reportado_por_employee_id is null) <> (codigo_hash is null));

alter table rrhh_casos drop constraint if exists rrhh_casos_codigo_hash_forma;
alter table rrhh_casos add constraint rrhh_casos_codigo_hash_forma check (codigo_hash ~ '^[0-9a-f]{64}$');

alter table rrhh_casos drop constraint if exists rrhh_casos_descripcion_acotada;
alter table rrhh_casos add constraint rrhh_casos_descripcion_acotada check (char_length(descripcion) between 20 and 5000);

alter table rrhh_casos drop constraint if exists rrhh_casos_resolucion_al_cerrar;
alter table rrhh_casos add constraint rrhh_casos_resolucion_al_cerrar check (
  estado not in ('resuelto', 'archivado')
  or (resolucion is not null and char_length(btrim(resolucion)) > 0 and resuelto_dia is not null)
);

-- Un código de seguimiento abre un solo caso. Se recrea siempre: con `if not exists`, un índice del
-- mismo nombre pero sin UNIQUE, parcial o inválido sobreviviría a la re-corrida.
drop index if exists rrhh_casos_codigo_hash_unico;
create unique index rrhh_casos_codigo_hash_unico on rrhh_casos (codigo_hash);

alter table rrhh_casos enable row level security;
revoke all on rrhh_casos from anon, authenticated;
-- Los permisos por defecto de Supabase dan TODO a service_role: se le quita todo y se le da solo lo
-- que el servidor usa (sin delete, truncate, trigger ni references).
revoke all on rrhh_casos from service_role;
grant select, insert, update on rrhh_casos to service_role;


-- ──────────────────────────────────────────────────────────────
-- 2. Los involucrados: una ficha del padrón o un nombre libre.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_caso_involucrados (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references rrhh_casos(id) on delete restrict,
  employee_id uuid,
  nombre_libre text
);

alter table rrhh_caso_involucrados drop constraint if exists rrhh_caso_involucrados_uno;
alter table rrhh_caso_involucrados add constraint rrhh_caso_involucrados_uno check ((employee_id is null) <> (nombre_libre is null));

alter table rrhh_caso_involucrados drop constraint if exists rrhh_caso_involucrados_nombre_acotado;
alter table rrhh_caso_involucrados add constraint rrhh_caso_involucrados_nombre_acotado check (char_length(nombre_libre) between 1 and 120);

alter table rrhh_caso_involucrados enable row level security;
revoke all on rrhh_caso_involucrados from anon, authenticated;
revoke all on rrhh_caso_involucrados from service_role;
grant select, insert on rrhh_caso_involucrados to service_role;


-- ──────────────────────────────────────────────────────────────
-- 3. Los designados: quien está vigente aquí ve el caso completo.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_caso_designados (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references rrhh_casos(id) on delete restrict,
  employee_id uuid not null,
  designado_por_email text not null,
  designado_dia date not null,
  quitado_dia date,
  quitado_por_email text
);

alter table rrhh_caso_designados alter column designado_dia set default (now() at time zone 'America/Tegucigalpa')::date;

alter table rrhh_caso_designados drop constraint if exists rrhh_caso_designados_quitado_completo;
alter table rrhh_caso_designados add constraint rrhh_caso_designados_quitado_completo check ((quitado_dia is null) = (quitado_por_email is null));

-- Una sola designación vigente por persona y caso; después de quitarla se puede volver a designar.
drop index if exists rrhh_caso_designados_vigente_unico;
create unique index rrhh_caso_designados_vigente_unico
  on rrhh_caso_designados (caso_id, employee_id) where quitado_dia is null;

alter table rrhh_caso_designados enable row level security;
revoke all on rrhh_caso_designados from anon, authenticated;
revoke all on rrhh_caso_designados from service_role;
grant select, insert, update on rrhh_caso_designados to service_role;


-- ──────────────────────────────────────────────────────────────
-- 4. La cronología: notas internas y mensajes con quien reportó, numerados por caso.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_caso_mensajes (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references rrhh_casos(id) on delete restrict,
  n integer not null,
  tipo text not null,
  texto text not null,
  autor_employee_id uuid,
  creado_dia date not null
);

alter table rrhh_caso_mensajes alter column creado_dia set default (now() at time zone 'America/Tegucigalpa')::date;

alter table rrhh_caso_mensajes drop constraint if exists rrhh_caso_mensajes_tipo_check;
alter table rrhh_caso_mensajes add constraint rrhh_caso_mensajes_tipo_check check (tipo in ('nota_interna', 'a_quien_reporta', 'de_quien_reporta'));

-- Lo que escribe quien reporta no lleva autor (sea anónimo o no: la forma es la misma); lo que
-- escribe RRHH siempre lo lleva.
alter table rrhh_caso_mensajes drop constraint if exists rrhh_caso_mensajes_autor;
alter table rrhh_caso_mensajes add constraint rrhh_caso_mensajes_autor check ((tipo = 'de_quien_reporta') = (autor_employee_id is null));

alter table rrhh_caso_mensajes drop constraint if exists rrhh_caso_mensajes_texto_acotado;
alter table rrhh_caso_mensajes add constraint rrhh_caso_mensajes_texto_acotado check (char_length(texto) between 1 and 5000);

drop index if exists rrhh_caso_mensajes_n_unico;
create unique index rrhh_caso_mensajes_n_unico on rrhh_caso_mensajes (caso_id, n);

alter table rrhh_caso_mensajes enable row level security;
revoke all on rrhh_caso_mensajes from anon, authenticated;
revoke all on rrhh_caso_mensajes from service_role;
grant select, insert on rrhh_caso_mensajes to service_role;


-- ──────────────────────────────────────────────────────────────
-- 5. Los documentos: el objeto de Storage es casos/<uuid>, sin nombre ni extensión.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_caso_documentos (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references rrhh_casos(id) on delete restrict,
  storage_path text not null,
  nombre text not null,
  tipo_mime text not null,
  tamano_bytes integer not null,
  subido_por text not null,
  autor_employee_id uuid,
  creado_dia date not null
);

alter table rrhh_caso_documentos alter column creado_dia set default (now() at time zone 'America/Tegucigalpa')::date;

alter table rrhh_caso_documentos drop constraint if exists rrhh_caso_documentos_path;
alter table rrhh_caso_documentos add constraint rrhh_caso_documentos_path check (storage_path ~ '^casos/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');

alter table rrhh_caso_documentos drop constraint if exists rrhh_caso_documentos_subido_por_check;
alter table rrhh_caso_documentos add constraint rrhh_caso_documentos_subido_por_check check (subido_por in ('quien_reporta', 'rrhh'));

-- Como en los mensajes: lo que sube quien reporta no lleva autor; lo que sube RRHH siempre lo lleva.
alter table rrhh_caso_documentos drop constraint if exists rrhh_caso_documentos_autor;
alter table rrhh_caso_documentos add constraint rrhh_caso_documentos_autor check ((subido_por = 'quien_reporta') = (autor_employee_id is null));

drop index if exists rrhh_caso_documentos_path_unico;
create unique index rrhh_caso_documentos_path_unico on rrhh_caso_documentos (storage_path);

alter table rrhh_caso_documentos enable row level security;
revoke all on rrhh_caso_documentos from anon, authenticated;
revoke all on rrhh_caso_documentos from service_role;
grant select, insert on rrhh_caso_documentos to service_role;


-- ──────────────────────────────────────────────────────────────
-- 6. El rastro: quién de RRHH abrió o movió un caso. Nunca quién lo reportó, nunca contenido.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_caso_accesos (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references rrhh_casos(id) on delete restrict,
  actor_email text not null,
  accion text not null,
  objetivo_employee_id uuid,
  creado_el timestamptz not null default now()
);

alter table rrhh_caso_accesos drop constraint if exists rrhh_caso_accesos_accion_check;
alter table rrhh_caso_accesos add constraint rrhh_caso_accesos_accion_check check (
  accion in ('abrir', 'no_involucrado', 'excusarse', 'designar', 'quitar_designado', 'cambiar_estado')
);

alter table rrhh_caso_accesos drop constraint if exists rrhh_caso_accesos_actor_normalizado;
alter table rrhh_caso_accesos add constraint rrhh_caso_accesos_actor_normalizado check (actor_email = lower(btrim(actor_email)));

alter table rrhh_caso_accesos enable row level security;
revoke all on rrhh_caso_accesos from anon, authenticated;
revoke all on rrhh_caso_accesos from service_role;
grant select, insert on rrhh_caso_accesos to service_role;


-- ──────────────────────────────────────────────────────────────
-- 7. Los receptores por empresa (solo el super admin los edita) y el registro de cada cambio.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_caso_receptores (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id),
  employee_id uuid not null
);

alter table rrhh_caso_receptores drop constraint if exists rrhh_caso_receptores_unico;
alter table rrhh_caso_receptores add constraint rrhh_caso_receptores_unico unique (empresa_id, employee_id);

alter table rrhh_caso_receptores enable row level security;
revoke all on rrhh_caso_receptores from anon, authenticated;
revoke all on rrhh_caso_receptores from service_role;
grant select, insert, delete on rrhh_caso_receptores to service_role;

create table if not exists rrhh_caso_receptores_cambios (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id),
  employee_id uuid not null,
  accion text not null,
  por_email text not null,
  creado_el timestamptz not null default now()
);

alter table rrhh_caso_receptores_cambios drop constraint if exists rrhh_caso_receptores_cambios_accion_check;
alter table rrhh_caso_receptores_cambios add constraint rrhh_caso_receptores_cambios_accion_check check (accion in ('agregar', 'quitar'));

alter table rrhh_caso_receptores_cambios enable row level security;
revoke all on rrhh_caso_receptores_cambios from anon, authenticated;
revoke all on rrhh_caso_receptores_cambios from service_role;
grant select, insert on rrhh_caso_receptores_cambios to service_role;


-- ──────────────────────────────────────────────────────────────
-- 8. Los intentos fallidos del seguimiento por código: un contador por persona y día, sin caso.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_caso_intentos (
  clave text primary key,
  dia date not null,
  fallidos integer not null
);

alter table rrhh_caso_intentos drop constraint if exists rrhh_caso_intentos_clave_forma;
alter table rrhh_caso_intentos add constraint rrhh_caso_intentos_clave_forma check (clave ~ '^[0-9a-f]{64}$');

alter table rrhh_caso_intentos enable row level security;
revoke all on rrhh_caso_intentos from anon, authenticated;
revoke all on rrhh_caso_intentos from service_role;
grant select, insert, update, delete on rrhh_caso_intentos to service_role;


-- ──────────────────────────────────────────────────────────────
-- 9. El aviso genérico de casos en la campana.
-- ──────────────────────────────────────────────────────────────
alter table rrhh_notificaciones drop constraint if exists rrhh_notificaciones_tipo_check;
alter table rrhh_notificaciones add constraint rrhh_notificaciones_tipo_check check (
  tipo in ('solicitud_nueva', 'solicitud_resuelta', 'incapacidad_nueva', 'incapacidad_resuelta',
           'tramite_nuevo', 'tramite_resuelto', 'caso_novedad')
);


-- ──────────────────────────────────────────────────────────────
-- 10. El reporte no se reescribe y el estado solo avanza, un paso a la vez.
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_casos_reglas()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.empresa_id is distinct from old.empresa_id
     or new.tipo is distinct from old.tipo
     or new.descripcion is distinct from old.descripcion
     or new.fecha_hechos is distinct from old.fecha_hechos
     or new.reportado_por_employee_id is distinct from old.reportado_por_employee_id
     or new.codigo_hash is distinct from old.codigo_hash
     or new.creado_dia is distinct from old.creado_dia then
    raise exception 'rrhh_casos: el reporte no se reescribe';
  end if;
  if new.estado is distinct from old.estado and not (
       (old.estado = 'nuevo' and new.estado = 'en_atencion')
    or (old.estado = 'en_atencion' and new.estado = 'resuelto')
    or (old.estado = 'resuelto' and new.estado = 'archivado')
  ) then
    raise exception 'rrhh_casos: el estado solo avanza';
  end if;
  return new;
end $$;

drop trigger if exists rrhh_casos_reglas on rrhh_casos;
create trigger rrhh_casos_reglas before update on rrhh_casos
  for each row execute function rrhh_casos_reglas();


-- ──────────────────────────────────────────────────────────────
-- 11. Un designado solo se quita (día y correo de quien lo quita), y una sola vez.
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_caso_designados_reglas()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.caso_id is distinct from old.caso_id
     or new.employee_id is distinct from old.employee_id
     or new.designado_por_email is distinct from old.designado_por_email
     or new.designado_dia is distinct from old.designado_dia then
    raise exception 'rrhh_caso_designados: solo cambian quitado_dia y quitado_por_email';
  end if;
  if old.quitado_dia is not null or old.quitado_por_email is not null then
    raise exception 'rrhh_caso_designados: la designación ya fue quitada';
  end if;
  if new.quitado_dia is null or new.quitado_por_email is null then
    raise exception 'rrhh_caso_designados: se quita con el día y el correo de quien la quita';
  end if;
  return new;
end $$;

drop trigger if exists rrhh_caso_designados_reglas on rrhh_caso_designados;
create trigger rrhh_caso_designados_reglas before update on rrhh_caso_designados
  for each row execute function rrhh_caso_designados_reglas();


-- ──────────────────────────────────────────────────────────────
-- 12. Crear un caso con sus involucrados, en una sola transacción.
-- ──────────────────────────────────────────────────────────────
-- p_involucrados es un arreglo de {"employee_id": uuid} o {"nombre_libre": text}: exactamente una de
-- las dos claves, con un texto. La regla "con nombre o con código" la impone el CHECK de la tabla.
-- Los mensajes de error no repiten ningún dato del reporte.
create or replace function rrhh_casos_crear(
  p_empresa uuid,
  p_tipo text,
  p_descripcion text,
  p_fecha_hechos date,
  p_reportado_por uuid,
  p_codigo_hash text,
  p_involucrados jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
  v_id    uuid;
  v_inv   jsonb;
  v_n     integer;
  v_clave text;
begin
  if p_involucrados is null or jsonb_typeof(p_involucrados) <> 'array' then
    raise exception 'rrhh_casos_crear: los involucrados van en un arreglo';
  end if;

  insert into rrhh_casos (empresa_id, tipo, estado, descripcion, fecha_hechos, reportado_por_employee_id,
                          codigo_hash, creado_dia, actualizado_dia, aviso_pendiente)
  values (p_empresa, p_tipo, 'nuevo', p_descripcion, p_fecha_hechos, p_reportado_por,
          p_codigo_hash, v_hoy, v_hoy, true)
  returning id into v_id;

  for v_inv in select value from jsonb_array_elements(p_involucrados) loop
    if jsonb_typeof(v_inv) <> 'object' then
      raise exception 'rrhh_casos_crear: cada involucrado es un objeto';
    end if;
    select count(*), min(t.k) into v_n, v_clave from jsonb_object_keys(v_inv) as t (k);
    if v_n <> 1 or v_clave not in ('employee_id', 'nombre_libre') or jsonb_typeof(v_inv -> v_clave) <> 'string' then
      raise exception 'rrhh_casos_crear: cada involucrado lleva employee_id o nombre_libre, solo uno';
    end if;
    insert into rrhh_caso_involucrados (caso_id, employee_id, nombre_libre)
    values (v_id, (v_inv ->> 'employee_id')::uuid, v_inv ->> 'nombre_libre');
  end loop;

  return v_id;
end $$;

revoke all on function rrhh_casos_crear(uuid, text, text, date, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function rrhh_casos_crear(uuid, text, text, date, uuid, text, jsonb) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 13. Un mensaje de la cronología, numerado por caso con el caso bloqueado.
-- ──────────────────────────────────────────────────────────────
-- El bloqueo (for update) hace que dos mensajes simultáneos del mismo caso tomen n distintos en vez
-- de chocar con el índice único. Lo que escribe quien reporta marca el aviso para la corrida diaria.
create or replace function rrhh_casos_mensaje(
  p_caso uuid,
  p_tipo text,
  p_texto text,
  p_autor uuid
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hoy    date := (now() at time zone 'America/Tegucigalpa')::date;
  v_estado text;
  v_n      integer;
  v_id     uuid;
begin
  select estado into v_estado from rrhh_casos where id = p_caso for update;
  if not found then
    raise exception 'rrhh_casos_mensaje: el caso no existe';
  end if;
  if v_estado in ('resuelto', 'archivado') then
    raise exception 'rrhh_casos_mensaje: el caso está cerrado';
  end if;

  select coalesce(max(n), 0) + 1 into v_n from rrhh_caso_mensajes where caso_id = p_caso;

  insert into rrhh_caso_mensajes (caso_id, n, tipo, texto, autor_employee_id, creado_dia)
  values (p_caso, v_n, p_tipo, p_texto, p_autor, v_hoy)
  returning id into v_id;

  update rrhh_casos
     set actualizado_dia = v_hoy,
         aviso_pendiente = case when p_tipo = 'de_quien_reporta' then true else aviso_pendiente end
   where id = p_caso;

  return v_id;
end $$;

revoke all on function rrhh_casos_mensaje(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function rrhh_casos_mensaje(uuid, text, text, uuid) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 14. La corrida diaria toma los avisos pendientes: los apaga y los devuelve en la misma sentencia.
-- ──────────────────────────────────────────────────────────────
-- Dos corridas simultáneas no avisan dos veces: la segunda espera el bloqueo de las filas y, al
-- volver a evaluar el where, ya no las encuentra.
create or replace function rrhh_casos_tomar_avisos()
returns table (id uuid, empresa_id uuid)
language plpgsql
security invoker
set search_path = public
as $$
begin
  return query
    update rrhh_casos c
       set aviso_pendiente = false
     where c.aviso_pendiente
    returning c.id, c.empresa_id;
end $$;

revoke all on function rrhh_casos_tomar_avisos() from public, anon, authenticated;
grant execute on function rrhh_casos_tomar_avisos() to service_role;


-- ──────────────────────────────────────────────────────────────
-- 15. Un intento fallido del seguimiento por código: suma 1 al de hoy y devuelve el total.
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_caso_intento_fallido(p_clave text)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
  v_total integer;
begin
  delete from rrhh_caso_intentos where dia < v_hoy;

  insert into rrhh_caso_intentos (clave, dia, fallidos)
  values (p_clave, v_hoy, 1)
  on conflict (clave) do update set fallidos = rrhh_caso_intentos.fallidos + 1
  returning fallidos into v_total;

  return v_total;
end $$;

revoke all on function rrhh_caso_intento_fallido(text) from public, anon, authenticated;
grant execute on function rrhh_caso_intento_fallido(text) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 16. El caso anónimo de un hash de código (lectura por rpc: el hash no va en ninguna URL).
-- ──────────────────────────────────────────────────────────────
-- Solo casos sin reportado_por, y sin descripción ni resolución: lo mismo que el servidor pedía con
-- el GET. El servidor vuelve a comparar el hash y la empresa en memoria.
create or replace function rrhh_casos_por_codigo(p_hash text)
returns table (id uuid, empresa_id uuid, tipo text, estado text, creado_dia date,
               reportado_por_employee_id uuid, codigo_hash text)
language plpgsql
security invoker
set search_path = public
as $$
begin
  return query
    select c.id, c.empresa_id, c.tipo, c.estado, c.creado_dia, c.reportado_por_employee_id, c.codigo_hash
      from rrhh_casos c
     where c.codigo_hash = p_hash
       and c.reportado_por_employee_id is null
     order by c.id;
end $$;

revoke all on function rrhh_casos_por_codigo(text) from public, anon, authenticated;
grant execute on function rrhh_casos_por_codigo(text) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 17. Los mensajes que ve quien reporta (lectura por rpc: el id del caso no va en ninguna URL).
-- ──────────────────────────────────────────────────────────────
-- Solo los dos tipos que van y vienen con quien reporta, nunca las notas internas ni el autor.
create or replace function rrhh_caso_mensajes_para_reportante(p_caso uuid)
returns table (caso_id uuid, n integer, tipo text, texto text, creado_dia date)
language plpgsql
security invoker
set search_path = public
as $$
begin
  return query
    select m.caso_id, m.n, m.tipo, m.texto, m.creado_dia
      from rrhh_caso_mensajes m
     where m.caso_id = p_caso
       and m.tipo in ('a_quien_reporta', 'de_quien_reporta')
     order by m.n;
end $$;

revoke all on function rrhh_caso_mensajes_para_reportante(uuid) from public, anon, authenticated;
grant execute on function rrhh_caso_mensajes_para_reportante(uuid) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 18. De esos paths de Storage, los que ya son de un documento (lectura por rpc: sin paths en la URL).
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_caso_documentos_registrados(p_paths text[])
returns table (storage_path text)
language plpgsql
security invoker
set search_path = public
as $$
begin
  return query
    select d.storage_path
      from rrhh_caso_documentos d
     where d.storage_path = any (p_paths)
     order by d.storage_path;
end $$;

revoke all on function rrhh_caso_documentos_registrados(text[]) from public, anon, authenticated;
grant execute on function rrhh_caso_documentos_registrados(text[]) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 19. De esos ids, las fichas de esa empresa (lectura por rpc: los involucrados no van en una URL).
-- ──────────────────────────────────────────────────────────────
-- Solo el id y la empresa, nunca el nombre ni el correo. El servidor vuelve a comprobar en memoria
-- los ids pedidos, la empresa y el ámbito de la sesión.
create or replace function rrhh_fichas_de_empresa(p_ids uuid[], p_empresa uuid)
returns table (id uuid, empresa_id uuid)
language plpgsql
security invoker
set search_path = public
as $$
begin
  return query
    select e.id, e.empresa_id
      from employees e
     where e.id = any (p_ids)
       and e.empresa_id = p_empresa
     order by e.id;
end $$;

revoke all on function rrhh_fichas_de_empresa(uuid[], uuid) from public, anon, authenticated;
grant execute on function rrhh_fichas_de_empresa(uuid[], uuid) to service_role;

commit;
