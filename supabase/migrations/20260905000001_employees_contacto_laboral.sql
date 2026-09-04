-- ══════════════════════════════════════════════════════════════════════════════
-- Teléfono de trabajo y extensión
-- ══════════════════════════════════════════════════════════════════════════════
--
-- Hacen falta para el DIRECTORIO: una lista de gente sin forma de contactarla es una lista de
-- nombres. Hoy lo único que hay es el correo.
--
-- ── Por qué en `employees` y no en `rrhh_expediente` ──
-- `rrhh_expediente` es la tabla de lo CONFIDENCIAL: identidad, RTN, número de IHSS, cuenta
-- bancaria, teléfono personal. Un directorio que leyera de ahí tendría que abrir esa tabla a todo
-- el mundo, y el día que alguien agregue una columna sensible quedaría expuesta sin que nadie lo
-- decida.
--
-- El teléfono de trabajo no es un dato personal: es cómo se llama a alguien a su escritorio, y
-- vive junto a la sede y al departamento, que ya están acá.
--
-- El teléfono PERSONAL sigue donde estaba y NO entra al directorio. La distinción es el punto.
--
-- Idempotente.

alter table employees add column if not exists telefono_trabajo text not null default '';
alter table employees add column if not exists extension        text not null default '';

-- ──────────────────────────────────────────────────────────────
-- Comprobación
-- ──────────────────────────────────────────────────────────────
--   select count(*) from employees where telefono_trabajo <> '';   -- 0 hasta que se carguen
