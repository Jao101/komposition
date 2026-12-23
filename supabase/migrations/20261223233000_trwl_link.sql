-- Träwelling-Verbindung im Konto statt nur im Browser. Rein additiv: eine neue Tabelle, eine Zeile pro Person, nur für einen selbst lesbar.
create table if not exists public.trwl_link (
  user_id uuid primary key default auth.uid() references public.members (user_id) on delete cascade,
  access text not null check (length(access) <= 8000),
  refresh text check (length(refresh) <= 8000),
  exp bigint not null default 0,
  username text not null default '' check (length(username) <= 100),
  mirror boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.trwl_link enable row level security;
create policy "own trwl read" on public.trwl_link for select to authenticated using (user_id = (select auth.uid()));
create policy "own trwl add" on public.trwl_link for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members where user_id = (select auth.uid())));
create policy "own trwl change" on public.trwl_link for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own trwl remove" on public.trwl_link for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.trwl_link from anon, authenticated;
grant select, insert, update, delete on public.trwl_link to authenticated;

-- Rückbau (nur von Hand, falls nötig):  drop table public.trwl_link;
