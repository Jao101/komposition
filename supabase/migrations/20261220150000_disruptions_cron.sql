-- Störungs-Mitteilungen (Edge Function disruptions): alle 2 Minuten aufrufen. Nur ein neuer Zeitplan, keine Tabelle, nichts gelöscht.
-- Rückbau (nur von Hand): select cron.unschedule('disruptions');
select cron.schedule(
  'disruptions',
  '*/2 * * * *',
  $$ select net.http_post(url := 'https://yxqvgmqafgfdzpvdlvhe.supabase.co/functions/v1/disruptions', headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 30000) $$
);
