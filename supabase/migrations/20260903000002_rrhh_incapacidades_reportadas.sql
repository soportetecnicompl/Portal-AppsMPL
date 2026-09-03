-- ══════════════════════════════════════════════════════════════════════════════
-- La incapacidad que reporta el propio colaborador
-- ══════════════════════════════════════════════════════════════════════════════
--
-- ── El problema ──
-- `rrhh_incapacidades` sólo la podía crear quien tiene `can_edit`, o sea RRHH. Un colaborador
-- entraba a la pantalla y encontraba un expediente de lectura: la incapacidad que ya le
-- registraron. No tenía cómo AVISAR de una nueva, que es justo lo que pasa en la vida real —
-- la persona va al IHSS, le dan la boleta, y alguien tiene que enterarse.
--
-- ── El estado nuevo ──
-- 'reportada': el caso existe, lo creó la persona, y NO tiene días en `rrhh_ausencias`.
--
-- Que no tenga días es lo importante, y es una decisión, no una omisión. Los días de
-- `rrhh_ausencias` son el contrato con la planilla del Incremento 5: cada fila es un día que se
-- va a pagar (o a descontar) de una manera concreta. Materializarlos con lo que alguien escribió
-- en un formulario, antes de que nadie viera la boleta, sería dejar que la planilla se mueva sin
-- respaldo. Los días aparecen al CONFIRMAR, que es cuando alguien de RRHH ya miró el papel.
--
-- El ciclo queda:
--
--     reportada ──confirmar──> registrada ──anular──> anulada
--         │                                              ▲
--         └──────────────── anular (rechazo) ────────────┘
--
-- No hay vuelta atrás desde 'registrada' a 'reportada': los días ya existen y desandar eso es
-- exactamente lo que hace `anular`, que además exige un motivo.
--
-- ── Por qué no una tabla `rrhh_solicitudes_incapacidad` aparte ──
-- Porque es el MISMO hecho en dos momentos, no dos hechos. Una tabla aparte obligaría a copiar
-- la fila al confirmar, y a partir de ahí habría dos verdades sobre el mismo período con dos ids
-- distintos: el contraste de la boleta, el conteo de días y el reparto patrono/IHSS tendrían que
-- saber en cuál mirar. Es la misma razón por la que una solicitud de vacaciones aprobada no se
-- copia a otro lado: cambia de estado.
--
-- Idempotente: se puede correr dos veces.

-- ──────────────────────────────────────────────────────────────
-- 1. El estado nuevo
-- ──────────────────────────────────────────────────────────────
-- Se vuelve a crear el CHECK CON EL MISMO NOMBRE que le pone Postgres a un check de columna
-- (`<tabla>_<columna>_check`), para que la instalación limpia y esta ruta converjan al mismo
-- esquema. Sin el mismo nombre, una base creada desde cero tendría un constraint y una migrada
-- tendría dos.
alter table rrhh_incapacidades drop constraint if exists rrhh_incapacidades_estado_check;
alter table rrhh_incapacidades add constraint rrhh_incapacidades_estado_check
  check (estado in ('reportada', 'registrada', 'anulada'));

-- ──────────────────────────────────────────────────────────────
-- 2. Quién confirmó y cuándo
-- ──────────────────────────────────────────────────────────────
-- `registrado_por_email` pasa a significar QUIÉN REPORTÓ — que ahora puede ser el propio
-- colaborador. Sin estas dos columnas no habría forma de distinguir un caso que RRHH creó de uno
-- que RRHH sólo aceptó, y esa distinción es la que hace auditable el camino nuevo.
alter table rrhh_incapacidades add column if not exists confirmado_por_email text not null default '';
alter table rrhh_incapacidades add column if not exists confirmado_en timestamptz;

-- Una reportada no puede tener confirmación: si la tiene, el estado quedó atrás de los datos.
-- No se exige lo contrario (que toda 'registrada' tenga confirmación) a propósito: las que ya
-- existían las creó RRHH directamente y nunca pasaron por 'reportada'. Un NOT NULL retroactivo
-- las inventaría un confirmante que no existió.
alter table rrhh_incapacidades drop constraint if exists rrhh_incapacidades_confirmacion_coherente;
alter table rrhh_incapacidades add constraint rrhh_incapacidades_confirmacion_coherente
  check (estado <> 'reportada' or (btrim(confirmado_por_email) = '' and confirmado_en is null));

-- ──────────────────────────────────────────────────────────────
-- 3. El índice de la bandeja
-- ──────────────────────────────────────────────────────────────
-- "Qué hay pendiente de confirmar" es la consulta que RRHH va a hacer todos los días, y es una
-- fracción diminuta de la tabla: un índice parcial la responde sin recorrerla.
create index if not exists rrhh_incapacidades_reportadas_idx
  on rrhh_incapacidades (desde desc) where estado = 'reportada';

-- ──────────────────────────────────────────────────────────────
-- 4. Comprobación
-- ──────────────────────────────────────────────────────────────
-- Después de correrla, esto debe dar 0 filas: ninguna reportada con confirmación.
--   select id from rrhh_incapacidades
--    where estado = 'reportada' and (btrim(confirmado_por_email) <> '' or confirmado_en is not null);
--
-- Y esto debe dar 0 filas: ninguna reportada con días materializados.
--   select i.id from rrhh_incapacidades i
--     join rrhh_ausencias a on a.incapacidad_id = i.id
--    where i.estado = 'reportada';
