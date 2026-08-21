-- ============================================================
-- RRHH Incremento 3 — onboarding y offboarding de dos carriles
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
-- PRECONDICIÓN: las nueve migraciones de los Incrementos 0, 1 y 2 aplicadas.
--
-- ── La tabla `tickets` NO se toca ──
-- Ni una columna nueva. El vínculo entre una tarea del proceso y su ticket vive de este lado
-- (`rrhh_proceso_tareas.ticket_id`), igual que el salario vive en tablas satélite y no en
-- `employees`: la dependencia nueva se queda en el módulo nuevo. Así `select('*')` sobre `tickets`
-- no cambia de forma y ninguna vista de IT Manager se entera.
--
-- Y los tickets del carril de IT usan los `type` que YA existen — 'acceso' y 'equipo'. Ampliar el
-- CHECK de `tickets` con un type nuevo dejaría estos tickets fuera de los filtros y los tableros
-- que IT usa hoy, que es exactamente lo contrario de "su SLA aplica sin cambios".
--
-- ── El avance NO se declara, se DERIVA ──
-- Un semáforo hecho de casillas miente en cuanto alguien marca una sin hacerla, y falla en
-- silencio: la pantalla se ve verde. Por eso cada tarea lleva una `clase` que dice CÓMO se
-- comprueba, y las de clase 'derivada' NO se pueden marcar a mano — se consultan contra el
-- inventario. Es el mismo principio del saldo de vacaciones derivado, aplicado a otra cosa.


-- ──────────────────────────────────────────────────────────────
-- 1. rrhh_plantilla_tareas — la checklist como DATO
-- ──────────────────────────────────────────────────────────────
-- En tabla y no en código por el mismo motivo que los parámetros legales del spec: RRHH va a
-- querer agregar "entregar carné" sin esperar un despliegue.
create table if not exists rrhh_plantilla_tareas (
  id           uuid primary key default gen_random_uuid(),
  tipo_proceso text not null check (tipo_proceso in ('onboarding', 'offboarding')),
  carril       text not null check (carril in ('rrhh', 'it')),

  -- Cómo se cierra la tarea. Ver el bloque de arriba.
  --   derivada    → se consulta la realidad; no hay forma de marcarla a mano
  --   ticket      → se cierra cuando el ticket que la materializa pasa a 'resuelto'
  --   declarativa → alguien la marca, y queda con su nombre y la fecha
  clase        text not null check (clase in ('derivada', 'ticket', 'declarativa')),

  -- Identificador estable. Para las 'derivada' NO es decorativo: el motor tiene una comprobación
  -- por clave, y una clave que no conozca la reporta como no comprobable en vez de darla por
  -- cumplida. Ver lib/rrhh/procesos.ts.
  clave        text not null,

  titulo       text not null,
  descripcion  text not null default '',
  orden        integer not null default 100,

  -- Obligatoria pesa en "se puede cerrar"; el porcentaje de avance cuenta TODAS. Son dos
  -- preguntas distintas, y juntarlas haría que agregar una tarea opcional pareciera un retroceso.
  obligatoria  boolean not null default true,
  -- Solo las de offboarding la usan hoy: es lo que impide cerrar la baja.
  bloquea_cierre boolean not null default false,

  -- Con qué `type` de ticket se materializa, para las de clase 'ticket'. Los dos valores son de
  -- los que YA acepta el CHECK de `tickets`.
  ticket_type  text not null default '' check (ticket_type in ('', 'acceso', 'equipo')),

  activo       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  -- La clave identifica la tarea dentro de su tipo de proceso.
  unique (tipo_proceso, clave),

  -- Coherencia de la clase con lo que la clase implica. Es la clase de error que se comete al
  -- sembrar una plantilla a mano y que después se ve como una tarea que no se puede cerrar nunca.
  constraint rrhh_plantilla_ticket_type_coherente check (
    (clase = 'ticket' and ticket_type <> '') or (clase <> 'ticket' and ticket_type = '')
  ),
  -- Una tarea derivada del carril de RRHH no tiene contra qué comprobarse: la realidad
  -- consultable (equipos, licencias) vive en las tablas de IT Manager.
  constraint rrhh_plantilla_derivada_es_de_it check (clase <> 'derivada' or carril = 'it')
);

