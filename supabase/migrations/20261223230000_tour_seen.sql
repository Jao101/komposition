-- Einführung schon gesehen? Rein additiv: eine neue Tabelle, eine Zeile pro Person. Jede Person sieht nur die eigene.
create table if not exists public.tour_seen (
  user_id uuid primary key default auth.uid() references public.members (user_id) on delete cascade,
  seen_at timestamptz not null default now()
);
alter table public.tour_seen enable row level security;
create policy "own tour read" on public.tour_seen for select to authenticated using (user_id = (select auth.uid()));
create policy "own tour add" on public.tour_seen for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members where user_id = (select auth.uid())));
revoke all on public.tour_seen from anon, authenticated;
grant select, insert on public.tour_seen to authenticated;

-- Rückbau (nur von Hand, falls nötig):  drop table public.tour_seen;
