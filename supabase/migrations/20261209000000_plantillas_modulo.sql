-- ============================================================
-- Módulo de plantillas — cimientos: plantillas por empresa, gestores y función de versión nueva
-- ============================================================
-- Spec: docs/superpowers/specs/2026-12-09-modulo-plantillas-documentos-design.md (decisiones 3.1 a 3.5)
--
-- Idempotente (y se detiene sin cambios si hay textos globales y ninguna empresa). Se corre a mano en el SQL Editor de Supabase, ANTES del deploy del código del módulo.
-- Después se corre verificar-20261209-plantillas.sql (todo tiene que decir OK).
-- PRECONDICIONES: 20261205000000_hoja_equipos.sql aplicada (rrhh_plantillas_documento) y la tabla
-- rrhh_empresas con TODAS las empresas que deben recibir el texto (se copia una vez por cada fila).
--
-- Qué hace:
--   · rrhh_plantillas_documento    — deja de ser GLOBAL: gana `empresa_id` NOT NULL. Cada versión existente
--                                    (todas, no solo la v1) se copia a cada empresa de rrhh_empresas,
--                                    conservando `version` y `activa`; después se borran las filas globales.
--                                    Únicos nuevos: (empresa_id, codigo, version) y una sola activa por
--                                    (empresa_id, codigo).
--   · rrhh_plantillas_gestores     — quién puede editar los textos de una empresa, además del super admin.
--   · rrhh_plantilla_nueva_version — crea la versión siguiente de (empresa, código) de forma atómica.
--   · Trigger                      — de una versión solo cambia `activa`; ninguna fila se borra.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * Esta migración no envía correos ni dispara nada: solo mueve estructura y copia textos.
--  * Una versión NUNCA se edita: lo que una hoja firmada dice que se usó tiene que poder leerse tal cual.
--    El trigger deja pasar un UPDATE solo si cambia únicamente `activa`, y rechaza todo DELETE. La propia
--    migración retira las filas globales con el trigger quitado (es una copia, no una pérdida), y lo
--    vuelve a crear al final; por eso sigue siendo re-ejecutable.
--  * El orden importa: primero se sueltan el único y el índice parcial viejos (con ellos puestos, copiar
--    la misma versión a varias empresas chocaría), después se copia, se borran las globales, se pone
--    NOT NULL y solo entonces se crean los únicos nuevos. Cada paso es un no-op si ya corrió.
--  * Los únicos nuevos llevan nombre propio (distinto del viejo) para que volver a correr la migración
--    no los confunda con los que suelta el paso 2.
--  * Las copias conservan `activa`: una empresa que recibe v1 activa y v2 inactiva queda igual que el
--    original. Si una versión global no tenía activa, ninguna copia la tiene.
--  * rrhh_plantilla_nueva_version serializa por (empresa, código) con un candado de asesoría de
--    transacción: dos llamadas simultáneas no pueden calcular el mismo número. Solo la llama el servidor
--    (service_role); search_path vacío y objetos calificados.
--  * rrhh_plantillas_gestores.email se compara en minúsculas (único sobre lower(email)); el servidor
--    también lo normaliza. `habilitado` permite retirar a alguien sin perder quién lo había puesto.
--  * Guarda contra pérdida de datos: si existen filas globales y rrhh_empresas está vacía, no habría a
--    quién copiarlas y el borrado de las globales las perdería. Un bloque do $$ lo detecta ANTES del
--    borrado y aborta la transacción entera (no queda nada a medias). Con las globales ya migradas no
--    hay filas globales y el bloque no hace nada.
--  * TRUNCATE: el trigger por fila no se dispara con TRUNCATE; un trigger por sentencia lo rechaza
--    (igual que rrhh_firmas en 20261204000001), para que el historial de versiones no se pueda vaciar.
--  * Las dos tablas entran al registro multiempresa (lib/empresas/tablas.ts) con empresa_id NOT NULL.

begin;

-- ── 1. Columna empresa_id (nullable mientras dura la copia) ────────────────
alter table rrhh_plantillas_documento
  add column if not exists empresa_id uuid references rrhh_empresas(id);

-- ── 2. Soltar el único y el índice parcial globales ────────────────────────
alter table rrhh_plantillas_documento
  drop constraint if exists rrhh_plantillas_documento_version_uq;
drop index if exists rrhh_plantillas_documento_una_activa_uq;

-- ── 3. Copiar cada versión global a cada empresa y borrar las globales ─────
-- El trigger de inmutabilidad (si ya existe de una corrida anterior) se quita para poder borrar.
drop trigger if exists rrhh_plantillas_documento_inmutable on rrhh_plantillas_documento;

