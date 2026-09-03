-- ──────────────────────────────────────────────────────────────
-- Los feriados MÓVILES de 2028, 2029 y 2030
-- ──────────────────────────────────────────────────────────────
-- Cierra el hueco que dejó `20260825000001_rrhh_feriados_moviles.sql`: esos tres años tenían los 5
-- fijos y cero móviles. No bloqueaba nada —una solicitud de vacaciones de 2028 es improbable hoy—
-- pero era un año A MEDIAS, y ése era justo el caso que el aviso NO detectaba: avisaba cuando un
-- año no tenía NINGÚN feriado, no cuando le faltaban algunos. O sea que esos tres años contaban
-- días hábiles de más, en silencio. (Ese hueco ya se cerró aparte: `aniosIncompletos` se mide ahora
-- por los feriados móviles del año. Ver lib/rrhh/habiles.ts.)
--
-- Misma regla y mismas fuentes que la migración anterior:
--   SEMANA SANTA: jueves y viernes previos al domingo de Pascua (algoritmo de Meeus/Jones/Butcher).
--     Pascua 2028 = 16 de abril; 2029 = 1 de abril; 2030 = 21 de abril.
--   SEMANA MORAZÁNICA: miércoles, jueves y viernes de la primera semana de octubre, completos
--     (Decreto 130-2014, con el criterio que MPL confirmó el 2026-08-24).
--     En los tres años las dos lecturas de la regla —"primer miércoles" y "miércoles de la primera
--     semana"— vuelven a caer en el mismo día: el 1 de octubre es domingo en 2028, lunes en 2029 y
--     martes en 2030.
--
-- No se cargan el Sábado de Gloria ni el fin de semana de la Morazánica: en MPL no se trabaja
-- sábado ni domingo y `esHabil` ya los excluye por día de la semana.

insert into rrhh_feriados (fecha, nombre, tipo) values
  -- 2028
  ('2028-04-13', 'Jueves Santo',      'movil'),
  ('2028-04-14', 'Viernes Santo',     'movil'),  -- ver la nota de abajo: esta fila NO entra
  ('2028-10-04', 'Semana Morazánica', 'movil'),
  ('2028-10-05', 'Semana Morazánica', 'movil'),
  ('2028-10-06', 'Semana Morazánica', 'movil'),
  -- 2029
  ('2029-03-29', 'Jueves Santo',      'movil'),
  ('2029-03-30', 'Viernes Santo',     'movil'),
  ('2029-10-03', 'Semana Morazánica', 'movil'),
  ('2029-10-04', 'Semana Morazánica', 'movil'),
  ('2029-10-05', 'Semana Morazánica', 'movil'),
  -- 2030
  ('2030-04-18', 'Jueves Santo',      'movil'),
  ('2030-04-19', 'Viernes Santo',     'movil'),
  ('2030-10-02', 'Semana Morazánica', 'movil'),
  ('2030-10-03', 'Semana Morazánica', 'movil'),
  ('2030-10-04', 'Semana Morazánica', 'movil')
on conflict (fecha) do nothing;

-- ── 2028: el Viernes Santo cae encima del Día de las Américas ──
-- El 14 de abril de 2028 es las dos cosas. La fecha es la clave primaria, así que la fila ya existe
-- como 'fijo' desde el Incremento 2 y el `on conflict` de arriba la deja intacta — que es lo
-- correcto: el día no es más ni menos feriado por tener dos motivos, y ningún cálculo cambia.
--
-- Sólo se ajusta el NOMBRE, para que quien mire la tabla en 2028 no crea que falta el Viernes
-- Santo. La app no muestra este campo (sólo lee `fecha`), así que es documentación dentro del dato.
-- Por eso 2028 queda con 4 móviles y no 5: no es un faltante.
update rrhh_feriados
   set nombre = 'Día de las Américas y Viernes Santo'
 where fecha = '2028-04-14';

-- ── Verificación ──
-- Todos los años de 2026 a 2030 deben quedar con móviles > 0 (2028 con 4, el resto con 5):
--   select substring(fecha::text,1,4) as anio,
--          count(*) filter (where tipo='fijo')  as fijos,
--          count(*) filter (where tipo='movil') as moviles
--     from rrhh_feriados group by 1 order by 1;
