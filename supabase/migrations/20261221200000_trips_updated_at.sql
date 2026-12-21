-- Fahrten: Zeitpunkt der letzten Änderung, damit die App beim Neuladen nur Geändertes holt (statt aller Fahrten mit Linien).
-- Rein additiv: neue Spalte mit Standardwert, Trigger setzt sie bei jeder Änderung, Index für die Abfrage «geändert seit».
alter table public.trips add column if not exists updated_at timestamptz not null default now();

create or replace function public.trips_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trips_touch_updated_at on public.trips;
-- Name beginnt mit «trips_t…»: läuft nach trips_server_fields und trips_strip_price (Reihenfolge nach Name)
create trigger trips_touch_updated_at before update on public.trips
  for each row execute function public.trips_touch_updated_at();

create index if not exists trips_updated_at_idx on public.trips (updated_at);
