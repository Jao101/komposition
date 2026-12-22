-- Pässe (z. B. Interrail) und Tages-Upgrades in die 1. Klasse. Rein additiv: eine neue Tabelle. Jede Person sieht und ändert nur die eigenen.
create table if not exists public.passes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  kind       text not null check (kind in ('pass', 'upgrade')),
  name       text not null default '' check (length(name) <= 60),
  price      numeric(8,2) check (price is null or price >= 0),
  class      text not null default '' check (class in ('', '1. Klasse', '2. Klasse')),
  days       integer check (days is null or days between 1 and 366),
  starts_on  date not null,
  ends_on    date not null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (kind <> 'upgrade' or ends_on = starts_on),
  check (kind <> 'pass' or length(btrim(name)) > 0)
);
create index if not exists passes_user_idx on public.passes (user_id, starts_on);
create unique index if not exists passes_upgrade_day on public.passes (user_id, starts_on) where kind = 'upgrade';
alter table public.passes enable row level security;
create policy "own passes read" on public.passes for select to authenticated using (user_id = (select auth.uid()));
create policy "own passes add" on public.passes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members where user_id = (select auth.uid())));
create policy "own passes edit" on public.passes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own passes remove" on public.passes for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.passes from anon;

-- Rückbau (nur von Hand, falls nötig):  drop table public.passes;
