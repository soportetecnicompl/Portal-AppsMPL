-- ============================================================
-- Verificador de 20261130000000_rrhh_desempeno_procesos_empresa.sql (PR 2B)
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
--   2. ANTES de 20261130000001 (el que quita el default), que va cuando C-B2 y C-B3 esten
--      desplegadas y NO el dia del merge de C-B1: los chequeos 4, 5 y 6 son el unico control sobre
--      lo que el default temporal pudo atribuir mal mientras el codigo viejo escribia sin
--      `empresa_id`. El 11 mira el vinculo con los documentos del PR 2A, que no depende del
--      default sino del llamador; se lee con el informativo 19 al lado, que es su denominador.
--
--      OJO con la ventana: dura desde el deploy de C-B1 hasta el de C-B3, no hasta el deploy de
--      C-B1. Correr esta corrida 2 el dia del merge mide un solo dia de esa ventana; conviene
--      repetirla antes de cada paso, y obligatoriamente antes de 20261130000001.
--
-- ── Chequeos que CAMBIAN de sentido, a proposito ──
--
--   · El 8 espera que el default temporal ESTE. Despues de correr 20261130000001 pasa a decir
--     FALLA, y esa FALLA es justamente la prueba de que ese archivo se corrio.
--   · El 9 solo significa algo si este verificador se corre JUNTO con la migracion: mira que el
--     backfill no haya pisado `updated_at` en las DOS tablas que tienen trigger. Pasadas unas
--     horas, cualquier edicion normal de un proceso o de una tarea lo pone en FALLA sin que nada
--     este mal. Leerlo con esa salvedad.
--     El 10 es su hermano DURABLE —mira el estado de los triggers, no una fecha— y ese si vale
--     siempre: una FALLA ahi es una migracion que quedo a medias, en cualquier corrida.
--   · Los 4, 5 y 6 CADUCAN con el Incremento 4: desde la primera persona trasladada de empresa, su
--     historia se queda donde ocurrio (spec multiempresa §4 grupo 1) y estos tres darian FALLA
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
             and table_name in ('rrhh_evaluaciones','rrhh_evaluacion_respuestas','rrhh_amonestaciones',
                                'rrhh_procesos','rrhh_proceso_tareas')) as obtenido,
         5 as esperado,
         'Sin la columna el codigo nuevo no tiene por donde filtrar' as por_que

  union all
  select 2,
         'columnas empresa_id en NOT NULL (las cinco)',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id' and is_nullable = 'NO'
             and table_name in ('rrhh_evaluaciones','rrhh_evaluacion_respuestas','rrhh_amonestaciones',
                                'rrhh_procesos','rrhh_proceso_tareas')),
         5,
         'Es lo que impide que nazca manana una fila huerfana que nadie ve'

  -- ── Datos: nadie sin empresa, y la empresa correcta ────────────────────
  union all
  select 3,
         'filas sin empresa (suma de las cinco)',
         (select count(*)::int from rrhh_evaluaciones          where empresa_id is null)
       + (select count(*)::int from rrhh_evaluacion_respuestas where empresa_id is null)
       + (select count(*)::int from rrhh_amonestaciones        where empresa_id is null)
       + (select count(*)::int from rrhh_procesos              where empresa_id is null)
       + (select count(*)::int from rrhh_proceso_tareas        where empresa_id is null),
         0,
         'Una fila sin empresa no la alcanza ningun filtro: no la ve nadie'

  union all
  -- CADUCA con el Incremento 4: ver la cabecera.
  select 4,
         'filas cuya empresa difiere de la de su employee_id (las tres con persona)',
         (select count(*)::int from rrhh_evaluaciones t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*)::int from rrhh_amonestaciones t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id)
       + (select count(*)::int from rrhh_procesos t
            join employees e on e.id = t.employee_id
           where t.empresa_id is distinct from e.empresa_id),
         0,
         'Una fila atribuida a otra empresa la ve quien no debe y no la ve quien si'

  union all
  -- CADUCA con el Incremento 4: ver la cabecera.
  select 5,
         'respuestas cuya empresa difiere de la de su evaluacion o de la persona evaluada',
         -- Contra la persona TAMBIEN, no solo contra la evaluacion: con el default puesto, padre e hija
         -- caen juntos en la principal y comparadas solo entre si "coinciden" aunque la persona sea de
         -- otra empresa (ver la consulta de revision de reverso-20261130000001).
         (select count(*)::int from rrhh_evaluacion_respuestas r
            join rrhh_evaluaciones ev on ev.id = r.evaluacion_id
            join employees e on e.id = ev.employee_id
           where r.empresa_id is distinct from ev.empresa_id
              or r.empresa_id is distinct from e.empresa_id),
         0,
         'La respuesta y su evaluacion son la misma cosa: separarlas es la fuga H2 por la puerta de atras'

  union all
  -- CADUCA con el Incremento 4: ver la cabecera.
  select 6,
         'tareas cuya empresa difiere de la de su proceso o de la persona del proceso',
         (select count(*)::int from rrhh_proceso_tareas ta
            join rrhh_procesos p on p.id = ta.proceso_id
            join employees e on e.id = p.employee_id
           where ta.empresa_id is distinct from p.empresa_id
              or ta.empresa_id is distinct from e.empresa_id),
         0,
         'Una tarea de checklist separada de su proceso la ve quien no debe'

  -- ── Indices ────────────────────────────────────────────────────────────
  union all
  select 7,
         'indices por empresa_id (los cinco)',
         (select count(*)::int from pg_indexes
           where schemaname = 'public'
             and indexname in ('rrhh_evaluaciones_empresa_idx','rrhh_evaluacion_respuestas_empresa_idx',
                               'rrhh_amonestaciones_empresa_idx','rrhh_procesos_empresa_idx',
                               'rrhh_proceso_tareas_empresa_idx')),
         5,
         'Las consultas de C-B2 y C-B3 filtran por esta columna'

  union all
  select 8,
         'el default temporal esta puesto (las cinco) — pasa a FALLA a proposito tras 20261130000001',
         (select count(*)::int from information_schema.columns
           where table_schema = 'public' and column_name = 'empresa_id'
             and column_default is not null
             and table_name in ('rrhh_evaluaciones','rrhh_evaluacion_respuestas','rrhh_amonestaciones',
                                'rrhh_procesos','rrhh_proceso_tareas')),
         5,
         'FALLA aqui + PR 2B sin desplegar = las altas de desempeno y procesos estan ROTAS: volve a correr 20261130000000, que lo reinstala'

  union all
  -- Solo significa algo si este verificador se corre JUNTO con la migracion: ver la cabecera.
  select 9,
         'el backfill NO piso updated_at (las dos con trigger, ultimos 15 min)',
         (select count(*)::int from rrhh_procesos       where updated_at > now() - interval '15 minutes')
       + (select count(*)::int from rrhh_proceso_tareas where updated_at > now() - interval '15 minutes'),
         0,
         'La pantalla de procesos ordena y muestra por fecha: pisarla hace mentir la bitacora'

  union all
  -- Durable, a diferencia del 9: mira el ESTADO del trigger, no una fecha. En el PR 2A este
  -- chequeo no existia y hubo que agregarlo despues (C-A6); aca viene desde el principio.
  -- La migracion apaga DOS triggers alrededor de sus backfills y los vuelve a encender. En una
  -- corrida entera el DDL es transaccional y no puede quedar ninguno apagado; pegada en el SQL
  -- Editor se puede ejecutar una seleccion parcial, y entonces el sintoma es MUDO: `updated_at`
  -- deja de mantenerse y nada avisa. 'O' = habilitado (origin); 'D' = deshabilitado.
  select 10,
         'triggers de updated_at habilitados (procesos y sus tareas)',
         (select count(*)::int from pg_trigger tg
            join pg_class t on t.oid = tg.tgrelid
           where not tg.tgisinternal
             and tg.tgenabled = 'O'
             and ((t.relname = 'rrhh_procesos'       and tg.tgname = 'rrhh_procesos_updated_at')
               or (t.relname = 'rrhh_proceso_tareas' and tg.tgname = 'rrhh_proceso_tareas_updated_at'))),
         2,
         'Si la migracion quedo a medias con un trigger apagado, updated_at deja de mantenerse y no hay ningun error que avise. Se rehabilitan con alter table ... enable trigger'

  union all
  -- Los TRES vinculos que cruzan de PR, y que ningun otro chequeo mira:
  --
  --   rrhh_evaluaciones.documento_id   -> rrhh_documentos  (empresa_id desde el PR 2A)
  --   rrhh_amonestaciones.documento_id -> rrhh_documentos  (idem)
  --   rrhh_proceso_tareas.ticket_id    -> tickets          (empresa_id desde el Incremento 2)
  --
  -- Una constancia de amonestacion atribuida a otra empresa la ve quien no debe: es la misma fuga
  -- H2 por la puerta de atras que miran los chequeos 5 y 6, pero entre PRs distintos.
  --
  -- Los dos de documento NO son imposibles por construccion, a diferencia de la respuesta y de la
  -- tarea: `documentoId` llega desde el llamador (lib/rrhh/desempeno-actions.ts:335), no se deriva
  -- de la persona. Hoy dan 0 porque el documento y la amonestacion nacen del mismo flujo; validarlo
  -- contra el ambito es trabajo de C-B2, y este chequeo es lo que avisa si no se hizo.
  --
  -- El del ticket si lo es hoy —`insertarEnEmpresa('tickets', proceso.empresaId, …)` en
  -- procesos-actions.ts:207 usa la empresa de la persona, que es la misma que el backfill le puso a
  -- la tarea— y se mira igual: lo que sostiene esa igualdad es una linea de codigo, no la base.
  -- OJO: los tres sumandos son JOINs sobre columnas que admiten null (`documento_id` en dos tablas,
  -- `ticket_id` en la tercera). Si ninguna fila tiene el vinculo puesto, los tres JOINs no producen
  -- filas, la suma da 0 y este chequeo imprime un OK IDENTICO al de cien filas vinculadas y sanas.
  -- Por eso el informativo 19 cuenta cuantas filas entran de verdad a los tres JOINs: un 11 en OK
  -- con un 19 en cero no es una verificacion, es un chequeo que no miro nada. Anotar los dos juntos.
  select 11,
         'filas que cuelgan de una fila de OTRA empresa (documentos del PR 2A, tickets del Incremento 2)',
         (select count(*)::int from rrhh_evaluaciones t
            join rrhh_documentos d on d.id = t.documento_id
           where t.empresa_id is distinct from d.empresa_id)
       + (select count(*)::int from rrhh_amonestaciones t
            join rrhh_documentos d on d.id = t.documento_id
           where t.empresa_id is distinct from d.empresa_id)
       + (select count(*)::int from rrhh_proceso_tareas t
            join tickets k on k.id = t.ticket_id
           where t.empresa_id is distinct from k.empresa_id),
         0,
         'La constancia de una amonestacion, o el ticket de una tarea, los ve quien no debe si quedaron en otra empresa'

  -- ── Informativos ───────────────────────────────────────────────────────
  union all
  select 12, 'INFORMATIVO — evaluaciones', (select count(*)::int from rrhh_evaluaciones), null::int,
         'Cuantas filas quedaron atribuidas en total'
  union all
  select 13, 'INFORMATIVO — respuestas de evaluacion', (select count(*)::int from rrhh_evaluacion_respuestas), null::int, ''
  union all
  select 14, 'INFORMATIVO — amonestaciones', (select count(*)::int from rrhh_amonestaciones), null::int, ''
  union all
  select 15, 'INFORMATIVO — procesos', (select count(*)::int from rrhh_procesos), null::int, ''
  union all
  select 16, 'INFORMATIVO — tareas de proceso', (select count(*)::int from rrhh_proceso_tareas), null::int, ''
  union all
  select 17, 'INFORMATIVO — empresas distintas que aparecen en las cinco',
         (select count(*)::int from (
            select empresa_id from rrhh_evaluaciones
            union select empresa_id from rrhh_evaluacion_respuestas
            union select empresa_id from rrhh_amonestaciones
            union select empresa_id from rrhh_procesos
            union select empresa_id from rrhh_proceso_tareas) s),
         null::int,
         'Cuenta empresas entre las filas que YA existen. Un 1 NO dice que las demas no tengan empleados: una empresa sin ninguna fila en estas cinco es invisible aca, y es la que peor se atribuiria. Eso lo contesta: select count(distinct empresa_id) from employees'
  union all
  -- Las dos tablas que este PR NO toca y que son catalogos globales: ver la cabecera de la
  -- migracion. El numero no bloquea, pero si alguna vez da mas de 1 empresa usando el portal,
  -- conviene releer esa decision.
  select 18, 'INFORMATIVO — competencias generales (unicas en TODO el grupo, sin empresa)',
         (select count(*)::int from rrhh_competencias where puesto_id is null), null::int,
         'rrhh_competencias y rrhh_plantilla_tareas siguen globales: su nombre no se puede repetir entre empresas'

  union all
  -- El denominador del chequeo 11, sin el cual su OK no se puede leer: cuantas filas tienen de
  -- verdad el vinculo puesto y por lo tanto ENTRAN a los tres JOINs. Si esto da 0, el 11 paso en
  -- vacio. En la corrida 1 (2026-11-30) el acta ya no pudo contestar esta pregunta con la salida
  -- que tenia; desde aca si.
  select 19, 'INFORMATIVO — filas que ENTRAN a los tres JOINs del chequeo 11 (su denominador)',
         (select count(*)::int from rrhh_evaluaciones   where documento_id is not null)
       + (select count(*)::int from rrhh_amonestaciones where documento_id is not null)
       + (select count(*)::int from rrhh_proceso_tareas where ticket_id   is not null),
         null::int,
         'Un chequeo 11 en OK con este informativo en 0 no verifico nada: no habia ninguna fila vinculada que mirar'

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
--     Resultado: ____ OK de 11, ____ FALLA.  Informativos 12-19: ______________________
--
--   Corrida 2 (tras el deploy, antes de quitar el default)
--                                  Fecha: ______  Quien: ______  Commit: ______
--     Resultado: ____ OK de 11, ____ FALLA.  Chequeos 4, 5, 6, 10 y 11 (el 11, con el informativo
--     19 al lado: sin el, su OK no se puede leer): ______________________
--
--   Corrida 3 (tras 20261130000001; el chequeo 8 tiene que decir FALLA)
--                                  Fecha: ______  Quien: ______  Commit: ______
--     Resultado: ______________________