create index if not exists rrhh_plantilla_tareas_tipo_idx
  on rrhh_plantilla_tareas (tipo_proceso, carril, orden) where activo;

alter table rrhh_plantilla_tareas enable row level security;
grant all on rrhh_plantilla_tareas to service_role;

drop trigger if exists rrhh_plantilla_tareas_updated_at on rrhh_plantilla_tareas;
create trigger rrhh_plantilla_tareas_updated_at
  before update on rrhh_plantilla_tareas
  for each row execute function set_updated_at();

-- Seed de la checklist estándar. Es una PROPUESTA: la checklist real la tiene RRHH y se ajusta
-- desde la tabla sin desplegar nada (pregunta abierta 2 del plan).
--
-- Las cuatro claves 'derivada' son las que el motor sabe comprobar:
--   equipo_asignado, licencias_asignadas, equipos_devueltos, licencias_revocadas
insert into rrhh_plantilla_tareas
  (tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre, ticket_type)
select * from (values
  -- ── ONBOARDING · carril RRHH ──
  ('onboarding',  'rrhh', 'declarativa', 'contrato_firmado',     'Contrato firmado',              'Contrato laboral firmado por las dos partes y archivado en el expediente.', 10,  true,  false, ''),
  ('onboarding',  'rrhh', 'declarativa', 'alta_ihss',            'Alta en IHSS',                  'Afiliación al Instituto Hondureño de Seguridad Social.',                   20,  true,  false, ''),
  ('onboarding',  'rrhh', 'declarativa', 'alta_rap',             'Alta en RAP',                   'Afiliación al Régimen de Aportaciones Privadas.',                          30,  true,  false, ''),
  ('onboarding',  'rrhh', 'declarativa', 'expediente_completo',  'Expediente completo',           'Identidad, RTN, datos bancarios y contacto de emergencia cargados.',       40,  true,  false, ''),
  ('onboarding',  'rrhh', 'declarativa', 'induccion',            'Inducción',                     'Inducción general y entrega del reglamento interno.',                      50,  false, false, ''),

  -- ── ONBOARDING · carril IT ──
  ('onboarding',  'it',   'ticket',      'correo_creado',        'Crear correo institucional',    'Cuenta de correo y alta en el directorio.',                                60,  true,  false, 'acceso'),
  ('onboarding',  'it',   'ticket',      'accesos_sistemas',     'Accesos a sistemas',            'Accesos que el puesto necesite: portal, Salesforce, carpetas de red.',     70,  true,  false, 'acceso'),
  ('onboarding',  'it',   'ticket',      'equipo_preparado',     'Preparar el equipo',            'Alistar, configurar e instalar el equipo antes de la fecha de ingreso.',   80,  true,  false, 'equipo'),
  ('onboarding',  'it',   'derivada',    'equipo_asignado',      'Equipo asignado',               'Se comprueba contra el inventario: la persona tiene al menos un equipo asignado.', 90, true, false, ''),
  ('onboarding',  'it',   'derivada',    'licencias_asignadas',  'Licencias asignadas',           'Se comprueba contra el inventario: la persona tiene al menos una licencia.',      100, false, false, ''),

  -- ── OFFBOARDING · carril RRHH ──
  ('offboarding', 'rrhh', 'declarativa', 'renuncia_recibida',    'Renuncia o carta de despido',   'Documento de terminación archivado en el expediente.',                     10,  true,  false, ''),
  ('offboarding', 'rrhh', 'declarativa', 'baja_ihss',            'Baja en IHSS',                  'Desafiliación del Instituto Hondureño de Seguridad Social.',               20,  true,  false, ''),
  ('offboarding', 'rrhh', 'declarativa', 'baja_rap',             'Baja en RAP',                   'Desafiliación del Régimen de Aportaciones Privadas.',                      30,  true,  false, ''),
  ('offboarding', 'rrhh', 'declarativa', 'constancia_entregada', 'Constancia de trabajo',         'Constancia laboral entregada a la persona.',                               40,  false, false, ''),

  -- ── OFFBOARDING · carril IT ── las dos que BLOQUEAN el cierre
  ('offboarding', 'it',   'ticket',      'accesos_revocados',    'Revocar accesos',               'Cerrar correo, accesos a sistemas y carpetas de red.',                     50,  true,  false, 'acceso'),
  ('offboarding', 'it',   'derivada',    'equipos_devueltos',    'Equipos devueltos',             'Se comprueba contra el inventario: ningún equipo sigue asignado a la persona.',   60, true, true, ''),
  ('offboarding', 'it',   'derivada',    'licencias_revocadas',  'Licencias revocadas',           'Se comprueba contra el inventario: ninguna licencia sigue asignada a la persona.', 70, true, true, '')
) as v(tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre, ticket_type)
where not exists (
  select 1 from rrhh_plantilla_tareas p
   where p.tipo_proceso = v.tipo_proceso and p.clave = v.clave
);


