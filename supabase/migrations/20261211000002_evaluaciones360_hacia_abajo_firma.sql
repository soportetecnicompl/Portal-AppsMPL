-- ──────────────────────────────────────────────────────────────────────────────
-- Evaluaciones 360, parte 3a: evaluación hacia abajo y firma
-- ──────────────────────────────────────────────────────────────────────────────
--
-- Spec: docs/superpowers/specs/2026-12-11-evaluaciones-360-design.md
--
-- La evaluación hacia abajo ES la asignación `tipo = 'equipo'` (evaluador = el líder, evaluado = la
-- persona de su equipo). No se crea una tabla nueva: a esa asignación se le añaden cinco columnas
-- fijas, porque son una por asignación y no una por pregunta:
--   comentario_jefatura      lo que el líder comenta sobre la persona (opcional, vacío por defecto)
--   plan_accion              el plan de acción que propone el líder (opcional, vacío por defecto)
--   firmada_el               cuándo firmó la persona evaluada (nulo = sin firmar)
--   firmada_por_email        con qué cuenta firmó (nulo = sin firmar)
--   comentario_colaborador   lo que la persona escribe al firmar (opcional, vacío por defecto)
--
-- ── La firma es `firmada_el`, y NO un estado nuevo ──
-- «Firmada» = `firmada_el is not null`. No se toca el CHECK de `estado`
-- (`pendiente`, `en_curso`, `enviada`): agregar `'firmada'` obligaría a reescribir ese CHECK y a
-- revisar cada lectura que filtra por `enviada`, y la firma no es una etapa del cuestionario sino un
-- acto posterior de otra persona sobre algo ya enviado. Por eso el segundo CHECK ata la firma a lo
-- único firmable: una asignación `equipo` ya `enviada`.
--
-- ── CHECKs ──
--   rrhh_eval_asignaciones_notas_largo   los tres textos de hasta 2000 caracteres (char_length,
--                                        igual que el tope de rrhh_eval_respuestas.comentario)
--   rrhh_eval_asignaciones_firma_valida  firmada_el solo con tipo 'equipo' y estado 'enviada'
--
-- Las columnas son `not null default ''` (los tres textos) o nulables (la firma): las filas que ya
-- existen quedan sin firmar y sin notas, que es lo correcto.
--
-- No se tocan los privilegios: la tabla ya tiene RLS, revoke a anon/authenticated y grant a
-- service_role desde 20261211000000, y las columnas nuevas heredan todo eso.
--
-- ── Además: el trigger que deja fijas las respuestas al firmar (sección 2) ──
-- `rrhh_eval_respuestas_fijas_al_firmar`, BEFORE INSERT OR UPDATE OR DELETE sobre
-- `rrhh_eval_respuestas`. Rechaza escribir o borrar una respuesta cuando su asignación ya está
-- firmada, o cuando es una autoevaluación y la evaluación hacia abajo (`equipo`) de la misma persona
-- en el mismo ciclo ya está firmada. Es el respaldo en la base del bloqueo que el código ya aplica:
-- cierra la carrera entre un guardado de respuestas que ya pasó la comprobación del servidor y una
-- firma que entra justo antes de que ese guardado escriba. Las asignaciones `lider` no se bloquean.
-- Por eso esta migración NECESITA `rrhh_eval_respuestas` y sigue corriendo DESPUÉS de 20261211000001.
--
-- Idempotente: se puede volver a correr (`add column if not exists`, constraints guardados por
-- pg_constraint, `create or replace function` y `drop trigger if exists`). Corre DESPUÉS de
-- 20261211000001_evaluaciones360_respuestas.sql.


