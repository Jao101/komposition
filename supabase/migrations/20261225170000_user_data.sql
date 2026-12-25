-- Was bisher nur auf dem Gerät lag, eine Zeile pro Person: Abos aus dem Profil, geholte Billettpreise, kleine Merker (js/konto.js).
-- Rein additiv: eine neue Tabelle. Jede Person sieht und ändert nur die eigene Zeile.
create table if not exists public.user_data (
  user_id uuid primary key default auth.uid() references public.members (user_id) on delete cascade,
  abos    jsonb check (abos is null or (jsonb_typeof(abos) = 'object' and octet_length(abos::text) <= 60000)),
  fares   jsonb check (fares is null or (jsonb_typeof(fares) = 'object' and octet_length(fares::text) <= 600000)),
  prefs   jsonb check (prefs is null or (jsonb_typeof(prefs) = 'object' and octet_length(prefs::text) <= 10000))
);
alter table public.user_data enable row level security;
create policy "own data read" on public.user_data for select to authenticated using (user_id = (select auth.uid()));
create policy "own data add" on public.user_data for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members where user_id = (select auth.uid())));
create policy "own data edit" on public.user_data for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.user_data from anon, authenticated;
grant select, insert, update on public.user_data to authenticated;

-- Rückbau (nur von Hand, falls nötig):  drop table public.user_data;