-- ──────────────────────────────────────────────────────────────
-- 2. rrhh_procesos — un alta o una baja en curso
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_procesos (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  tipo        text not null check (tipo in ('onboarding', 'offboarding')),

  -- 'bloqueado' es un estado propio y no un booleano: es la respuesta a "por qué no se cerró" y
  -- es lo que el Incremento 5 va a leer antes de permitir cerrar una liquidación.
  estado      text not null default 'abierto'
    check (estado in ('abierto', 'bloqueado', 'completado', 'cancelado')),

  -- La fecha de ingreso o de salida REAL. Es el dato que hoy IT escucha por WhatsApp, y todo el
  -- carril de IT existe para que llegue escrito.
  fecha_objetivo date,

  iniciado_por_email text not null default '',
  cerrado_el         timestamptz,
  notas              text not null default '',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Un solo proceso ABIERTO por persona y tipo.
--
-- Parcial, y no `unique (employee_id, tipo)` a secas: una persona puede ser recontratada y tener
-- un segundo onboarding años después. Lo que no puede es tener dos abiertos a la vez — eso son
-- dos semáforos contradictorios de la misma cosa.
create unique index if not exists rrhh_procesos_uno_abierto
  on rrhh_procesos (employee_id, tipo)
  where estado in ('abierto', 'bloqueado');

create index if not exists rrhh_procesos_employee_idx on rrhh_procesos (employee_id);
-- Para la lista de procesos en curso, que es la pantalla que se abre primero.
create index if not exists rrhh_procesos_abiertos_idx
  on rrhh_procesos (fecha_objetivo) where estado in ('abierto', 'bloqueado');

alter table rrhh_procesos enable row level security;
grant all on rrhh_procesos to service_role;

drop trigger if exists rrhh_procesos_updated_at on rrhh_procesos;
create trigger rrhh_procesos_updated_at
  before update on rrhh_procesos
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 3. rrhh_proceso_tareas — la checklist COPIADA, no referenciada
-- ──────────────────────────────────────────────────────────────
-- Se copia de la plantilla y no se referencia. Cambiar la plantilla mañana no puede reescribir la
-- historia de un proceso que ya corrió: es el mismo principio del snapshot inmutable de la
-- planilla. Si esto fuera un `plantilla_id`, agregar una tarea obligatoria en 2027 volvería
-- incompletos, retroactivamente, todos los onboardings de 2026.
create table if not exists rrhh_proceso_tareas (
  id         uuid primary key default gen_random_uuid(),
  proceso_id uuid not null references rrhh_procesos(id) on delete cascade,

  -- Copia de la plantilla al momento de iniciar el proceso.
  carril         text not null check (carril in ('rrhh', 'it')),
  clase          text not null check (clase in ('derivada', 'ticket', 'declarativa')),
  clave          text not null,
  titulo         text not null,
  orden          integer not null default 100,
  obligatoria    boolean not null default true,
  bloquea_cierre boolean not null default false,
  -- También se copia: al materializar hay que saber si el ticket es de acceso o de equipo, y
  -- consultarlo en la plantilla en ese momento rompería el "se copia, no se referencia" — un
  -- cambio de plantilla en 2027 haría que un proceso de 2026 materializara con el tipo nuevo.
  -- El CHECK no va en línea: lo pone el bloque `do` de más abajo, con nombre propio, para que el
  -- esquema quede IDÉNTICO se haya llegado por instalación limpia o por el ALTER. Dos CHECK
  -- equivalentes con nombres distintos según el camino es la diferencia que confunde al comparar
  -- entornos.
  ticket_type    text not null default '',

  -- Estado propio. `completada` NO aplica a las de clase 'derivada': esas se comprueban al leer,
  -- y guardarles un booleano sería el contador denormalizado que este módulo evita en todas
  -- partes. Se deja la columna porque las de clase 'ticket' y 'declarativa' sí la usan.
  completada           boolean not null default false,
  completada_el        timestamptz,
  completada_por_email text not null default '',

  -- El ticket que materializa la tarea. Nullable: solo las de clase 'ticket' lo llevan, y hasta
  -- que alguien con canTicket las materialice está en nulo.
  -- `on delete set null` y no cascade: si IT borra un ticket, la tarea sigue existiendo y vuelve a
  -- estar sin materializar. Borrar el ticket no puede borrar el hecho de que la tarea hace falta.
  ticket_id uuid references tickets(id) on delete set null,

  notas      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Una tarea por clave dentro del proceso. Es lo que hace idempotente la copia de la plantilla:
  -- reintentar `iniciarProceso` no duplica la checklist.
  unique (proceso_id, clave),

  -- Coherencia de la copia con su clase, igual que en la plantilla.
  constraint rrhh_tarea_derivada_es_de_it check (clase <> 'derivada' or carril = 'it'),
  -- Una derivada no se marca a mano. La regla vive también acá, en la base, y no solo en la
  -- acción: una tarea derivada con `completada = true` sería una casilla mintiendo sobre el
  -- inventario, que es el fallo silencioso que toda esta migración está diseñada para impedir.
  constraint rrhh_tarea_derivada_no_se_marca check (clase <> 'derivada' or completada = false),
  -- Solo las de clase 'ticket' pueden tener ticket.
  constraint rrhh_tarea_ticket_solo_clase_ticket check (clase = 'ticket' or ticket_id is null)
);

-- Para quien ya corrió esta migración antes de que `ticket_type` se agregara a la copia: el
-- `create table if not exists` de arriba no toca una tabla que ya existe, así que la columna se
-- agrega aparte. Correr el archivo entero de nuevo es seguro.
alter table rrhh_proceso_tareas
  add column if not exists ticket_type text not null default '';
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'rrhh_proceso_tareas'::regclass and conname = 'rrhh_tarea_ticket_type_valido'
  ) then
    alter table rrhh_proceso_tareas
      add constraint rrhh_tarea_ticket_type_valido check (ticket_type in ('', 'acceso', 'equipo'));
  end if;
