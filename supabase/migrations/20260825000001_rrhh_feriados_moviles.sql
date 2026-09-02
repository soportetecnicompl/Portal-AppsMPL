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
--
--   ⚠️ CORRECCIÓN (2026-08-25). Este comentario decía que en 2026 y 2027 las dos lecturas posibles
--   de la regla —"primer miércoles de octubre" y "miércoles de la semana del 3 de octubre"— caen en
--   el mismo día. Es FALSO, y es falso precisamente en estos dos años: son los únicos de 2026 a 2030
--   en que difieren, porque el 1 de octubre cae jueves en 2026 y viernes en 2027, así que el 3 de
--   octubre queda en la semana ANTERIOR a la del primer miércoles.
--
--     año   primer miércoles de octubre   miércoles de la semana del 3
--     2026  7 de octubre                  30 de septiembre
--     2027  6 de octubre                  29 de septiembre
--     2028  4 de octubre                  4 de octubre        (coinciden)
--     2029  3 de octubre                  3 de octubre        (coinciden)
--     2030  2 de octubre                  2 de octubre        (coinciden)
--
--   Las fechas cargadas abajo siguen la primera lectura: el PRIMER MIÉRCOLES de octubre. **MPL lo
--   confirmó el 2026-08-25**, preguntado con las dos alternativas y sus fechas a la vista. Así que
--   las fechas son correctas; lo que estaba mal era el argumento que las justificaba, y por eso
--   quedó escrito: una fecha correcta sostenida por un razonamiento falso es una fecha que nadie
--   puede volver a verificar.
--
--   El 2026-08-24 MPL había confirmado los DÍAS DE LA SEMANA (miércoles completo, jueves y viernes);
--   cuál de las dos semanas quedó confirmado el día siguiente.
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

-- ── 2028 a 2030 ── YA CARGADOS
-- Esta nota decía que faltaban y había que cargarlos. Se hizo, en
-- `20260825000002_rrhh_feriados_moviles_2028_2030.sql`. En esos tres años las dos lecturas de la
-- regla SÍ coinciden —el 1 de octubre cae domingo, lunes y martes— así que no hubo nada que elegir.
--
-- Y el hueco del aviso que esta nota describía también se cerró: la comprobación pasó a medirse por
-- los feriados MÓVILES del año (`aniosIncompletos` + `resumirFeriados` en lib/rrhh/habiles.ts), así
-- que un año con los fijos y sin los móviles ya no pasa el filtro.

-- ── Verificación ──
-- Debe listar 2026 y 2027 con 5 fijos y 5 móviles cada uno:
--   select substring(fecha::text,1,4) as anio,
--          count(*) filter (where tipo='fijo')  as fijos,
--          count(*) filter (where tipo='movil') as moviles
--     from rrhh_feriados group by 1 order by 1;


-- ── La corrección que NO hizo falta ──
-- Mientras la lectura estuvo sin confirmar, acá abajo estaba el `delete` + `insert` para mover las
-- seis fechas a la semana del 3 de octubre. MPL confirmó el primer miércoles, así que se retiró en
-- lugar de dejarlo: un bloque de SQL correctivo comentado en una migración aplicada es una trampa
-- —alguien lo pega sin leer el encabezado— y el historial de git ya lo guarda si algún día hiciera
-- falta reconstruirlo.
