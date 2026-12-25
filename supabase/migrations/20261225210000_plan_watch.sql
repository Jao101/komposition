-- Mitteilungen für gespeicherte Reisen (Edge Function live-push): letzter gemeldeter Zustand pro Reise.
-- Nur Neues: eine Tabelle. Nichts wird gelöscht, keine Regel gelockert.
-- Nur für die Funktion: RLS an, keine Regeln = für App-Nutzer unsichtbar (wie live_watch).
create table if not exists public.plan_watch (
  plan_id bigint primary key references public.plans(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.plan_watch enable row level security;
revoke all on public.plan_watch from anon, authenticated;

-- Rückbau (nur von Hand, falls nötig):  drop table public.plan_watch;
