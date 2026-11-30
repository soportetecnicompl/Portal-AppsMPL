-- ============================================================
-- Multiempresa — Incremento 3, PR 2B post-merge: quitar el default temporal de empresa_id
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, DESPUÉS de que el código del PR 2B
-- esté desplegado en producción — nunca antes ni junto con esa migración/ese deploy.
--
-- ── QUÉ SIGNIFICA «EL PR 2B DESPLEGADO», QUE NO ES LO QUE PARECE ──
--
-- «PR 2B» son las CUATRO tareas C-B1..C-B4, no el merge que trae esta migración. C-B1 pone la
-- columna y migra la analítica; las 33 consultas de las cinco tablas las migran C-B2 (20) y C-B3
-- (13), y los SEIS sitios que ESCRIBEN —desempeno-actions.ts (3), autoevaluacion-actions.ts (1),
-- procesos-actions.ts (2)— siguen, tras el merge de C-B1, exactamente como estaban: sin mandar
-- `empresa_id` en el insert. O sea que el día del merge de C-B1 la respuesta honesta a «¿está
-- desplegado el PR 2B?» es NO.
--
-- La precondición concreta, sin interpretación: **C-B2 y C-B3 desplegadas**. Antes de eso, correr
-- este archivo deja al grupo entero sin poder crear evaluaciones, respuestas de autoevaluación,
-- amonestaciones, procesos ni tareas, exactamente como pasó el 2026-11-21 con el gemelo del PR 2A.
-- Si tenés que comprobarlo en vez de creerlo: `grep -n empresa_id lib/rrhh/desempeno-actions.ts
-- lib/rrhh/autoevaluacion-actions.ts lib/rrhh/procesos-actions.ts` — mientras ahí no aparezca la
-- columna en los inserts, este archivo NO va.
--
-- 20261130000000 (paso 7) le puso a las cinco tablas de desempeño y procesos un DEFAULT de
-- `empresa_id` igual a la empresa principal. Existió por una sola razón: esa migración corre ANTES
-- del merge, así que entre su `set not null` y el deploy del código nuevo, el que sirve tráfico es
-- el código VIEJO —que no escribe `empresa_id` en ninguna de las cinco— y toda evaluación nueva,
-- toda respuesta de autoevaluación, toda amonestación, todo proceso de alta o baja y toda tarea de
-- checklist fallaría con `null value in column "empresa_id" violates not-null constraint`. El
-- default hace que esa ventana no exista.
--
-- Acá se quita, en el mismo momento exacto en que deja de hacer falta: el código nuevo ya es el
-- único sirviendo tráfico. A partir de este punto un insert sin `empresa_id` vuelve a fallar, que
-- es la garantía que el PR existe para dar: la empresa la decide `clienteConAmbito` (que la pone
-- en cada insert), nunca un default de la base. Dejarlo puesto sería dejar abierta para siempre la
-- puerta que el NOT NULL vino a cerrar: una consulta nueva que se olvide de la empresa no
-- fallaría, escribiría en la principal en silencio.
--
-- ── El paso de control, que no es opcional ──
--
-- Antes de correrla: correr verificar-20261130-rrhh-desempeno-procesos.sql OTRA VEZ, DESPUÉS del
-- deploy y ANTES de esta migración. Durante la ventana en que el código viejo sirvió tráfico, el
-- default pudo atribuir a la empresa principal filas de empleados de OTRA empresa. Los chequeos
-- 4, 5 y 6 de ese verificador —la fila contra la empresa de su persona, la respuesta contra la de
-- su evaluación y la tarea contra la de su proceso— son el único control sobre eso. Si dan FALLA,
-- corregir esas filas antes de seguir, MIENTRAS NADIE SE HAYA TRASLADADO de empresa. Desde la
-- primera persona trasladada (Incremento 4) esos tres chequeos caducan y darían FALLA sobre datos
-- sanos, porque la historia se queda en la empresa donde ocurrió: ahí se QUITAN del verificador,
-- no se tocan los datos.
--
-- Y el chequeo 8 del verificador se da vuelta a propósito: antes de esta migración espera que el
-- default ESTÉ (OK), y después de correrla pasa a decir FALLA. Es lo correcto: su «FALLA» de
-- aquí en adelante es la prueba de que este archivo se corrió.
--
-- `drop default` sobre una columna que no tiene default es un no-op silencioso en Postgres, así
-- que correrla DOS veces es seguro. Pero NO es segura sin haber corrido la primera: si la columna
-- `empresa_id` no existe (20261130000000 no corrió), el `alter table` aborta con `column
-- "empresa_id" of relation ... does not exist`, y por estar todo en una transacción no deja nada
-- a medias.

-- ============================================================
-- FRENO DELIBERADO — leer esto antes de correr
-- ============================================================
-- El freno NO nace de un susto de este PR: nace de lo que pasó en el PR 2A. El 2026-11-21 su
-- archivo gemelo (20261121000002) se corrió por error, el mismo día que la migración de ida y con
-- el código del PR todavía sin escribir. El efecto fue inmediato y silencioso: con `empresa_id` en
-- NOT NULL y sin default, el código VIEJO dejó de poder dar de alta nada del expediente. Se
-- detectó porque el chequeo 8 del verificador dijo FALLA, y se reparó volviendo a correr la de ida,
-- que reinstala el default.
--
-- Nada se perdió, pero la ventana existió, y la única razón por la que ese archivo no tenía freno
-- es que todavía no se sabía que hacía falta. Acá se sabe, así que el freno viene de fábrica: este
-- archivo NO corre solo. Hay que declarar explícitamente que el PR 2B ya está desplegado,
-- descomentando la línea de abajo y corriéndola JUNTO con el resto del archivo.
--
-- No lo descomentes para «probar». Si las escrituras todavía no mandan `empresa_id` —o sea, si
-- C-B2 y C-B3 no están desplegadas—, correr esto rompe las altas de desempeño y de procesos para
-- todo el mundo hasta que alguien lo note. «Ya mergeamos el PR» no es la condición; «los inserts
-- ya mandan la columna» sí.
--
-- La línea va DENTRO de la transacción y es `set local` a propósito: así el permiso dura esta
-- corrida y nada más. Fuera del `begin`, un `set local` no tiene efecto y el freno seguiría
-- negándose — comprobado.

begin;

-- ↓↓↓ DESCOMENTAR SOLO SI EL PR 2B YA ESTÁ DESPLEGADO ↓↓↓
-- set local app.pr2b_desplegado = 'si';

do $$
begin
  if current_setting('app.pr2b_desplegado', true) is distinct from 'si' then
    raise exception
      E'Este archivo va cuando C-B2 y C-B3 esten DESPLEGADAS (las 33 consultas con clienteConAmbito), no el dia del merge de C-B1.\nSi los seis sitios de escritura ya mandan empresa_id en el insert, descomenta la linea `set local app.pr2b_desplegado` del encabezado y corre todo junto.\nSi NO lo esta, no corras esto: dejaria sin poder dar de alta evaluaciones, respuestas de autoevaluacion, amonestaciones, procesos ni tareas hasta que se reponga el default con 20261130000000.';
  end if;
end $$;

alter table rrhh_evaluaciones          alter column empresa_id drop default;
alter table rrhh_evaluacion_respuestas alter column empresa_id drop default;
alter table rrhh_amonestaciones        alter column empresa_id drop default;
alter table rrhh_procesos              alter column empresa_id drop default;
alter table rrhh_proceso_tareas        alter column empresa_id drop default;

commit;
