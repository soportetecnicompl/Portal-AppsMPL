-- ══════════════════════════════════════════════════════════════════════════════
-- Los archivos de la EMPRESA
-- ══════════════════════════════════════════════════════════════════════════════
--
-- ── El hueco ──
-- `rrhh_documentos` tiene `employee_id not null`: todo archivo del módulo pertenece a UNA persona.
-- No hay forma de publicar el reglamento interno, una política o el formulario de solicitud para
-- que lo vean los 44. Michelle lo pidió en la reunión del 3 de septiembre para la inducción, y es
-- de lo que más se abre en un portal de RRHH.
--
-- ── Dos tablas y no una columna de texto ──
-- La carpeta podría ser un `text` en el archivo. No lo es porque ya sabemos cómo termina eso: el
-- backfill de departamentos creó un departamento por cada forma distinta en que alguien escribió
-- el nombre, y hubo que fusionarlos a mano. Una carpeta escrita "Politicas" y otra "Políticas" son
-- dos carpetas, y nadie se entera hasta que falta la mitad de los archivos.
--
-- Con catálogo, el nombre normalizado tiene índice único y el problema no puede existir. Es el
-- mismo patrón de `rrhh_departamentos` y `rrhh_centros_costo`.
--
-- ── La visibilidad es de la CARPETA, no del archivo ──
-- Porque así se decide en la vida real: "esto es para todos", "esto es material de jefaturas". Por
-- archivo obligaría a acertar 40 veces en vez de 3, y el día que alguien se olvide, el archivo
-- queda abierto sin que nadie lo note. Con la carpeta, poner algo en el lugar equivocado se ve.
--
-- Los tres niveles se mapean sobre el ALCANCE que el módulo ya tiene, no sobre un permiso nuevo:
--   todos      → cualquiera que entre al portal de RRHH
--   jefaturas  → alcance 'equipo' o 'todos'
--   rrhh       → alcance 'todos'
--
-- Idempotente: se puede correr dos veces.

-- ──────────────────────────────────────────────────────────────
-- 1. Las carpetas
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_carpetas_archivo (
  id uuid primary key default gen_random_uuid(),

  nombre      text not null,
  descripcion text not null default '',

  -- Ver el bloque de arriba. 'todos' es el default porque una carpeta de archivos de la empresa
  -- que por descuido queda visible para todos es un reglamento de más; al revés —que por descuido
  -- quede restringida— es un reglamento que nadie encuentra y que por lo tanto no rige.
  visible_para text not null default 'todos'
    check (visible_para in ('todos', 'jefaturas', 'rrhh')),

  -- Para que RRHH decida el orden de la pantalla. A igual orden, alfabético.
  orden  integer not null default 0,
  activo boolean not null default true,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- El índice que hace imposible el duplicado por acento o mayúscula. `rrhh_normalizar_nombre` es la
-- misma función que protege departamentos y puestos desde el Incremento 0.
create unique index if not exists rrhh_carpetas_archivo_nombre_unico
  on rrhh_carpetas_archivo (rrhh_normalizar_nombre(nombre));

-- ──────────────────────────────────────────────────────────────
-- 2. Los archivos
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_archivos (
  id uuid primary key default gen_random_uuid(),

  -- `restrict` y no `cascade`: borrar una carpeta con archivos adentro tiene que obligar a
  -- decidir qué pasa con ellos. Un cascade se llevaría en silencio el reglamento interno porque
  -- alguien quiso renombrar una carpeta borrándola y creándola de nuevo.
  carpeta_id uuid not null references rrhh_carpetas_archivo(id) on delete restrict,

  -- La ruta en el bucket. Única: dos filas apuntando al mismo objeto harían que borrar una
  -- dejara a la otra señalando un archivo que ya no está.
  storage_path text not null unique,

  nombre_original text not null,
  tipo_mime       text not null default '',
  tamano_bytes    bigint not null default 0,
  descripcion     text not null default '',

  subido_por_email text not null default '',
  created_at       timestamptz not null default now()
);

-- La consulta de la pantalla: los archivos de una carpeta, los más nuevos primero.
create index if not exists rrhh_archivos_carpeta_idx
  on rrhh_archivos (carpeta_id, created_at desc);

alter table rrhh_carpetas_archivo enable row level security;
alter table rrhh_archivos         enable row level security;
grant all on rrhh_carpetas_archivo to service_role;
grant all on rrhh_archivos         to service_role;

-- ──────────────────────────────────────────────────────────────
-- 3. Tres carpetas para empezar
-- ──────────────────────────────────────────────────────────────
-- No son un ejemplo: son las tres que la reunión nombró. Sembrarlas evita que la pantalla abra
-- vacía y que cada quien invente su propio nombre para lo mismo.
--
-- `on conflict do nothing` contra el índice único de nombre normalizado: correr la migración dos
-- veces no duplica, y tampoco pisa un nombre que RRHH ya haya cambiado.
insert into rrhh_carpetas_archivo (nombre, descripcion, visible_para, orden)
select * from (values
  ('Reglamentos y políticas',
   'Reglamento interno de trabajo y las políticas vigentes.', 'todos', 1),
  ('Formularios',
   'Los formatos que hay que llenar y entregar en Recursos Humanos.', 'todos', 2),
  ('Inducción',
   'Material de bienvenida para quien acaba de entrar.', 'todos', 3)
) as nuevas(nombre, descripcion, visible_para, orden)
where not exists (
  select 1 from rrhh_carpetas_archivo c
   where rrhh_normalizar_nombre(c.nombre) = rrhh_normalizar_nombre(nuevas.nombre)
);

-- ──────────────────────────────────────────────────────────────
-- Comprobación
-- ──────────────────────────────────────────────────────────────
--   select nombre, visible_para, orden from rrhh_carpetas_archivo order by orden;   -- 3 filas
--   select count(*) from rrhh_archivos;                                             -- 0
