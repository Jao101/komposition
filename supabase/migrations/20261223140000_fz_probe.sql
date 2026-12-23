-- Messung (befristet): Ab wann kennt der Formationsdienst die Fahrzeugnummern eines Zuges, und stimmen sie später noch?
-- Nur Neues: eine Tabelle (RLS an, keine Regeln = für App-Nutzer unsichtbar) und ein Zeitplan. Keine Personendaten.
-- Rückbau (nur von Hand): select cron.unschedule('fz-probe'); drop table public.fz_probe;
create table if not exists public.fz_probe (
  id bigint generated always as identity primary key,
  run text not null,          -- Zeitpunkt der Abfrage: vorher2 | vorher1 | abend | nacht | jetzt | fahrt
  evu text not null,
  date date not null,
  train text not null,
  dep timestamptz,
  due_at timestamptz not null,
  claimed_at timestamptz,
  status int,                 -- HTTP-Status des Dienstes, 0 = nicht erreichbar
  units text[],
  coaches int,
  unique (run, evu, date, train)
);
alter table public.fz_probe enable row level security;

-- Jede Minute, aber nur wenn etwas fällig ist (die Funktion fragt höchstens 20 Züge pro Aufruf)
select cron.schedule(
  'fz-probe',
  '* * * * *',
  $$ select net.http_post(url := 'https://yxqvgmqafgfdzpvdlvhe.supabase.co/functions/v1/fz-probe', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 50000)
     where exists (select 1 from public.fz_probe where claimed_at is null and due_at <= now()) $$
);
