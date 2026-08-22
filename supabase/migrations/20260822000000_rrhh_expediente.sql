-- ============================================================
-- RRHH Incremento 1 (A) — expediente, contratos y movimientos
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: las cuatro migraciones del Incremento 0 (2026082100000{0,1,2,3}) aplicadas.
--
-- ── Esta es la migración donde entra la COMPENSACIÓN al sistema ──
-- Y por eso nada de lo que crea vive en `employees`. La razón es concreta:
-- lib/it-manager/queries.ts hace select('*') sobre employees en cinco lugares, así que
-- cualquier columna de esa fila la ve cualquier técnico de IT con acceso al módulo.
--
-- Las tres tablas de aquí son satélite: IT Manager no las consulta nunca y no aparecen en
-- ningún select suyo. Un empleado sigue siendo UNA fila en employees; su sueldo simplemente no
-- está en esa fila.
--
-- Las columnas de compensación son exactamente estas cuatro parejas, y la capa de consulta las
-- excluye por lista cuando falta el permiso (ver lib/rrhh/compensacion.ts):
--   rrhh_contratos.salario_base, .moneda
--   rrhh_expediente.banco, .cuenta_bancaria
--   rrhh_movimientos.salario_anterior, .salario_nuevo
--   rrhh_puestos.salario_min, .salario_max


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_expediente — 1:1 con employees
-- ──────────────────────────────────────────────────────────────
-- La clave primaria ES la foránea: impone el 1:1 sin un unique aparte, y el cascade es correcto
-- porque un expediente sin colaborador no significa nada.
create table if not exists rrhh_expediente (
  employee_id uuid primary key references employees(id) on delete cascade,

  -- Identidad y fiscales. NO son compensación: son datos personales y los protege el ALCANCE
  -- (un colaborador ve los suyos, una jefatura los de su equipo, RRHH todos). Meterlos en
  -- can_see_compensation impediría que una jefatura vea el contacto de emergencia de alguien de
  -- su equipo, que es justo cuando se necesita.
  identidad        text unique,
  rtn              text,
  num_ihss         text,
  num_rap          text,
  fecha_nacimiento date,
  genero           text not null default '' check (genero in ('F', 'M', 'otro', '')),
  estado_civil     text not null default ''
    check (estado_civil in ('soltero', 'casado', 'union_libre', 'divorciado', 'viudo', '')),

  direccion        text not null default '',
  telefono_personal text not null default '',

  contacto_emergencia_nombre     text not null default '',
  contacto_emergencia_telefono   text not null default '',
  contacto_emergencia_parentesco text not null default '',

  -- COMPENSACIÓN. El archivo bancario del Incremento 5 los necesita, y generarlo es un proceso
  -- de nivel can_payroll. Ver la pregunta abierta 1 del plan sobre cifrar la cuenta: hoy va en
  -- claro, en una tabla que solo alcanza la service role key, porque no hay dónde guardar una
  -- clave de cifrado y hacerlo sin eso sería seguridad aparente.
  banco            text not null default '',
  cuenta_bancaria  text not null default '',

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- `identidad` es unique Y nullable a propósito: no se puede inventar la de los 44 colaboradores
-- que ya existen, y a la vez dos personas no pueden compartirla. En Postgres varios NULL no
-- colisionan en un unique, así que las dos cosas se cumplen a la vez.

alter table rrhh_expediente enable row level security;
grant all on rrhh_expediente to service_role;

drop trigger if exists rrhh_expediente_updated_at on rrhh_expediente;
create trigger rrhh_expediente_updated_at before update on rrhh_expediente
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_contratos — una fila por contrato, no una columna
-- ──────────────────────────────────────────────────────────────
-- El historial salarial sale gratis: el salario vigente es la fila vigente, y el aumento del año
-- pasado sigue ahí para la liquidación del Incremento 5. Un `update` sobre una columna de
-- employees borraría el pasado, que es justo lo que una liquidación necesita reconstruir.
create table if not exists rrhh_contratos (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references employees(id) on delete cascade,
  tipo         text not null default 'permanente'
    check (tipo in ('permanente', 'temporal', 'servicios', 'pasantia')),
  jornada      text not null default 'completa'
    check (jornada in ('completa', 'parcial')),

  -- COMPENSACIÓN.
  salario_base numeric(14,2) not null default 0,
  moneda       text not null default 'HNL' check (moneda in ('HNL', 'USD')),

  fecha_inicio date not null,
  fecha_fin    date,
  vigente      boolean not null default true,
  notas        text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  -- Un contrato no puede terminar antes de empezar.
  constraint rrhh_contratos_fechas_coherentes
    check (fecha_fin is null or fecha_fin >= fecha_inicio)
);

-- UN SOLO contrato vigente por colaborador, impuesto por la base y no por la aplicación.
-- El índice unique PARCIAL es la forma correcta: permite N contratos históricos y exactamente
-- uno vigente. Sin él, un aumento mal aplicado dejaría dos vigentes y la planilla del
-- Incremento 5 elegiría uno al azar — un error que nadie notaría hasta el día de pago.
create unique index if not exists rrhh_contratos_uno_vigente
  on rrhh_contratos (employee_id) where vigente;

create index if not exists rrhh_contratos_employee_idx on rrhh_contratos (employee_id);
-- Para el tablero de contratos temporales por vencer.
create index if not exists rrhh_contratos_fecha_fin_idx
  on rrhh_contratos (fecha_fin) where fecha_fin is not null and vigente;

alter table rrhh_contratos enable row level security;
grant all on rrhh_contratos to service_role;

drop trigger if exists rrhh_contratos_updated_at on rrhh_contratos;
create trigger rrhh_contratos_updated_at before update on rrhh_contratos
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 3. rrhh_movimientos — la bitácora del expediente
-- ──────────────────────────────────────────────────────────────
-- Los salarios van en COLUMNAS PROPIAS y no dentro de un jsonb genérico. Si estuvieran en un
-- blob, el cortafuegos de columnas no podría excluirlos: sería devolver el blob entero o nada.
create table if not exists rrhh_movimientos (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  tipo        text not null
    check (tipo in ('ascenso', 'aumento', 'traslado', 'cambio_jefatura', 'cambio_contrato', 'ingreso', 'salida')),
  fecha       date not null default current_date,
  motivo      text not null default '',

  -- Descripción legible del cambio, para los tipos que no son salariales.
  valor_anterior text not null default '',
  valor_nuevo    text not null default '',

  -- COMPENSACIÓN. Un aumento revela los dos salarios, así que las dos columnas van en la lista.
  salario_anterior numeric(14,2),
  salario_nuevo    numeric(14,2),

  registrado_por_email text not null default '',
  created_at  timestamptz not null default now()
);

create index if not exists rrhh_movimientos_employee_idx
  on rrhh_movimientos (employee_id, fecha desc);

alter table rrhh_movimientos enable row level security;
grant all on rrhh_movimientos to service_role;


-- ──────────────────────────────────────────────────────────────
-- 4. Banda salarial del puesto
-- ──────────────────────────────────────────────────────────────
-- Es lo que se dejó FUERA del Incremento 0 a propósito: es dato de compensación y entra ahora,
-- junto con el permiso que la protege y la capa de consulta que la excluye por lista.
alter table rrhh_puestos
  add column if not exists salario_min numeric(14,2),
  add column if not exists salario_max numeric(14,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_puestos_banda_coherente') then
    alter table rrhh_puestos
      add constraint rrhh_puestos_banda_coherente
      check (salario_min is null or salario_max is null or salario_max >= salario_min);
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 5. Verificación — correr esto después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) Ninguna columna de compensación entró a employees (debe dar 0 filas):
--
--   select column_name from information_schema.columns
--   where table_name = 'employees'
--     and (column_name like '%salario%' or column_name like '%cuenta%' or column_name = 'banco');
--
-- 2) Las tres tablas nuevas con RLS y cero políticas (debe dar rls = true, politicas = 0):
--
--   select c.relname, c.relrowsecurity as rls, count(p.polname) as politicas
--   from pg_class c left join pg_policy p on p.polrelid = c.oid
--   where c.relname in ('rrhh_expediente','rrhh_contratos','rrhh_movimientos')
--   group by 1,2;
