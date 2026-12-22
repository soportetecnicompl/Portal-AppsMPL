-- ============================================================
-- Checklist de procesos: la tarea de firma apunta a una plantilla POR NOMBRE
-- ============================================================
-- Plantillas (2b): el selector de plantillas de la checklist guarda el NOMBRE del documento, no su id.
--
--   · rrhh_plantilla_tareas.plantilla_firma_nombre  — nombre del documento que pide la tarea.
--   · rrhh_proceso_tareas.plantilla_firma_nombre    — copia del nombre en la tarea del proceso.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * La checklist (rrhh_plantilla_tareas) es un catálogo GLOBAL, pero rrhh_plantillas_firma es POR
--    EMPRESA: un id de plantilla de una empresa no sirve para otra. El nombre sí es común, y al
--    crear la solicitud se resuelve a la plantilla de la empresa del empleado.
--  * Se conserva plantilla_firma_id en las dos tablas (no se borra la columna): las tareas ya creadas
--    y el código que todavía lo lea no se rompen. Solo deja de ser obligatorio.
--  * El relleno copia p.nombre desde rrhh_plantillas_firma a TODAS las filas que ya tenían
--    plantilla_firma_id. Si tras el relleno queda alguna tarea de plantilla de clase 'firma' sin
--    nombre, la migración se detiene con un error claro y NO cambia nada (todo va en una transacción).
--  * El CHECK nuevo reemplaza al viejo rrhh_plantilla_firma_exige_plantilla: ahora la clase 'firma'
--    exige un nombre no vacío. Se agrega validado, y es seguro porque se agrega después del relleno
--    y de la comprobación.
--  * Idempotente: add column if not exists, update solo donde el nombre es null y
--    drop constraint if exists antes de cada add constraint.

begin;

-- ── 1. Columnas ────────────────────────────────────────────────────────────
alter table rrhh_plantilla_tareas
  add column if not exists plantilla_firma_nombre text;

alter table rrhh_proceso_tareas
  add column if not exists plantilla_firma_nombre text;

-- ── 2. Relleno desde la plantilla a la que apuntaba el id ──────────────────
update rrhh_plantilla_tareas t
   set plantilla_firma_nombre = p.nombre
  from rrhh_plantillas_firma p
 where p.id = t.plantilla_firma_id
   and t.plantilla_firma_nombre is null;

update rrhh_proceso_tareas t
   set plantilla_firma_nombre = p.nombre
  from rrhh_plantillas_firma p
 where p.id = t.plantilla_firma_id
   and t.plantilla_firma_nombre is null;

-- ── 3. Freno: ninguna tarea de firma de la checklist sin nombre ────────────
do $$
declare
  v_sin_nombre int;
begin
  select count(*) into v_sin_nombre
    from rrhh_plantilla_tareas
   where clase = 'firma'
     and (plantilla_firma_nombre is null or btrim(plantilla_firma_nombre) = '');

  if v_sin_nombre > 0 then
    raise exception
      'checklist_firma_nombre: % tarea(s) de rrhh_plantilla_tareas con clase firma siguen sin plantilla_firma_nombre tras el relleno (su plantilla_firma_id no existe o esta vacio). Corregirlas a mano y volver a correr; no se cambio nada.',
      v_sin_nombre;
  end if;
end
$$;

-- ── 4. CHECK: la clase 'firma' exige nombre ────────────────────────────────
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_firma_exige_plantilla;

alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_firma_exige_nombre;

alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_firma_exige_nombre
  check (clase <> 'firma' or (plantilla_firma_nombre is not null and btrim(plantilla_firma_nombre) <> ''));

commit;
