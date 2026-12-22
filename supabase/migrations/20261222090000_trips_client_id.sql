-- Eindeutige Kennung pro Check-in (vom Gerät vergeben): Ein zweiter Versuch derselben Fahrt wird abgelehnt statt doppelt gespeichert.
alter table public.trips add column if not exists client_id uuid;
create unique index if not exists trips_user_client_id_key on public.trips (user_id, client_id);
