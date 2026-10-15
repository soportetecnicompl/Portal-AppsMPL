-- ============================================================
-- Pulse: encuestas de clima anónimas (B2)
-- ============================================================
-- Spec: docs/superpowers/specs/2026-10-11-pulse-design.md
--
-- Idempotente. Se corre A MANO en el SQL Editor de Supabase: el MCP no alcanza el proyecto del
-- portal. Después se corre verificar-20261012-pulse.sql (solo lectura) y todo tiene que decir OK.
--
-- ── El corazón: que una respuesta no se pueda enlazar a una persona ──
-- rrhh_pulse_participacion dice QUIÉN respondió y no QUÉ. rrhh_pulse_respuestas dice QUÉ y no
-- QUIÉN: no tiene la columna de la persona ni ninguna marca de tiempo NI de día (la participación
-- guarda su fecha; una fecha en las respuestas permitiría cruzarlas en un equipo chico). Su id es un
-- uuid v4 (aleatorio), que tampoco lleva la hora. Las dos tablas se escriben en UNA función
-- (rrhh_pulse_responder): un fallo a mitad no deja una sin la otra, un reintento choca con la llave
-- de la participación, y las filas de una persona entran en orden aleatorio.
--
-- ── La huella de la transacción: xmin y ctid ──
-- Como participación, respuestas y contacto se escriben en la MISMA transacción, todas esas filas
-- comparten el mismo xmin (y las respuestas de una persona quedan contiguas en el montón, ctid).
-- Un `join ... on r.xmin = p.xmin` las enlazaría. Por eso existe rrhh_pulse_mezclar(ronda): cuando
-- la ronda termina, reescribe SOLO sus respuestas en OTRA transacción (borra e inserta con id nuevo,
-- en orden aleatorio). Las respuestas quedan con el xmin de la mezcla; la participación conserva el
-- suyo y el cruce deja de funcionar, y el orden físico ya no sigue al de la participación.
--
-- RIESGOS RESIDUALES (dichos sin adornos). El anonimato protege frente a RRHH y las jefaturas A
-- TRAVÉS DEL PORTAL (agregados, umbral de 5, un solo corte). NO protege frente a quien lee la base
-- por SQL, ni siquiera después de mezclar:
--  1. Cuasi-identificador: cada respuesta guarda departamento_id + sede + jefe_id. Con ~60 personas,
--     muchas combinaciones corresponden a UNA sola persona, así que un JOIN con employees puede
--     reidentificar respuestas aunque la ronda esté mezclada. La mezcla quita el enlace por xmin y
--     ctid, no este.
--  2. Parámetros en los registros: la llamada a rrhh_pulse_responder lleva p_employee_id y las
--     respuestas en el MISMO cuerpo. Cualquier registro de la base que guarde los parámetros de las
--     sentencias (log_min_duration_statement, log_statement, pgaudit) los enlazaría. Hay que revisar
--     la configuración de registros de Supabase y dejar apagado el registro de parámetros.
--  3. Almacenamiento: las filas borradas por la mezcla siguen en el disco como tuplas muertas hasta
--     el siguiente VACUUM; el WAL, los respaldos y el PITR están fuera del alcance de esta medida.
-- Una ronda que terminó por fecha la mezcla el cron diario de avisos (app/api/rrhh/avisos-diarios,
-- tercer paso, `mezclarRondasVencidas`); hasta esa corrida, además, sigue vigente el cruce por xmin.
-- No hay cambio de esquema por esto: ver spec §9.
-- Si la primera versión llegó a aplicarse con respuestas reales: correr rrhh_pulse_mezclar en esas
-- rondas y después `vacuum full rrhh_pulse_respuestas` (la columna fecha, ya eliminada, sigue en el
-- disco hasta que la tabla se reescriba).
--
-- ── El corte de los resultados ──
-- Cada ronda se publica por UN solo corte (departamento o sede), y queda fijo al publicarla: publicar
-- dos niveles de las mismas respuestas permitiría restar un nivel del otro y aislar grupos chicos.
-- Por eso el trigger rrhh_pulse_rondas_corte_fijo impide cambiarlo fuera del borrador y impide que
-- una ronda publicada vuelva a borrador.
--
-- Una ronda mezclada es definitiva: el responder la rechaza (mezclada_el no es null) y mezclar no
-- acepta borradores. La aplicación nunca reabre una ronda cerrada; si algún día lo hiciera, tendría
-- que decidir qué hacer con las respuestas ya mezcladas.
--
-- ── El grupo de cada respuesta ──
-- Empresa, departamento, sede y jefatura directa, copiados de employees AL RESPONDER. Si la persona
-- cambia de departamento después, los cortes viejos no se reescriben (spec §9). La jefatura directa
-- existe para el corte "equipo de una jefatura": sin ella no habría forma de calcularlo sin guardar a
-- la persona. Las columnas de grupo no llevan FK a propósito: son una foto, no una relación.
--
-- ── El tipo copiado en la respuesta ──
-- El check de valor por tipo (escala 1-5, eNPS 0-10) no puede leer otra tabla, así que la respuesta
-- lleva su tipo, y una FK compuesta a la pregunta de la ronda impide inventar una pregunta.
--
-- RLS activada y grant solo a service_role, como el resto de RRHH: el control es el guard del
-- servidor, y la función no se puede llamar con la clave anon ni con la de un usuario.

