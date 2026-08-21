-- Equipos vinculados: un monitor o periférico cuelga del equipo principal, para
-- saber qué venía con qué y poder asignar o devolver el conjunto.
--
-- Idempotente: se puede correr más de una vez.

begin;

alter table assets add column if not exists parent_id uuid
  references assets(id) on delete set null;

comment on column assets.parent_id is
  'Equipo principal del que cuelga este (monitor, teclado, dock…). NULL = equipo independiente. Un solo nivel: lo garantiza el trigger assets_un_solo_nivel.';

create index if not exists idx_assets_parent on assets(parent_id) where parent_id is not null;

-- ── La regla de un solo nivel vive en la base ─────────────────
-- No solo en la app: un ciclo o una cadena de tres niveles rompen la cascada de
-- asignación y no hay forma de arreglarlos desde la interfaz.
create or replace function assets_verificar_un_solo_nivel()
returns trigger
language plpgsql
as $$
begin
  if new.parent_id is null then
    return new;
  end if;

  if new.parent_id = new.id then
    raise exception 'Un equipo no puede colgar de sí mismo.';
  end if;

  -- El padre propuesto no puede ser a su vez hijo de otro.
  if exists (select 1 from assets where id = new.parent_id and parent_id is not null) then
    raise exception 'Solo se permite un nivel de vínculo: ese equipo ya cuelga de otro.';
  end if;

  -- Y el que pasa a ser hijo no puede tener hijos propios.
  if exists (select 1 from assets where parent_id = new.id) then
    raise exception 'Ese equipo ya tiene equipos vinculados, así que no puede colgar de otro. Desvincúlalos primero.';
  end if;

  return new;
end;
$$;

drop trigger if exists assets_un_solo_nivel on assets;
create trigger assets_un_solo_nivel
  before insert or update of parent_id on assets
  for each row execute function assets_verificar_un_solo_nivel();

revoke all on function assets_verificar_un_solo_nivel() from public, anon, authenticated;

commit;
