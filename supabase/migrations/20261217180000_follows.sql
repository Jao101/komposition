-- Folgen. Rein additiv: eine neue Tabelle mit Policies. Ändert keine bestehende Sichtbarkeit:
-- Wer Fahrten sieht, bestimmt weiter `trips` (alle Mitglieder, ausser privat). Folgen filtert nur den Feed.
-- Die bestehende App läuft ohne diese Migration weiter; die neue App blendet «Folgen» dann aus.
-- NICHT automatisch eingespielt. Der Besitzer führt sie selbst aus (Supabase SQL-Editor oder `supabase db push`).

create table if not exists public.follows (
  follower_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  followee_id uuid not null references public.members (user_id) on delete cascade, -- nur Mitglieder (FK prüft ohne RLS)
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists follows_followee_idx on public.follows (followee_id);
alter table public.follows enable row level security;

-- Sichtbar sind nur Beziehungen, an denen man selbst beteiligt ist (wem folge ich, wer folgt mir).
drop policy if exists "see own follows" on public.follows;
create policy "see own follows" on public.follows for select to authenticated
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));
-- Folgen darf nur ein Mitglied, und nur im eigenen Namen.
drop policy if exists "member follows" on public.follows;
create policy "member follows" on public.follows for insert to authenticated
  with check (follower_id = (select auth.uid()) and exists (select 1 from public.members));
-- Entfolgen: nur die eigenen Einträge.
drop policy if exists "member unfollows" on public.follows;
create policy "member unfollows" on public.follows for delete to authenticated
  using (follower_id = (select auth.uid()));
-- Kein UPDATE-Policy: Einträge werden nur angelegt oder gelöscht.

-- Rückbau (nur von Hand, falls nötig):  drop table public.follows;