begin;

-- Los permisos de las seis tablas se quitan explícitamente a anon y authenticated: no se confía en
-- los privilegios por defecto del proyecto.

-- ──────────────────────────────────────────────────────────────
-- 1. El catálogo de preguntas. Lo edita RRHH; se desactiva, no se borra.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_pulse_preguntas (
  id         uuid primary key default gen_random_uuid(),
  texto      text not null check (char_length(btrim(texto)) between 1 and 300),
  tipo       text not null check (tipo in ('escala', 'abierta', 'enps', 'contacto')),
  categoria  text not null default '' check (char_length(categoria) <= 60),
  orden      integer not null default 0,
  activo     boolean not null default true,
  created_at timestamptz not null default now()
);

alter table rrhh_pulse_preguntas enable row level security;
revoke all on rrhh_pulse_preguntas from anon, authenticated;
grant all on rrhh_pulse_preguntas to service_role;


-- ──────────────────────────────────────────────────────────────
-- 2. Las rondas. Destino: la empresa (obligatoria) y, si se elige, un departamento y una sede.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_pulse_rondas (
  id              uuid primary key default gen_random_uuid(),
  nombre          text not null check (char_length(btrim(nombre)) between 1 and 120),
  estado          text not null default 'borrador' check (estado in ('borrador', 'abierta', 'cerrada')),
  abre            date,
  cierra          date,
  empresa_id      uuid not null references rrhh_empresas(id),
  departamento_id uuid references rrhh_departamentos(id),
  sede            text check (sede in ('TGU', 'SPS', 'OS', 'CHL')),
  creada_por      text not null default '',
  created_at      timestamptz not null default now(),
  -- Cuándo se reescribieron sus respuestas (rrhh_pulse_mezclar); null = todavía no.
  mezclada_el     timestamptz,
  -- Por qué corte se publican los resultados: UNO solo por ronda (departamento o sede). Publicar los
  -- dos cortes de la misma ronda permitiría restar un nivel del otro y aislar grupos chicos.
  corte           text not null default 'departamento',
  -- Un borrador puede no tener fechas todavía; una ronda abierta o cerrada sí, y en orden.
  constraint rrhh_pulse_rondas_fechas check (
    estado = 'borrador' or (abre is not null and cierra is not null and abre <= cierra)
  )
);

-- Para instalaciones de la primera versión, que ya tenían la tabla sin esta columna.
alter table rrhh_pulse_rondas
  add column if not exists mezclada_el timestamptz;

-- Ídem para el corte: las filas existentes quedan en 'departamento'.
alter table rrhh_pulse_rondas
  add column if not exists corte text not null default 'departamento';
alter table rrhh_pulse_rondas
  drop constraint if exists rrhh_pulse_rondas_corte_check;
alter table rrhh_pulse_rondas
  add constraint rrhh_pulse_rondas_corte_check
    check (corte in ('departamento', 'sede'));

-- El corte es inmutable en cuanto la ronda sale de borrador, y una ronda publicada no vuelve a
-- borrador: si volviera, se cambiaría el corte ahí y se republicaría.
create or replace function rrhh_pulse_rondas_corte_fijo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.estado <> 'borrador' and new.estado = 'borrador' then
    raise exception 'Una encuesta publicada no vuelve a borrador';
  end if;
  if new.corte <> old.corte and old.estado <> 'borrador' then
    raise exception 'El corte de una encuesta no se cambia una vez publicada';
  end if;
  return new;
end;
$$;

drop trigger if exists rrhh_pulse_rondas_corte_fijo on rrhh_pulse_rondas;
create trigger rrhh_pulse_rondas_corte_fijo
  before update on rrhh_pulse_rondas
  for each row execute function rrhh_pulse_rondas_corte_fijo();

create index if not exists rrhh_pulse_rondas_empresa_estado_idx
  on rrhh_pulse_rondas (empresa_id, estado);

