-- ============================================================
-- RRHH — onboarding con soportes: datos que anota la persona del proceso, derivadas de RRHH y
-- pasos de RRHH que se cumplen con un documento
-- ============================================================
--
-- ============================================================
-- ORDEN DE DESPLIEGUE — LEER ANTES DE CORRER
-- Si 20261222000000_rrhh_onboarding_contrato_derivado.sql ya corrio, NO volver a correr esta: devolveria
-- `contrato_firmado` a firma/declarativa.
-- Corre ANTES de desplegar el código de la reforma (PR 182 en adelante): el código nuevo lee estas
-- columnas (`dato_requerido`, `valor`). Si el código sale primero, PostgREST falla con 42703 y se
-- caen la lista de procesos, las fichas, el detalle y las páginas de IT. Esta migración solo AGREGA
-- columnas y relaja restricciones, y el código viejo no las lee: correrla antes es seguro.
-- Orden: esta migración y su verificador, luego el merge/deploy del código.
-- Ventana entre ambos: un proceso creado en ese lapso recibe `expediente_completo` como paso derivado
-- de RRHH que el código viejo reporta «no comprobable»; solo bloquea el cierre de ese proceso hasta
-- que llegue el código.
-- ============================================================
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase. Reverso: reverso-20261216-rrhh-onboarding-soportes.sql.
--
-- Hasta hoy los cinco pasos del carril RRHH del onboarding eran 'declarativa' (una casilla que se marca
-- a mano) y una tarea 'derivada' solo podía ser del carril IT. Esta migración cambia tres cosas:
--
--   1. dato_requerido (plantilla y tarea): un dato que la tarea exige junto con el documento.
--      '' = ninguno; 'num_ihss' y 'num_rap' = el número de afiliación. Lo valida el código al subir el
--      documento (Task 4); acá solo se limita el vocabulario con un CHECK.
--      valor (solo en la tarea): lo que IT anota al cumplir la tarea (la cuenta de correo creada, la
--      lista de accesos). '' = nada anotado. Nullable no: el default '' hace de «sin dato».
--
--   2. Se sueltan rrhh_plantilla_derivada_es_de_it y rrhh_tarea_derivada_es_de_it. Decían que una
--      tarea 'derivada' solo existe en el carril 'it' porque «la realidad consultable vive en las
--      tablas de IT Manager». Deja de ser cierto: `expediente_completo` es del carril RRHH y se
--      comprueba contra la ficha de la persona. NO se recrean: `carril` ya está acotado a
--      ('rrhh','it') por su propio CHECK, así que cualquier otra versión del CHECK sería una
--      tautología. El reverso las restaura tal cual estaban.
--
--   3. Se resiembran cuatro de los cinco pasos de RRHH del onboarding (`on conflict (tipo_proceso,
--      clave) do update`; solo cambian las columnas que definen CÓMO se cumple el paso, no el título,
--      la descripción, el orden ni los indicadores que RRHH haya ajustado a mano):
--        expediente_completo → 'derivada'  (se comprueba contra la ficha; sin marca a mano)
--        contrato_firmado    → 'firma'     (tipo_documento = 'contrato')
--        alta_ihss           → 'subida'    (tipo_documento = 'carnet_ihss', dato_requerido = 'num_ihss')
--        alta_rap            → 'subida'    (tipo_documento = 'constancia', dato_requerido = 'num_rap')
--        induccion           → no se toca: se queda 'declarativa'.
--      Solo afecta a procesos NUEVOS: la checklist se copia al crear el proceso, y las tareas de
--      procesos ya abiertos conservan su clase.
--
-- DECISIÓN: `contrato_firmado` y la plantilla de firma.
--   Una plantilla de clase 'firma' tiene que decir qué PDF se firma (CHECK
--   rrhh_plantilla_firma_exige_plantilla, de 20261204000001). Esta migración no sube PDFs, así que
--   busca la plantilla activa de `rrhh_plantillas_firma` cuyo nombre contenga «contrato» (la más
--   reciente) y la usa. Si todavía no hay ninguna, `contrato_firmado` se queda 'declarativa' —la
--   casilla que ya tenía— en vez de dejar la plantilla incoherente. Al subir el PDF del contrato
--   basta con volver a correr esta migración (es idempotente) y el paso pasa a 'firma'. Si RRHH ya
--   le puso su propia plantilla a la tarea, se respeta: no se pisa.
--
-- Los CHECK nuevos no rompen filas existentes: todas tienen dato_requerido = '' (el default).
--
-- Fuera de alcance a propósito: no se sube ningún PDF, no se toca ninguna tarea de proceso ya creada
-- y no se hace nada con producción desde acá.

begin;

-- ── 1. Dato que pide la tarea y dato que anota IT ──────────────────────────
alter table rrhh_plantilla_tareas
  add column if not exists dato_requerido text not null default '';

