-- Gespeicherte Reisen von selbst einchecken (Edge Function live-push). Nur Neues: eine Spalte, standardmässig aus.
-- Die Regeln der Tabelle gelten unverändert: Jede Person ändert nur die eigenen Reisen.
alter table public.plans add column if not exists auto boolean not null default false;
-- Rückbau (nur von Hand, falls nötig):  alter table public.plans drop column auto;
