-- ══════════════════════════════════════════════════════════════════════════════
-- El movimiento "cambio de puesto"
-- ══════════════════════════════════════════════════════════════════════════════
--
-- ── El hueco ──
-- `employees.puesto_id` sólo se podía poner al DAR DE ALTA a alguien. No había ninguna pantalla ni
-- ninguna acción para cambiarlo después: quien ascendía o cambiaba de función se quedaba con el
-- puesto del día que entró, y el catálogo de puestos mostraba una foto vieja de la empresa.
--
-- ── Por qué un tipo nuevo y no reusar 'traslado' ──
-- El CHECK ya tenía 'ascenso' y 'traslado', y ninguno de los dos es esto. Un ascenso es un juicio
-- —alguien subió— y no todo cambio de puesto lo es; un traslado, en el uso corriente de RRHH en
-- Honduras, es moverse de sede o de área, no cambiar de función. Registrar un cambio de puesto
-- como cualquiera de los dos haría que la bitácora diga algo que no pasó, y la bitácora existe
-- justamente para poder responder "¿qué cambió y cuándo?" sin interpretar.
--
-- Cuesta esta migración de cuatro líneas. Vale más que un nombre prestado.
--
-- Idempotente: se puede correr dos veces.

alter table rrhh_movimientos drop constraint if exists rrhh_movimientos_tipo_check;
alter table rrhh_movimientos add constraint rrhh_movimientos_tipo_check
  check (tipo in ('ascenso', 'aumento', 'traslado', 'cambio_jefatura', 'cambio_puesto',
                  'cambio_contrato', 'ingreso', 'salida'));

-- ──────────────────────────────────────────────────────────────
-- Comprobación
-- ──────────────────────────────────────────────────────────────
-- Debe devolver una sola fila, con 'cambio_puesto' adentro:
--   select pg_get_constraintdef(oid) from pg_constraint
--    where conname = 'rrhh_movimientos_tipo_check';
