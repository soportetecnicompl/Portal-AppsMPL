-- ──────────────────────────────────────────────────────────────────────────────
-- estado_laboral: los cinco de RRHH, y el CHECK que decía otra cosa
-- ──────────────────────────────────────────────────────────────────────────────
--
-- RRHH confirmó el 2026-09-10 que los estados son exactamente cinco, en este orden de ciclo de
-- vida: activo, periodo_prueba, suspendido, permiso_sin_sueldo, inactivo.
--
-- ── Lo que había, que no es lo que se creía ──
-- La columna SÍ tenía CHECK: lo puso 20260821000001_rrhh_catalogos.sql con la misma forma y el
-- mismo nombre (employees_estado_laboral_valido), pero con 'licencia' en el cuarto lugar donde
-- RRHH dice 'permiso_sin_sueldo'. O sea que la base venía aceptando un valor que el vocabulario
-- oficial no tiene, y rechazando el que sí. Esta migración realinea las dos cosas.
--
-- Del lado del código el vocabulario vive UNA vez, en ESTADOS_LABORALES (lib/rrhh/types.ts), y
-- lib/rrhh/padron.test.ts compara esa constante contra el CHECK de ESTE archivo: si alguien
-- agrega un estado en un lado y no en el otro, la prueba falla antes de llegar a producción.
--
-- ── Por qué no es un simple `add constraint` ──
-- El CHECK viejo ya existe con este nombre, así que un `if not exists` sobre el nombre no haría
-- nada: la migración parecería correr bien y dejaría el vocabulario equivocado. Se hace
-- `drop constraint if exists` + `add`, que además es idempotente por construcción.
--
-- ── Y por qué no puede reventar ──
-- Estas migraciones se corren A MANO en el SQL Editor, sobre datos de producción que nadie
-- inspeccionó antes. Si quedara UNA fila fuera de la lista, un `add constraint` normal abortaría
-- con la tabla ya sin su CHECK viejo — el peor resultado posible. Así que primero se normaliza lo
-- que se sabe traducir, y después el CHECK se agrega VALID sólo si no quedó nada afuera; si quedó
-- algo, entra `not valid` (impide filas nuevas malas, tolera las viejas) y el informe del final
-- dice exactamente qué revisar. Ver PENDIENTES.md, sección «estado_laboral».
--
-- Idempotente: corre limpia tres veces seguidas.

-- ──────────────────────────────────────────────────────────────
-- 1. Fuera el CHECK viejo
-- ──────────────────────────────────────────────────────────────
-- Antes de las normalizaciones: 'licencia' es válido para el CHECK viejo pero el paso 2 lo saca,
-- y no tiene sentido validar contra un vocabulario que esta migración está reemplazando.
alter table employees drop constraint if exists employees_estado_laboral_valido;


-- ──────────────────────────────────────────────────────────────
-- 2. Normalizar lo que se sabe traducir
-- ──────────────────────────────────────────────────────────────
-- 'licencia' → 'permiso_sin_sueldo'. Es el mismo cuarto lugar del ciclo de vida —la persona sigue
-- en el padrón pero no está trabajando— y 'licencia' no existe en ningún otro lado: no está en el
-- código, no está en la interfaz, sólo estaba en aquel CHECK. Si RRHH quisiera distinguir una
-- licencia CON sueldo de un permiso SIN sueldo harían falta seis estados, y dijeron cinco.
update employees
   set estado_laboral = 'permiso_sin_sueldo'
 where estado_laboral = 'licencia';

-- Vacío → 'activo'. La columna es `not null default 'activo'`, así que una cadena vacía no dice
-- nada que 'activo' no diga; dejarla obligaría a que el CHECK quedara `not valid` para siempre por
-- filas sin información. Se cubre también el espacio en blanco, que es lo que deja un formulario.
update employees
   set estado_laboral = 'activo'
 where btrim(estado_laboral) = '';


-- ──────────────────────────────────────────────────────────────
-- 3. El CHECK nuevo — VALID si los datos quedaron limpios
-- ──────────────────────────────────────────────────────────────
do $$
declare
  fuera integer;
begin
  select count(*) into fuera
    from employees
   where estado_laboral not in
     ('activo', 'periodo_prueba', 'suspendido', 'permiso_sin_sueldo', 'inactivo');

  if fuera = 0 then
    alter table employees
      add constraint employees_estado_laboral_valido
      check (estado_laboral in
        ('activo', 'periodo_prueba', 'suspendido', 'permiso_sin_sueldo', 'inactivo'));
  else
    -- `not valid` valida de acá en adelante y no toca lo que ya está. La alternativa —adivinar a
    -- qué estado corresponde un valor que nadie escribió a propósito— sería inventar datos de
    -- personas reales, y eso lo decide RRHH, no una migración.
    alter table employees
      add constraint employees_estado_laboral_valido
      check (estado_laboral in
        ('activo', 'periodo_prueba', 'suspendido', 'permiso_sin_sueldo', 'inactivo'))
      not valid;
    raise warning
      'employees_estado_laboral_valido quedó NOT VALID: % fila(s) con estado_laboral fuera de la lista. Ver el informe de abajo y PENDIENTES.md.',
      fuera;
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 4. Informe — esto es lo que hay que leer en el SQL Editor
-- ──────────────────────────────────────────────────────────────
-- Un `select` y no sólo el `raise warning` del paso 3: el SQL Editor de Supabase muestra la tabla
-- del último statement de forma confiable, y los NOTICE/WARNING no siempre.
--
-- Cómo se lee:
--   · `checkeo` = 'validado'  → terminado, no hay nada que hacer.
--   · `checkeo` = 'NOT VALID' → hay filas fuera de la lista. Las de abajo, con `esta_en_la_lista`
--     en false, son exactamente esas: llevá esos valores a RRHH, decidí a qué estado va cada uno,
--     hacé el `update` y volvé a correr esta migración — el paso 3 lo dejará validado.
select
  (select case when convalidated then 'validado' else 'NOT VALID' end
     from pg_constraint where conname = 'employees_estado_laboral_valido') as checkeo,
  e.estado_laboral,
  count(*) as filas,
  e.estado_laboral in
    ('activo', 'periodo_prueba', 'suspendido', 'permiso_sin_sueldo', 'inactivo') as esta_en_la_lista
  from employees e
 group by e.estado_laboral
 order by esta_en_la_lista, e.estado_laboral;
