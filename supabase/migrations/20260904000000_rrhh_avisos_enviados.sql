-- ══════════════════════════════════════════════════════════════════════════════
-- Qué avisos ya se mandaron
-- ══════════════════════════════════════════════════════════════════════════════
--
-- ── Por qué hace falta una tabla ──
-- El aviso de vencimiento se manda desde un proceso que corre TODOS LOS DÍAS. Sin registro de lo
-- ya enviado, la misma persona recibiría el mismo correo cada día hasta que tome sus vacaciones —
-- que es la forma más rápida de que todo el mundo aprenda a ignorar los correos del portal.
--
-- ── La clave es la identidad del aviso, y es la PRIMARY KEY ──
-- `vencimiento:<employee_id>:<período>:<umbral>`. Que sea la llave primaria no es una decisión de
-- modelado sino la garantía: dos corridas simultáneas del proceso no pueden reservar el mismo
-- aviso, porque la segunda choca contra la llave. Un `unique` aparte daría lo mismo; ponerla de
-- llave deja dicho que la fila ES el aviso.
--
-- ── Se reserva ANTES de enviar, y se libera si el envío falla ──
-- Es al revés de lo que parece natural, y la razón es cuál de los dos fallos duele más:
--
--   enviar → registrar: si el registro falla, el correo YA salió y mañana vuelve a salir, y
--     pasado, y al otro. Un aviso repetido todos los días es exactamente el daño que esta tabla
--     existe para evitar.
--   registrar → enviar: si el envío falla, se borra la reserva y el próximo intento lo reintenta.
--     Y si el borrado también falla, se pierde UN aviso — que el siguiente umbral vuelve a
--     levantar, y que además queda reportado en el resultado de la corrida.
--
-- Entre las dos formas de fallar se elige la que no genera ruido.
--
-- Idempotente: se puede correr dos veces.

create table if not exists rrhh_avisos_enviados (
  -- La identidad del aviso. La arma `clave()` en lib/rrhh/avisos.ts.
  clave text primary key,

  -- A quién era. `cascade`: si la persona sale del padrón, sus avisos se van con ella — no hay
  -- nada que reportar sobre alguien que ya no está, y dejarlos huérfanos sólo estorbaría.
  employee_id uuid not null references employees(id) on delete cascade,

  -- A qué dirección salió. Se guarda porque el correo de `employees` puede cambiar, y entonces
  -- "¿a dónde se le avisó?" dejaría de tener respuesta.
  destinatario text not null default '',

  -- Cuándo se reservó. No es "cuándo se envió": entre las dos cosas puede fallar el envío.
  reservado_el timestamptz not null default now(),

  -- Cuándo se confirmó el envío. Nulo mientras la reserva no se haya podido enviar todavía; una
  -- fila con esto en null y varias horas de antigüedad es un envío que se perdió.
  enviado_el timestamptz
);

-- Para el reporte de RRHH: "qué se mandó esta semana", sin recorrer la tabla entera.
create index if not exists rrhh_avisos_enviados_fecha_idx
  on rrhh_avisos_enviados (reservado_el desc);

-- Para la pantalla de una persona: sus avisos, en orden.
create index if not exists rrhh_avisos_enviados_employee_idx
  on rrhh_avisos_enviados (employee_id, reservado_el desc);

alter table rrhh_avisos_enviados enable row level security;
grant all on rrhh_avisos_enviados to service_role;

-- ──────────────────────────────────────────────────────────────
-- Comprobación
-- ──────────────────────────────────────────────────────────────
-- Reservas que nunca llegaron a enviarse (deberían ser cero, o muy pocas y recientes):
--   select clave, destinatario, reservado_el from rrhh_avisos_enviados
--    where enviado_el is null and reservado_el < now() - interval '1 hour';
