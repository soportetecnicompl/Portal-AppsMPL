-- ──────────────────────────────────────────────────────────────────────────────
-- El contrato como DOCUMENTO: se genera de los datos y se firma en el portal
-- ──────────────────────────────────────────────────────────────────────────────
--
-- `rrhh_contratos` ya guarda los TÉRMINOS del contrato —tipo, jornada, salario, vigencia— pero no
-- el documento. Nadie puede leer, imprimir ni firmar lo que ahí dice; el papel se sigue armando en
-- Word y se firma a mano, y el portal no se entera.
--
-- ── El texto vive en una PLANTILLA que carga MPL, no en el código ──
-- Un contrato de trabajo tiene consecuencias legales en cada cláusula. Escribir ese texto acá
-- —aunque "suene bien"— sería redactar derecho laboral hondureño y ponerlo en producción sin que
-- ningún abogado lo vea. La plantilla se siembra VACÍA a propósito: MPL pega el texto que ya tiene
-- aprobado y marca los datos variables con {{marcadores}}.
--
-- ── Lo que se firma se CONGELA ──
-- `cuerpo` guarda el texto YA RESUELTO, no la plantilla. Si guardáramos la plantilla y el contrato
-- se armara al leer, cambiar la plantilla o corregir un salario cambiaría retroactivamente lo que
-- alguien firmó hace un año. Un documento firmado tiene que poder mostrarse tal como se firmó.
--
-- Idempotente: se puede volver a correr.


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_plantillas_contrato
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_plantillas_contrato (
  id     uuid primary key default gen_random_uuid(),
  nombre text not null,

  -- El texto con {{marcadores}}. Vacío = todavía no se cargó, y la pantalla lo dice en vez de
  -- generar un contrato en blanco. Los marcadores que el sistema sabe resolver están en
  -- lib/rrhh/contrato-documento.ts y se listan en la pantalla de plantillas.
  cuerpo text not null default '',

  activo boolean not null default true,

  actualizado_por_email text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists rrhh_plantillas_contrato_nombre_uq
  on rrhh_plantillas_contrato (rrhh_normalizar_nombre(nombre));

alter table rrhh_plantillas_contrato enable row level security;
grant all on rrhh_plantillas_contrato to service_role;

drop trigger if exists rrhh_plantillas_contrato_updated_at on rrhh_plantillas_contrato;
create trigger rrhh_plantillas_contrato_updated_at before update on rrhh_plantillas_contrato
  for each row execute function set_updated_at();

-- Una plantilla, vacía. El `do nothing` impide que una segunda pasada borre el texto que MPL ya
-- pegó: una migración idempotente que borra lo cargado no es idempotente, es destructiva.
insert into rrhh_plantillas_contrato (nombre, cuerpo)
select 'Contrato individual de trabajo', ''
where not exists (select 1 from rrhh_plantillas_contrato);


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_contratos_documento — uno por contrato
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_contratos_documento (
  id           uuid primary key default gen_random_uuid(),

  -- UNIQUE: un contrato tiene un documento. Regenerarlo reemplaza el texto, no acumula versiones
  -- sueltas que nadie sabría cuál es la buena. Una vez firmado ya no se regenera (ver más abajo).
  contrato_id  uuid not null unique references rrhh_contratos(id) on delete cascade,
  plantilla_id uuid references rrhh_plantillas_contrato(id) on delete set null,

  -- El texto RESUELTO, congelado. No la plantilla: ver el encabezado.
  cuerpo text not null,

  -- SHA-256 del cuerpo, en hexadecimal.
  --
  -- Qué prueba y qué NO: sirve para comparar una copia impresa o exportada contra lo que la base
  -- dice que se firmó. NO es una barrera contra quien controla la base —esa persona podría
  -- cambiar el texto y el hash a la vez—, así que no se presenta como inviolabilidad. Es una
  -- huella para responder "¿este papel es el que se firmó?", que es la pregunta que de verdad se
  -- hace.
  hash text not null,

  -- enviado → el colaborador ya lo puede leer y firmar
  -- firmado → lo firmó. Es el estado que lo vuelve un antecedente
  --
  -- No hay 'borrador': no hay nada que redactar acá. El texto sale de la plantilla y de los datos,
  -- y RRHH lo revisa en la vista previa ANTES de generarlo.
  estado text not null default 'enviado' check (estado in ('enviado', 'firmado')),

  enviado_el       timestamptz not null default now(),
  enviado_por_email text not null default '',

  -- La firma del colaborador. `nombre_firmante` es lo que TECLEÓ al firmar: el gesto de confirmar.
  -- Quién firmó de verdad lo prueba la sesión autenticada, no ese texto.
  firmado_el        timestamptz,
  firmado_por_email text not null default '',
  nombre_firmante   text not null default '',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Un documento 'firmado' sin fecha ni firmante no puede demostrar nada, que es lo único para lo
  -- que existe. Mismo criterio que rrhh_evaluaciones.
  constraint rrhh_contratos_doc_firmado_completo
    check (estado <> 'firmado' or (firmado_el is not null and firmado_por_email <> ''))
);

create index if not exists rrhh_contratos_documento_estado_idx
  on rrhh_contratos_documento (estado);

alter table rrhh_contratos_documento enable row level security;
grant all on rrhh_contratos_documento to service_role;

drop trigger if exists rrhh_contratos_documento_updated_at on rrhh_contratos_documento;
create trigger rrhh_contratos_documento_updated_at before update on rrhh_contratos_documento
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 3. Un documento firmado NO se vuelve a tocar
-- ──────────────────────────────────────────────────────────────
-- La regla también está en `regenerarContratoDocumento`, y aun así va acá. El código se puede
-- refactorear; un trigger protege también a quien escriba desde el SQL Editor con prisa — que es
-- exactamente el momento en que se rompe un documento firmado.
create or replace function rrhh_contratos_documento_inmutable()
returns trigger
language plpgsql
as $$
begin
  if old.estado = 'firmado' then
    -- Se permite tocar SOLO lo que no cambia lo firmado. El cuerpo, el hash y la firma quedan
    -- fijos: cambiar cualquiera de los tres convertiría la firma en la de otro documento.
    if new.cuerpo <> old.cuerpo
       or new.hash <> old.hash
       or new.firmado_el is distinct from old.firmado_el
       or new.firmado_por_email <> old.firmado_por_email
       or new.estado <> old.estado then
      raise exception 'El contrato ya está firmado: su texto y su firma no se pueden modificar'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists rrhh_contratos_documento_inmutable on rrhh_contratos_documento;
create trigger rrhh_contratos_documento_inmutable
  before update on rrhh_contratos_documento
  for each row execute function rrhh_contratos_documento_inmutable();

revoke all on function rrhh_contratos_documento_inmutable() from public, anon, authenticated;


-- ──────────────────────────────────────────────────────────────
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) La plantilla existe y está vacía, esperando el texto de MPL:
--
--   select nombre, length(cuerpo) as largo, activo from rrhh_plantillas_contrato;
--
--   Esperado: Contrato individual de trabajo | 0 | t
--
-- 2) Para cargar el texto (o hacerlo desde Catálogos, que es más cómodo):
--
--   update rrhh_plantillas_contrato
--      set cuerpo = '<el texto con {{marcadores}}>'
--    where nombre = 'Contrato individual de trabajo';
--
-- 3) El trigger de inmutabilidad responde. Debe fallar:
--
--   update rrhh_contratos_documento set cuerpo = 'otra cosa' where estado = 'firmado';