alter table rrhh_proceso_tareas
  add column if not exists dato_requerido text not null default '';

alter table rrhh_proceso_tareas
  add column if not exists valor text not null default '';

alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_dato_requerido_valido;
alter table rrhh_plantilla_tareas
  add constraint rrhh_plantilla_dato_requerido_valido
  check (dato_requerido in ('', 'num_ihss', 'num_rap'));

alter table rrhh_proceso_tareas
  drop constraint if exists rrhh_tarea_dato_requerido_valido;
alter table rrhh_proceso_tareas
  add constraint rrhh_tarea_dato_requerido_valido
  check (dato_requerido in ('', 'num_ihss', 'num_rap'));

-- ── 2. Las derivadas ya no son solo del carril IT ──────────────────────────
alter table rrhh_plantilla_tareas
  drop constraint if exists rrhh_plantilla_derivada_es_de_it;

alter table rrhh_proceso_tareas
  drop constraint if exists rrhh_tarea_derivada_es_de_it;

-- ── 3. Resiembra de los pasos de RRHH del onboarding ───────────────────────
-- Los valores de orden, obligatoria, bloquea_cierre, titulo y descripcion son los del seed de
-- 20260823000000_rrhh_procesos.sql. En el `do update` NO se vuelven a escribir.
insert into rrhh_plantilla_tareas
  (tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre,
   ticket_type, tipo_documento, dato_requerido, plantilla_firma_id)
select v.tipo_proceso, v.carril,
       -- contrato_firmado solo pasa a 'firma' si hay plantilla que firmar.
       case when v.clave = 'contrato_firmado' and f.id is null then 'declarativa' else v.clase end,
       v.clave, v.titulo, v.descripcion, v.orden, v.obligatoria, v.bloquea_cierre,
       '',
       case when v.clave = 'contrato_firmado' and f.id is null then '' else v.tipo_documento end,
       v.dato_requerido,
       case when v.clave = 'contrato_firmado' then f.id else null end
  from (values
    ('onboarding', 'rrhh', 'derivada', 'expediente_completo', 'Expediente completo',
       'Identidad, RTN, datos bancarios y contacto de emergencia cargados.',
       40, true, false, '', ''),
    ('onboarding', 'rrhh', 'firma',    'contrato_firmado',    'Contrato firmado',
       'Contrato laboral firmado por las dos partes y archivado en el expediente.',
       10, true, false, 'contrato', ''),
    ('onboarding', 'rrhh', 'subida',   'alta_ihss',           'Alta en IHSS',
       'Afiliación al Instituto Hondureño de Seguridad Social.',
       20, true, false, 'carnet_ihss', 'num_ihss'),
    ('onboarding', 'rrhh', 'subida',   'alta_rap',            'Alta en RAP',
       'Afiliación al Régimen de Aportaciones Privadas.',
       30, true, false, 'constancia', 'num_rap')
  ) as v(tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre,
         tipo_documento, dato_requerido)
  left join lateral (
    select id from rrhh_plantillas_firma
     where activa and nombre ilike '%contrato%'
     order by created_at desc
     limit 1
  ) f on true
on conflict (tipo_proceso, clave) do update
  -- clase, tipo_documento y plantilla_firma_id salen de UNA sola condición, para que la fila quede
  -- siempre coherente: en contrato_firmado, la plantilla final (la que RRHH ya tenía puesta, o si no
  -- la nueva) decide. Con plantilla => 'firma' + 'contrato'; sin plantilla => 'declarativa' + '' + null.
  set clase              = case
                             when excluded.clave = 'contrato_firmado'
                               then case when coalesce(rrhh_plantilla_tareas.plantilla_firma_id, excluded.plantilla_firma_id) is not null
                                         then 'firma' else 'declarativa' end
                             else excluded.clase
                           end,
      tipo_documento     = case
                             when excluded.clave = 'contrato_firmado'
                               then case when coalesce(rrhh_plantilla_tareas.plantilla_firma_id, excluded.plantilla_firma_id) is not null
                                         then 'contrato' else '' end
                             else excluded.tipo_documento
                           end,
      dato_requerido     = excluded.dato_requerido,
      ticket_type        = '',
      plantilla_firma_id = case
                             when excluded.clave = 'contrato_firmado'
                               then coalesce(rrhh_plantilla_tareas.plantilla_firma_id, excluded.plantilla_firma_id)
                             else null
                           end;

commit;

-- Para comprobar a ojo después de correrla (el verificador hace lo mismo con números):
--   select clave, clase, tipo_documento, dato_requerido, plantilla_firma_id
--     from rrhh_plantilla_tareas
--    where tipo_proceso = 'onboarding' and carril = 'rrhh' order by orden;
