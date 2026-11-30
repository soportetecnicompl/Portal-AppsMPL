-- ============================================================
-- Multiempresa — Incremento 3, PR 2A post-merge: quitar el default temporal de empresa_id
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase, DESPUÉS de que el código del PR 2A
-- esté desplegado en producción — nunca antes ni junto con esa migración/ese deploy.
--
-- ── CORRIÓ EL 2026-11-30 ──
--
-- Con el PR 2A ya mergeado (`ca31a54`) y su deployment de producción completado. Control previo:
-- el verificador dio 10 OK de 10 con los chequeos 4 y 5 en cero; después, su chequeo 8 pasó a
-- FALLA, que es la prueba de esta corrida. Desde ese día `ROLLBACK.md` tiene TRES trampas: volver
-- a un commit anterior a `ca31a54` exige volver a correr 20261121000001, que repone el default.
-- Correrla otra vez es un no-op; lo que no hay que hacer es quitarle el freno.
--
-- 20261121000001 (paso 7) le puso a las cinco tablas del expediente un DEFAULT de `empresa_id`
-- igual a la empresa principal. Existió por una sola razón: esa migración corre ANTES del merge,
-- así que entre su `set not null` y el deploy del código nuevo, el que sirve tráfico es el código
-- VIEJO —que no escribe `empresa_id` en ninguna de las cinco— y toda alta de contrato, de
-- documento del expediente, de movimiento, de documento de contrato y de plantilla fallaría con
-- `null value in column "empresa_id" violates not-null constraint`. El default hace que esa
-- ventana no exista.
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
-- Antes de correrla: correr verificar-20261121-rrhh-expediente.sql OTRA VEZ, DESPUÉS del deploy y
-- ANTES de esta migración. Durante la ventana en que el código viejo sirvió tráfico, el default
-- pudo atribuir a la empresa principal filas de empleados de OTRA empresa. Los chequeos 4 y 5 de
-- ese verificador —la fila contra la empresa de su persona, y el documento de contrato contra la de
-- su contrato— son el único control sobre eso. (Decían «3 y 4»: las descripciones eran las
-- correctas y los números no. El 3 es «filas sin empresa», que es otra cosa.) Si dan FALLA, corregir esas filas antes de seguir,
-- MIENTRAS NADIE SE HAYA TRASLADADO de empresa. Desde la primera persona trasladada (Incremento 4)
-- esos dos chequeos caducan y darían FALLA sobre datos sanos, porque la historia se queda en la
-- empresa donde ocurrió: ahí se QUITAN del verificador, no se tocan los datos.
--
-- Y el chequeo 8 del verificador se da vuelta a propósito: antes de esta migración espera que el
-- default ESTÉ (OK), y después de correrla pasa a decir FALLA. Es lo correcto: su «FALLA» de
-- aquí en adelante es la prueba de que este archivo se corrió.
--
-- `drop default` sobre una columna que no tiene default es un no-op silencioso en Postgres, así
-- que correrla DOS veces es seguro. Pero NO es segura sin haber corrido la primera: si la columna
-- `empresa_id` no existe (20261121000001 no corrió), el `alter table` aborta con `column
-- "empresa_id" of relation ... does not exist`, y por estar todo en una transacción no deja nada
-- a medias.

-- ============================================================
-- FRENO DELIBERADO — leer esto antes de correr
-- ============================================================
-- El 2026-11-21 este archivo se corrió por error, el mismo día que 20261121000001 y con el código
-- del PR 2A todavía sin escribir. El efecto fue inmediato y silencioso: con `empresa_id` en NOT
-- NULL y sin default, el código VIEJO —que no escribe esa columna— dejó de poder dar de alta un
-- contrato, un documento del expediente, un movimiento, un documento de contrato o una plantilla.
-- Se detectó porque el chequeo 8 del verificador dijo FALLA, y se reparó volviendo a correr
-- 20261121000001, que reinstala el default.
--
-- Nada se perdió, pero la ventana existió. Por eso ahora hay un freno: este archivo NO corre
-- solo. Hay que declarar explícitamente que el PR 2A ya está desplegado, descomentando la línea
-- de abajo y corriéndola JUNTO con el resto del archivo.
--
-- No lo descomentes para «probar». Si el código nuevo no está sirviendo tráfico todavía, correr
-- esto rompe las altas del expediente para todo el mundo hasta que alguien lo note.
--
-- La línea va DENTRO de la transacción y es `set local` a propósito: así el permiso dura esta
-- corrida y nada más. Fuera del `begin`, un `set local` no tiene efecto y el freno seguiría
-- negándose — comprobado.

begin;

-- ↓↓↓ DESCOMENTAR SOLO SI EL PR 2A YA ESTÁ DESPLEGADO ↓↓↓
-- set local app.pr2a_desplegado = 'si';

do $$
begin
  if current_setting('app.pr2a_desplegado', true) is distinct from 'si' then
    raise exception
      E'Este archivo va DESPUES del deploy del PR 2A, nunca antes.\nSi el codigo nuevo ya esta sirviendo trafico, descomenta la linea `set local app.pr2a_desplegado` del encabezado y corre todo junto.\nSi NO lo esta, no corras esto: dejaria sin poder dar de alta contratos, documentos, movimientos y plantillas hasta que se reponga el default con 20261121000001.';
  end if;
end $$;

alter table rrhh_contratos            alter column empresa_id drop default;
alter table rrhh_documentos           alter column empresa_id drop default;
alter table rrhh_movimientos          alter column empresa_id drop default;
alter table rrhh_contratos_documento  alter column empresa_id drop default;
alter table rrhh_plantillas_contrato  alter column empresa_id drop default;

commit;