end $$;

create index if not exists rrhh_proceso_tareas_proceso_idx
  on rrhh_proceso_tareas (proceso_id, carril, orden);
-- Para resolver "este ticket que IT acaba de cerrar, ¿a qué tarea pertenece?".
create index if not exists rrhh_proceso_tareas_ticket_idx
  on rrhh_proceso_tareas (ticket_id) where ticket_id is not null;

alter table rrhh_proceso_tareas enable row level security;
grant all on rrhh_proceso_tareas to service_role;

drop trigger if exists rrhh_proceso_tareas_updated_at on rrhh_proceso_tareas;
create trigger rrhh_proceso_tareas_updated_at
  before update on rrhh_proceso_tareas
  for each row execute function set_updated_at();


-- ──────────────────────────────────────────────────────────────
-- 4. El correo del padrón, único SIN distinguir mayúsculas
-- ──────────────────────────────────────────────────────────────
-- `employees.email` ya tiene UNIQUE desde la migración inicial, pero es sensible a mayúsculas:
-- verificado contra un Postgres 16, 'Ana.Cruz@MPL.HN' y 'ana.cruz@mpl.hn' entran como DOS filas
-- distintas y la base no dice nada.
--
-- Eso importa justo ahora. Este incremento convierte a RRHH en el autor del padrón, y su alta
-- normaliza el correo antes de insertar (lib/rrhh/padron.ts) — pero la comprobación de duplicado
-- de la acción busca por el valor normalizado, así que NO encontraría a alguien que IT hubiera
-- creado con mayúsculas antes de este cambio. El resultado serían dos fichas de la misma persona,
-- con la antigüedad y el expediente partidos en dos, y sin un solo error en pantalla.
--
-- El correo es además la ÚNICA llave entre `employees` y `portal_users` —no hay FK— así que un
-- duplicado de capitalización también significa que el vínculo del portal apunta a una de las dos
-- fichas y nadie sabe a cuál.
--
-- Este índice lo cierra para TODO escritor, presente y futuro, no solo para el alta de RRHH.
--
-- ⚠️ SI ESTA LÍNEA FALLA, el padrón ya tiene duplicados de capitalización y hay que resolverlos
-- ANTES. Correr esto primero para verlos:
--
--   select lower(btrim(email)) as correo, count(*), array_agg(id) as fichas
--   from employees group by 1 having count(*) > 1;
--
-- Fallar acá es lo correcto: es un problema de datos que hay que decidir a mano —cuál ficha
-- conserva la antigüedad— y no algo que una migración pueda adivinar.
create unique index if not exists employees_email_lower_unico
  on employees (lower(btrim(email)));


