-- ============================================================
-- RRHH Incremento 1 (B) — documentos del expediente con vencimiento
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: 20260822000000 aplicada.
--
-- Copia el patrón de `reclamo_adjuntos` (20260729000000), que ya está probado en producción:
-- los archivos viven en un bucket privado y aquí solo van los metadatos.
--
-- El bucket es PRIVADO. Un documento de identidad, un contrato laboral o unos antecedentes
-- penales no son menos sensibles que un adjunto médico.

create table if not exists rrhh_documentos (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,

  tipo text not null default 'otro'
    check (tipo in (
      'contrato', 'identidad', 'rtn', 'antecedentes', 'titulo', 'certificado',
      'examen_medico', 'carnet_ihss', 'licencia_conducir', 'constancia', 'otro'
    )),

  -- El path dentro del bucket. Unique: dos filas no pueden apuntar al mismo objeto, así que un
  -- borrado nunca deja a otra fila apuntando a un archivo que ya no existe.
  storage_path    text not null unique,
  nombre_original text not null,
  tipo_mime       text not null default '',
  tamano_bytes    bigint not null default 0,

  fecha_emision     date,
  -- No es decorativa: alimenta el tablero de vencimientos, que es una de las cosas que un
  -- módulo de RRHH hace y un Excel no. Nullable porque hay documentos que no vencen.
  fecha_vencimiento date,

  subido_por_email text not null default '',
  notas            text not null default '',
  created_at       timestamptz not null default now(),

  constraint rrhh_documentos_fechas_coherentes
    check (fecha_vencimiento is null or fecha_emision is null or fecha_vencimiento >= fecha_emision)
);

create index if not exists rrhh_documentos_employee_idx on rrhh_documentos (employee_id);
-- El índice del tablero: solo las filas que vencen, ordenadas por cuándo.
create index if not exists rrhh_documentos_vencimiento_idx
  on rrhh_documentos (fecha_vencimiento) where fecha_vencimiento is not null;

alter table rrhh_documentos enable row level security;
grant all on rrhh_documentos to service_role;

-- Bucket privado, 10 MB por archivo, igual que reclamos-adjuntos.
-- El `on conflict do update` re-impone privado y el límite si alguien los cambió a mano en el
-- panel de Supabase: es el mismo patrón que usa la migración de adjuntos.
insert into storage.buckets (id, name, public, file_size_limit)
values ('rrhh-documentos', 'rrhh-documentos', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;
