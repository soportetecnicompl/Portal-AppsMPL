-- ============================================================
-- Verificador de 20261121000001_rrhh_expediente_empresa.sql (PR 2A)
-- ============================================================
-- Se corre DESPUES de la migracion, en el SQL Editor de Supabase. Es de SOLO LECTURA.
--
-- Devuelve UNA tabla con una fila por chequeo. Es UNA sola consulta a proposito: el SQL Editor de
-- Supabase muestra el resultado del ULTIMO select y no muestra los NOTICE, asi que un verificador
-- de varias partes se ve entero en psql y deja ver una sola cosa en el editor real.
--
-- Las filas `informativo` NO bloquean: son numeros para leer y anotar. Se reconocen porque su
-- `esperado` viene en null.
--
-- ── Se corre DOS veces, y la segunda es la que mas importa ──
--
--   1. Justo despues de la migracion y ANTES del merge: todas las filas tienen que decir OK.
--   2. Despues del deploy y ANTES de 20261121000002 (el que quita el default): los chequeos 4 y 5
--      son el unico control sobre lo que el default temporal pudo atribuir mal mientras el codigo
--      viejo servia trafico.
--
-- ── Chequeos que CAMBIAN de sentido, a proposito ──
--
--   · El 8 espera que el default temporal ESTE. Despues de correr 20261121000002 pasa a decir
--     FALLA, y esa FALLA es justamente la prueba de que ese archivo se corrio.
--   · El 9 solo significa algo si este verificador se corre JUNTO con la migracion: mira que el
--     backfill no haya pisado `updated_at`. Pasadas unas horas, cualquier edicion normal de una
--     plantilla o un contrato lo pone en FALLA sin que nada este mal. Leerlo con esa salvedad.
--     El 10 es su hermano DURABLE —mira el estado de los triggers, no una fecha— y ese si vale
--     siempre: una FALLA ahi es una migracion que quedo a medias, en cualquier corrida.
--   · Los 4 y 5 CADUCAN con el Incremento 4: desde la primera persona trasladada de empresa, su
--     historia se queda donde ocurrio (spec multiempresa §4 grupo 1) y estos dos darian FALLA
--     sobre datos sanos. En ese momento se QUITAN del verificador, no se tocan los datos.
--
-- Al pie hay una plantilla de acta. Llenarla al correr, con la gramatica de
-- docs/operacion/gramatica-del-acta.md.

