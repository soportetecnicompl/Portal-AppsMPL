-- El catálogo de conceptos de nómina.
--
-- Un CONCEPTO es cada línea que puede aparecer en un comprobante de pago: el sueldo, el IHSS, el
-- ISR, un bono, la cuota de un préstamo. Cada uno dice CÓMO se calcula eligiendo uno de los seis
-- tipos de fórmula que entiende el motor, y SOBRE QUÉ se calcula declarando su base.
--
-- Agregar un concepto es una fila acá. Agregar un TIPO de fórmula es código, a propósito: un
-- evaluador de expresiones libres daría más flexibilidad, pero una fórmula mal escrita pagaría mal
-- sin que nadie lo note. Ver §6.1 del diseño.

begin;

create table if not exists rrhh_conceptos (
  id         uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references rrhh_empresas(id) on delete restrict,

  -- Estable y legible: es lo que usan el motor y los reportes para referirse al concepto.
  clave      text not null,
  nombre     text not null,

  -- Qué es el concepto para el neto. 'aporte_patronal' NO se le descuenta a nadie: es costo de la
  -- empresa (INFOP, la cuota patronal del IHSS) y va al asiento contable, no al comprobante.
  naturaleza text not null
    check (naturaleza in ('devengado', 'deduccion', 'aporte_patronal')),

  -- Cuál de los seis tipos que entiende el motor. Si acá aparece un valor que el motor no conoce,
  -- la corrida se rechaza en vez de saltarse el concepto: un concepto que no se calcula es plata
  -- que no se paga o que no se deduce.
  tipo_formula text not null
    check (tipo_formula in (
      'monto_fijo',
      'porcentaje_sobre_base',
      'porcentaje_sobre_excedente',
      'tramos_progresivos',
      'proporcional_por_dias',
      'tabla_por_antiguedad'
    )),

  -- Los parámetros del tipo elegido: {"tasa": 0.025, "techo": 11000} y demás. Se valida en
  -- TypeScript con zod al leerlo, porque cada tipo pide parámetros distintos y un check de Postgres
  -- no alcanza para expresar eso con claridad.
  parametros jsonb not null default '{}'::jsonb,

  -- En qué orden se evalúa. El ISR necesita que el IHSS ya esté calculado para poder restarlo de su
  -- base, así que el orden no es cosmético.
  orden integer not null default 100,

  -- Vigencia, igual que rrhh_parametros_legales: una tasa que cambia NO se edita, se versiona.
  -- Nulo en vigente_hasta = rige hoy.
  vigente_desde date not null,
  vigente_hasta date,

  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rrhh_conceptos_vigencia_coherente
    check (vigente_hasta is null or vigente_hasta >= vigente_desde),

  -- El ancla para las FK compuestas de concepto_bases, concepto_tramos y concepto_escalas. El `id`
  -- de esta tabla es un uuid global, así que por sí solo no alcanza para anclar una FK que además
  -- exija la misma empresa: con este unique sobre (empresa_id, id), la hija puede declarar su FK
  -- contra el par completo y Postgres rechaza cualquier fila cuyo empresa_id no coincida con el
  -- del concepto al que apunta.
  constraint rrhh_conceptos_id_por_empresa
    unique (empresa_id, id)
);

-- Una clave no puede tener dos filas vigentes a la vez en la misma empresa: si las tuviera, el
-- motor elegiría una al azar y el mismo período daría montos distintos según el plan de ejecución.
create unique index if not exists rrhh_conceptos_clave_vigente
  on rrhh_conceptos (empresa_id, clave) where vigente_hasta is null;

-- La BASE de un concepto: qué otros conceptos se suman para formar el monto sobre el que se aplica
-- su fórmula. Es lo que hace configurable al catálogo — que las horas extra entren o no a la base
-- del IHSS es una fila acá, no un cambio de código.
create table if not exists rrhh_concepto_bases (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id) on delete restrict,
  concepto_id uuid not null,
  -- El concepto que INTEGRA la base del de arriba.
  integra_id  uuid not null,
  -- Restar en vez de sumar: la base del ISR es el bruto MENOS el IHSS.
  signo       smallint not null default 1 check (signo in (1, -1)),
  created_at  timestamptz not null default now(),

  constraint rrhh_concepto_bases_sin_auto_referencia check (concepto_id <> integra_id),
  unique (concepto_id, integra_id),

  -- FK compuesta contra (empresa_id, id) en vez de una FK simple contra `id`: así el propio
  -- empresa_id de esta fila queda obligado a coincidir con el del concepto_id al que apunta. Con
  -- una FK simple, `id` es un uuid global y nada impedía guardar empresa_id = X junto a un
  -- concepto_id que en realidad pertenece a la empresa Y.
  constraint rrhh_concepto_bases_concepto_misma_empresa
    foreign key (empresa_id, concepto_id) references rrhh_conceptos (empresa_id, id) on delete cascade,

  -- La misma obligación para integra_id, que es la mitad del hueco que de verdad importaba: es el
  -- concepto AJENO que se sumaría (o restaría) a la base. Sin esta FK compuesta, una fórmula de la
  -- empresa X podía integrar en su base un concepto de la empresa Y, mezclando datos de dos
  -- empresas distintas en el mismo cálculo.
  constraint rrhh_concepto_bases_integra_misma_empresa
    foreign key (empresa_id, integra_id) references rrhh_conceptos (empresa_id, id) on delete cascade
);

