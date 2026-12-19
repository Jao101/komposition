-- Live-Standort: der letzte GPS-Standort einer Person während einer laufenden Fahrt (kein Verlauf).
-- Rein additiv: eine neue Tabelle mit Policies. Ändert nichts an bestehenden Tabellen oder Sichtbarkeiten.
-- Die App läuft ohne diese Tabelle weiter (sie zeigt dann nur die geschätzte Zugposition).

create table if not exists public.live_positions (
  user_id    uuid primary key default auth.uid() references public.members (user_id) on delete cascade,
  trip_id    bigint not null references public.trips (id) on delete cascade,
  lat        double precision not null check (lat between -90 and 90),
  lon        double precision not null check (lon between -180 and 180),
  acc        real,            -- Genauigkeit in Metern (vom Gerät)
  updated_at timestamptz not null default now()
);
create index if not exists live_positions_trip_idx on public.live_positions (trip_id);
alter table public.live_positions enable row level security;

-- Lesen: Mitglieder sehen den Standort nur, solange die Fahrt nicht privat ist und höchstens 3 Stunden
-- nach der geplanten Ankunft (danach ist die Zeile für andere unsichtbar). Den eigenen Standort sieht man immer.
drop policy if exists "members read live positions" on public.live_positions;
create policy "members read live positions" on public.live_positions for select to authenticated
  using (exists (select 1 from public.members) and (
    user_id = (select auth.uid())
    or exists (select 1 from public.trips t where t.id = trip_id and not t.is_private and t.arr > now() - interval '3 hours')));

-- Schreiben: nur den eigenen Standort, und nur zu einer eigenen Fahrt.
drop policy if exists "member writes own live position" on public.live_positions;
create policy "member writes own live position" on public.live_positions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members)
    and exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid())));
drop policy if exists "member updates own live position" on public.live_positions;
create policy "member updates own live position" on public.live_positions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.trips t where t.id = trip_id and t.user_id = (select auth.uid())));
drop policy if exists "member deletes own live position" on public.live_positions;
create policy "member deletes own live position" on public.live_positions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Rückbau (nur von Hand, falls nötig):  drop table public.live_positions;