-- ──────────────────────────────────────────────────────────────
-- 1. Columnas y CHECKs de la evaluación hacia abajo y la firma
-- ──────────────────────────────────────────────────────────────
alter table rrhh_eval_asignaciones
  add column if not exists comentario_jefatura    text not null default '',
  add column if not exists plan_accion            text not null default '',
  add column if not exists firmada_el             timestamptz,
  add column if not exists firmada_por_email      text,
  add column if not exists comentario_colaborador text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_asignaciones_notas_largo') then
    alter table rrhh_eval_asignaciones
      add constraint rrhh_eval_asignaciones_notas_largo
      check (
        char_length(comentario_jefatura) <= 2000
        and char_length(plan_accion) <= 2000
        and char_length(comentario_colaborador) <= 2000
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rrhh_eval_asignaciones_firma_valida') then
    alter table rrhh_eval_asignaciones
      add constraint rrhh_eval_asignaciones_firma_valida
      check (firmada_el is null or (tipo = 'equipo' and estado = 'enviada'));
  end if;
end $$;


-- ──────────────────────────────────────────────────────────────
-- 2. Al firmar, las respuestas quedan fijas (respaldo en la base)
-- ──────────────────────────────────────────────────────────────
-- Se comprueba la asignación de la fila (NEW en insert/update, OLD en delete y también OLD en un
-- update que la cambiara de asignación). Las lecturas llevan `for share`: si una firma está a medio
-- escribir, el trigger espera a que termine y ve el valor ya confirmado; y mientras la escritura de
-- respuestas no termine, la firma espera. Así no queda ventana entre las dos.
--
-- SECURITY INVOKER y search_path fijo, como los demás triggers del portal. La llave de servicio se
-- salta RLS, pero los triggers corren igual: el bloqueo vale también para el servidor.
--
-- Efecto conocido: una respuesta de una evaluación firmada tampoco se puede BORRAR. Para quitar un
-- ciclo de prueba con firmas hay que quitar antes las firmas (ver docs/operacion/evaluaciones-360-parte3a.md).
create or replace function rrhh_eval_respuestas_fijas_al_firmar()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  ids uuid[];
  aid uuid;
  a   record;
begin
  if tg_op = 'DELETE' then
    ids := array[old.asignacion_id];
  elsif tg_op = 'UPDATE' and new.asignacion_id is distinct from old.asignacion_id then
    ids := array[new.asignacion_id, old.asignacion_id];
  else
    ids := array[new.asignacion_id];
  end if;

  foreach aid in array ids loop
    select x.id, x.tipo, x.evaluado_id, x.ciclo_id, x.firmada_el
      into a
      from rrhh_eval_asignaciones x
     where x.id = aid
       for share;

    if found then
      if a.firmada_el is not null then
        raise exception 'Esta evaluación ya se firmó y sus respuestas no se pueden cambiar';
      end if;

      if a.tipo = 'auto' then
        -- Primero se bloquean TODAS las `equipo` de esa persona y ciclo, sin filtrar por la firma: un
        -- `where firmada_el is not null ... for share` se saltaría la fila que otra transacción está
        -- firmando (en la foto de la consulta aún no está firmada) y no esperaría por ella. Después se
        -- pregunta, ya con lo confirmado.
        perform 1
           from rrhh_eval_asignaciones e
          where e.tipo = 'equipo'
            and e.evaluado_id = a.evaluado_id
            and e.ciclo_id = a.ciclo_id
            for share;
        if exists (
             select 1
               from rrhh_eval_asignaciones e
              where e.tipo = 'equipo'
                and e.evaluado_id = a.evaluado_id
                and e.ciclo_id = a.ciclo_id
                and e.firmada_el is not null) then
          raise exception 'La persona ya firmó su evaluación de este ciclo: su autoevaluación no se puede cambiar';
        end if;
      end if;
    end if;
  end loop;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

drop trigger if exists rrhh_eval_respuestas_fijas_al_firmar on rrhh_eval_respuestas;
create trigger rrhh_eval_respuestas_fijas_al_firmar
  before insert or update or delete on rrhh_eval_respuestas
  for each row execute function rrhh_eval_respuestas_fijas_al_firmar();


-- ──────────────────────────────────────────────────────────────
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- Pegar supabase/migrations/verificar-20261211c-evaluaciones360-hacia-abajo-firma.sql en el SQL
-- Editor: es de solo lectura y compara la definición real de cada columna y cada constraint, y que
-- la función y el trigger de la sección 2 existan con su forma (BEFORE, por fila, los tres verbos).