-- Los tramos de un concepto progresivo. El ISR es una tabla, no un número, y por eso no cabe en
-- rrhh_parametros_legales, que guarda un valor por clave.
create table if not exists rrhh_concepto_tramos (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id) on delete restrict,
  concepto_id uuid not null,

  desde       numeric(14,2) not null,
  -- Nulo = sin tope, el último tramo.
  hasta       numeric(14,2),
  tasa        numeric(8,6) not null,
  -- Lo que se paga fijo al entrar al tramo, antes de aplicar la tasa al excedente.
  cuota_fija  numeric(14,2) not null default 0,

  vigente_desde date not null,
  vigente_hasta date,
  created_at    timestamptz not null default now(),

  constraint rrhh_concepto_tramos_rango_coherente check (hasta is null or hasta > desde),

  -- Misma obligación que en concepto_bases y por la misma razón: una FK compuesta contra
  -- (empresa_id, id) de rrhh_conceptos, para que un tramo no pueda quedar colgado de un concepto
  -- que en realidad es de otra empresa.
  constraint rrhh_concepto_tramos_concepto_misma_empresa
    foreign key (empresa_id, concepto_id) references rrhh_conceptos (empresa_id, id) on delete cascade
);

-- La ESCALA de un concepto por antigüedad: vacaciones, preaviso, cesantía.
--
-- Tabla propia y no una reinterpretación de rrhh_concepto_tramos, por la misma razón por la que el
-- motor tiene un `EscalaAntiguedad` separado de `Tramo`: una escala de antigüedad no es un tramo
-- progresivo. No tiene techo (`hasta`) ni tasa ni cuota fija — tiene un año de corte y un valor, y
-- se queda en el último escalón de ahí en adelante. Guardarla en la tabla de tramos obligaría a
-- leer `desde` como años y `cuota_fija` como el valor, dejando `hasta` y `tasa` nulos y sin
-- significado; esa reinterpretación es justo lo que se eliminó del motor y no vuelve por la base.
create table if not exists rrhh_concepto_escalas (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references rrhh_empresas(id) on delete restrict,
  concepto_id uuid not null,

  -- El año de antigüedad a partir del cual rige este escalón. Entero: la ley habla de años
  -- cumplidos, no de fracciones.
  desde_anios integer not null,
  -- Lo que corresponde en ese escalón. Son días (de vacaciones, de preaviso) o lempiras, según el
  -- concepto: el motor lo devuelve tal cual y quien configura el catálogo sabe cuál es.
  valor       numeric(14,2) not null,

  vigente_desde date not null,
  vigente_hasta date,
  created_at    timestamptz not null default now(),

  constraint rrhh_concepto_escalas_desde_anios_no_negativo check (desde_anios >= 0),
  constraint rrhh_concepto_escalas_vigencia_coherente
    check (vigente_hasta is null or vigente_hasta >= vigente_desde),

  -- Misma obligación que en concepto_bases y concepto_tramos, y por la misma razón: una FK
  -- compuesta contra (empresa_id, id) de rrhh_conceptos, para que un escalón no pueda quedar
  -- colgado de un concepto que en realidad es de otra empresa.
  constraint rrhh_concepto_escalas_concepto_misma_empresa
    foreign key (empresa_id, concepto_id) references rrhh_conceptos (empresa_id, id) on delete cascade
);

create index if not exists rrhh_conceptos_empresa on rrhh_conceptos (empresa_id);
create index if not exists rrhh_concepto_bases_concepto on rrhh_concepto_bases (concepto_id);
create index if not exists rrhh_concepto_tramos_concepto on rrhh_concepto_tramos (concepto_id);
create index if not exists rrhh_concepto_escalas_concepto on rrhh_concepto_escalas (concepto_id);

commit;
