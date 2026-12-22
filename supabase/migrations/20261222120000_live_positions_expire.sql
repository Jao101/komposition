-- Live-Standort: andere sehen nur frische Punkte (höchstens 10 Min. alt), und alte Punkte werden automatisch gelöscht,
-- auch wenn die App bei der Ankunft im Hintergrund oder geschlossen war.
alter policy "members read live positions" on public.live_positions using (
  exists (select 1 from public.members)
  and (user_id = (select auth.uid())
    or (updated_at > now() - interval '10 minutes'
      and exists (select 1 from public.trips t where t.id = live_positions.trip_id and not t.is_private and t.arr > now() - interval '3 hours'))));
select cron.schedule('live-positions-expire', '*/5 * * * *', $$delete from public.live_positions where updated_at < now() - interval '15 minutes'$$);