alter table rrhh_pulse_rondas enable row level security;
revoke all on rrhh_pulse_rondas from anon, authenticated;
grant all on rrhh_pulse_rondas to service_role;


-- ──────────────────────────────────────────────────────────────
-- 3. Las preguntas de cada ronda, COPIADAS del catálogo al crearla: editar el catálogo después no
--    cambia una ronda hecha. Borrar un borrador se lleva sus preguntas.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_pulse_ronda_preguntas (
  ronda_id uuid    not null references rrhh_pulse_rondas(id) on delete cascade,
  orden    integer not null check (orden >= 1),
  texto    text    not null check (char_length(btrim(texto)) between 1 and 300),
  tipo     text    not null check (tipo in ('escala', 'abierta', 'enps', 'contacto')),
  primary key (ronda_id, orden)
);

alter table rrhh_pulse_ronda_preguntas enable row level security;
revoke all on rrhh_pulse_ronda_preguntas from anon, authenticated;
grant all on rrhh_pulse_ronda_preguntas to service_role;


-- ──────────────────────────────────────────────────────────────
-- 4. La participación: quién respondió, y nada de lo que respondió.
--    Sirve para no repetir y para la tasa. La llave primaria es la regla "una vez por ronda".
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_pulse_participacion (
  ronda_id    uuid not null references rrhh_pulse_rondas(id),
  employee_id uuid not null,
  fecha       date not null,
  constraint rrhh_pulse_participacion_una_vez primary key (ronda_id, employee_id),
  -- restrict, no cascade: borrar a una persona no puede borrar su participación y falsear la tasa.
  constraint rrhh_pulse_participacion_employee_fk
    foreign key (employee_id) references employees(id) on delete restrict
);

-- Para instalaciones de la primera versión (FK en cascada con nombre automático).
alter table rrhh_pulse_participacion
  drop constraint if exists rrhh_pulse_participacion_employee_id_fkey;
alter table rrhh_pulse_participacion
  drop constraint if exists rrhh_pulse_participacion_employee_fk;
alter table rrhh_pulse_participacion
  add constraint rrhh_pulse_participacion_employee_fk
    foreign key (employee_id) references employees(id) on delete restrict;

alter table rrhh_pulse_participacion enable row level security;
revoke all on rrhh_pulse_participacion from anon, authenticated;
grant all on rrhh_pulse_participacion to service_role;


-- ──────────────────────────────────────────────────────────────
-- 5. Las respuestas: qué se respondió, y nada de quién ni a qué hora.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_pulse_respuestas (
  id              uuid primary key default gen_random_uuid(),
  ronda_id        uuid not null references rrhh_pulse_rondas(id),
  orden_pregunta  integer not null,
  tipo            text not null check (tipo in ('escala', 'abierta', 'enps')),
  valor           integer,
  texto           text,
  empresa_id      uuid not null references rrhh_empresas(id),
  departamento_id uuid,
  sede            text,
  jefe_id         uuid,
  constraint rrhh_pulse_respuestas_pregunta_fk
    foreign key (ronda_id, orden_pregunta) references rrhh_pulse_ronda_preguntas (ronda_id, orden),
  constraint rrhh_pulse_respuestas_valor_por_tipo check (
       (tipo = 'escala'  and valor between 1 and 5  and texto is null)
    or (tipo = 'enps'    and valor between 0 and 10 and texto is null)
    or (tipo = 'abierta' and valor is null and texto is not null
        and char_length(btrim(texto)) between 1 and 2000)
  )
);

-- Para instalaciones de la primera versión, que guardaban el día de cada respuesta.
alter table rrhh_pulse_respuestas
  drop column if exists fecha;

create index if not exists rrhh_pulse_respuestas_ronda_idx
  on rrhh_pulse_respuestas (ronda_id);

alter table rrhh_pulse_respuestas enable row level security;
revoke all on rrhh_pulse_respuestas from anon, authenticated;
grant all on rrhh_pulse_respuestas to service_role;


-- ──────────────────────────────────────────────────────────────
-- 6. Las solicitudes de contacto: CON nombre, a propósito, y solo las ve RRHH. No se enlazan con
--    las respuestas: no hay columna que las una.
-- ──────────────────────────────────────────────────────────────
create table if not exists rrhh_pulse_contactos (
  id           uuid primary key default gen_random_uuid(),
  ronda_id     uuid not null references rrhh_pulse_rondas(id),
  employee_id  uuid not null references employees(id) on delete cascade,
  mensaje      text not null default '' check (char_length(mensaje) <= 1000),
  estado       text not null default 'nuevo' check (estado in ('nuevo', 'atendido')),
  created_at   timestamptz not null default now(),
  atendido_por text not null default ''
);

