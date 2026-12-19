-- Mitteilungen (Web Push). Rein additiv: zwei neue Tabellen. Ändert nichts an bestehenden Tabellen.
-- Ohne diese Migration blendet die App die Mitteilungen einfach aus.

-- Anmeldungen der Geräte: pro Gerät eine Zeile (endpoint ist die Adresse des Push-Dienstes von Google/Mozilla/Apple).
create table if not exists public.push_subscriptions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  endpoint   text not null unique check (endpoint like 'https://%' and length(endpoint) < 1000),
  p256dh     text not null check (length(p256dh) < 200),
  auth       text not null check (length(auth) < 100),
  prefs      jsonb not null default '{"checkin": true, "social": true}',
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

-- Jede Person sieht und ändert nur die eigenen Geräte. Verschickt wird von der Edge-Funktion «push» (Service-Rolle).
drop policy if exists "own push subscriptions read" on public.push_subscriptions;
create policy "own push subscriptions read" on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "own push subscriptions add" on public.push_subscriptions;
create policy "own push subscriptions add" on public.push_subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members));
drop policy if exists "own push subscriptions edit" on public.push_subscriptions;
create policy "own push subscriptions edit" on public.push_subscriptions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own push subscriptions remove" on public.push_subscriptions;
create policy "own push subscriptions remove" on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

-- Schon verschickte Mitteilungen (z. B. «like:12:<user>»), damit ein Ereignis höchstens einmal meldet.
-- Nur für die Edge-Funktion (RLS an, keine Policies).
create table if not exists public.push_sent (
  key     text primary key,
  sent_at timestamptz not null default now()
);
alter table public.push_sent enable row level security;

-- Rückbau (nur von Hand, falls nötig):  drop table public.push_sent; drop table public.push_subscriptions;