do $$
begin
  if exists (select 1 from rrhh_plantillas_documento where empresa_id is null)
     and not exists (select 1 from rrhh_empresas) then
    raise exception 'No hay empresas en rrhh_empresas: no se pueden copiar los textos globales; la migración se detiene para no perderlos';
  end if;
end $$;

insert into rrhh_plantillas_documento (empresa_id, codigo, version, titulo, texto, activa, created_at)
select e.id, g.codigo, g.version, g.titulo, g.texto, g.activa, g.created_at
  from rrhh_plantillas_documento g
 cross join rrhh_empresas e
 where g.empresa_id is null
   and not exists (
     select 1 from rrhh_plantillas_documento x
      where x.empresa_id = e.id and x.codigo = g.codigo and x.version = g.version
   );

delete from rrhh_plantillas_documento where empresa_id is null;

-- ── 4. NOT NULL y los únicos nuevos ────────────────────────────────────────
alter table rrhh_plantillas_documento
  alter column empresa_id set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.rrhh_plantillas_documento'::regclass
       and conname = 'rrhh_plantillas_documento_empresa_version_uq'
  ) then
    alter table rrhh_plantillas_documento
      add constraint rrhh_plantillas_documento_empresa_version_uq unique (empresa_id, codigo, version);
  end if;
end $$;

-- Una sola versión activa por (empresa, código).
create unique index if not exists rrhh_plantillas_documento_una_activa_empresa_uq
  on rrhh_plantillas_documento (empresa_id, codigo) where activa;

-- ── 5. Inmutabilidad: de una versión solo cambia `activa`; no se borra ─────
create or replace function rrhh_plantillas_documento_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Una versión de plantilla no se borra';
  end if;
  if new.id is distinct from old.id
     or new.empresa_id is distinct from old.empresa_id
     or new.codigo is distinct from old.codigo
     or new.version is distinct from old.version
     or new.titulo is distinct from old.titulo
     or new.texto is distinct from old.texto
     or new.created_at is distinct from old.created_at then
    raise exception 'Una plantilla no se edita: crea una versión nueva';
  end if;
  return new;
end $$;

revoke all on function rrhh_plantillas_documento_inmutable() from public, anon, authenticated;

drop trigger if exists rrhh_plantillas_documento_inmutable on rrhh_plantillas_documento;
create trigger rrhh_plantillas_documento_inmutable before update or delete on rrhh_plantillas_documento
  for each row execute function rrhh_plantillas_documento_inmutable();

create or replace function rrhh_plantillas_documento_no_truncar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Las versiones de plantilla no se vacían';
end $$;

revoke all on function rrhh_plantillas_documento_no_truncar() from public, anon, authenticated;

drop trigger if exists rrhh_plantillas_documento_no_truncar on rrhh_plantillas_documento;
create trigger rrhh_plantillas_documento_no_truncar before truncate on rrhh_plantillas_documento
  for each statement execute function rrhh_plantillas_documento_no_truncar();

-- ── 6. Gestores de plantillas por empresa ──────────────────────────────────
create table if not exists rrhh_plantillas_gestores (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id),
  email       text not null check (btrim(email) <> ''),
  habilitado  boolean not null default true,
  creado_por  text not null default '',
  updated_at  timestamptz default now()
);

create unique index if not exists rrhh_plantillas_gestores_empresa_email_uq
  on rrhh_plantillas_gestores (empresa_id, lower(email));

alter table rrhh_plantillas_gestores enable row level security;
revoke all on rrhh_plantillas_gestores from anon, authenticated;
grant all on rrhh_plantillas_gestores to service_role;

-- ── 7. Versión nueva de una plantilla, atómica por (empresa, código) ───────
create or replace function rrhh_plantilla_nueva_version(
  p_empresa uuid,
  p_codigo  text,
  p_titulo  text,
  p_texto   text
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_version integer;
begin
  -- Serializa a quienes crean versiones del mismo (empresa, código): sin esto, dos llamadas a la vez
  -- calcularían el mismo máximo e intentarían insertar el mismo número.
  perform pg_advisory_xact_lock(hashtextextended(p_empresa::text || ':' || p_codigo, 0));

  select coalesce(max(version), 0) + 1 into v_version
    from public.rrhh_plantillas_documento
   where empresa_id = p_empresa and codigo = p_codigo;

  update public.rrhh_plantillas_documento
     set activa = false
   where empresa_id = p_empresa and codigo = p_codigo and activa;

  insert into public.rrhh_plantillas_documento (empresa_id, codigo, version, titulo, texto, activa)
  values (p_empresa, p_codigo, v_version, p_titulo, p_texto, true);

  return v_version;
end $$;

revoke all on function rrhh_plantilla_nueva_version(uuid, text, text, text) from public, anon, authenticated;
grant execute on function rrhh_plantilla_nueva_version(uuid, text, text, text) to service_role;

commit;