create index if not exists rrhh_pulse_contactos_ronda_idx
  on rrhh_pulse_contactos (ronda_id);

alter table rrhh_pulse_contactos enable row level security;
revoke all on rrhh_pulse_contactos from anon, authenticated;
grant all on rrhh_pulse_contactos to service_role;


-- ──────────────────────────────────────────────────────────────
-- 7. Responder: participación, respuestas y contacto en UNA transacción.
--
-- La función vuelve a validar todo lo que el servidor ya validó (ronda abierta y en fechas,
-- persona activa en el destino, obligatorias, tipos): la regla vive en la base y no depende de que
-- el código no se equivoque. El grupo sale de employees, no de quien llama: no se puede inventar.
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_pulse_responder(
  p_ronda_id    uuid,
  p_employee_id uuid,
  p_respuestas  jsonb,
  p_contacto    text
)
returns void
language plpgsql
set search_path = public
as $$
declare
  -- El día de Honduras: el servidor corre en UTC y desde las 18:00 ya está en el día siguiente.
  v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
  v_ronda rrhh_pulse_rondas%rowtype;
  v_emp   record;
begin
  -- for share: choca con el UPDATE que cierra la ronda y con el FOR UPDATE de mezclar. Así un
  -- responder en vuelo termina ANTES de que mezclar lea las respuestas, o espera y ve la ronda ya
  -- mezclada y se rechaza: nunca quedan respuestas sin mezclar con mezclada_el puesto.
  select * into v_ronda from rrhh_pulse_rondas where id = p_ronda_id for share;
  if not found then
    raise exception 'La encuesta no existe';
  end if;
  if v_ronda.estado <> 'abierta' or v_ronda.mezclada_el is not null
     or v_hoy < v_ronda.abre or v_hoy > v_ronda.cierra then
    raise exception 'La encuesta no está abierta';
  end if;

  select empresa_id, departamento_id, sede, jefe_id, status into v_emp
    from employees where id = p_employee_id;
  if not found or v_emp.status <> 'active' then
    raise exception 'No hay un colaborador activo con ese id';
  end if;
  if v_emp.empresa_id is distinct from v_ronda.empresa_id
     or (v_ronda.departamento_id is not null and v_emp.departamento_id is distinct from v_ronda.departamento_id)
     or (v_ronda.sede is not null and v_emp.sede is distinct from v_ronda.sede) then
    raise exception 'No estás en el destino de esta encuesta';
  end if;

  if jsonb_typeof(p_respuestas) is distinct from 'array' then
    raise exception 'Las respuestas no tienen la forma esperada';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_respuestas) r
     group by r->>'orden' having count(*) > 1
  ) then
    raise exception 'Una pregunta llegó respondida dos veces';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_respuestas) r
     where not exists (
       select 1 from rrhh_pulse_ronda_preguntas rp
        where rp.ronda_id = p_ronda_id
          and rp.orden = (r->>'orden')::int
          and rp.tipo <> 'contacto'
     )
  ) then
    raise exception 'Una respuesta no corresponde a ninguna pregunta de la encuesta';
  end if;

  -- Escala y eNPS son obligatorias; el comentario abierto no.
  if exists (
    select 1 from rrhh_pulse_ronda_preguntas rp
     where rp.ronda_id = p_ronda_id
       and rp.tipo in ('escala', 'enps')
       and not exists (
         select 1 from jsonb_array_elements(p_respuestas) r
          where (r->>'orden')::int = rp.orden and r->>'valor' is not null
       )
  ) then
    raise exception 'Faltan preguntas obligatorias por responder';
  end if;

  if p_contacto is not null and not exists (
    select 1 from rrhh_pulse_ronda_preguntas where ronda_id = p_ronda_id and tipo = 'contacto'
  ) then
    raise exception 'Esta encuesta no ofrece la opción de contacto';
  end if;

  -- 1. La participación. Su llave primaria es lo que impide la segunda vez, también en carrera.
  begin
    insert into rrhh_pulse_participacion (ronda_id, employee_id, fecha)
    values (p_ronda_id, p_employee_id, v_hoy);
  exception when unique_violation then
    raise exception 'Ya respondiste esta encuesta';
  end;

  -- 2. Las respuestas: sin la persona, sin hora, en orden aleatorio. Un comentario vacío no se
  --    guarda. Un valor fuera de rango choca con el check y revierte TODO, participación incluida.
  insert into rrhh_pulse_respuestas
    (ronda_id, orden_pregunta, tipo, valor, texto, empresa_id, departamento_id, sede, jefe_id)
  select p_ronda_id, rp.orden, rp.tipo,
         case when rp.tipo in ('escala', 'enps') then (r->>'valor')::int end,
         case when rp.tipo = 'abierta' then btrim(r->>'texto') end,
         v_emp.empresa_id, v_emp.departamento_id, nullif(v_emp.sede, ''), v_emp.jefe_id
    from jsonb_array_elements(p_respuestas) r
    join rrhh_pulse_ronda_preguntas rp
      on rp.ronda_id = p_ronda_id and rp.orden = (r->>'orden')::int
   where rp.tipo <> 'contacto'
     and not (rp.tipo = 'abierta' and coalesce(btrim(r->>'texto'), '') = '')
   order by random();

  -- 3. El contacto, con nombre, en su propia tabla.
  if p_contacto is not null then
    insert into rrhh_pulse_contactos (ronda_id, employee_id, mensaje)
    values (p_ronda_id, p_employee_id, btrim(p_contacto));
  end if;
