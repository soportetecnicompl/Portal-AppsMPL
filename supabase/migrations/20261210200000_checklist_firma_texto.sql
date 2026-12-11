-- ============================================================
-- Checklist de procesos: la tarea de firma puede pedir un PDF o una plantilla de TEXTO
-- ============================================================
-- Plantillas (2c): hasta 2b la tarea de firma solo apuntaba a un PDF por nombre. Ahora puede apuntar
-- tambien a una plantilla de texto libre del catalogo (la que se redacta en el editor del modulo).
--
--   · rrhh_plantilla_tareas.plantilla_firma_tipo    — 'pdf' (default) o 'texto'.
--   · rrhh_plantilla_tareas.plantilla_firma_codigo  — para 'texto', el codigo libre_* de la plantilla.
--   · rrhh_proceso_tareas.plantilla_firma_tipo      — copia en la tarea del proceso.
--   · rrhh_proceso_tareas.plantilla_firma_codigo    — copia en la tarea del proceso.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * El tipo es NOT NULL con default 'pdf': toda tarea de firma que ya existe es de PDF y sigue
--    valiendo tal cual, sin relleno. El codigo es nullable: solo lo usa el tipo 'texto'.
--  * Se conserva plantilla_firma_nombre (2b): para el tipo 'pdf' sigue siendo el documento que pide la
--    tarea. Para 'texto' no se usa; la tarea apunta por codigo.
--  * El CHECK nuevo rrhh_plantilla_firma_exige_documento reemplaza a rrhh_plantilla_firma_exige_nombre:
--    la clase 'firma' exige, segun el tipo, un nombre no vacio (pdf) o un codigo que empiece por
--    'libre_' (texto). El guion bajo va escapado en el LIKE (como 'libre\_%' con ESCAPE): sin escapar
--    seria un comodin y 'libreX' pasaria por codigo valido. Ademas se exige que el codigo NO sea null
--    de forma explicita: un CHECK que da NULL se acepta, asi que sin eso una tarea de texto sin codigo
--    se colaria.
--  * En rrhh_proceso_tareas solo se valida el valor del tipo. La coherencia fina (nombre o codigo) se
--    exige en la checklist, que es donde se escribe; la tarea del proceso es una copia.
--  * Antes de agregar el CHECK nuevo, un bloque do $$ comprueba que toda tarea de firma existente lo
--    cumple. Todas lo cumplen como 'pdf' (ya tenian nombre por el CHECK de 2b); si alguna no, la
--    migracion se detiene con un error claro y NO cambia nada (todo va en una transaccion).
--  * Idempotente: add column if not exists y drop constraint if exists antes de cada add constraint.

begin;

-- ── 1. Columnas ────────────────────────────────────────────────────────────
alter table rrhh_plantilla_tareas
  add column if not exists plantilla_firma_tipo text not null default 'pdf';

alter table rrhh_plantilla_tareas
  add column if not exists plantilla_firma_codigo text;

alter table rrhh_proceso_tareas
  add column if not exists plantilla_firma_tipo text not null default 'pdf';

alter table rrhh_proceso_tareas
  add column if not exists plantilla_firma_codigo text;

-- ── 2. CHECK del valor del tipo, en las dos tablas ─────────────────────────
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_firma_tipo_ck;

alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_firma_tipo_ck
  check (plantilla_firma_tipo in ('pdf', 'texto'));

alter table rrhh_proceso_tareas
  drop constraint if exists rrhh_proceso_firma_tipo_ck;

alter table rrhh_proceso_tareas
  add constraint rrhh_proceso_firma_tipo_ck
  check (plantilla_firma_tipo in ('pdf', 'texto'));

-- ── 3. Freno: toda tarea de firma de la checklist cumple el CHECK nuevo ────
do $$
declare
  v_incumplen int;
begin
  select count(*) into v_incumplen
    from rrhh_plantilla_tareas
   where clase = 'firma'
     and not (
       (plantilla_firma_tipo = 'pdf'
         and plantilla_firma_nombre is not null and btrim(plantilla_firma_nombre) <> '')
       or
       (plantilla_firma_tipo = 'texto'
         and plantilla_firma_codigo is not null and plantilla_firma_codigo like 'libre\_%' escape '\')
     );

  if v_incumplen > 0 then
    raise exception
      'checklist_firma_texto: % tarea(s) de rrhh_plantilla_tareas con clase firma no cumplen el CHECK nuevo (tipo pdf sin nombre, o tipo texto sin un codigo que empiece por libre_). Corregirlas a mano y volver a correr; no se cambio nada.',
      v_incumplen;
  end if;
end
$$;

-- ── 4. CHECK: la clase 'firma' exige nombre (pdf) o codigo libre_* (texto) ─
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_firma_exige_nombre;

alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_firma_exige_documento;

alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_firma_exige_documento
  check (
    clase <> 'firma'
    or (plantilla_firma_tipo = 'pdf'
        and plantilla_firma_nombre is not null and btrim(plantilla_firma_nombre) <> '')
    or (plantilla_firma_tipo = 'texto'
        and plantilla_firma_codigo is not null and plantilla_firma_codigo like 'libre\_%' escape '\')
  );

commit;
