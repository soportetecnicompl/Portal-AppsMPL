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
-- Idempotente: se puede volver a correr (`add column if not exists`, constraints guardados por
-- pg_constraint). Corre DESPUÉS de 20261211000001_evaluaciones360_respuestas.sql.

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
-- Verificación — correr después de aplicar
-- ──────────────────────────────────────────────────────────────
-- Pegar supabase/migrations/verificar-20261211c-evaluaciones360-hacia-abajo-firma.sql en el SQL
-- Editor: es de solo lectura y compara la definición real de cada columna y cada constraint.