with chequeos as (

  -- ── Esquema ────────────────────────────────────────────────────────────
  select 1 as orden,
         'columnas empresa_id creadas (las cinco)' as chequeo,
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id'
             and table_name in ('rrhh_contratos','rrhh_documentos','rrhh_movimientos',
                                'rrhh_contratos_documento','rrhh_plantillas_contrato')) as obtenido,
         5 as esperado,
         'Sin la columna el codigo nuevo no tiene por donde filtrar' as por_que

  union all
  select 2,
         'columnas empresa_id en NOT NULL (las cinco)',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id' and is_nullable = 'NO'
             and table_name in ('rrhh_contratos','rrhh_documentos','rrhh_movimientos',
                                'rrhh_contratos_documento','rrhh_plantillas_contrato')),
         5,
         'Es lo que impide que nazca manana una fila huerfana que nadie ve'

  -- ── Datos: nadie sin empresa, y la empresa correcta ────────────────────
  union all
  select 3,
         'filas sin empresa (suma de las cinco)',
         (select count(*)::int from rrhh_contratos            where empresa_id is null)
       + (select count(*)::int from rrhh_documentos           where empresa_id is null)
       + (select count(*)::int from rrhh_movimientos          where empresa_id is null)
       + (select count(*)::int from rrhh_contratos_documento  where empresa_id is null)
       + (select count(*)::int from rrhh_plantillas_contrato  where empresa_id is null),
         0,
         'Una fila sin empresa no la alcanza ningun filtro: no la ve nadie'

  union all
  -- CADUCA con el Incremento 4: ver la cabecera.
  select 4,
         'filas cuya empresa difiere de la de su employee_id (las tres con persona)',
         (select count(*)::int from rrhh_contratos t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*)::int from rrhh_documentos t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*)::int from rrhh_movimientos t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id),
         0,
         'Una fila atribuida a otra empresa la ve quien no debe y no la ve quien si'

  union all
  -- CADUCA con el Incremento 4: ver la cabecera.
  select 5,
         'documentos de contrato cuya empresa difiere de la de su contrato',
         (select count(*)::int from rrhh_contratos_documento d
            join rrhh_contratos c on c.id = d.contrato_id
           where d.empresa_id is distinct from c.empresa_id),
         0,
         'El documento y su contrato son la misma cosa: separarlos es la fuga H2 por la puerta de atras'

  -- ── Indices ────────────────────────────────────────────────────────────
  union all
  select 6,
         'indices por empresa_id (los cinco)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public'
             and indexname in ('rrhh_contratos_empresa_idx','rrhh_documentos_empresa_idx',
                               'rrhh_movimientos_empresa_idx','rrhh_contratos_documento_empresa_idx',
                               'rrhh_plantillas_contrato_empresa_idx')),
         5,
         'Las consultas del PR 2A filtran por esta columna'

  union all
  select 7,
         'el unico de plantillas es POR EMPRESA, y el global ya no esta',
         (select (case when exists (select 1 from pg_indexes where schemaname='public'
                     and indexname='rrhh_plantillas_contrato_empresa_nombre_uq') then 1 else 0 end)
               + (case when not exists (select 1 from pg_indexes where schemaname='public'
                     and indexname='rrhh_plantillas_contrato_nombre_uq') then 1 else 0 end)),
         2,
         'Con el global, AISA no puede tener su propia plantilla con el mismo nombre que MPL'

  union all
  select 8,
         'el default temporal esta puesto (las cinco) — pasa a FALLA a proposito tras 20261121000002',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id'
             and column_default is not null
             and table_name in ('rrhh_contratos','rrhh_documentos','rrhh_movimientos',
                                'rrhh_contratos_documento','rrhh_plantillas_contrato')),
         5,
         'FALLA aqui + PR 2A sin desplegar = las altas del expediente estan ROTAS: volve a correr 20261121000001, que lo reinstala'

  union all
  -- Solo significa algo si este verificador se corre JUNTO con la migracion: ver la cabecera.
  select 9,
         'el backfill NO piso updated_at (las tres con trigger, ultimos 15 min)',
         (select count(*)::int from rrhh_contratos           where updated_at > now() - interval '15 minutes')
       + (select count(*)::int from rrhh_contratos_documento where updated_at > now() - interval '15 minutes')
       + (select count(*)::int from rrhh_plantillas_contrato where updated_at > now() - interval '15 minutes'),
         0,
         'getPlantillaActiva ordena por updated_at y Catalogos lo muestra: pisarlo hace mentir la bitacora'

  union all
  -- Durable, a diferencia del 9: mira el ESTADO del trigger, no una fecha. Es el equivalente del
  -- chequeo 9 de verificar-20261101-rrhh-ausencias.sql, que a este verificador le faltaba.
  -- La migracion apaga TRES triggers alrededor de sus backfills y los vuelve a encender. En una
  -- corrida entera el DDL es transaccional y no puede quedar ninguno apagado; pegada en el SQL
  -- Editor se puede ejecutar una seleccion parcial, y entonces el sintoma es MUDO: `updated_at`
  -- deja de mantenerse, `getPlantillaActiva` ordena por esa columna y Catalogos la muestra como
  -- «ultima actualizacion». 'O' = habilitado (origin); 'D' = deshabilitado.
  select 10,
         'triggers de updated_at habilitados (contratos, documento de contrato y plantillas)',
         (select count(*)::int from pg_trigger tg
            join pg_class t on t.oid = tg.tgrelid
           where not tg.tgisinternal
             and tg.tgenabled = 'O'
             and ((t.relname = 'rrhh_contratos'           and tg.tgname = 'rrhh_contratos_updated_at')
               or (t.relname = 'rrhh_contratos_documento' and tg.tgname = 'rrhh_contratos_documento_updated_at')
               or (t.relname = 'rrhh_plantillas_contrato' and tg.tgname = 'rrhh_plantillas_contrato_updated_at'))),
         3,
         'Si la migracion quedo a medias con un trigger apagado, updated_at deja de mantenerse y no hay ningun error que avise. Se rehabilitan con alter table ... enable trigger'

  -- ── Informativos ───────────────────────────────────────────────────────
  union all
  select 11, 'INFORMATIVO — contratos', (select count(*)::int from rrhh_contratos), null::int,
         'Cuantas filas quedaron atribuidas en total'
  union all
  select 12, 'INFORMATIVO — documentos del expediente', (select count(*)::int from rrhh_documentos), null::int, ''
  union all
  select 13, 'INFORMATIVO — movimientos', (select count(*)::int from rrhh_movimientos), null::int, ''
  union all
  select 14, 'INFORMATIVO — documentos de contrato', (select count(*)::int from rrhh_contratos_documento), null::int, ''
  union all
  select 15, 'INFORMATIVO — plantillas de contrato', (select count(*)::int from rrhh_plantillas_contrato), null::int,
         'Todas van a la empresa principal: hasta hoy la tabla era global'
  union all
  select 16, 'INFORMATIVO — empresas distintas que aparecen en las cinco',
         (select count(*)::int from (
            select empresa_id from rrhh_contratos
            union select empresa_id from rrhh_documentos
            union select empresa_id from rrhh_movimientos
            union select empresa_id from rrhh_contratos_documento
            union select empresa_id from rrhh_plantillas_contrato) s),
         null::int,
         'Cuenta empresas entre las filas que YA existen. Un 1 NO dice que las demas no tengan empleados: una empresa sin ninguna fila en estas cinco es invisible aca. Eso lo contesta: select count(distinct empresa_id) from employees'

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
--   Corrida 1 (antes del merge)    Fecha: ______  Quien: ______  Commit: ______
--     Resultado: ____ OK de 10, ____ FALLA.  Informativos 11-16: ______________________
--     (La corrida 1 real fue el 2026-11-21 y dio 9 OK de 9: el chequeo 10 lo agrego C-A6 despues.
--      No hay que repetirla por eso — el 10 se lee en la corrida 2.)
--
--   Corrida 2 (tras el deploy, antes de quitar el default)
--                                  Fecha: 2026-11-30  Quien: Jeffrey  Commit: ca31a54
--     Resultado: 10 OK de 10, 0 FALLA.  Chequeos 4, 5 y 10: 0, 0 y 3 — los dos primeros son el
--     unico control sobre la ventana en que el codigo viejo sirvio trafico con el default puesto,
--     y dan cero: en esos nueve dias no se atribuyo mal ni una fila. Informativos 11-16 identicos
--     a los del 2026-11-21 y a los de la mañana del 30 (0 / 1 / 6 / 0 / 1 / 1), o sea que en esa
--     ventana no nacio ninguna fila en las cinco tablas y el default no llego a actuar sobre nada.
--     El chequeo 9 dio 0 (OK) y no FALLA: nadie habia editado una plantilla ni un contrato en los
--     15 minutos previos. Se esperaba que pudiera dar FALLA sin que nada estuviera mal.
--
--   Corrida 3 (tras 20261121000002; el chequeo 8 tiene que decir FALLA)
--                                  Fecha: 2026-11-30  Quien: Jeffrey  Commit: ca31a54
--     Resultado: 9 OK y el 8 en FALLA (obtenido 0, esperado 5), que es exactamente lo que este
--     verificador espera a partir de aqui: esa FALLA es la prueba de que 20261121000002 se corrio.
--     Los demas sin cambios, informativos identicos. Desde este punto un insert sin `empresa_id`
--     en las cinco tablas del expediente vuelve a fallar, que es la garantia que el PR 2A existe
--     para dar.
