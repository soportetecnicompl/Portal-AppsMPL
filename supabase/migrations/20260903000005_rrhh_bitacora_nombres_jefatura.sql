-- ══════════════════════════════════════════════════════════════════════════════
-- Reparar los uuid que quedaron escritos en la bitácora
-- ══════════════════════════════════════════════════════════════════════════════
--
-- ── Qué pasó ──
-- `asignarJefe` guardaba el uuid de la jefatura en `valor_anterior` / `valor_nuevo`, así que la
-- trayectoria del expediente se leía así:
--
--     cambio jefatura · 2026-09-03
--     sin jefatura → 69681c5b-5e91-4c1a-acd1-cd9883666011
--
-- Un uuid no responde "¿quién es su jefe desde septiembre?". El código ya quedó arreglado —guarda
-- nombres, igual que `asignarPuesto` y `asignarDepartamento`— y esto arregla las filas que ya se
-- escribieron.
--
-- ── Por qué no se resuelve al LEER ──
-- Sería más simple y está mal: daría el nombre de HOY para un movimiento de hace tres años, y no
-- daría nada cuando esa persona ya no esté en el padrón. Una bitácora dice lo que pasó cuando
-- pasó; si el nombre se resolviera al leer, dejaría de ser un registro para volverse una consulta.
--
-- ── Lo que esta migración NO puede hacer ──
-- Recuperar el nombre que la persona tenía EN ESE MOMENTO. Usa el nombre actual, que es lo único
-- que existe. Para las filas que se están reparando —escritas hace días— es lo mismo; se anota
-- igual, porque en una reparación retroactiva hay que decir con qué se rellenó.
--
-- Y no toca una fila cuyo uuid NO resuelve contra `employees`: si esa persona ya fue borrada, el
-- id es lo único que queda de ella y reemplazarlo por "desconocido" perdería información. Queda
-- feo y completo, en vez de lindo y vacío.
--
-- Idempotente: al correrla dos veces, la segunda no encuentra nada que parezca un uuid.

-- ──────────────────────────────────────────────────────────────
-- 1. Cuántas filas hay que reparar (informativo, antes de tocar)
-- ──────────────────────────────────────────────────────────────
--   select count(*) from rrhh_movimientos
--    where tipo = 'cambio_jefatura'
--      and (valor_anterior ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
--        or valor_nuevo    ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

-- ──────────────────────────────────────────────────────────────
-- 2. La reparación
-- ──────────────────────────────────────────────────────────────
-- Se limita a `cambio_jefatura` porque es el único tipo que escribió ids: los otros los escribe
-- código que ya guardaba nombres. Acotarlo evita tocar un `motivo` o un `valor_nuevo` que alguien
-- haya escrito a mano y que casualmente parezca un uuid.

update rrhh_movimientos m
   set valor_anterior = btrim(e.first_name || ' ' || e.last_name)
  from employees e
 where m.tipo = 'cambio_jefatura'
   and m.valor_anterior ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   and e.id = m.valor_anterior::uuid;

update rrhh_movimientos m
   set valor_nuevo = btrim(e.first_name || ' ' || e.last_name)
  from employees e
 where m.tipo = 'cambio_jefatura'
   and m.valor_nuevo ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   and e.id = m.valor_nuevo::uuid;

-- ──────────────────────────────────────────────────────────────
-- 3. Comprobación
-- ──────────────────────────────────────────────────────────────
-- Esto debe devolver 0 filas, salvo las de jefaturas que ya no están en el padrón — que se dejan
-- a propósito, porque el id es lo único que queda de esa persona:
--
--   select m.id, m.valor_anterior, m.valor_nuevo
--     from rrhh_movimientos m
--    where m.tipo = 'cambio_jefatura'
--      and (m.valor_anterior ~* '^[0-9a-f]{8}-' or m.valor_nuevo ~* '^[0-9a-f]{8}-');