end;
$$;

revoke all on function rrhh_pulse_responder(uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function rrhh_pulse_responder(uuid, uuid, jsonb, text) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 7b. Mezclar: rompe la huella de la transacción (xmin/ctid) una vez terminada la ronda.
--
-- Reescribe SOLO las respuestas de la ronda, en una transacción distinta de la de responder: las
-- filas nuevas llevan el xmin de ESTA llamada, y la participación y los contactos conservan el
-- suyo, así que `r.xmin = p.xmin` ya no enlaza nada. Entran en orden aleatorio y con id nuevo.
-- Valores, grupos, jefe_id y comentarios quedan idénticos. Idempotente: mezclada_el marca la ronda.
-- Se rehúsa mientras la ronda siga abierta: responder todavía puede estar escribiendo.
-- Riesgo residual: ver el encabezado (tuplas muertas hasta VACUUM, WAL, respaldos y PITR).
-- ──────────────────────────────────────────────────────────────
create or replace function rrhh_pulse_mezclar(p_ronda uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_hoy   date := (now() at time zone 'America/Tegucigalpa')::date;
  v_ronda rrhh_pulse_rondas%rowtype;
begin
  select * into v_ronda from rrhh_pulse_rondas where id = p_ronda for update;
  if not found then
    raise exception 'La encuesta no existe';
  end if;
  if v_ronda.estado = 'borrador'
     or not (v_ronda.estado = 'cerrada' or (v_ronda.cierra is not null and v_ronda.cierra < v_hoy)) then
    raise exception 'La encuesta todavía no termina';
  end if;
  if v_ronda.mezclada_el is not null then
    return;
  end if;

  with borradas as (
    delete from rrhh_pulse_respuestas where ronda_id = p_ronda
    returning ronda_id, orden_pregunta, tipo, valor, texto, empresa_id, departamento_id, sede, jefe_id
  )
  insert into rrhh_pulse_respuestas
    (id, ronda_id, orden_pregunta, tipo, valor, texto, empresa_id, departamento_id, sede, jefe_id)
  select gen_random_uuid(), ronda_id, orden_pregunta, tipo, valor, texto, empresa_id, departamento_id, sede, jefe_id
    from borradas
   order by random();

  update rrhh_pulse_rondas set mezclada_el = now() where id = p_ronda;
end;
$$;

revoke all on function rrhh_pulse_mezclar(uuid) from public, anon, authenticated;
grant execute on function rrhh_pulse_mezclar(uuid) to service_role;


-- ──────────────────────────────────────────────────────────────
-- 8. Un catálogo inicial, para que RRHH no empiece en blanco. Solo si está vacío: una segunda
--    pasada no pisa lo que RRHH ya cambió.
-- ──────────────────────────────────────────────────────────────
insert into rrhh_pulse_preguntas (texto, tipo, categoria, orden)
select v.texto, v.tipo, v.categoria, v.orden
  from (values
    ('Me siento parte de mi equipo.', 'escala', 'Equipo', 1),
    ('Mi jefatura me da la información que necesito para hacer bien mi trabajo.', 'escala', 'Jefatura', 2),
    ('Mi carga de trabajo es manejable.', 'escala', 'Carga', 3),
    ('¿Qué tan probable es que recomiendes MPL como lugar para trabajar?', 'enps', 'Recomendación', 4),
    ('¿Qué cambiarías para trabajar mejor?', 'abierta', 'Comentarios', 5),
    ('Quiero que RRHH me contacte (esto va con mi nombre y solo lo ve RRHH).', 'contacto', 'Contacto', 6)
  ) as v(texto, tipo, categoria, orden)
 where not exists (select 1 from rrhh_pulse_preguntas);

commit;
