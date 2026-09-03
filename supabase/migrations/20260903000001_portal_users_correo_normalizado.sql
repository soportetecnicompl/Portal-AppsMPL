-- ============================================================
-- El correo de portal_users, único sin importar mayúsculas
-- ============================================================
-- Idempotente. Se corre a mano en el SQL Editor de Supabase.
--
-- ── Por qué ahora ──
-- `portal_users.email` es UNIQUE, pero un UNIQUE de Postgres distingue mayúsculas: 'Ana@Mpl.hn' y
-- 'ana@mpl.hn' entran como dos filas. Y `getPortalUserByEmail` busca con `.eq('email', ...)` sobre
-- el correo YA en minúsculas, así que una fila con mayúsculas queda invisible para el portal.
--
-- Hasta ahora eso era latente: `createPortalUser` guarda en minúsculas, y era el único camino. Deja
-- de serlo cuando empiecen a crearse usuarios de otras empresas a mano en el SQL Editor — que es
-- justo lo que este cambio habilita. El síntoma sería el peor posible de diagnosticar: "le creé el
-- usuario y no puede entrar", con la fila a la vista en la tabla.
--
-- Es el mismo arreglo que `employees_email_lower_unico` del Incremento 3, por el mismo motivo.

-- 1. Normalizar lo que ya está. Va primero: el índice de abajo falla si hay duplicados que sólo se
--    diferencian por mayúsculas, y es preferible que falle DESPUÉS de intentar arreglarlo solo.
update portal_users
   set email = lower(btrim(email))
 where email <> lower(btrim(email));

-- 2. El índice. Si esto falla con "could not create unique index", hay dos filas que son la misma
--    persona escrita distinto: resolver a mano cuál se queda antes de reintentar.
--
--    select lower(btrim(email)) as correo, count(*), array_agg(id)
--      from portal_users group by 1 having count(*) > 1;
create unique index if not exists portal_users_email_lower_unico
  on portal_users (lower(btrim(email)));


-- ── Verificación — correr después de aplicar ──
-- 1) Ninguna fila con mayúsculas o espacios (debe devolver 0):
--
--   select count(*) from portal_users where email <> lower(btrim(email));
--
-- 2) El índice existe:
--
--   select indexname from pg_indexes
--    where tablename = 'portal_users' and indexname = 'portal_users_email_lower_unico';
