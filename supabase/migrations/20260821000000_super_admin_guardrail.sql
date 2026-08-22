-- Invariante del portal: siempre debe haber al menos un super administrador
-- activo. El 2026-08-21 se quitó el flag a soportetecnico@mpl.hn y el portal
-- quedó sin ninguno: como /portales/admin y requireSuperAdmin() lo exigen,
-- nadie podía volver a otorgarlo desde la app. Único camino de vuelta: SQL.
--
-- Esta migración (a) restaura el super admin y (b) hace imposible repetirlo.
-- Es idempotente: se puede correr más de una vez.

begin;

-- 1) Restaurar el super admin de servicio.
insert into portal_users (email, full_name, is_super_admin, active)
values ('soportetecnico@mpl.hn', 'Soporte Técnico MPL', true, true)
on conflict (email) do update
  set is_super_admin = true,
      active         = true;

-- 2) Guardia real del invariante. Vive en la BD, no en la app, para que también
--    cubra las escrituras hechas a mano desde el SQL Editor o por otra app con
--    service_role.
--
--    Solo bloquea cuando la fila afectada ERA super admin activo y deja de
--    serlo (por UPDATE o DELETE) y no queda ningún otro. Si el portal ya
--    estuviera en cero super admins, no estorba a ediciones ajenas: de lo
--    contrario quedaría trabado sin salida.
create or replace function portal_users_proteger_ultimo_super_admin()
returns trigger
language plpgsql
as $$
declare
  otros integer;
begin
  if not (old.is_super_admin and old.active) then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if tg_op = 'UPDATE' and new.is_super_admin and new.active then
    return new;
  end if;

  select count(*) into otros
  from portal_users
  where id <> old.id
    and is_super_admin
    and active;

  if otros = 0 then
    raise exception
      'Debe quedar al menos un super administrador activo. Otorga super admin a otro usuario antes de quitarlo aquí.';
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists portal_users_ultimo_super_admin on portal_users;
create trigger portal_users_ultimo_super_admin
  before update or delete on portal_users
  for each row execute function portal_users_proteger_ultimo_super_admin();

commit;
