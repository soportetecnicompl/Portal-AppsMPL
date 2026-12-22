-- ============================================================
-- Verificador de 20261216000000_rrhh_onboarding_soportes.sql
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.
--
-- Devuelve UNA tabla con una fila por chequeo. Es UNA sola consulta a proposito: el SQL Editor de
-- Supabase muestra el resultado del ULTIMO select y no muestra los NOTICE.
--
-- Las filas `informativo` NO bloquean: son numeros para leer y anotar. Se reconocen porque su
-- `esperado` viene en null.
--
-- Los CHECK de dato_requerido se leen con pg_get_constraintdef y se buscan los literales
-- 'num_ihss' y 'num_rap' en ellos. Los pasos sembrados se comparan por clave.
-- OJO con contrato_firmado: sale 'firma' solo si ya habia una plantilla de firma «contrato»;
-- si no, se queda 'declarativa' (ver la cabecera de la migracion). Los dos estados son validos y
-- el chequeo 9 los acepta, pero lo dice el informativo 12.
-- Despues de 20261222 (que lo deriva de la firma del contrato) tambien es valida 'derivada'; si ese verificador
-- ya corrio, el informativo 12 puede hablar de «firma/declarativa» pero la clase buena es la derivada.

with chequeos as (

  -- ── Columnas ───────────────────────────────────────────────────────────
  select 1 as orden,
         'dato_requerido existe en la plantilla y en la tarea (las dos, NOT NULL)' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'dato_requerido'
             and is_nullable = 'NO'
             and table_name in ('rrhh_plantilla_tareas','rrhh_proceso_tareas')) as obtenido,
         2 as esperado,
         'Es lo que le dice a la tarea que numero de afiliacion exige junto con el documento' as por_que

  union all
  select 2,
         'rrhh_proceso_tareas.valor existe (NOT NULL)',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_proceso_tareas'
             and column_name = 'valor' and is_nullable = 'NO'),
         1,
         'Es donde IT anota la cuenta de correo o la lista de accesos'

  union all
  select 3,
         'rrhh_plantilla_tareas NO tiene columna valor',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'rrhh_plantilla_tareas'
             and column_name = 'valor'),
         0,
         'El valor anotado es de la tarea de un proceso, no de la plantilla'

  -- ── CHECK de dato_requerido ────────────────────────────────────────────
  union all
  select 4,
         'CHECK de dato_requerido acepta num_ihss y num_rap (las dos tablas)',
         (select count(*)::int from pg_constraint c
            join pg_class t on t.oid = c.conrelid
           where c.contype = 'c'
             and ((t.relname = 'rrhh_plantilla_tareas' and c.conname = 'rrhh_plantilla_dato_requerido_valido')
               or (t.relname = 'rrhh_proceso_tareas'   and c.conname = 'rrhh_tarea_dato_requerido_valido'))
             and pg_get_constraintdef(c.oid) like '%''num_ihss''%'
             and pg_get_constraintdef(c.oid) like '%''num_rap''%'),
         2,
         'Sin el, cualquier texto pasaria por dato requerido'

  -- ── Las dos restricciones «derivada es de IT» ya no estan ──────────────
  union all
  select 5,
         'ya no existen rrhh_plantilla_derivada_es_de_it ni rrhh_tarea_derivada_es_de_it',
         (select count(*)::int from pg_constraint
           where conname in ('rrhh_plantilla_derivada_es_de_it', 'rrhh_tarea_derivada_es_de_it')),
         0,
         'Mientras esten, una derivada del carril RRHH (expediente_completo) no se puede sembrar'

  -- ── Pasos de RRHH resembrados ──────────────────────────────────────────
  union all
  select 6,
         'expediente_completo es derivada del carril RRHH',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'expediente_completo'
             and carril = 'rrhh' and clase = 'derivada'
             and tipo_documento = '' and dato_requerido = ''),
         1,
         'Se comprueba contra la ficha de la persona, sin marca a mano'

  union all
  select 7,
         'alta_ihss es subida de carnet_ihss con num_ihss',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'alta_ihss'
             and carril = 'rrhh' and clase = 'subida'
             and tipo_documento = 'carnet_ihss' and dato_requerido = 'num_ihss'),
         1,
         'La tarea se cumple al subir el carnet, junto con el numero de afiliacion'

  union all
  select 8,
         'alta_rap es subida de constancia con num_rap',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'alta_rap'
             and carril = 'rrhh' and clase = 'subida'
             and tipo_documento = 'constancia' and dato_requerido = 'num_rap'),
         1,
         'La tarea se cumple al subir la constancia, junto con el numero de afiliacion'

  union all
  select 9,
         'contrato_firmado es firma (con plantilla), declarativa o, tras 20261222, derivada',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'contrato_firmado' and carril = 'rrhh'
             and dato_requerido = ''
             and ((clase = 'firma' and plantilla_firma_id is not null and tipo_documento = 'contrato')
               or (clase = 'declarativa' and plantilla_firma_id is null)
               or (clase = 'derivada' and plantilla_firma_id is null and tipo_documento = ''))),
         1,
         'Una firma sin plantilla la rechaza rrhh_plantilla_firma_exige_plantilla; sin PDF queda la casilla de siempre'

  union all
  select 10,
         'induccion sigue declarativa y sin dato requerido',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and clave = 'induccion'
             and carril = 'rrhh' and clase = 'declarativa'
             and tipo_documento = '' and dato_requerido = ''),
         1,
         'La induccion no tiene documento ni dato que comprobar'

  union all
  select 11,
         'ninguna plantilla de OFFBOARDING pide dato_requerido',
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'offboarding' and dato_requerido <> ''),
         0,
         'La reforma toca solo el onboarding'

  -- ── Informativos ───────────────────────────────────────────────────────
  union all
  select 12,
         'INFORMATIVO — clase actual de contrato_firmado: ' ||
           coalesce((select clase from rrhh_plantilla_tareas
                      where tipo_proceso = 'onboarding' and clave = 'contrato_firmado'), '(no existe)') ||
           ' (firma = habia plantilla «contrato»; declarativa = falta subirla y volver a correr la migracion)',
         (select count(*)::int from rrhh_plantillas_firma where activa and nombre ilike '%contrato%'),
         null::int,
         'Total de plantillas de firma activas con «contrato» en el nombre'

  union all
  select 13,
         'INFORMATIVO — plantillas de onboarding de RRHH por clase: ' ||
           coalesce((select string_agg(clase || '=' || n, ', ' order by clase)
                       from (select clase, count(*)::int as n
                               from rrhh_plantilla_tareas
                              where tipo_proceso = 'onboarding' and carril = 'rrhh'
                              group by clase) s), '(ninguna)'),
         (select count(*)::int from rrhh_plantilla_tareas
           where tipo_proceso = 'onboarding' and carril = 'rrhh'),
         null::int,
         'Esperado en una base con el seed original: declarativa=1 (induccion), derivada=1, subida=2 y firma=1 o declarativa=2'

)
select
  orden,
  case
    when esperado is null    then 'informativo'
    when obtenido = esperado then 'OK'
    else '>>> FALLA <<<'
  end as resultado,
  chequeo,
  obtenido,
  esperado,
  por_que
from chequeos
order by
  case
    when esperado is null    then 3   -- los informativos al final
    when obtenido = esperado then 2
    else 1                            -- las fallas primero
  end,
  orden;

-- ──────────────────────────────────────────────────────────────
-- Acta — llenar al correr
-- ──────────────────────────────────────────────────────────────
--   Fecha: ______  Quien: ______  Commit: ______
--     Resultado: ____ OK de 11, ____ FALLA.  Informativos 12-13: ______________________
