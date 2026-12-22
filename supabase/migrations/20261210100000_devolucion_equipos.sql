-- ============================================================
-- Devolución de equipos con firma (parte 3) — tipo de solicitud y borrador de la constancia
-- ============================================================
-- Spec: docs/superpowers/specs/2026-12-10-devolucion-equipos-design.md
--
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, ANTES del deploy del código de la devolución.
-- Después se corre verificar-20261210b-devolucion-equipos.sql (todo tiene que decir OK).
-- PRECONDICIONES: 20261205000000_hoja_equipos.sql (rrhh_solicitud_equipos) y
-- 20261209000000_plantillas_modulo.sql (rrhh_plantillas_documento por empresa) aplicadas.
--
-- Qué hace:
--   · rrhh_solicitud_equipos.tipo — distingue la entrega ('hoja') de la devolución ('devolucion').
--                                   NOT NULL default 'hoja': las filas existentes quedan como hoja.
--                                   CHECK rrhh_solicitud_equipos_tipo_ck e índice (tipo, asset_id).
--   · Siembra                     — versión 1 ACTIVA de `devolucion_equipos` en cada empresa de
--                                   rrhh_empresas que todavía no tenga ninguna versión de ese código.
--
-- DECISIONES DE DISEÑO (no son descuidos):
--  * Esta migración no envía correos ni dispara nada: solo agrega una columna y siembra un texto.
--  * El default 'hoja' hace que el código viejo (que no manda `tipo`) siga insertando hojas sin cambios.
--  * El CHECK se suelta y se vuelve a crear (drop constraint if exists + add) para que re-correr la
--    migración no falle. Con el default puesto no hay filas fuera de ('hoja','devolucion'), así que
--    agregarlo no puede fallar por datos existentes.
--  * La siembra solo inserta donde la empresa NO tiene ninguna fila de `devolucion_equipos`: si un admin
--    ya cargó un texto (o una versión posterior), re-correr no lo toca ni crea una segunda versión 1.
--    Como en ese caso no se inserta nada, tampoco puede chocar con el índice único de una sola activa por
--    (empresa_id, codigo) ni con el único (empresa_id, codigo, version). No se tocan UPDATE ni DELETE, así
--    que el trigger de inmutabilidad no interviene.
--  * El texto sembrado es un BORRADOR: su primer párrafo lo dice, y Legal lo revisa antes de usarse. El
--    título y las líneas de firma NO van en el texto: los pone el PDF. Solo usa marcadores válidos
--    (fecha, persona_nombre, empresa_nombre, equipos, encargado_nombre), con {{equipos}} una sola vez y
--    solo en su párrafo.
--  * Una empresa creada DESPUÉS de esta migración no tiene texto de la constancia hasta que un admin o
--    gestor lo cargue en RRHH → Plantillas.

begin;

-- ── 1. Tipo de la solicitud: hoja (entrega) o devolución ───────────────────
alter table rrhh_solicitud_equipos
  add column if not exists tipo text not null default 'hoja';

alter table rrhh_solicitud_equipos
  drop constraint if exists rrhh_solicitud_equipos_tipo_ck;
alter table rrhh_solicitud_equipos
  add constraint rrhh_solicitud_equipos_tipo_ck check (tipo in ('hoja', 'devolucion'));

create index if not exists rrhh_solicitud_equipos_tipo_asset_idx
  on rrhh_solicitud_equipos (tipo, asset_id);

-- ── 2. Siembra: versión 1 de la constancia de devolución, por empresa ──────
insert into rrhh_plantillas_documento (empresa_id, codigo, version, titulo, texto, activa)
select e.id,
       'devolucion_equipos',
       1,
       'Constancia de devolución de equipos',
       $texto$**BORRADOR — a revisar por Legal antes de usarse**

Fecha: {{fecha}}

Yo, {{persona_nombre}}, hago constar que he devuelto al departamento de Tecnología (IT) de **{{empresa_nombre}}**, en la fecha indicada, los siguientes equipos que se me habían asignado:

{{equipos}}

El departamento de Tecnología (IT) recibió los equipos para su revisión, a cargo de {{encargado_nombre}}.

Entiendo que esta constancia acredita la entrega de los equipos, pero no me libera por sí sola de la responsabilidad por los daños que se encuentren después de la revisión.$texto$,
       true
  from rrhh_empresas e
 where not exists (
   select 1 from rrhh_plantillas_documento x
    where x.empresa_id = e.id and x.codigo = 'devolucion_equipos'
 );

commit;
