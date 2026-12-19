-- Live-Standort in Echtzeit: Änderungen an live_positions über Supabase Realtime verteilen.
-- Rein additiv. Realtime prüft die bestehenden Policies (Mitglieder, nicht private Fahrten).
-- Ohne diese Migration holt die App die Standorte weiter alle 15 s ab.
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'live_positions') then
    alter publication supabase_realtime add table public.live_positions;
  end if;
end $$;

-- Rückbau (nur von Hand, falls nötig):  alter publication supabase_realtime drop table public.live_positions;
