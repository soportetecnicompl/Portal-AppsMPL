-- ============================================================
-- Antes de desplegar B3: los tres catálogos de RRHH entran a TABLAS_CON_EMPRESA
-- ============================================================
-- Se corre en el SQL Editor de Supabase. Es de SOLO LECTURA.
--
-- ── Qué se está comprobando, y por qué importa ──
--
-- Desde B3, `rrhh_departamentos`, `rrhh_puestos` y `rrhh_centros_costo` se leen SIEMPRE con
-- `.eq('empresa_id', X)` o `.in('empresa_id', [...])`. En SQL, ni `=` ni `in` alcanzan un NULL.
-- Así que si la migración 20260910000000_multiempresa_cimientos.sql no hubiera corrido en la
-- nube —o hubiera corrido a medias—, esas tres columnas estarían nulas y los tres catálogos
-- aparecerían VACÍOS en producción: departamentos y puestos desaparecen de los desplegables y de
-- la ficha. No rompe datos, pero se ve como una caída del módulo.
--
-- El registro (docs/operacion/migraciones-corridas.md) ya da esa migración por corrida, y el
-- testigo lo sostiene: `user_empresa_access` se crea en su línea 234, DESPUÉS de los tres
-- `alter ... set not null` de las líneas 201-203, así que si esa tabla existe esas tres líneas
-- corrieron. Esto se corre igual, porque el costo de mirarlo es cero y el de equivocarse no.
--
-- ── Por qué UNA sola consulta ──
--
-- El SQL Editor de Supabase muestra el resultado del ÚLTIMO select y no muestra los NOTICE. Un
-- verificador de tres partes se ve entero en psql y deja ver solo una línea en el editor real.
-- Ver la cabecera de verificar-estado-base.sql.
--
-- ── Esperado ──
--
--   veredicto = 'OK - se puede desplegar', y los tres conteos en 0, y columnas_not_null = 4.
--
-- Calibrado en los dos sentidos contra una base de referencia: con una de las tres columnas
-- nullable y una fila sin empresa, devuelve '>>> NO DESPLEGAR <<<', 1 y 3.

with n as (
  select
    (select count(*) from rrhh_departamentos where empresa_id is null) as deptos,
    (select count(*) from rrhh_puestos       where empresa_id is null) as puestos,
    (select count(*) from rrhh_centros_costo where empresa_id is null) as centros,
    -- Las cuatro columnas `empresa_id` en NOT NULL: las tres de los catálogos más la de
    -- `employees`. Si da menos de 4, falta la columna o quedó nullable en alguna.
    (select count(*) from information_schema.columns
      where table_schema = 'public'
        and column_name  = 'empresa_id'
        and is_nullable  = 'NO'
        and table_name in ('employees','rrhh_departamentos','rrhh_puestos','rrhh_centros_costo')
    ) as columnas_not_null
)
select
  case when deptos = 0 and puestos = 0 and centros = 0 and columnas_not_null = 4
       then 'OK - se puede desplegar'
       else '>>> NO DESPLEGAR <<<'
  end as veredicto,
  deptos  as departamentos_sin_empresa,
  puestos as puestos_sin_empresa,
  centros as centros_costo_sin_empresa,
  columnas_not_null
from n;
