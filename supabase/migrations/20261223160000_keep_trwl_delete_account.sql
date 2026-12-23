-- 1. Die Träwelling-Nummer einer Fahrt bleibt, auch wenn ein Gerät oder der Server gleichzeitig ältere Angaben (details) zurückschreibt.
create or replace function public.trips_keep_trwl() returns trigger language plpgsql set search_path to '' as $$
begin
  if jsonb_typeof(old.details) = 'object' and old.details ? 'trwl' and jsonb_typeof(coalesce(new.details, '{}'::jsonb)) = 'object' and not coalesce(new.details, '{}'::jsonb) ? 'trwl' then
    new.details := coalesce(new.details, '{}'::jsonb) || jsonb_build_object('trwl', old.details -> 'trwl');
  end if;
  return new;
end $$;
drop trigger if exists trips_keep_trwl on public.trips;
create trigger trips_keep_trwl before update of details on public.trips for each row execute function public.trips_keep_trwl();

-- 2. Eigenes Konto löschen: Fahrten, Kommentare, Likes, Preise, Abos, Mitteilungen usw. hängen am Konto und gehen mit (on delete cascade).
-- Auch die eigenen Zeilen in den Sicherungstabellen (Schema backup) werden gelöscht.
create or replace function public.delete_my_account() returns void language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); r record;
begin
  if me is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  for r in select c.table_name t, bool_or(c.column_name = 'user_id') u from information_schema.columns c
           join information_schema.tables b on b.table_schema = c.table_schema and b.table_name = c.table_name and b.table_type = 'BASE TABLE'
           where c.table_schema = 'backup' and c.column_name in ('id', 'user_id') group by 1 loop
    if r.u then execute format('delete from backup.%I where user_id = $1', r.t) using me;
    else execute format('delete from backup.%I where id in (select id from public.trips where user_id = $1)', r.t) using me; end if;
  end loop;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
