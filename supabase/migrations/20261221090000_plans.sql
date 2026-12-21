-- Gespeicherte Reisen («Reise planen, später mit einem Tipp einchecken»). Rein additiv: eine neue Tabelle.
-- Ändert nichts an bestehenden Tabellen. Ohne diese Migration blendet die App die Reisen einfach aus.
-- Jede Person sieht und ändert nur die eigenen Reisen.

create table if not exists public.plans (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  from_station text not null check (length(from_station) between 1 and 120),
  to_station   text not null check (length(to_station) between 1 and 120),
  dep        timestamptz not null,
  arr        timestamptz not null,
  -- Abschnitte: [{ from: {n, id, c}, to: {n, id, c}, dep, arr, name, category, number, line, dir, operator, pl, trip }]
  -- trip = id der Fahrt, sobald der Abschnitt eingecheckt ist
  legs       jsonb not null check (jsonb_typeof(legs) = 'array' and jsonb_array_length(legs) between 1 and 12 and length(legs::text) < 20000),
  created_at timestamptz not null default now()
);
create index if not exists plans_user_dep_idx on public.plans (user_id, dep);
alter table public.plans enable row level security;

drop policy if exists "own plans read" on public.plans;
create policy "own plans read" on public.plans for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "own plans add" on public.plans;
create policy "own plans add" on public.plans for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members where user_id = (select auth.uid())));
drop policy if exists "own plans edit" on public.plans;
create policy "own plans edit" on public.plans for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own plans remove" on public.plans;
create policy "own plans remove" on public.plans for delete to authenticated
  using (user_id = (select auth.uid()));

-- Rückbau (nur von Hand, falls nötig):  drop table public.plans;
