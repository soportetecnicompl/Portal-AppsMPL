-- ============================================================
-- RRHH — el centro de costo pasa de texto libre a catálogo
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: 20260821000001_rrhh_catalogos aplicada.
--
-- ── Por qué ──
-- `rrhh_departamentos.centro_costo` era un `text` que se teclea por departamento. Es exactamente el
-- mismo error que tenía `employees.dept` antes del Incremento 0, y termina igual: 'ADM-01',
-- 'ADM01', 'adm-1 ' y 'Administración' conviviendo como si fueran cuatro centros distintos. Un
-- centro de costo es dato contable —lo consume la planilla del Incremento 5— y un dato contable con
-- cuatro grafías no se puede sumar.
--
-- ── El texto se MIGRA, no se descarta ──
-- El paso 3 crea un centro por cada valor distinto que ya exista, y engancha cada departamento al
-- suyo. Sólo después de eso se borra la columna vieja. Si hoy están todos vacíos —que es lo
-- esperado, el sembrado no puso ninguno— el paso 3 no hace nada y no hay nada que perder.
--
-- Correr ESTO ANTES de aplicar, para ver qué hay y poder comparar después:
--
--   select coalesce(nullif(btrim(centro_costo), ''), '(vacío)') as centro_costo, count(*)
--   from rrhh_departamentos group by 1 order by 2 desc;


-- ──────────────────────────────────────────────────────────────
-- 0. rrhh_normalizar_codigo — un normalizador propio, y por qué
-- ──────────────────────────────────────────────────────────────
-- `rrhh_normalizar_nombre` colapsa espacios y quita acentos, pero CONSERVA los guiones. Para un
-- nombre eso es correcto: "Recursos Humanos" y "RecursosHumanos" no son lo mismo.
--
-- Para un CÓDIGO es al revés, y se descubrió probando: con el normalizador de nombres, 'ADM-01' y
-- 'adm 01' entraban como dos centros distintos — justo el desorden que este cambio vino a eliminar.
-- Un código es un identificador, así que la puntuación y los espacios no lo distinguen: 'ADM-01',
-- 'adm 01', ' ADM-01 ' y 'ADM01' son el mismo centro escrito por cuatro personas distintas.
create or replace function rrhh_normalizar_codigo(valor text)
returns text
language sql
immutable
as $$
  select regexp_replace(
    translate(
      lower(coalesce(valor, '')),
      'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
      'aaaaaeeeeiiiiooooouuuuncAAAAAEEEEIIIIOOOOOUUUUNC'
    ),
    '[^a-z0-9]', '', 'g'
  );
$$;


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_centros_costo — el catálogo
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_centros_costo (
  id     uuid primary key default gen_random_uuid(),

  -- El identificador que usa contabilidad. Es lo que va a viajar a la planilla, así que es el
  -- campo obligatorio: un centro de costo sin código no sirve para lo que existe.
  codigo text not null,
  nombre text not null default '',

  -- Nulo = aplica a todo el grupo. Con empresa = sólo a esa, igual que los departamentos.
  empresa_id uuid references rrhh_empresas(id) on delete restrict,

  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rrhh_centros_costo_codigo_no_vacio check (btrim(codigo) <> '')
);

-- Único por código normalizado CON el normalizador de códigos, no el de nombres. Ver el paso 0: con
-- el de nombres, 'ADM-01' y 'adm 01' pasaban como dos centros.
--
-- El CHECK de arriba exige que el código no esté vacío en bruto; este índice exige además que quede
-- algo después de normalizar — un código de sólo guiones ('---') pasaría el CHECK y normalizaría a
-- cadena vacía, y dos de esos colisionarían entre sí, que es lo correcto.
create unique index if not exists rrhh_centros_costo_codigo_uq
  on rrhh_centros_costo (rrhh_normalizar_codigo(codigo));

create index if not exists rrhh_centros_costo_activo_idx
  on rrhh_centros_costo (codigo) where activo;

alter table rrhh_centros_costo enable row level security;
grant all on rrhh_centros_costo to service_role;

drop trigger if exists rrhh_centros_costo_updated_at on rrhh_centros_costo;
create trigger rrhh_centros_costo_updated_at before update on rrhh_centros_costo
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 2. La referencia desde el departamento
-- ──────────────────────────────────────────────────────────────
-- `set null` y no `cascade`: borrar un centro de costo NO puede borrar departamentos. Y en la
-- práctica no se borran, se desactivan — para eso está `activo`.
alter table rrhh_departamentos
  add column if not exists centro_costo_id uuid
  references rrhh_centros_costo(id) on delete set null;

create index if not exists rrhh_departamentos_centro_costo_idx
  on rrhh_departamentos (centro_costo_id) where centro_costo_id is not null;


-- ──────────────────────────────────────────────────────────────
-- 3. Migrar lo que haya escrito a mano, y sólo entonces borrar la columna
-- ──────────────────────────────────────────────────────────────
-- Todo el bloque va condicionado a que la columna vieja todavía exista, así que una segunda pasada
-- lo salta entero en vez de fallar.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'rrhh_departamentos' and column_name = 'centro_costo'
  ) then
    -- Un centro por cada valor distinto ya escrito. `codigo` y `nombre` arrancan iguales porque el
    -- texto libre no distinguía las dos cosas; en la pantalla se separan después.
    insert into rrhh_centros_costo (codigo, nombre)
    select distinct on (rrhh_normalizar_codigo(d.centro_costo))
           btrim(d.centro_costo), btrim(d.centro_costo)
    from rrhh_departamentos d
    where rrhh_normalizar_codigo(d.centro_costo) <> ''
    order by rrhh_normalizar_codigo(d.centro_costo), btrim(d.centro_costo)
    on conflict do nothing;

    -- Enganchar cada departamento con el centro que le corresponde, comparando normalizado: es lo
    -- que hace que 'ADM-01' y 'adm 01' caigan en el mismo centro en vez de quedar uno sin enganchar.
    update rrhh_departamentos d
    set centro_costo_id = c.id
    from rrhh_centros_costo c
    where rrhh_normalizar_codigo(d.centro_costo) <> ''
      and d.centro_costo_id is null
      and rrhh_normalizar_codigo(c.codigo) = rrhh_normalizar_codigo(d.centro_costo);

    -- Recién ahora. La columna se va porque dos fuentes para el mismo dato es lo que este cambio
    -- vino a eliminar, y porque nada fuera de lib/rrhh la lee — se verificó antes de escribir esto.
    alter table rrhh_departamentos drop column centro_costo;
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 4. Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) Los centros que salieron de la migración, y cuántos departamentos quedaron en cada uno.
--    Comparar con la consulta del encabezado: los conteos tienen que coincidir.
--
--   select c.codigo, c.nombre, count(d.id) as departamentos
--   from rrhh_centros_costo c
--   left join rrhh_departamentos d on d.centro_costo_id = c.id
--   group by c.id, c.codigo, c.nombre order by c.codigo;
--
-- 2) Que la columna vieja ya no esté (debe devolver 0 filas):
--
--   select column_name from information_schema.columns
--   where table_name = 'rrhh_departamentos' and column_name = 'centro_costo';
--
-- 3) Ningún departamento que tuviera centro se quedó sin enganchar. Si el paso 1 y el encabezado
--    coinciden, esto ya está probado; queda escrito para poder repetirlo.
