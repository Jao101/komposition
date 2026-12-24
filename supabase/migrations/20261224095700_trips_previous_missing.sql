-- Einchecken darf nie an der Verknüpfung scheitern: Gibt es die vorherige Fahrt nicht mehr (gelöscht, Handy oder gespeicherte Reise hat noch den alten Stand), ohne Verknüpfung speichern.
create or replace function public.trips_previous_missing() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.previous_id is not null and not exists (select 1 from public.trips t where t.id = new.previous_id) then new.previous_id := null; end if;
  return new;
end $$;
revoke all on function public.trips_previous_missing() from public, anon, authenticated;
drop trigger if exists trips_previous_missing on public.trips;
create trigger trips_previous_missing before insert or update of previous_id on public.trips for each row execute function public.trips_previous_missing();
