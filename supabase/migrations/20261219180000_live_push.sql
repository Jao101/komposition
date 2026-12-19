-- Mitteilungen während der Fahrt (Edge Function live-push): Zustand pro Fahrt und Aufruf jede Minute.
-- Nur Neues: eine Tabelle, zwei Erweiterungen, ein Zeitplan. Nichts wird gelöscht, keine Regel gelockert.

-- Letzter gemeldeter Zustand pro Fahrt (nur für die Funktion: RLS an, keine Regeln = für App-Nutzer unsichtbar)
create table if not exists public.live_watch (
  trip_id bigint primary key references public.trips(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.live_watch enable row level security;

-- Jede Minute die Funktion aufrufen (sie prüft selbst, ob etwas zu tun ist)
create extension if not exists pg_net;
create extension if not exists pg_cron;
select cron.schedule(
  'live-push',
  '* * * * *',
  $$ select net.http_post(url := 'https://yxqvgmqafgfdzpvdlvhe.supabase.co/functions/v1/live-push', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000) $$
);
