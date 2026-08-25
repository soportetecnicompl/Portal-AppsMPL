-- ──────────────────────────────────────────────────────────────
-- Los feriados MÓVILES de 2026 y 2027
-- ──────────────────────────────────────────────────────────────
-- `20260822000003_rrhh_vacaciones.sql` sembró los 5 feriados FIJOS de 2026 a 2030 y dejó los
-- móviles pendientes a propósito: dependen de la Pascua y de un decreto, y ninguno de los dos se
-- calcula en código (ver el comentario de esa migración).
--
-- Esta migración carga los que faltaban. Hasta ahora, crear y aprobar solicitudes de vacaciones en
-- 2026 y 2027 estaba bloqueado, porque sin ellos el conteo de días hábiles da MÁS días de los
-- reales y el número sale plausible. También afectaban al SLA de tickets, que corre en horario
-- laboral desde el issue #13, y al reparto de una incapacidad si el parámetro se cuenta en hábiles.
--
-- ── De dónde sale cada fecha ──
-- SEMANA SANTA: del domingo de Pascua, calculado con el algoritmo de Meeus/Jones/Butcher.
--   Pascua 2026 = 5 de abril; Pascua 2027 = 28 de marzo. Jueves y Viernes Santo son los dos días
--   hábiles anteriores. Coinciden con las fechas candidatas que ya estaban anotadas en
--   PENDIENTES.md §2-ter, calculadas por separado.
--
-- SEMANA MORAZÁNICA: el Decreto 130-2014 consolidó el 3, 12 y 21 de octubre en una sola semana de
--   la primera semana de octubre. MPL confirmó (2026-08-24) que cierra el MIÉRCOLES COMPLETO, el
--   jueves y el viernes; el decreto habla del miércoles a partir del mediodía, pero esta tabla
--   guarda días enteros y contar medio día como laborable le descontaría vacaciones a alguien que
--   tuvo la oficina cerrada.
--   En 2026 y 2027 las dos lecturas posibles de la regla —"primer miércoles de octubre" y
--   "miércoles de la primera semana"— caen en el mismo día, así que no hay ambigüedad: el 1 de
--   octubre es jueves en 2026 y viernes en 2027.
--
-- ── Por qué no está el sábado ──
-- El Código del Trabajo nombra también el Sábado de Gloria, y no se carga: en MPL no se trabaja
-- sábado ni domingo, y `esHabil` (lib/rrhh/habiles.ts) ya los excluye por día de la semana. Una
-- fila para el sábado no cambiaría ningún cálculo. Si algún día hay turnos de sábado, se agrega
-- con un insert de una línea. Por lo mismo, de la Semana Morazánica sólo van los tres días hábiles.

insert into rrhh_feriados (fecha, nombre, tipo) values
  -- 2026
  ('2026-04-02', 'Jueves Santo',      'movil'),
  ('2026-04-03', 'Viernes Santo',     'movil'),
  ('2026-10-07', 'Semana Morazánica', 'movil'),
  ('2026-10-08', 'Semana Morazánica', 'movil'),
  ('2026-10-09', 'Semana Morazánica', 'movil'),
  -- 2027
  ('2027-03-25', 'Jueves Santo',      'movil'),
  ('2027-03-26', 'Viernes Santo',     'movil'),
  ('2027-10-06', 'Semana Morazánica', 'movil'),
  ('2027-10-07', 'Semana Morazánica', 'movil'),
  ('2027-10-08', 'Semana Morazánica', 'movil')
on conflict (fecha) do nothing;

-- ── 2028 a 2030 siguen INCOMPLETOS, y eso el aviso no lo detecta ──
-- Tienen los 5 fijos y cero móviles. `aniosSinFeriados` avisa cuando un año no tiene NINGÚN
-- feriado, no cuando le faltan algunos, así que esos tres años calculan de más y en silencio.
-- Cargarlos antes de que termine 2027. Las fechas, ya calculadas:
--   2028: Jueves y Viernes Santo 13 y 14 de abril; Morazánica 4, 5 y 6 de octubre.
--   2029: Jueves y Viernes Santo 29 y 30 de marzo;  Morazánica 3, 4 y 5 de octubre.
--   2030: Jueves y Viernes Santo 18 y 19 de abril;  Morazánica 2, 3 y 4 de octubre.
-- Confirmar la semana de octubre con MPL antes de cargarlas, como se hizo con 2026.

-- ── Verificación ──
-- Debe listar 2026 y 2027 con 5 fijos y 5 móviles cada uno:
--   select substring(fecha::text,1,4) as anio,
--          count(*) filter (where tipo='fijo')  as fijos,
--          count(*) filter (where tipo='movil') as moviles
--     from rrhh_feriados group by 1 order by 1;