-- ──────────────────────────────────────────────────────────────
-- 5. Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- 1) La plantilla sembrada, por proceso y carril (esperado: onboarding 5+5, offboarding 4+3):
--
--   select tipo_proceso, carril, clase, count(*)
--   from rrhh_plantilla_tareas where activo group by 1,2,3 order by 1,2,3;
--
-- 2) Las dos tareas que BLOQUEAN una baja (esperado: equipos_devueltos y licencias_revocadas):
--
--   select tipo_proceso, clave, titulo from rrhh_plantilla_tareas where bloquea_cierre;
--
-- 3) Que las cuatro claves derivadas sean EXACTAMENTE las que el motor sabe comprobar. Si esta
--    consulta devuelve una clave que no esté en CLAVES_DERIVADAS de lib/rrhh/procesos.ts, esa
--    tarea no se va a poder cerrar nunca:
--
--   select clave from rrhh_plantilla_tareas where clase = 'derivada' order by 1;
--
-- 4) Que la tabla `tickets` NO cambió (esperado: las 16 columnas de siempre, y ninguna de rrhh):
--
--   select column_name from information_schema.columns
--   where table_name = 'tickets' and column_name like '%proceso%';
--
-- 5) Que no haya quedado ningún correo sin normalizar en el padrón (debe dar 0 filas). El índice
--    de arriba impide duplicados nuevos, pero una fila vieja con mayúsculas sigue siendo un correo
--    que el guard no va a encontrar al resolver el vínculo con portal_users:
--
--   select id, email from employees where email <> lower(btrim(email));
