-- «Schweiz freifahren»: Strecken, die jemand schon vor der Zeit mit der App gefahren ist. Rein additiv: eine neue Tabelle, nur für einen selbst sichtbar.
-- Eine Zeile pro Streckenstück; seg = Schlüssel des Stücks aus data/netz.json (js/lib/netz.js, «key»). In Rangliste und Teilen-Bild zählt das nicht.
create table if not exists public.net_marks (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  seg        text not null check (char_length(seg) between 3 and 160),
  created_at timestamptz not null default now(),
  primary key (user_id, seg)
);
alter table public.net_marks enable row level security;
revoke all on public.net_marks from anon, authenticated;
grant select, insert, delete on public.net_marks to authenticated;

drop policy if exists "own marks read" on public.net_marks;
create policy "own marks read" on public.net_marks for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "own marks add" on public.net_marks;
create policy "own marks add" on public.net_marks for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.members where members.user_id = (select auth.uid())));
drop policy if exists "own marks remove" on public.net_marks;
create policy "own marks remove" on public.net_marks for delete to authenticated using (user_id = (select auth.uid()));

-- Rückbau (nur von Hand, falls nötig):  drop table public.net_marks;
